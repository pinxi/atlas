import { decisionData, items } from "./start";
import { classifications } from "./entity-path";
import type { Result, Query, Step, DNode } from "./data-model";
import { scopeOf } from "./architecture";

const records = decisionData.records.map(
  (r) =>
    ({
      key: r.key,
      name: r.name,
      kind: r.kind,
      version: r.version || "",
      icon: r.metadata?.icon,
      owner: r.metadata?.owner,
      status: r.lifecycle?.status || (r.version ? "" : "Current"),
      current: r.lifecycle?.current ?? !r.version,
      classifications: classifications(r).map((c) => ({
        ...c,
        capability: c.bucket,
      })),
    }) as DNode,
);
const allEdges = decisionData.edges.map((e) => ({
  from: e.from,
  to: e.to,
  relationship: e.type,
  properties: e.properties || {},
}));
function boundary(query: Query) {
  const scope = query.scope;
  if (scope.type === "catalog") return;
  const visible = new Set<string>();
  if (scope.type === "platform") {
    for (const id of Object.keys(scope.pins || {})) {
      const key = "Platform/" + id;
      if (!items[key]) continue;
      const { parts, apps, active, technical } = scopeOf(key);
      [
        key,
        ...parts,
        ...apps,
        ...active,
        ...technical.flatMap((e) => [e.from, e.to]),
      ].forEach((k) => visible.add(k));
    }
  } else if (scope.contract) {
    visible.add(scope.contract);
    for (const e of allEdges) if (e.from === scope.contract) visible.add(e.to);
    for (const subject of items[scope.contract]?.specification.scopes || [])
      visible.add(subject);
  }
  // Expand only outgoing paths inside the selected scope. The result cannot
  // depend on edge ordering or include consumers of an adjacent provider.
  for (const from of visible) {
    for (const e of allEdges) if (from === e.from) visible.add(e.to);
  }
  return visible;
}
export function searchCatalog(query: Query): Result {
  const scope = boundary(query);
  const nodes = Object.fromEntries(
    records.filter((n) => !scope || scope.has(n.key)).map((n) => [n.key, n]),
  );
  const edges = allEdges.filter((e) => nodes[e.from] && nodes[e.to]);
  const f = query.entities;
  const text = query.text.toLowerCase().trim();
  const latest = new Map<string, string>();
  for (const n of Object.values(nodes)) {
    const key = n.key.split("/").slice(0, 2).join("/");
    if (
      n.version.localeCompare(latest.get(key) || "", undefined, {
        numeric: true,
      }) > 0
    )
      latest.set(key, n.version);
  }
  function targets(id: string, step: Step) {
    const out = step.direction === "out";
    return edges.flatMap((e, i) => {
      if ((out ? e.from : e.to) !== id || e.relationship !== step.relationship)
        return [];
      const key = out ? e.to : e.from,
        n = nodes[key];
      if (
        (step.kind && n.kind !== step.kind) ||
        (step.key && step.key !== key) ||
        (step.name && n.name !== step.name)
      )
        return [];
      if (
        Object.entries(step.properties || {}).some(
          ([k, v]) => v && String(e.properties[k]) !== v,
        )
      )
        return [];
      return [{ key, i }];
    });
  }
  const matches = Object.values(nodes)
    .filter((n) => {
      if (
        (f.key && n.key !== f.key) ||
        (f.kinds?.length && !f.kinds.includes(n.kind)) ||
        (f.owner && n.owner !== f.owner) ||
        (f.status && n.status !== f.status)
      )
        return false;
      if (
        (f.stream || f.capability) &&
        !n.classifications?.some(
          (c) =>
            (!f.stream || c.stream === f.stream) &&
            (!f.capability ||
              f.capability === c.bucket ||
              f.capability === c.name),
        )
      )
        return false;
      if (
        (f.versions === "published" &&
          n.version &&
          !["Published", "Released"].includes(n.status || "")) ||
        (f.versions === "active" &&
          n.version &&
          !n.current &&
          n.status !== "Released")
      )
        return false;
      if (
        f.versions === "latest" &&
        n.version &&
        n.version !== latest.get(n.key.split("/").slice(0, 2).join("/"))
      )
        return false;
      if (
        text &&
        ![
          n.key,
          n.name,
          n.owner,
          items[n.key].metadata?.description,
          ...(n.classifications || []).flatMap((c) => [
            c.name,
            c.stream,
            c.bucket,
          ]),
        ]
          .join(" ")
          .toLowerCase()
          .includes(text)
      )
        return false;
      return query.hasRelationship.every((step) => targets(n.key, step).length);
    })
    .map((n) => n.key);
  const paths: number[][] = [];
  const trace = query.trace;
  let truncated = false;
  if (trace?.steps.length) {
    function walk(key: string, path: number[]) {
      if (!trace) return;
      if (paths.length >= 1000) {
        truncated = true;
        return;
      }
      if (path.length === trace.steps.length) {
        paths.push(path);
        return;
      }
      for (const next of targets(key, trace.steps[path.length])) {
        if (path.includes(next.i)) continue;
        if (
          !trace.allowNonMatchingIntermediates &&
          path.length + 1 < trace.steps.length &&
          !matches.includes(next.key)
        )
          continue;
        walk(next.key, [...path, next.i]);
      }
    }
    const reached = matches.filter((key) => {
      const n = paths.length;
      walk(key, []);
      return paths.length > n;
    });
    if (trace.requirePath)
      return { matches: reached, nodes, edges, paths, truncated };
  }
  return { matches, nodes, edges, paths, truncated };
}
