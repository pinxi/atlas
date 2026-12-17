import { useState, useEffect } from "react";
import { ChevronRight, X, ExternalLink, Box, Search } from "lucide-react";
import { Icon, yaml } from "./Orders";
import { type Query, type Result, type DEdge, type DNode } from "./data-model";

export function NodeIcon({ node }: { node: DNode }) {
  return node.icon ? <Icon name={node.icon} /> : <Box />;
}
const recordKey = (k: string) => k.split("#")[0];
function definition(edge: DEdge) {
  if (
    edge.properties?.scope &&
    ["PRODUCES", "CONSUMES"].includes(edge.relationship)
  )
    return "specification.exchanges";
  if (
    edge.from.startsWith("InformationObject/") &&
    edge.relationship === "BINDS_TO"
  )
    return edge.to.startsWith("Contract/")
      ? "specification.states[].representations"
      : "specification.components[].information";
  if (
    edge.from.startsWith("Contract/") &&
    edge.from.includes("#") &&
    edge.relationship !== "COMPRISES"
  ) {
    const path = edge.from.split("#")[1].includes("/")
      ? (
          {
            REQUIRES: "realizations[].blueprint",
            SPECIFIES: "realizations[].subjects",
            BINDS_TO: "bindings",
            CONNECTS_TO: "connectivity",
          } as Record<string, string>
        )[edge.relationship]
      : edge.relationship === "INCLUDES"
        ? "workflows"
        : edge.relationship === "REQUIRES"
          ? "externalReferences"
          : edge.to.startsWith("Platform/")
            ? "platforms"
            : "applications";
    if (path) return "specification.states[]." + path;
  }
  if (edge.relationship === "COMPRISES")
    return (
      "specification." +
      (
        {
          Application: edge.to.includes("#subsystem/")
            ? "subsystems"
            : "components",
          Workflow: "steps",
          Contract: edge.from.includes("#")
            ? "states[].realizations"
            : "states",
        } as Record<string, string>
      )[edge.from.split("/")[0]]
    );
  if (edge.relationship === "PERFORMS")
    return "specification.steps[].performer";
  if (edge.from.includes("#")) {
    const collection = (
      {
        Workflow: "steps",
        Application: "components",
        Contract: edge.from.includes("#")
          ? "states[].realizations"
          : "states",
      } as Record<string, string>
    )[edge.from.split("/")[0]];
    if (collection && !edge.properties?.scope)
      return (
        "specification." +
        collection +
        "[]." +
        (edge.relationship === "TRANSITIONS_TO"
          ? "transitions"
          : edge.relationship.toLowerCase())
      );
  }
  const map: Record<string, string> = {
    BINDS_TO: "specification.bindings",
    CONNECTS_TO: "specification.connectivity",
    DERIVED_FROM: "provenance.derivedFrom",
    REVISION_OF: "Derived from identity",
    TRANSITIONS_TO: "specification.transitions",
  };
  return (
    map[edge.relationship] || "specification." + edge.relationship.toLowerCase()
  );
}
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
  const [value, load] = useState("");
  const [other, outside] = useState<DEdge[]>([]);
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
  useEffect(() => {
    if (!node || !navigable) return;
    const c = new AbortController();
    const path = "/api/entities/" + ref;
    load("");
    if (tab !== "Relationships") {
      const suffix =
        tab === "Effective"
          ? "/effective"
          : tab === "Record"
            ? "?format=yaml"
            : "/specification?format=yaml";
      fetch(path + suffix, { signal: c.signal })
        .then(async (r) => {
          if (!r.ok) throw Error();
          return tab === "Effective" ? (await r.json()).yaml : await r.text();
        })
        .then((v) => {
          if (!c.signal.aborted) load(v);
        })
        .catch(() => {
          if (!c.signal.aborted) load("Definition unavailable");
        });
    } else if (scoped) {
      fetch(path + "/relationships", { signal: c.signal })
        .then((r) => r.json())
        .then((all: DEdge[]) => {
          outside(
            all.filter(
              (e) =>
                e.to === id &&
                e.relationship === "REQUIRES" &&
                !edges.some((x) => x.from === e.from && x.to === e.to),
            ),
          );
        })
        .catch(() => outside([]));
    }
    return () => c.abort();
  }, [ref, tab, scoped, data]);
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
  const source =
    edge &&
    String(
      edge.properties?.scope ||
        (["PERFORMS"].includes(edge.relationship) ? edge.to : edge.from),
    );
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
          <a href={"#records/" + recordKey(source)}>
            Open source record <ExternalLink />
          </a>
        </>
      ) : (
        node && (
          <>
            <h2>{node.name}</h2>
            <div className="ins-kind">
              {node.kind} · {node.version || id.split("/")[1]}
            </div>
            <button className="dx-center" onClick={() => center(id)}>
              Explore neighborhood <ChevronRight />
            </button>
            {!data.matches.includes(id) && (
              <p className="dx-outside">Outside current results</p>
            )}
            {node.classifications?.map((c) => (
              <div key={c.ref} className="dx-class">
                <b>{c.capability}</b> · {c.stream}
                {node.kind !== "Capability" && data.nodes[c.ref] && (
                  <button onClick={() => choose(c.ref)}>
                    Capability · {c.name} <ChevronRight />
                  </button>
                )}
              </div>
            ))}
            {paths}
            {id.includes("#") && <p>Embedded in {ref}</p>}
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
                {!!other.length && (
                  <details>
                    <summary>
                      Other consumers outside scope ({other.length})
                    </summary>
                    {other.map((e, i) => (
                      <a key={i} href={"#records/" + recordKey(e.from)}>
                        {e.from}
                      </a>
                    ))}
                  </details>
                )}
              </>
            ) : (
              <pre>{value || "Loading…"}</pre>
            )}
            {navigable && (
              <a href={"#records/" + ref}>
                Open {id.includes("#") ? "parent " : ""}record <ExternalLink />
              </a>
            )}
            {
              <button onClick={() => focus(id)}>
                Search this{" "}
                {id.includes("#") || !navigable ? "node" : "revision"}{" "}
                <Search />
              </button>
            }
          </>
        )
      )}
    </aside>
  );
}
