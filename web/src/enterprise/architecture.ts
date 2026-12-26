import { decisionData, items, type Link } from "./start";
import { children } from "./entity-path";
export const links = decisionData.edges;
export const edgeKey = (e: Link) =>
  "edge:" +
  [
    e.from,
    e.type,
    e.to,
    e.properties?.field,
    e.properties?.requirement,
    e.properties?.access,
    e.properties?.via,
    e.properties?.role,
    e.properties?.target,
  ].join("|");
export const edgeByKey = (key: string) =>
  key.startsWith("edge:") ? links.find((e) => edgeKey(e) === key) : undefined;
export function related(key: string) {
  return links.filter((e) => e.from === key || e.to === key);
}
export const isInformation = (e: Link) =>
  e.to.startsWith("Information/") && ["PROVIDES", "REQUIRES"].includes(e.type);
export const isReceived = (e: Link) =>
  isInformation(e) && e.type === "REQUIRES";
export const isAccess = (e: Link) =>
  e.type === "BINDS_TO" && !!e.properties?.access;
export const selectionOf = (id: string) =>
  decisionData.current.implementations[id];

// Stable catalog entries may be defined entirely by their identity and metadata.
export function definitionOf(item: Record<string, any>) {
  if (Object.keys(item.specification || {}).length) return item.specification;
  const { kind, id, name, metadata } = item;
  return { kind, id, name, metadata };
}
function members(key: string) {
  const platform = items[key].kind === "Platform";
  const apps: string[] = platform
    ? items[key].specification.includes || []
    : [key];
  const owners = new Set([key, ...apps]);
  const parts = [...owners].flatMap(children);
  const active = new Set([
    ...parts,
    ...links
      .filter(
        (e) =>
          e.type === "DEFINES" &&
          owners.has(e.from) &&
          items[e.to]?.kind === "Binding",
      )
      .map((e) => e.to),
  ]);
  return { platform, apps, parts, active };
}
export function effective(key: string) {
  const item = items[key];
  if (item.effective) return item.effective;
  const { active } = members(key);
  active.add(key);
  const conditions = decisionData.conditions.filter(
    (row) =>
      active.has(row.subject) || row.policy === key || row.path.includes(key),
  );
  const coverage = decisionData.coverage.filter(
    (row) => active.has(row.subject) || row.capability === key,
  );
  const bindings = links.filter((e) => e.type === "BINDS_TO");
  for (const id of active) {
    for (const e of bindings)
      if (e.from === id && !e.to.startsWith("Blueprint/")) active.add(e.to);
  }
  const resolved = bindings.filter((e) => active.has(e.from));
  return resolved.length || conditions.length || coverage.length
    ? {
        ...definitionOf(item),
        ...(conditions.length ? { conditions } : {}),
        ...(coverage.length ? { coverage } : {}),
        bindings: resolved.map((e) => ({
          from: e.from,
          to: e.to,
          ...e.properties,
        })),
      }
    : definitionOf(item);
}
export function scopeOf(subject: string) {
  const { platform, apps, parts, active } = members(subject);
  // Show incoming consumers through each named selection without following
  // shared providers into their other customers' selections.
  const bindings = links.filter((e) => e.type === "BINDS_TO");
  const incoming = new Set(
    bindings
      .filter((e) => active.has(e.to) && items[e.from]?.kind === "Binding")
      .map((e) => e.from),
  );
  const technical = bindings.filter(
    (e) => active.has(e.from) || active.has(e.to) || incoming.has(e.to),
  );
  const endpoints = platform && apps.length ? apps : parts;
  const exchanges = links.filter(
    (e) => isInformation(e) && endpoints.includes(e.from),
  );
  // Follow only the information touched here. Include external participants,
  // but never expand their unrelated exchanges or repeat aggregate evidence.
  const direct = links.filter(
    (e) => isInformation(e) && items[e.from]?.kind === "Component",
  );
  const information = new Set(
    direct
      .filter(
        (e) =>
          parts.includes(e.from) ||
          parts.includes(e.properties?.via) ||
          e.to === subject,
      )
      .map((e) => e.to),
  );
  const participants = direct.filter((e) => information.has(e.to));
  const flows = exchanges.filter(
    (e) =>
      !platform ||
      exchanges.some(
        (f) => e.to === f.to && e.from !== f.from && e.type !== f.type,
      ),
  );
  return {
    apps,
    parts,
    active,
    technical,
    exchanges,
    participants,
    flows,
    platform,
    endpoints,
  };
}
