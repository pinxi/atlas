import { useState, type ReactNode } from "react";
import { List, Network } from "lucide-react";
import type { Entity } from "./Entity";
import type { ArchitecturalState } from "./Agreement";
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
  const [graph, setGraph] = useState(false);
  const [state, setState] = useState(
    states.find((s) => s.id === initialState)?.id ||
      states.find((s) => s.role === "target")?.id ||
      states[0]?.id ||
      "",
  );
  const [selection, select] = useState("");
  const [edge, inspect] = useState<DEdge>();
  const catalog = new Map(
    all.map((e) => [[e.kind, e.id, e.version].join("/"), e]),
  );
  function node(key: string): DNode {
    const [record, child] = key.split("#");
    const entity = catalog.get(record);
    const [stateId, local] = child?.split("/") || [];
    const stage = record === root && states.find((s) => s.id === stateId);
    const component = entity?.specification.components?.find(
      (c) => c.id === child,
    );
    const realized = stage && stage.realizations?.find((r) => r.id === local);
    return {
      key,
      kind: stage
        ? local
          ? "Realization"
          : "ArchitectureState"
        : child
          ? "Component"
          : record.split("/")[0],
      name: realized
        ? realized.name || local
        : stage
          ? stateId + " · " + stage.role
          : component?.name || child || entity?.name || record,
      version: entity?.version || "",
      icon: child ? undefined : entity?.metadata.icon,
    };
  }
  const scope = root + "#" + state;
  const list = dependencies.filter(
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
  const links = list;
  const keys = [...new Set(links.flatMap((e) => [e.from, e.to]))];
  const count = list.length;
  return (
    <section className="cr-panel">
      <header>
        <h2>Dependencies · {count}</h2>
        <div role="group" aria-label="Display">
          <button aria-pressed={!graph} onClick={() => setGraph(false)}>
            <List size={15} />
            List
          </button>
          <button aria-pressed={graph} onClick={() => setGraph(true)}>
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
              setState(e.target.value);
              select("");
              inspect(undefined);
            }}
          >
            <option value="">All states</option>
            {states.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id} · {s.role}
              </option>
            ))}
          </select>
        </label>
      }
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
              inspect(undefined);
              select(selection === id ? "" : id);
            }}
            onEdge={(e) => {
              select("");
              inspect(edge === e ? undefined : e);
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
