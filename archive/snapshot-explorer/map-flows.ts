import type { ArchitecturalState } from "./Agreement";
import type { DeltaRow } from "./contract-delta";
import type { Entity } from "./Entity";
import { identity } from "./impact-context";

export type Flow = {
  object: string;
  name: string;
  from: string;
  to: string;
  steps: string[];
};

type Participation = {
  produces?: string[];
  consumes?: string[];
};

export function mapFlows(
  state: ArchitecturalState,
  rows: Pick<DeltaRow,"id">[],
  all: Entity[],
): Flow[] {
  const catalog = new Map(
    all.map((e) => [[e.kind, e.id, e.version].join("/"), e]),
  );
  const visible = new Set(rows.map((r) => r.id));
  const endpoints = new Map<string, Set<string>>();
  for (const r of state.implementations || []) {
    // Recovery replicas do not author a second logical exchange.
    if (!r.specifies && r.role === "recovery") continue;
    const id = identity(r);
    if (!visible.has(id)) continue;
    for (const subject of r.subjects || []) {
      if (r.specifies?.some(s => s.target === subject && s.role === "recovery")) continue;
      if (!endpoints.has(subject)) endpoints.set(subject, new Set());
      endpoints.get(subject)!.add(id);
    }
  }

  // Join only exact Information Object revisions within this state.
  type Evidence = Map<string, Map<string, Set<string>>>;
  const producers: Evidence = new Map(),
    consumers: Evidence = new Map();
  function add(
    index: Evidence,
    object: string,
    subject: string,
    step?: string,
  ) {
    for (const id of endpoints.get(subject) || []) {
      if (!index.has(object)) index.set(object, new Map());
      const members = index.get(object)!;
      if (!members.has(id)) members.set(id, new Set());
      if (step) members.get(id)!.add(step);
    }
  }
  function include(subject: string, item: Participation, step?: string) {
    for (const pin of item.produces || []) add(producers, pin, subject, step);
    for (const pin of item.consumes || []) add(consumers, pin, subject, step);
  }
  for (const pin of state.workflows || []) {
    for (const step of catalog.get(pin)?.specification.steps || []) {
      const item = step as typeof step & Participation & { name?: string };
      include(step.performer, item, item.name || item.id);
    }
  }
  for (const d of state.direct || [])
    add(d.relationship === "PRODUCES" ? producers : consumers, d.to, d.from);
  const applications = new Set(state.applications);
  for (const pin of state.platforms || [])
    for (const a of catalog.get(pin)?.specification.includes || [])
      if (typeof a === "string" && a.startsWith("Application/"))
        applications.add(a);
  for (const pin of applications) {
    const app = catalog.get(pin);
    for (const c of app?.specification.components || [])
      include("Application/" + app!.id + "#" + c.id, c);
  }

  const flows: Flow[] = [];
  for (const [object, sources] of producers) {
    const name = catalog.get(object)?.name || object;
    for (const [from, production] of sources)
      for (const [to, consumption] of consumers.get(object) || [])
        if (from !== to)
          flows.push({
            object,
            name,
            from,
            to,
            steps: [...new Set([...production, ...consumption])],
          });
  }
  return flows;
}
