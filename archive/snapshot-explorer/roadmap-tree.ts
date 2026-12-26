import { includedProducts } from "./blueprint-catalog";
import { entityPath } from "./entity-path";
import type {
  AgreementSpec,
  ArchitecturalState,
  Implementation,
} from "./Agreement";
import type { Entity } from "./Entity";
import {
  constituentChanges,
  impactURL,
  partURL,
  type Comparison,
  type Constituent,
} from "./banking-scenarios";
import type { Exposure } from "./plan-impact";

export type TreeNode = {
  id: string;
  title: string;
  detail: string;
  kind: "local" | "incorporated" | "direct" | "potential" | "retained";
  children: TreeNode[];
  parts?: Constituent[];
  exchanges?: {from:string;to:string;name:string}[];
  performers?: string[];
  application?: string;
  exposureId?: string;
  implementation?: Implementation;
  facts: [string, string][];
  links: { label: string; href: string }[];
};

type Step = {
  id: string;
  name: string;
  performer: string;
  produces?: string[];
  consumes?: string[];
};

function node(
  id: string,
  title: string,
  detail: string,
  kind: TreeNode["kind"],
): TreeNode {
  return { id, title, detail, kind, children: [], facts: [], links: [] };
}
const link = (label: string, href: string) => ({ label, href });
const record = (pin: string) => entityPath(pin);
const pair = (a?: string, b?: string) =>
  a && b
    ? a === b
      ? a + " retained"
      : a + " → " + b
    : a
      ? a + " removed"
      : b
        ? b + " added"
        : "";
const caption = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);

export function buildTree(item: Pick<Comparison, "e" | "from" | "to" | "rows" | "changes" | "impactHits" | "parts" | "exposure" | "impact" | "contract">, all: Entity[]) {
  const catalog = new Map(
    all.map((e) => [[e.kind, e.id, e.version].join("/"), e]),
  );
  const name = (pin: string) => catalog.get(pin)?.name || pin;
  const spec = item.e.specification as unknown as AgreementSpec & {
    selections?: Record<string, Record<string, string>>;
  };
  const left = spec.states.find((s) => s.id === item.from)!;
  const right = spec.states.find((s) => s.id === item.to)!;
  const { rows, changes, impactHits: hits } = item;
  const local: TreeNode[] = [],
    incorporated: TreeNode[] = [],
    affected: TreeNode[] = [];
  const implementations = new Map(
    [...(left.implementations || []), ...(right.implementations || [])].map((r) => [
      r.id,
      r,
    ]),
  );
  const component = (id: string) =>
    rows.find((row) => row.id === id)?.name || id;
  const steps = (pin: string) =>
    (catalog.get(pin)?.specification.steps || []) as Step[];
  const direct = right.direct || [];
  const workflowSteps = (right.workflows || []).flatMap(steps);
  const blueprint = (r?: Implementation) =>
    r && name(r.blueprint) + " v" + r.blueprint.split("/")[2];

  function implementation(
    n: TreeNode,
    before?: Implementation,
    after?: Implementation,
  ) {
    for (const [label, r] of [
      ["Current", before],
      ["Plan", after],
    ] as const) {
      if (!r || (label === "Current" && before?.blueprint === after?.blueprint))
        continue;
      const title =
        before?.blueprint === after?.blueprint
          ? "Retained Blueprint"
          : label + " Blueprint";
      n.facts.push([title, blueprint(r)!]);
      n.links.push(
        link(title + " · " + name(r.blueprint), record(r.blueprint)),
      );
      for (const p of includedProducts(r.blueprint)) {
        if (p.product && p.role === "primary") {
          n.facts.push([
            title.replace("Blueprint", "product"),
            name(p.product),
          ]);
          n.links.push(link(name(p.product), record(p.product)));
        }
      }
    }
  }

  function leaf(part: Constituent) {
    const deltas = constituentChanges(part, changes, rows);
    const n = node("part:" + part.id, part.title, "", "local");
    n.parts = [part];
    if (deltas[0]?.directKey) n.title = deltas[0].label;
    for (const d of deltas)
      n.facts.push([d.category + " · " + d.label, pair(d.before, d.after)]);
    n.detail = !deltas.length ? "No resolved fields" : deltas[0]?.before
      ? deltas[0]?.after
        ? "Modified"
        : "Removed"
      : "Added";
    n.links.push(
      link(
        "Explore impact",
        item.parts.length > 1 ? partURL(item, part) : item.impact,
      ),
    );
    return n;
  }

  // Group only the changed interfaces bound to the same named transport.
  // Sharing a cluster alone does not establish functional participation.
  const parts = item.parts.filter((p) => p.origin === "local");
  const grouped = new Set<Constituent>();
  for (const r of right.representations || []) {
    if (!r.id || r.role !== "transport" || !r.implementation) continue;
    const host = r.implementation;
    const clients = (right.bindings || []).filter(
      (b) => b.representation === r.id && b.to === host,
    );
    const members = parts.filter(
      (p) =>
        !grouped.has(p) &&
        (p.fields.some((f) => f.startsWith("representations[" + r.id + "]") ||
          (f.startsWith("direct[") && f.endsWith(" " + r.object + "]"))) ||
          (p.implementations.includes(host) &&
            (p.implementations.length === 1 ||
              clients.some((b) => p.implementations.includes(b.from))))),
    );
    if (members.length < 2) continue;
    const n = node(
      "exchange:" + r.id,
      name(r.object).replace(/ Event$/, "") + " integration",
      [implementations.get(host)?.name, r.configuration?.topic]
        .filter(Boolean)
        .join(" · "),
      "local",
    );
    n.facts.push(
      ["Information object", name(r.object)],
      ["Transport", n.detail],
    );
    if (r.configuration?.partitions)
      n.facts.push(["Partitions", String(r.configuration.partitions)]);
    for (const field of ["produces", "consumes"] as const) {
      const endpoints = new Set(
        workflowSteps
          .filter((s) => s[field]?.includes(r.object))
          .map((s) => s.performer),
      );
      for (const d of direct)
        if (d.to === r.object && d.relationship === field.toUpperCase())
          endpoints.add(d.from);
      for (const endpoint of endpoints)
        n.facts.push([
          field === "produces" ? "Producer" : "Consumer",
          component(endpoint),
        ]);
    }
    n.parts = members;
    for (const p of members) {
      grouped.add(p);
      const child = leaf(p);
      n.children.push(child);
      if (p.fields.some((f) => f.startsWith("representations["))) {
        n.links.push(...child.links);
        child.facts.push(...n.facts);
      }
    }
    n.links.push(link(name(r.object), record(r.object)));
    local.push(n);
  }
  for (const p of parts) {
    if (grouped.has(p)) continue;
    const n = leaf(p);
    const workflow = right.workflows?.find((pin) =>
      p.fields.includes(
        "workflows[" + pin.split("/").slice(0, 2).join("/") + "]",
      ),
    );
    if (workflow) {
      const prior = left.workflows?.find(
        (pin) => pin.split("/")[1] === workflow.split("/")[1],
      );
      n.title = name(workflow);
      n.detail = pair(
        prior && "v" + prior.split("/")[2],
        "v" + workflow.split("/")[2],
      );
      n.performers=[...new Set(steps(workflow).map(step=>step.performer))];
      for (const step of steps(workflow))
        n.facts.push([step.name, component(step.performer)]);
      n.links.push(link("Open workflow", record(workflow)));
    }
    const binding = right.bindings?.find(
      (b) => p.implementations.includes(b.from) && p.implementations.includes(b.to),
    );
    if (
      binding?.input &&
      !binding.representation &&
      p.fields.some((f) => f.startsWith("bindings["))
    ) {
      const a = implementations.get(binding.from)?.subjects?.[0];
      const b = implementations.get(binding.to)?.subjects?.[0];
      if (a && b && a.split("#")[0] !== b.split("#")[0]) {
        n.title = caption(binding.input) + " integration";
        n.detail = p.title;
        for (const [from, to] of [
          [a, b],
          [b, a],
        ]) {
          for (const s of workflowSteps.filter(
            (step) => step.performer === from,
          ))
            for (const object of s.produces || [])
              if (
                workflowSteps.some(
                  (step) =>
                    step.performer === to && step.consumes?.includes(object),
                )
              ){
                (n.exchanges??=[]).push({from,to,name:name(object)});
                n.facts.push([
                  name(object),
                  component(from) + " → " + component(to),
                ]);
              }
        }
      }
    }
    local.push(n);
  }

  function impactNode(hit: Exposure, kind: TreeNode["kind"], prefix: string) {
    const row = rows.find((r) => r.id === hit.id);
    const n = node(prefix + ":" + hit.id, hit.name, "", kind);
    n.exposureId = hit.id;
    if (row) {
      n.implementation = row.after || row.before;
      implementation(n, row.before, row.after);
      n.detail = pair(blueprint(row.before), blueprint(row.after));
      for (const change of changes.filter(
        (c) => c.rowIds.includes(hit.id) && c.category !== "Implementation",
      )) {
        const detail = pair(change.before, change.after);
        n.facts.push([change.category + " · " + change.label, detail]);
        if (
          change.category === "Bindings" &&
          change.rowIds[0] === hit.id &&
          change.before &&
          change.after &&
          change.before.split(" → ")[0] === change.after.split(" → ")[0]
        ) {
          n.detail =
            change.label.split(" → ").at(-1) +
            " · " +
            pair(change.before.split(" → ")[1], change.after.split(" → ")[1]);
        }
      }
    }
    n.detail ||= [...hit.reasons][0] || hit.classification;
    if (kind === "potential") {
      const parents = hits.filter((h) => hit.parents.has(h.id));
      for (const parent of parents) {
        n.facts.push(["Impact path", parent.name + " → " + hit.name]);
        for (const reason of parent.reasons) {
          if (
            reason.startsWith("Bound to ") ||
            reason.startsWith("Connected to ")
          )
            n.facts.push([parent.name, reason]);
        }
      }
      if (catalog.has(hit.id))
        n.links.push(link("Open " + hit.name, record(hit.id)));
    }
    for (const reason of hit.reasons) {
      if (
        reason !== n.detail &&
        !n.facts.some(([label]) => label === reason) &&
        !reason.includes(" → ")
      )
        n.facts.push(["Evidence", reason]);
    }
    for (const tech of hit.technical) n.facts.push(["Interface", tech]);
    n.links.unshift(
      link(
        "Explore impact",
        item.impact + "/Graph/" + encodeURIComponent(hit.id),
      ),
    );
    return n;
  }
  // Use exact Contract state selections for application badges. An unchanged
  // selection can still participate through new platform bindings.
  function selection(state: ArchitecturalState, app: string) {
    return Object.values(spec.selections?.[state.id] || {}).find((pin) => {
      const [key, id] = pin.split("#");
      const contract = catalog.get(key)?.specification as unknown as
        | AgreementSpec
        | undefined;
      return contract?.states
        .find((s) => s.id === id)
        ?.applications?.some((p) => p.split("/")[1] === app);
    });
  }
  const included = item.parts.filter((p) => p.origin === "incorporated");
  const shown = new Set<Constituent>();
  for (const app of item.exposure) {
    const id = app.pin.split("/")[1];
    const before = selection(left, id),
      after = selection(right, id);
    const part = included.find(
      (p) => "Contract/" + p.contract === after?.split("#")[0],
    );
    if (part) shown.add(part);
    const status = pair(before?.split("#")[1], after?.split("#")[1]);
    const children = app.components.filter(
      (h) =>
        h.classification !== "Changed" ||
        changes.some(c=>c.consumerOnly && c.rowIds[0]===h.id) ||
        (part &&
          part.implementations.some((key) => {
            const r = implementations.get(key);
            return (
              (r?.responsibility ||
                r?.subjects?.slice().sort().join(" + ") ||
                key) === h.id
            );
          })),
    );
    if (!children.length && !part) continue;
    const branch = node(
      "app:" + app.pin,
      app.name,
      status || "Affected",
      part
        ? "incorporated"
        : before && before === after
          ? "retained"
          : "direct",
    );
    branch.application = app.pin;
    if (part) branch.parts = [part];
    if (before === after && before)
      branch.facts.push(["Retained selection", before]);
    else {
      if (before) branch.facts.push(["Current selection", before]);
      if (after) branch.facts.push(["Plan selection", after]);
    }
    if (part) {
      branch.facts.push(["Incorporated change", part.title]);
      branch.links.push(
        link("Open defining Contract", impactURL(part)),
        link("Explore impact", partURL(item, part)),
      );
    } else {
      branch.links.push(link("Explore impact", item.impact));
    }
    branch.links.push(link("Open " + app.name, record(app.pin)));
    for (const hit of children) {
      const kind =
        hit.classification === "Changed"
          ? (part?"incorporated":"local")
          : hit.classification === "Potential"
            ? "potential"
            : "direct";
      const child = impactNode(hit, kind, branch.id);
      for (const step of workflowSteps.filter(
        (step) => step.performer === hit.id,
      ))
        child.facts.push(["Performs", step.name]);
      for (const d of direct.filter((d) => d.from === hit.id))
        child.facts.push([caption(d.relationship.toLowerCase()), name(d.to)]);
      branch.children.push(child);
      branch.facts.push([hit.name, child.detail]);
    }
    for (const hit of hits.filter(
      (h) =>
        h.kind === "InformationObject" &&
        h.classification === "Potential" &&
        children.some((parent) => h.parents.has(parent.id)),
    )) {
      branch.children.push(impactNode(hit, "potential", branch.id));
    }
    (part ? incorporated : affected).push(branch);
  }
  for (const p of included.filter((p) => !shown.has(p))) {
    const n = leaf(p);
    n.kind = "incorporated";
    n.detail = pair(p.from, p.to);
    n.links.push(link("Open defining Contract", impactURL(p)));
    incorporated.push(n);
  }
  return { local, incorporated, affected };
}
