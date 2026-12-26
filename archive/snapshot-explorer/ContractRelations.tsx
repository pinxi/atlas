import { type ReactNode } from "react";
import { List, Network } from "lucide-react";
import type { Entity } from "./Entity";
import type { AgreementSpec, ArchitecturalState } from "./Agreement";
import { DataGraph } from "./DataGraph";
import type { DEdge, DNode } from "./data-model";

type Props = {
  root: string;
  all: Entity[];
  states: ArchitecturalState[];
  initialState?: string;
  dependencies: DEdge[];

  edges: (links: DEdge[]) => ReactNode;
};
export function ContractRelations({
  root,
  all,
  states,
  initialState,
  dependencies,

  edges,
}: Props) {
  const [path, query] = location.hash.split("?");
  const params = new URLSearchParams(query);
  const graph = params.get("display") === "graph";
  const category = params.get("category") || "";
  const state = params.get("state") === "all" ? "" :
    states.find(s => s.id === initialState)?.id ||
    states.find(s => s.role === "target")?.id || states[0]?.id || "";
  const selection = params.get("node") || "";
  function change(updates: Record<string, string>, target?: string) {
    for (const [key, value] of Object.entries(updates))
      if (value) params.set(key, value);
      else params.delete(key);
    const url = target === undefined ? path : [...path.split("/").slice(0, 5), "Definition", target].join("/");
    location.hash = url + (params.size ? "?" + params : "");
  }
  const catalog = new Map(
    all.map((e) => [[e.kind, e.id, e.version].join("/"), e]),
  );
  function node(key: string): DNode {
    const [record, child] = key.split("#");
    const entity = catalog.get(record);
    const [stateId, local] = child?.split("/") || [];
    const ownerStates = record === root ? states : entity?.kind === "Contract"
      ? (entity.specification as unknown as AgreementSpec).states : undefined;
    const stage = ownerStates?.find((s) => s.id === stateId);
    const owner = stage?.applications?.[0] || stage?.platforms?.[0];
    const component = entity?.specification.components?.find(
      (c) => c.id === child,
    );
    const realized = stage && stage.implementations?.find((r) => r.id === local);
    return {
      key,
      kind: stage
        ? local
          ? "Implementation"
          : "ArchitectureState"
        : child
          ? "Component"
          : record.split("/")[0],
      name: realized
        ? realized.name || local
        : stage
          ? [stateId.toUpperCase(), owner && catalog.get(owner)?.name || entity?.name, stage.role].join(" · ")
          : component?.name || child || entity?.name || record,
      version: entity?.version || "",
      icon: child ? undefined : entity?.metadata.icon,
    };
  }
  const scope = root + "#" + state;
  function group(e: DEdge) {
    if (["INCLUDES", "COMPRISES"].includes(e.relationship)) return "Composition";
    if (["DERIVED_FROM", "REVISION_OF"].includes(e.relationship)) return "Lineage";
    return "Technical";
  }
  const scoped = dependencies.filter(
    (e) =>
      !state ||
      (!e.from.startsWith(root + "#") &&
        !e.to.startsWith(root + "#") &&
        !e.properties?.scope) ||
      e.properties?.scope === scope ||
      e.from === scope ||
      e.from.startsWith(scope + "/") ||
      e.to === scope,
  );
  const list = scoped.filter(e => !category || group(e) === category);
  const links = list;
  const edge = links[Number(params.get("edge") || "-1")];
  const keys = [...new Set(links.flatMap((e) => [e.from, e.to]))];
  const count = list.length;
  return (
    <section className="cr-panel">
      <header>
        <h2>Dependencies · {count} relationships</h2>
        <div role="group" aria-label="Display">
          <button aria-pressed={!graph} onClick={() => change({display: ""})}>
            <List size={15} />
            List
          </button>
          <button aria-pressed={graph} onClick={() => change({display: "graph"})}>
            <Network size={15} />
            Graph
          </button>
        </div>
      </header>
      {
        <label>
          Architecture state
          <select
            value={state}
            onChange={(e) => {
              change({ state: e.target.value ? "" : "all", node: "", edge: "" }, e.target.value);
            }}
          >
            <option value="">All states</option>
            {states.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id === s.role ? s.name || s.role : s.id.toUpperCase() + " · " + (s.name || s.role)}
              </option>
            ))}
          </select>
        </label>
      }
      <label>
        Category
        <select value={category} onChange={e => change({ category: e.target.value, node: "", edge: "" })}>
          <option value="">All relationships</option>
          {["Composition", "Lineage", "Technical"].map(k => <option key={k}>{k}</option>)}
        </select>
      </label>
      {!count ? (
        <p>No dependencies recorded.</p>
      ) : graph ? (
        <>
          <DataGraph
            nodes={keys.map(node)}
            edges={links}
            matches={keys}
            selection={selection}
            anchor={state ? scope : root}
            layout="columns"
            grouping="revisions"
            expanded={[]}
            onSelect={(id) => {
              change({ node: selection === id ? "" : id, edge: "" });
            }}
            onEdge={(e) => {
              change({ node: "", edge: edge === e ? "" : String(links.indexOf(e)) });
            }}
          />
          {selection && (
            <div>
              <b>{node(selection).name}</b>
              {edges(
                links.filter((e) => e.from === selection || e.to === selection),
              )}
            </div>
          )}
          {edge && edges([edge])}
        </>
      ) : (
        edges(list)
      )}
    </section>
  );
}
