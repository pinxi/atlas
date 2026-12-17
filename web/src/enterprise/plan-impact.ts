import type { Entity } from "./Entity";
import { impactContexts, identity, type Context } from "./impact-context";
import type { Production } from "./contract-pair";
import type { ArchitecturalState, Realization } from "./Agreement";
import type { DeltaRow, DeltaChange } from "./contract-delta";

export const classes = [
  "Changed",
  "Direct",
  "Information",
  "Functional",
  "Business",
  "Potential",
  "Supporting",
] as const;
type Classification = (typeof classes)[number];
export type Exposure = {
  id: string;
  name: string;
  kind: string;
  classification: Classification;
  reasons: Set<string>;
  parents: Set<string>;
  changes: Set<DeltaChange>;
  record?: string;
  application?: string;
  technical: Set<string>;
  contexts: Set<Context>;
  supports: Set<string>;
  upstream?: boolean;
};
type Step = {
  name?: string;
  id: string;
  performer: string;
  produces?: string[];
  consumes?: string[];
  requires?: string[];
};
const ref = (e: Entity) => [e.kind, e.id, e.version].join("/");
const unique = (ids: string[]) => [...new Set(ids)];
export function planImpact(
  all: Entity[],
  left: ArchitecturalState,
  right: ArchitecturalState,
  rows: DeltaRow[],
  changes: DeltaChange[],
  entity: Entity,
  production?: Production,
) {
  const catalog = new Map(all.map((e) => [ref(e), e]));
  const hits = new Map<string, Exposure>();
  const states = [left, right];
  const pins = (
    field: "applications" | "workflows" | "platforms" | "externalReferences",
  ) => unique(states.flatMap((s) => s[field] || []));
  const platforms = pins("platforms");
  const apps = unique([
    ...pins("applications"),
    ...platforms.flatMap((p) =>
      (catalog.get(p)?.specification.includes || []).filter(
        (x): x is string =>
          typeof x === "string" && x.startsWith("Application/"),
      ),
    ),
  ]);
  const workflows = pins("workflows");
  const members = new Map<string, Exposure[]>();
  function add(
    id: string,
    classification: Classification,
    reason: string,
    parent?: Exposure,
    evidence: DeltaChange[] = [],
    row?: DeltaRow,
  ) {
    const record = catalog.get(id);
    const hit: Exposure = hits.get(id) || {
      id,
      name: row?.name || record?.name || id,
      kind: row ? "Component" : record?.kind || id.split("/")[0],
      classification,
      reasons: new Set(),
      technical: new Set(),
      contexts: new Set(),
      supports: new Set(),
      parents: new Set(),
      changes: new Set(),
      record: record ? id : undefined,
    };
    hit.reasons.add(reason);
    if (parent && parent !== hit) {
      hit.parents.add(parent.id);
      parent.changes.forEach((c) => hit.changes.add(c));
    }
    evidence.forEach((c) => hit.changes.add(c));
    hits.set(id, hit);
    return hit;
  }
  for (const row of rows) {
    const evidence = changes.filter(
      (c) =>
        c.rowIds.includes(row.id) &&
        (!c.consumerOnly || c.rowIds[0] === row.id),
    );
    if (!evidence.length) continue;
    const direct = row.status === "Affected";
    const c = evidence[0];
    const hit = add(
      row.id,
      direct ? "Direct" : "Changed",
      direct
        ? c.category + " · " + c.label
        : [c.before || "Added", c.after || "Removed"].join(" → "),
      undefined,
      evidence,
      row,
    );
    if ((row.after || row.before)?.externalRef)
      hit.kind = "Shared implementation";
    for (const subject of unique([
      ...(row.before?.subjects || []),
      ...(row.after?.subjects || []),
      row.id,
    ])) {
      members.set(subject, [...(members.get(subject) || []), hit]);
    }
    for (const state of states) {
      const r = state === left ? row.before : row.after;
      if (!r) continue;
      for (const item of state.representations || []) {
        if ((item.implementation || item.realization) !== r.id) continue;
        if (
          (!direct && !evidence.every((c) => c.consumerOnly)) ||
          evidence.some((c) => c.pin === item.object)
        )
          add(item.object, "Information", "Bound to " + row.name, hit);
      }
    }
  }
  // Resolve logical exchanges only for components selected by a contract.
  const contexts = impactContexts(all, entity, left, right, production);
  const owners = new Map<string, string>();
  const instances = new Map<string, Realization>();
  const inputs = new Map<string, Set<string>>();
  const outputs = new Map<string, Set<string>>();
  const origins = new Map<string, Set<Context>>();
  const connect = (
    index: Map<string, Set<string>>,
    from: string,
    to: string,
  ) => {
    if (!index.has(from)) index.set(from, new Set());
    index.get(from)!.add(to);
  };
  const appPins = (s: ArchitecturalState) =>
    unique([
      ...(s.applications || []),
      ...(s.platforms || []).flatMap((p) =>
        (catalog.get(p)?.specification.includes || []).filter(
          (pin): pin is string =>
            typeof pin === "string" && pin.startsWith("Application/"),
        ),
      ),
    ]);
  const ordered = [...contexts].sort(
    (a, b) => Number(a.source === "Baseline") - Number(b.source === "Baseline"),
  );
  for (const ctx of ordered) {
    const s = ctx.state;
    for (const r of s.realizations || []) {
      const id = identity(r);
      if (!origins.has(id)) origins.set(id, new Set());
      origins.get(id)!.add(ctx);
      if (!instances.has(id)) instances.set(id, r);
      for (const subject of r.subjects || []) {
        const [app, part] = subject.split("#");
        const pin = appPins(s).find((p) => p.startsWith(app + "/"));
        if (!pin) continue;
        const component = catalog
          .get(pin)
          ?.specification.components?.find((c) => c.id === part);
        if (!component) continue;
        if (!owners.has(id)) owners.set(id, pin);
        if (owners.get(id) !== pin) continue;
        for (const object of component.consumes || [])
          connect(inputs, object, id);
        for (const object of component.produces || [])
          connect(outputs, id, object);
      }
    }
  }
  function component(
    id: string,
    classification: Classification,
    reason: string,
    parent: Exposure,
  ) {
    const r = instances.get(id);
    if (!r) return;
    const hit = add(id, classification, reason, parent, [], {
      id,
      name: r.name || r.id,
      status: "Affected",
      mappingIds: [],
    });
    for (const subject of r.subjects || []) {
      const existing = members.get(subject) || [];
      if (!existing.includes(hit)) members.set(subject, [...existing, hit]);
    }
    return hit;
  }
  const connections: {
    ctx: Context;
    client: string;
    service: string;
    detail: string;
  }[] = [];
  for (const ctx of ordered) {
    const s = ctx.state;
    const ids = new Map(s.realizations?.map((r) => [r.id, identity(r)]));
    for (const link of [...(s.bindings || []), ...(s.connectivity || [])]) {
      const client = ids.get(link.from) || link.from,
        service = ids.get(link.to) || link.to;
      const endpoint = instances.get(service);
      if (!endpoint?.externalRef) continue;
      const config = endpoint.configuration || {};
      const topic = s.representations?.find(
        (x) => (x.implementation || x.realization) === link.to,
      )?.configuration?.topic;
      const group =
        "properties" in link ? link.properties?.consumerGroup : undefined;
      const protocol = s.connectivity?.find(
        (c) => c.from === link.from && c.to === link.to,
      );
      const detail = [
        endpoint.name,
        topic && "Topic " + topic,
        group && "Consumer group " + group,
        protocol?.protocol?.toUpperCase(),
        protocol?.encryption,
        config.port,
      ]
        .filter(Boolean)
        .join(" · ");
      if (
        !connections.some(
          (x) => x.ctx === ctx && x.client === client && x.service === service,
        )
      )
        connections.push({ ctx, client, service, detail });
      const shared = hits.get(service);
      if (
        shared?.classification === "Changed" &&
        shared.kind === "Shared implementation"
      )
        component(client, "Direct", "Connected to " + shared.name, shared);
    }
  }
  // Only traverse information in its declared producer-to-consumer direction.
  // A stable work queue terminates even when applications exchange replies.
  const queue = [...hits.values()];
  const visited = new Set<string>();
  for (const hit of queue) {
    if (visited.has(hit.id)) continue;
    visited.add(hit.id);
    for (const id of inputs.get(hit.id) || []) {
      if (hits.has(id)) continue;
      const next = component(
        id,
        hit.classification === "Information" ? "Direct" : "Potential",
        "Consumes " + hit.name,
        hit,
      );
      if (next) queue.push(next);
    }
    for (const pin of outputs.get(hit.id) || []) {
      if (hits.has(pin)) continue;
      queue.push(add(pin, "Potential", "Produced by " + hit.name, hit));
    }
  }
  for (const { ctx, client, service, detail } of connections) {
    const consumer = hits.get(client);
    if (!consumer) continue;
    const r = instances.get(service)!;
    let support = hits.get(service);
    if (!support) {
      support = add(
        service,
        "Supporting",
        "Referenced endpoint",
        undefined,
        [],
        {
          id: service,
          name: r.name || r.id,
          status: "Unchanged",
          mappingIds: [],
        },
      );
      support.kind = "Shared implementation";
    }
    if (support.classification === "Supporting") {
      support.supports.add(client);
      consumer.changes.forEach((c) => support!.changes.add(c));
    }
    for (const hit of [consumer, support]) {
      hit.technical.add(detail);
      hit.contexts.add(ctx);
    }
  }
  // Upstream producers provide context only. Never restart propagation from them.
  for (const [id, objects] of outputs) {
    if (hits.has(id)) continue;
    const r = instances.get(id)!;
    for (const pin of objects) {
      const info = hits.get(pin);
      if (!info || info.classification === "Supporting") continue;
      const producer = add(
        id,
        "Supporting",
        "Produces " + info.name,
        undefined,
        [...info.changes],
        { id, name: r.name || r.id, status: "Unchanged", mappingIds: [] },
      );
      producer.upstream = true;
      producer.supports.add(pin);
    }
  }
  for (const [id, hit] of hits) {
    for (const ctx of origins.get(id) || []) hit.contexts.add(ctx);
    const pin = owners.get(id);
    if (!pin) continue;
    hit.application = pin;
    const external = !apps.includes(pin);
    if (external && hit.classification !== "Supporting") {
      const appHit = add(
        pin,
        hit.classification === "Potential" ? "Potential" : "Business",
        "Includes " + hit.name,
        hit,
      );
      appHit.application = pin;
    }
  }
  for (const c of changes)
    if (c.pin && c.category === "Scope")
      add(
        c.pin,
        "Business",
        c.after ? "Added to scope" : "Removed from scope",
        undefined,
        [c],
      );
  for (const id of workflows) {
    const workflow = catalog.get(id);
    if (!workflow) continue;
    const own = changes.filter((c) => c.pin === id);
    if (own.length)
      add(
        id,
        "Functional",
        own[0].after ? "Added to plan" : "Removed from plan",
        undefined,
        own,
      );
    for (const step of (workflow.specification.steps as Step[]) || []) {
      const label = step.name || step.id;
      for (const member of members.get(step.performer) || [])
        add(id, "Functional", member.name + " performs " + label, member);
      for (const field of ["consumes", "produces"] as const)
        for (const pin of step[field] || []) {
          const info = hits.get(pin);
          if (info)
            add(id, "Functional", label + " " + field + " " + info.name, info);
        }
    }
    const hit = hits.get(id);
    if (hit)
      for (const cap of workflow.specification.implements || [])
        add(
          cap,
          "Business",
          workflow.name + " implements this capability",
          hit,
        );
  }
  for (const pin of apps) {
    const app = catalog.get(pin);
    if (!app) continue;
    const prefix = "Application/" + app.id + "#";
    for (const component of app.specification.components || [])
      for (const hit of members.get(prefix + component.id) || [])
        add(pin, "Business", "Includes " + hit.name, hit);
    for (const w of workflows) {
      const hit = hits.get(w);
      if (
        hit &&
        catalog
          .get(w)
          ?.specification.steps?.some((s) => s.performer.startsWith(prefix))
      )
        add(pin, "Business", "Participates in " + hit.name, hit);
    }
    const appHit = hits.get(pin);
    if (appHit) appHit.application = pin;
    if (!appHit) continue;
    for (const platform of all.filter(
      (e) =>
        e.kind === "Platform" &&
        e.specification.includes?.includes(pin) &&
        (!platforms.length || platforms.includes(ref(e))),
    ))
      add(
        ref(platform),
        "Business",
        "Includes " + app.name + " v" + app.version,
        appHit,
      );
  }
  // Workflow consumers must be pinned by the comparison or a selected external state.
  for (const ctx of ordered)
    for (const w of ctx.state.workflows || []) {
      const workflow = catalog.get(w);
      if (!workflow) continue;
      for (const step of (workflow.specification.steps as Step[]) || []) {
        const pin = appPins(ctx.state).find((a) =>
          a.startsWith(step.performer.split("#")[0] + "/"),
        );
        if (!pin || apps.includes(pin)) continue;
        for (const input of step.consumes || []) {
          const info = hits.get(input);
          if (!info) continue;
          const appHit = add(
            pin,
            "Potential",
            workflow.name +
              " · " +
              (step.name || step.id) +
              " consumes " +
              info.name,
            info,
          );
          appHit.application = pin;
          appHit.contexts.add(ctx);
        }
      }
    }
  for (const hit of hits.values()) {
    const seen = new Set<string>();
    const inherit = (item: Exposure) => {
      if (seen.has(item.id)) return;
      seen.add(item.id);
      item.contexts.forEach((c) => hit.contexts.add(c));
      for (const parent of item.parents) inherit(hits.get(parent)!);
    };
    inherit(hit);
    if (!hit.application && hit.kind === "InformationObject") {
      const owner = [...hit.parents]
        .map((p) => hits.get(p)?.application)
        .find(Boolean);
      hit.application = owner;
    }
  }
  return [...hits.values()].sort(
    (a, b) =>
      classes.indexOf(a.classification) - classes.indexOf(b.classification),
  );
}
