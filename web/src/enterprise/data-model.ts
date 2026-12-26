export type DNode = {
  key: string;
  name: string;
  kind: string;
  version: string;
  icon?: string;
  status?: string;
  current?: boolean;
  supersededBy?: string;
  owner?: string;
  classifications?: {
    stream: string;
    capability: string;
    ref: string;
    name: string;
    bucket: string;
  }[];
};
export type DEdge = {
  from: string;
  to: string;
  relationship: string;
  properties: Record<string, unknown>;
};
export type Step = {
  direction: "in" | "out";
  relationship: string;
  kind?: string;
  name?: string;
  key?: string;
  properties?: Record<string, string>;
};
export type Scope = {
  type: "catalog" | "platform" | "contract";
  pins?: Record<string, string>;
  contract?: string;
  states?: string[];
};
export type Entities = {
  kinds?: string[];
  key?: string;
  owner?: string;
  stream?: string;
  capability?: string;
  status?: string;
  eligibility?: string;
  versions?: string;
};
export type Query = {
  text: string;
  scope: Scope;
  entities: Entities;
  hasRelationship: Step[];
  trace?: {
    steps: Step[];
    allowNonMatchingIntermediates: boolean;
    requirePath: boolean;
  };
};
export type Result = {
  matches: string[];
  nodes: Record<string, DNode>;
  edges: DEdge[];
  paths: number[][];
  truncated?: boolean;
  edgeScopes?: string[][];
  pathScopes?: string[][];
};
export const views = ["Records", "Graph", "Schema"];
export const defaults: Query = {
  text: "",
  scope: { type: "catalog" },
  entities: {},
  hasRelationship: [],
};
export const displayDefaults = {
  anchor: "",
  agreement: false,
  groupBy: "",
  mode: "neighbors",
  direction: "both",
  depth: 1,
  layout: "hierarchical",
  grouping: "adaptive",
  types: [] as string[],
  expanded: [] as string[],
};
export type Display = typeof displayDefaults;
export type DeskState = {
  query: Query;
  view: string;
  selection: string;
  display: Display;
  edge: string;
};
export function address({ query, view, selection, display, edge }: DeskState) {
  const p = new URLSearchParams();
  if (query.text) p.set("q", query.text);
  for (const [k, v] of Object.entries(query.entities))
    if (v?.length) p.set(k, Array.isArray(v) ? v.join(",") : v);
  if (query.scope.type !== "catalog")
    p.set("scope", JSON.stringify(query.scope));
  if (query.hasRelationship.length)
    p.set("has", JSON.stringify(query.hasRelationship));
  if (query.trace) p.set("trace", JSON.stringify(query.trace));
  if (selection) p.set("select", selection);
  if (edge) p.set("edge", edge);
  const changes = Object.fromEntries(
    Object.entries(display).filter(
      ([k, v]) =>
        JSON.stringify(v) !==
        JSON.stringify(displayDefaults[k as keyof Display]),
    ),
  );
  if (Object.keys(changes).length) p.set("display", JSON.stringify(changes));
  return "#data/" + view.toLowerCase() + (p.size ? "?" + p : "");
}
export function readData(hash: string): DeskState {
  const [path, search] = hash.split("?");
  const p = new URLSearchParams(search);
  const view =
    views.find((v) => path === "#data/" + v.toLowerCase()) || "Records";
  const entities: Entities = {};
  for (const field of [
    "stream",
    "capability",
    "key",
    "owner",
    "eligibility",
    "versions",
    "status",
  ] as const)
    if (p.get(field)) entities[field] = p.get(field)!;
  if (p.get("kinds")) entities.kinds = p.get("kinds")!.split(",");
  const parse = (k: string, fallback: any) => {
    try {
      return JSON.parse(p.get(k) || "null") ?? fallback;
    } catch {
      return fallback;
    }
  };
  const query = {
    text: p.get("q") || "",
    scope: parse("scope", defaults.scope),
    entities,
    hasRelationship: parse("has", []),
    trace: parse("trace", undefined),
  };
  return {
    view,
    query,
    selection: p.get("select") || "",
    edge: p.get("edge") || "",
    display: { ...displayDefaults, ...parse("display", {}) },
  };
}
export const identity = (e: DEdge) =>
  JSON.stringify([e.from, e.relationship, e.to, e.properties]);
export const lenses: Record<string, string[]> = {
  "All relationships": [],
  Composition: ["INCLUDES", "DEFINES", "SPECIALIZES"],
  Dependencies: ["REQUIRES", "INCLUDES", "SPECIALIZES", "PROVIDES", "BINDS_TO"],
  "Inputs and outputs": ["PROVIDES", "REQUIRES"],
  Bindings: ["BINDS_TO"],
  Scope: ["SCOPES"],
};
export function neighborhood(data: Result, display: Display, trace: boolean) {
  const { matches, edges, nodes, paths } = data;
  const roots = display.anchor ? [display.anchor] : matches;
  const keys = new Set(roots);
  const found = new Set<DEdge>();
  const allowed = edges.filter(
    (e) => !display.types.length || display.types.includes(e.relationship),
  );
  const add = (e: DEdge) => {
    keys.add(e.from);
    keys.add(e.to);
    found.add(e);
  };
  if (display.agreement && nodes[display.anchor]?.kind === "Contract") {
    const links = agreementLinks(data, display.anchor);
    for (const e of links)
      if (!display.types.length || display.types.includes(e.relationship))
        add(e);
    for (const key of display.expanded)
      if (keys.has(key))
        for (const e of allowed) if (e.from === key || e.to === key) add(e);
    return {
      nodes: [...keys].map((k) => nodes[k]).filter(Boolean),
      edges: [...found],
    };
  }
  if (trace && !display.anchor) {
    const permitted = new Set(allowed);
    for (const i of paths.flat()) {
      const e = edges[i];
      keys.add(e.from);
      keys.add(e.to);
      if (permitted.has(e)) add(e);
    }
  } else if (display.mode === "matches") {
    for (const e of allowed) if (keys.has(e.from) && keys.has(e.to)) add(e);
  } else {
    // A shared revision can be reached in several states. Continue each walk
    // only along edges that exist in the same snapshot as the preceding hop.
    const boundaries = new Map<string, DEdge[]>();
    const permitted = new Set(allowed);
    edges.forEach((e, i) => {
      if (!permitted.has(e)) return;
      for (const scope of data.edgeScopes?.[i] ?? ["catalog"]) {
        if (!boundaries.has(scope)) boundaries.set(scope, []);
        boundaries.get(scope)!.push(e);
      }
    });
    for (const group of boundaries.values()) {
      const seen = new Set(roots);
      function expand(front: Set<string>) {
        for (const e of group)
          if (
            (display.direction !== "in" && front.has(e.from)) ||
            (display.direction !== "out" && front.has(e.to))
          ) {
            seen.add(e.from);
            seen.add(e.to);
            add(e);
          }
      }
      for (let i = 0; i < Math.min(4, display.depth); i++)
        expand(new Set(seen));
      for (const key of display.expanded)
        if (seen.has(key)) expand(new Set([key]));
    }
  }
  if ((trace && !display.anchor) || display.mode === "matches") {
    for (const key of display.expanded)
      if (keys.has(key))
        for (const e of allowed) if (e.from === key || e.to === key) add(e);
  }
  return {
    nodes: [...keys].map((k) => nodes[k]).filter(Boolean),
    edges: [...found],
  };
}

export function agreementLinks(data: Result, contract: string) {
  const direct = data.edges.filter((e) => e.from === contract);
  const scoped = new Set(
    direct.filter((e) => e.relationship === "SCOPES").map((e) => e.to),
  );
  const members = data.edges.filter(
    (e) => scoped.has(e.from) && e.relationship === "DEFINES",
  );
  for (const e of members) scoped.add(e.to);
  return [
    ...direct,
    ...members,
    ...data.edges.filter(
      (e) => scoped.has(e.from) && e.relationship === "BINDS_TO",
    ),
  ];
}
