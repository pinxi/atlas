import { stringify } from "yaml";
import { definitionOf, effective } from "./architecture";
import { entityPath } from "./entity-path";
import { items } from "./start";
import { useState } from "react";
import { ChevronRight, X, ExternalLink, Box, Search } from "lucide-react";
import { Icon, yaml } from "./Orders";
import { type Query, type Result, type DEdge, type DNode } from "./data-model";

export function NodeIcon({ node }: { node: DNode }) {
  return node.icon ? <Icon name={node.icon} /> : <Box />;
}
const recordKey = (key: string) => items[key]?.parent || key;
const definition = (e: DEdge) =>
  String(e.properties?.field || e.relationship) +
  (e.properties?.derived ? " · Derived" : "");
export function DataInspector({
  node,
  edge,
  data,
  close,
  choose,
  focus,
  center,
  scoped,
  trace,
}: {
  node?: DNode;
  edge?: DEdge;
  data: Result;
  close: () => void;
  choose: (key: string) => void;
  center: (key: string) => void;
  focus: (key: string) => void;
  scoped: boolean;
  trace?: Query["trace"];
}) {
  const [tab, set] = useState("Definition");

  const id = node?.key || "";
  const ref = recordKey(id);
  const edges = data.edges.filter((x) => x.from === id || x.to === id);
  const scopes = edge && data.edgeScopes?.[data.edges.indexOf(edge)];
  const supporting = data.paths.flatMap((path, i) =>
    path.some((j) =>
      edge
        ? data.edges[j] === edge
        : [data.edges[j].from, data.edges[j].to].includes(id),
    )
      ? [i]
      : [],
  );
  const paths = trace && supporting.length > 0 && (
    <details className="dx-paths">
      <summary>Supporting paths ({supporting.length})</summary>
      {supporting.map((i) => {
        const path = data.paths[i];
        const first = data.edges[path[0]];
        const start =
          trace.steps[0].direction === "out" ? first.from : first.to;
        return (
          <div key={i}>
            <small>
              {data.pathScopes?.[i]
                .map((scope) =>
                  scope === "catalog"
                    ? "Entire catalog"
                    : scope.replace("Contract/", ""),
                )
                .join(" · ")}
            </small>
            {target(start, "Start")}
            {path.map((idx, j) => {
              const link = data.edges[idx];
              const out = trace.steps[j].direction === "out";
              return (
                <div key={idx}>
                  {target(
                    out ? link.to : link.from,
                    (out ? "→ " : "← ") + link.relationship,
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </details>
  );
  const navigable = node?.kind !== "Identity";
  const item = items[id];
  const value = item
    ? stringify(
        tab === "Record"
          ? item
          : tab === "Effective"
            ? effective(id)
            : definitionOf(item),
      )
    : "";
  function target(key: string, caption: string) {
    const t = data.nodes[key];
    return (
      <button className="dx-target" onClick={() => choose(key)}>
        <span>
          <small>{caption}</small>
          {t?.name || key} {t?.version}
        </span>
        <ChevronRight />
      </button>
    );
  }
  const source = edge && String(edge.properties?.origin || edge.from);
  return (
    <aside className="ex-side dx-inspector">
      <div className="ex-sub">
        <div className="ex-label">Inspector</div>
        <button aria-label="Close inspector" onClick={close}>
          <X />
        </button>
      </div>
      {edge && source ? (
        <>
          <h2>{edge.relationship}</h2>
          {target(edge.from, "From")}
          {target(edge.to, "To")}
          {paths}
          <h4>Evidence</h4>
          <p>{definition(edge)}</p>
          {scopes?.length ? <p>Supported by {scopes.join(", ")}</p> : null}
          {Object.keys(edge.properties || {}).length > 0 && (
            <pre>{yaml(edge.properties)}</pre>
          )}
          <a href={entityPath(recordKey(source))}>
            Open source record <ExternalLink />
          </a>
        </>
      ) : (
        node && (
          <>
            <header className="dx-fixed">
              <h2>{node.name}</h2>
              <div className="ins-kind">
                {node.kind} · {node.version || id.split("/")[1]}
              </div>
              <div className="ex-ins-tabs">
                {(navigable
                  ? ["Definition", "Effective", "Record", "Relationships"]
                  : ["Relationships"]
                ).map((t) => (
                  <button
                    key={t}
                    aria-pressed={tab === t || !navigable}
                    onClick={() => set(t)}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </header>
            {node.supersededBy && (
              <a href={"#records/" + node.supersededBy}>
                Superseded · Open replacement →
              </a>
            )}
            <button className="dx-center" onClick={() => center(id)}>
              Explore neighborhood <ChevronRight />
            </button>
            {!data.matches.includes(id) && (
              <p className="dx-outside">Outside current results</p>
            )}
            {!!node.classifications?.length && (
              <details>
                <summary>{node.classifications.length} capabilities</summary>
                {node.classifications.map((c) => (
                  <div key={c.ref} className="dx-class">
                    <b>{c.capability}</b> · {c.stream}
                    {node.kind !== "Capability" && data.nodes[c.ref] && (
                      <button onClick={() => choose(c.ref)}>
                        Capability · {c.name} <ChevronRight />
                      </button>
                    )}
                  </div>
                ))}
              </details>
            )}
            {paths}
            {id.includes("#") && <p>Embedded in {ref}</p>}
            {tab === "Relationships" || !navigable ? (
              <>
                {edges.map((edge, i) => (
                  <div key={i}>
                    {target(
                      edge.from === id ? edge.to : edge.from,
                      (edge.from === id ? "→ " : "← ") +
                        edge.relationship +
                        (edge.properties?.scope
                          ? " · " + edge.properties.scope
                          : ""),
                    )}
                  </div>
                ))}
              </>
            ) : (
              <pre>{value || "Loading…"}</pre>
            )}
            {navigable && (
              <a href={entityPath(ref)}>
                Open {id.includes("#") ? "parent " : ""}record <ExternalLink />
              </a>
            )}
            {
              <button onClick={() => focus(id)}>
                Search this {node.version ? "revision" : "node"} <Search />
              </button>
            }
          </>
        )
      )}
    </aside>
  );
}
