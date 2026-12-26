import type { Entity } from "./Entity";
import { impactContexts, identity, type Context } from "./impact-context";
import type { Production } from "./contract-pair";
import type { ArchitecturalState, Implementation } from "./Agreement";
import type { DeltaRow, DeltaChange } from "./contract-delta";

export const classes = [
  "Changed",
  "Direct",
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
  sourceIds: Set<number>;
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
  sourceIndex?: number,
) {
  // Resolve each change independently. A binding and a host replacement on the
  // same component can have different downstream consumers and classifications.
  const combined = new Map<string, Exposure>();
  const contexts = impactContexts(all, entity, left, right, production);
  for (const [index, change] of changes.entries()) {
    if (sourceIndex !== undefined && index !== sourceIndex) continue;
    for (const hit of traceChange(
      all,
      left,
      right,
      rows,
      change,
      index,
      contexts,
    )) {
      const existing = combined.get(hit.id);
      if (!existing) {
        combined.set(hit.id, hit);
        continue;
      }
      const [main, other] =
        classes.indexOf(hit.classification) <
        classes.indexOf(existing.classification)
          ? [hit, existing]
          : [existing, hit];
      combined.set(hit.id, main);
      other.changes.forEach((c) => main.changes.add(c));
      other.sourceIds.forEach((i) => main.sourceIds.add(i));
      other.contexts.forEach((c) => main.contexts.add(c));
      other.technical.forEach((t) => main.technical.add(t));
      if (
        other.classification === "Supporting" &&
        main.classification !== "Supporting"
      )
        continue;
      other.reasons.forEach((r) => main.reasons.add(r));
      other.parents.forEach((id) => main.parents.add(id));
      other.supports.forEach((id) => main.supports.add(id));
    }
  }
  return [...combined.values()].sort(
    (a, b) =>
      classes.indexOf(a.classification) - classes.indexOf(b.classification),
  );
}

function traceChange(
  all: Entity[],
  left: ArchitecturalState,
  right: ArchitecturalState,
  rows: DeltaRow[],
  change: DeltaChange,
  index: number,
  contexts: Context[],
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
  const rollup = (hit: Exposure) =>
    hit.classification === "Potential" ? "Potential" : "Direct";
  const members = new Map<string, Exposure[]>();
  function add(
    id: string,
    classification: Classification,
    reason: string,
    parent?: Exposure,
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
      changes: new Set([change]),
      sourceIds: new Set([index]),
      record: record ? id : undefined,
    };
    if (classes.indexOf(classification) < classes.indexOf(hit.classification))
      hit.classification = classification;
    hit.reasons.add(reason);
    if (parent && parent !== hit) {
      hit.parents.add(parent.id);
    }
    hits.set(id, hit);
    return hit;
  }
  // A topic setting is scoped to a representation. The cluster supports this
  // exchange, but its other topics and clients are outside the change.
  const topicEvents = new Set<string>();
  let transport: Exposure | undefined;
  if (change.representation && change.pin) {
    topicEvents.add(change.pin);
    transport = add("Topic/" + change.rowIds[0] + "/" + change.representation,
      "Changed", change.label);
    transport.name = change.label.split(" · ")[1] || change.representation;
    transport.technical.add("Carries " + (catalog.get(change.pin)?.name || change.pin));
  }
  // Reading the primary does not imply a path to a recovery copy.
  const recoveryClients = new Map<string, Set<string>>();
  for (const row of rows) {
    if (transport) continue;
    const c = change;
    if (
      !(c.rowIds.includes(row.id) || (c.category === "Exchanges" &&
        (row.after || row.before)?.subjects?.includes(c.rowIds[0]))) ||
      (c.consumerOnly && c.rowIds[0] !== row.id)
    )
      continue;
    const direct =
      !c.consumerOnly &&
      c.category !== "Implementation" &&
      c.category !== "Configuration";
    const hit = add(
      row.id,
      direct ? "Direct" : "Changed",
      direct
        ? c.category + " · " + c.label
        : [c.before || "Added", c.after || "Removed"].join(" → "),
      undefined,
      row,
    );
    if ((row.after || row.before)?.externalRef)
      hit.kind = "Shared implementation";
    if (c.category === "Exchanges" && c.pin)
      add(c.pin, "Direct", c.label, hit);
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
        if ((item.implementation) !== r.id) continue;
        if (item.role === "transport" && !direct && !c.consumerOnly) {
          topicEvents.add(item.object);
          hit.technical.add("Carries " + (catalog.get(item.object)?.name || item.object));
          continue;
        }
        if ((direct || c.consumerOnly) && c.pin !== item.object) continue;
        add(item.object, "Direct", "Bound to " + row.name, hit);
        if (item.role === "recovery") {
          const clients = recoveryClients.get(item.object) ?? new Set<string>();
          for (const binding of state.bindings || []) {
            if (binding.to !== r.id) continue;
            const client = state.implementations?.find((x) => x.id === binding.from);
            clients.add(client ? identity(client) : binding.from);
          }
          recoveryClients.set(item.object, clients);
        }
      }
    }
  }
  // Resolve logical exchanges only for components selected by a contract.
  const owners = new Map<string, string>();
  const instances = new Map<string, Implementation>();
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
    for (const r of s.implementations || []) {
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
        for (const exchange of s.direct || []) {
          if (exchange.from !== subject) continue;
          if (exchange.relationship === "CONSUMES") connect(inputs, exchange.to, id);
          else connect(outputs, id, exchange.to);
        }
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
    const hit = add(id, classification, reason, parent, {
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
    const ids = new Map(s.implementations?.map((r) => [r.id, identity(r)]));
    // Reverse only the selected designs' bindings. Technical exposure can
    // exist independently of the logical flow and survive a removed link.
    if (states.includes(s) && !transport && !change.consumerOnly) {
      for (const b of s.bindings || []) {
        // Replication is a separate managed path, not an application client.
        if (b.management === "product" || b.properties?.mode) continue;
        const target = hits.get(ids.get(b.to) || b.to);
        if (target?.classification !== "Changed") continue;
        const client = component(ids.get(b.from) || b.from, "Direct",
          [b.input || b.properties?.input, target.name, b.output || b.properties?.output]
            .filter(Boolean).join(" → "), target);
        client?.contexts.add(ctx);
      }
    }
    for (const link of [...(s.bindings || []), ...(s.connectivity || [])]) {
      const client = ids.get(link.from) || link.from,
        service = ids.get(link.to) || link.to;
      const endpoint = instances.get(service);
      if (!endpoint || (!endpoint.externalRef && !endpoint.subjects?.some(x => x.startsWith("Platform/")) && !s.representations?.some(r=>r.role==="transport" && r.implementation===endpoint.id))) continue;
      const config = endpoint.configuration || {};
      const localId =
        "representation" in link ? link.representation : undefined;
      const representations =
        s.representations?.filter(
          (x) => (x.implementation) === link.to,
        ) || [];
      const rep = localId
        ? representations.find((x) => x.id === localId)
        : representations.length === 1
          ? representations[0]
          : undefined;
      const topic = rep?.configuration?.topic;
      if (transport) {
        if (
          !states.includes(s) ||
          localId !== change.representation ||
          service !== change.rowIds[0] ||
          rep?.object !== change.pin
        )
          continue;
        component(client, "Direct", "Bound to " + topic, transport);
        transport.contexts.add(ctx);
        transport.technical.add(endpoint.name + " · Topic " + topic);
      }
      const group =
        "properties" in link ? link.properties?.consumerGroup : undefined;
      const protocol = s.connectivity?.find(
        (c) => c.from === link.from && (c.to === link.to || c.evidence?.via === link.to),
      );
      const detail = [
        endpoint.name,
        topic && "Topic " + topic,
        group && "Consumer group " + group,
        protocol?.protocol?.toUpperCase(),
        protocol?.encryption,
        protocol?.port ?? config.port,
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
  // A platform workflow revision exposes performers of changed steps.
  // Compare both pins so removed responsibilities are covered too.
  if (platforms.length && change.pin && workflows.includes(change.pin)) {
    const pin = change.pin;
    const other = workflows.find(w=>w!==pin && w.split("/")[1]===pin.split("/")[1]);
    if(other){
      const steps = (w:string)=>(catalog.get(w)?.specification.steps as Step[])||[];
      const source=add(pin,"Changed",change.priorPin && change.after ? change.before+" → "+change.after : change.after?"Added to plan":"Removed from plan");
      const endpoints = change.priorPin && change.after ? [pin,other] : [pin];
      for(const revision of endpoints) for(const step of steps(revision)){
        if(steps(revision===pin ? other : pin).some(s=>s.id===step.id && JSON.stringify(s)===JSON.stringify(step)))continue;
        for(const [id,r] of instances)
          if(r.subjects?.includes(step.performer))
            component(id,"Direct","Performs "+(step.name||step.id),source);
      }
    }
  }
  // Only traverse information in its declared producer-to-consumer direction.
  // A stable work queue terminates even when applications exchange replies.
  const queue = [...hits.values()];
  const visited = new Set<string>();
  for (const hit of queue) {
    if (visited.has(hit.id)) continue;
    visited.add(hit.id);
    if (hit === transport) continue;
    for (const id of inputs.get(hit.id) || []) {
      // Keep independent information evidence for a bound client without
      // reviving cycles from potential downstream exchanges.
      const existing = hits.get(id);
      if (existing && !(hit.classification === "Direct" && existing.classification === "Direct")) continue;
      const unboundRecovery = recoveryClients.get(hit.id)?.has(id) === false;
      const next = component(
        id,
        hit.classification === "Direct" && !unboundRecovery ? "Direct" : "Potential",
        "Consumes " + hit.name + (unboundRecovery ? " · No recovery binding declared" : ""),
        hit,
      );
      if (next) queue.push(next);
    }
    for (const pin of outputs.get(hit.id) || []) {
      if (hits.has(pin) || topicEvents.has(pin)) continue;
      queue.push(add(pin, "Potential", "Produced by " + hit.name, hit));
    }
  }
  for (const { ctx, client, service, detail } of connections) {
    const consumer = hits.get(client);
    if (!consumer) continue;
    const r = instances.get(service)!;
    let support = hits.get(service);
    if (!support) {
      support = add(service, "Supporting", "Referenced endpoint", undefined, {
        id: service,
        name: r.name || r.id,
        status: "Unchanged",
        mappingIds: [],
      });
      support.kind = "Shared implementation";
    }
    if (support.classification === "Supporting") {
      support.supports.add(client);
    }
    for (const hit of [consumer, support]) {
      hit.technical.add(detail);
      hit.contexts.add(ctx);
    }
  }
  // Provider outputs have no local implementation in the consuming Contract.
  // Link the exact exported endpoint without pulling other subscribers in.
  for (const ctx of ordered) {
    const s = ctx.state;
    const ids = new Map(s.implementations?.map(r => [r.id, identity(r)]));
    for (const b of s.bindings || []) {
      const provider = s.providers?.[b.to]?.exports[b.output || ""];
      const client = hits.get(ids.get(b.from) || b.from);
      if (!provider || !client || client.classification === "Supporting") continue;
      const id = provider.state + "/" + provider.implementation;
      const support = add(id, "Supporting", provider.state, undefined, {
        id, name: catalog.get(provider.blueprint)?.name || b.to,
        status: "Unchanged", mappingIds: [],
      });
      support.kind = "Shared implementation";
      support.supports.add(client.id);
      support.contexts.add(ctx);
      client.technical.add(provider.state + " · " + provider.output);
    }
  }
  // Upstream producers provide context only. Never restart propagation from them.
  for (const [id, objects] of outputs) {
    if (hits.has(id)) continue;
    const r = instances.get(id)!;
    for (const pin of objects) {
      const info = hits.get(pin);
      if (!info || info === transport || info.classification === "Supporting")
        continue;
      const producer = add(
        id,
        "Supporting",
        "Produces " + info.name,
        undefined,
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
      const appHit = add(pin, rollup(hit), "Includes " + hit.name, hit);
      appHit.application = pin;
    }
  }
  if (change.pin && change.category === "Scope")
    add(
      change.pin,
      "Changed",
      change.after ? "Added to scope" : "Removed from scope",
    );
  for (const id of workflows) {
    const workflow = catalog.get(id);
    if (!workflow) continue;
    if (change.pin === id)
      add(id, "Changed", change.after ? "Added to plan" : "Removed from plan");
    for (const step of (workflow.specification.steps as Step[]) || []) {
      const label = step.name || step.id;
      for (const member of members.get(step.performer) || [])
        if (!member.parents.has(id))
          add(id, rollup(member), member.name + " performs " + label, member);
      for (const field of ["consumes", "produces"] as const)
        for (const pin of step[field] || []) {
          const info = hits.get(pin);
          if (info)
            add(id, rollup(info), label + " " + field + " " + info.name, info);
        }
    }
    const hit = hits.get(id);
    if (hit && [...workflows].some((other) =>
      other !== id && catalog.get(other)?.id === workflow.id
    )) hit.name = workflow.name + " v" + workflow.version;
    if (hit)
      for (const cap of workflow.specification.implements || [])
        add(
          cap,
          rollup(hit),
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
        add(pin, rollup(hit), "Includes " + hit.name, hit);
    for (const w of workflows) {
      const hit = hits.get(w);
      if (
        hit &&
        catalog
          .get(w)
          ?.specification.steps?.some((s) => s.performer.startsWith(prefix))
      )
        add(pin, rollup(hit), "Participates in " + hit.name, hit);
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
        rollup(appHit),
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
  return hits.values();
}
