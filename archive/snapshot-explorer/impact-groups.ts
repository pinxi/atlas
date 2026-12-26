import {
  applicationExposure,
  constituentChanges,
  impactURL,
  partKey,
  type Scenario,
} from "./banking-scenarios";
import { buildTree } from "./roadmap-tree";
import { changeText, roles } from "./ImpactMap";
import type { Entity } from "./Entity";
import type { AgreementSpec } from "./Agreement";
import type { DeltaRow, DeltaChange } from "./contract-delta";
import type { Exposure } from "./plan-impact";

export function impactGroups(
  s: Scenario,
  e: Entity,
  all: Entity[],
  rows: DeltaRow[],
  changes: DeltaChange[],
  impactHits: Exposure[],
) {
  const catalog = new Map(
    all.map((r) => [[r.kind, r.id, r.version].join("/"), r]),
  );
  const tree = buildTree(
    {
      ...s,
      e,
      rows,
      changes,
      impactHits,
      parts: s.changes,
      exposure: applicationExposure(impactHits, catalog),
      impact: impactURL(s),
    },
    all,
  );
  const groups = [...tree.local, ...tree.incorporated].flatMap((node) => {
    const parts = node.parts;
    if (!parts?.length) return [];
    const fields = new Set(
      parts.flatMap((p) => constituentChanges(p, changes, rows)),
    );
    return [
      {
        node,
        parts,
        fields,
        key:
          parts.length === 1
            ? partKey(parts[0])
            : "group:" + encodeURIComponent(node.id),
        title:
          node.title +
          (node.kind === "incorporated" ? " · " + node.detail : ""),
      },
    ];
  });
  const sources = (h: Exposure) =>
    groups.filter((g) => [...h.changes].some((c) => g.fields.has(c)));
  // A changed relationship has no entity of its own. Give it a selectable
  // source on the map and keep its exact field changes for review.
  function project(hits: Exposure[]) {
    const active = new Set(hits.flatMap((h) => [...h.changes]));
    const result = hits.map((h) => ({ ...h, parents: new Set(h.parents) }));
    for (const g of groups) {
      const fields = [...g.fields].filter((c) => active.has(c));
      if (!fields.length || g.node.kind !== "local") continue;
      const workflow = fields.filter((c) => c.pin?.startsWith("Workflow/"));
      const integration = fields.some(
        (c) =>
          c.category === "Bindings" &&
          c.rowIds.every((id) => id.startsWith("Application/")) &&
          new Set(c.rowIds.map((i) => i.split("#")[0])).size > 1,
      );
      if (!integration && workflow.length < 2 && !workflow.some(c=>c.priorPin && c.after)) continue;
      const root: Exposure = {
        id: g.node.id,
        name: g.title,
        kind: integration ? "Integration" : "Workflow",
        classification: "Changed",
        reasons: new Set([g.node.detail]),
        parents: new Set(),
        changes: new Set(fields),
        sourceIds: new Set(),
        technical: new Set(),
        contexts: new Set(),
        supports: new Set(),
      };
      const participants = new Set(fields.flatMap((c) => c.rowIds));
      for (const c of workflow) {
        const i = result.findIndex((h) => h.id === c.pin);
        if (i >= 0) result.splice(i, 1);
        for (const h of result)
          if (h.parents.has(c.pin!)) participants.add(h.id);
      }
      for (const h of result) {
        if (h.classification === "Supporting") continue;
        for (const c of workflow) h.parents.delete(c.pin!);
        if (participants.has(h.id)) {
          h.parents.add(root.id);
        }
      }
      result.unshift(root);
    }
    return result;
  }
  const origins = (e.specification as unknown as AgreementSpec).origins;
  function presentation(h: Exposure) {
    const app = [...tree.incorporated, ...tree.affected].find(
      (n) =>
        (n.application && n.application === h.application) ||
        n.children.some((c) => c.exposureId === h.id),
    );
    const root = groups.find((g) => g.node.id === h.id);
    const child =
      root?.node ?? app?.children.find((c) => c.exposureId === h.id);
    const changed = h.classification === "Changed";
    const causes = sources(h);
    // Membership locates the component. Its own change determines authorship.
    const own = [...h.changes].filter(
      (c) => c.rowIds[0] === h.id || (!!c.pin && c.pin === h.id),
    );
    const primary = own.find((c) => c.category === "Implementation") ?? own[0];
    const row = rows.find((r) => r.id === h.id);
    const implementation = row?.after || row?.before;
    const pin =
      implementation && ["Implementation", "Configuration"].includes(primary?.category)
        ? origins?.[row?.after ? s.to : s.from]?.implementations?.[implementation.id]
        : undefined;
    const inherited = causes.find(
      (g) =>
        g.node.kind === "incorporated" &&
        (pin
          ? g.parts.some((p) => "Contract/" + p.contract === pin.split("#")[0])
          : g.fields.has(primary)),
    );
    const origin =
      h.classification === "Supporting"
        ? ("supporting" as const)
        : !changed
          ? ("downstream" as const)
          : inherited
            ? ("incorporated" as const)
            : ("local" as const);
    const boundary =
      origin === "supporting"
        ? "Supporting dependencies"
        : origin === "local"
          ? "Platform changes"
          : app
            ? app.title + " · " + app.detail
            : origin === "incorporated"
              ? inherited!.title
              : catalog.get(h.application || "")?.name || "Downstream impact";
    const exchange = causes.find((g) => g.node.id.startsWith("exchange:"));
    const role = exchange?.node.facts.find(
      ([k, v]) => ["Producer", "Consumer"].includes(k) && v === h.name,
    )?.[0];
    const exchangeDetail = role
      ? (role === "Producer" ? "Produces " : "Consumes ") +
        exchange?.node.facts[0][1]
      : h.kind === "InformationObject" && changed && h.changes.size > 1
        ? exchange?.node.detail
        : undefined;
    const detail =
      root?.node.detail ||
      exchangeDetail ||
      (changed
        ? child?.detail && h.changes.size > 1
          ? child.detail
          : primary
            ? changeText(primary)
            : causes[0]?.node.detail
        : [...h.reasons][0]);
    return {
      origin,
      boundary,
      child,
      detail: detail || "",
      label: changed
        ? origin === "incorporated"
          ? "Incorporated"
          : "Platform change"
        : roles[h.classification],
    };
  }
  return {
    groups,
    sources,
    presentation,
    project,
    impactHits,
    branches: [...tree.incorporated, ...tree.affected],
  };
}
