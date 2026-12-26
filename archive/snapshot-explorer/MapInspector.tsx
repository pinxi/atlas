import { ConnectionEvidence, ProviderEvidence } from "./ConnectionEvidence";
import { entityPath } from "./entity-path";
import type { MapEdge } from "./map-edges";
import type { DeltaRow } from "./contract-delta";
import type { ArchitecturalState } from "./Agreement";
import type { impactGroups } from "./impact-groups";
export function MapInspector({
  edge,
  edges,
  rows,
  left,
  right,
  groups,
  impact,
  select,
  name,
}: {
  edge: MapEdge;
  edges: MapEdge[];
  rows: DeltaRow[];
  left: ArchitecturalState;
  right: ArchitecturalState;
  groups: ReturnType<typeof impactGroups>["groups"];
  impact: string;
  select: (id: string) => void;
  name: (pin: string) => string;
}) {
  const component = (id: string) => rows.find((r) => r.id === id)?.name || id;
  const group = groups.find((g) => g.key === edge.group);
  const [contract, state] = edge.origin?.split("#") || [];
  const endpoints = [edge.from, edge.to];
  const related = edges.filter(
    (e) =>
      e !== edge &&
      e.kind !== "flow" &&
      (edge.host
        ? endpoints.includes(e.from) && e.to === edge.host
        : edge.flow
          ? endpoints.includes(e.from) && endpoints.includes(e.to)
          : e.from === edge.from && e.to === edge.to),
  );
  const pair = (a: string, b: string) =>
    a === b ? a : a && b ? a + " → " + b : b || a;
  const status = !edge.before
    ? "Added"
    : !edge.after
      ? "Removed"
      : edge.before === edge.after
        ? "Retained"
        : "Changed";
  const bindingValue = (line: MapEdge) => {
    if (
      edge.flow &&
      edge.consumerGroup &&
      line.kind === "binding" &&
      line.from === edge.to
    )
      return (line.after || line.before).split(" · Consumer Group")[0];
    return pair(line.before, line.after);
  };
  const version = (s: string) => s.toUpperCase();
  return (
    <>
      <article>
        <strong>
          {edge.flow
            ? "Information object"
            : edge.kind === "binding"
              ? "Technical binding"
              : "Connectivity"}{" "}
          · {status}
        </strong>
        {edge.flow ? (
          <>
            <a href={"#records/" + edge.flow.object}>
              {edge.flow.name} v{edge.flow.object.split("/")[2]} ↗
            </a>
            {endpoints.map((id, i) => (
              <button key={id} onClick={() => select(id)}>
                {i ? "Consumer" : "Producer"} · {component(id)}
              </button>
            ))}
            {edge.flow.steps.map((s) => (
              <span key={s}>Workflow step · {s}</span>
            ))}
          </>
        ) : (
          <>
            <span>
              {version(left.id)} · {edge.before || "Absent"}
            </span>
            <span>
              {version(right.id)} · {edge.after || "Absent"}
            </span>
            {endpoints.map((id) => {
              const r = rows.find((r) => r.id === id);
              return (
                <button key={id} onClick={() => select(id)}>
                  {component(id)} ·{" "}
                  {pair(
                    r?.before ? name(r.before.blueprint) : "",
                    r?.after ? name(r.after.blueprint) : "",
                  )}
                </button>
              );
            })}
          </>
        )}
      </article>
      {!edge.flow && <ConnectionEvidence from={edge.from} to={edge.to} {...{rows,left,right}}/>}
      <ProviderEvidence state={right.providers?.[edge.to] ? right : left} id={edge.to}/>
      {edge.host && (
        <article>
          <strong>Transport</strong>
          <button onClick={() => select(edge.host!)}>
            {component(edge.host)}
          </button>
          <span>Topic · {edge.topic}</span>
          <span>
            Partitions ·{" "}
            {pair(
              String(edge.priorPartitions ?? ""),
              String(edge.partitions ?? ""),
            )}
          </span>
          {edge.consumerGroup && (
            <span>
              Consumer group · {pair(edge.priorGroup || "", edge.consumerGroup)}
            </span>
          )}
        </article>
      )}
      {related.length > 0 && (
        <article>
          <strong>Technical relationships</strong>
          {related.map((e) => (
            <div key={e.id}>
              <b>
                {component(e.from)} → {component(e.to)}
              </b>
              <div>
                {e.kind === "binding" ? "Binding" : "Connectivity"} ·{" "}
                {bindingValue(e)}
              </div>
            </div>
          ))}
        </article>
      )}
      <article>
        <strong>
          {group?.node.kind === "incorporated"
            ? "Incorporated from " + group.title
            : group?.title || "Defining Contract"}
        </strong>
        {contract && (
          <a
            href={
              entityPath(contract) +
              "/Architecture/Difference/" +
              state +
              (group?.node.kind === "incorporated"
                ? "/from:" + group.parts[0].from
                : "")
            }
          >
            {contract} · {state.toUpperCase()} ↗
          </a>
        )}
        <a
          href={
            impact +
            (edge.group && groups.length > 1
              ? "/Graph////more//" + edge.group
              : "")
          }
        >
          Explore impact →
        </a>
      </article>
    </>
  );
}
