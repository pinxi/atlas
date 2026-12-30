import { useEffect, useRef, useState } from "react";
import {
  ChevronRight,
  PanelLeft,
  Search,
  SlidersHorizontal,
  X,
  GitBranch,
  Route,
  Table2,
  Network,
  Workflow,
  Layers,
  Database,
  Settings2,
} from "lucide-react";
import { searchCatalog } from "./data-search";
import { workspace } from "./start";
import {
  DataControls,
  scopeName,
  stepName,
  implementation,
} from "./DataControls";
import { DataInspector, NodeIcon } from "./DataInspector";
import { DataGraph } from "./DataGraph";
import { DataSchema } from "./DataSchema";
import {
  address,
  readData,
  identity,
  views,
  defaults,
  displayDefaults,
  neighborhood,
  lenses,
  type Query,
  type Result,
  type Display,
  type DeskState,
  type DEdge,
} from "./data-model";
import "./data-explorer.css";

function SearchBox({
  query,
  apply,
}: {
  query: Query;
  apply: (q: Query) => void;
}) {
  const [text, set] = useState(query.text);
  const [active, focus] = useState(false);
  useEffect(() => set(query.text), [query.text]);
  const suggestions = workspace.streams.flatMap((s) =>
    s.buckets
      .filter((b) => b.name.toLowerCase().includes(text.trim().toLowerCase()))
      .map((b) => ({ stream: s.name, capability: b.name })),
  );
  return (
    <form
      className="dx-search"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) focus(false);
      }}
      onSubmit={(ev) => {
        ev.preventDefault();
        focus(false);
        apply({ ...query, text: text.trim() });
      }}
    >
      <Search />
      <input
        aria-label="Search Data Explorer"
        type="search"
        placeholder="Search records or capabilities"
        value={text}
        onFocus={() => focus(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") focus(false);
        }}
        onChange={(ev) => {
          set(ev.target.value);
          focus(true);
          if (!ev.target.value && query.text) apply({ ...query, text: "" });
        }}
      />
      {active && text.trim() && (
        <div className="dx-options">
          {suggestions.map((s) => (
            <button
              key={s.capability}
              type="button"
              onClick={() => {
                set("");
                focus(false);
                apply({
                  ...query,
                  text: "",
                  entities: { ...query.entities, ...s },
                });
              }}
            >
              <Layers />
              <b>{s.capability}</b>
              <small>{s.stream}</small>
            </button>
          ))}
          <button>
            <Search />
            Search for “{text}”
          </button>
        </div>
      )}
    </form>
  );
}
const total = (n: number, word: string) =>
  n + " " + word + (n === 1 ? "" : word === "match" ? "es" : "s");
const pretty = (k: string) => k.replace(/([a-z])([A-Z])/g, "$1 $2");
function RecordList({
  groupBy,
  data,
  selection,
  choose,
}: {
  groupBy: string;
  data: Result;
  selection: string;
  choose: (key: string) => void;
}) {
  const groups = new Map<string, string[]>();
  if (groupBy)
    for (const k of data.matches) {
      const n = data.nodes[k];
      const label =
        groupBy === "kind"
          ? pretty(n.kind)
          : groupBy === "owner"
            ? n.owner || "No owner"
            : groupBy === "status"
              ? n.status || "Derived"
              : n.classifications
                  ?.map((c) => c.stream + " · " + c.capability)
                  .join(", ") || "Unclassified";
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label)!.push(k);
    }
  const rows = (keys: string[]) =>
    keys.map((k) => {
      const n = data.nodes[k];
      return (
        <button
          className="dx-record"
          key={k}
          aria-pressed={selection === k}
          onClick={() => choose(k)}
        >
          <strong>
            <NodeIcon node={n} />
            <span>
              {n.name}
              {k.includes("#") && <small>{k.split("#")[0]}</small>}
            </span>
          </strong>
          <span>{pretty(n.kind)}</span>
          <span>{n.version || "—"}</span>
          <span>
            {n.classifications?.length
              ? n.classifications.map((c) => (
                  <span key={c.ref}>
                    {c.capability}
                    <small>
                      {c.stream}· {c.name}
                    </small>
                  </span>
                ))
              : n.owner || "—"}
          </span>
          <span>
            <em data-status={n.status}>{n.status || "Derived"}</em>
            {n.supersededBy ? (
              <small>Superseded</small>
            ) : (
              n.current && <small>Catalog current</small>
            )}
          </span>
          <ChevronRight />
        </button>
      );
    });
  const list = useRef<HTMLDivElement>(null);
  const scrollKey = "atlas.data.scroll." + JSON.stringify(data.matches);
  useEffect(() => {
    const el = list.current!;
    try {
      el.scrollTop =
        history.state?.dataScroll ??
        Number(sessionStorage.getItem(scrollKey) || 0);
    } catch {}
    el.querySelector("[aria-pressed=true]")?.scrollIntoView({
      block: "nearest",
    });
  }, [data, selection]);
  return (
    <div
      ref={list}
      className="dx-list"
      onScroll={(e) => {
        try {
          sessionStorage.setItem(scrollKey, String(e.currentTarget.scrollTop));
        } catch {}
        history.replaceState(
          { ...history.state, dataScroll: e.currentTarget.scrollTop },
          "",
        );
      }}
    >
      <div className="dx-table">
        <div className="dx-columns">
          <span>Name</span>
          <span>Kind</span>
          <span>Version</span>
          <span>Classification / owner</span>
          <span>Status</span>
        </div>
        {!groupBy
          ? rows(data.matches)
          : [...groups]
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([name, keys]) => (
                <details key={groupBy + name} className="dx-section" open>
                  <summary>
                    {name} <span>{keys.length}</span>
                  </summary>
                  {rows(keys)}
                </details>
              ))}
      </div>
    </div>
  );
}
function GraphTools({
  d,
  change,
  show,
  trace,
  center,
  anchor,
  contract,
}: {
  contract: boolean;
  center?: () => void;
  anchor?: string;
  d: Display;
  change: (patch: Partial<Display>) => void;
  show: (panel: string) => void;
  trace: boolean;
}) {
  return (
    <div className="dx-tools">
      {d.anchor ? (
        <button
          aria-label="Exit neighborhood"
          onClick={() => change({ ...displayDefaults, groupBy: d.groupBy })}
        >
          Neighborhood · {anchor} <X />
        </button>
      ) : (
        center && (
          <button onClick={center}>
            <Network />
            Neighborhood
          </button>
        )
      )}
      {!trace && (
        <>
          {d.anchor ? (
            <select
              aria-label="Neighborhood grouping"
              value={
                d.agreement
                  ? "Agreement"
                  : Object.keys(lenses).find(
                      (k) =>
                        JSON.stringify(lenses[k].slice().sort()) ===
                        JSON.stringify(d.types.slice().sort()),
                    ) || "Custom"
              }
              onChange={(ev) =>
                change({
                  agreement: ev.target.value === "Agreement",
                  types: lenses[ev.target.value] || [],
                  expanded: [],
                })
              }
            >
              {contract && <option>Agreement</option>}
              {Object.keys(lenses).map((name) => (
                <option key={name}>{name}</option>
              ))}
              <option disabled>Custom</option>
            </select>
          ) : (
            <select
              aria-label="Graph context"
              value={d.mode}
              onChange={(ev) => change({ mode: ev.target.value, expanded: [] })}
            >
              <option value="neighbors">Matches + neighbors</option>
              <option value="matches">Matches only</option>
            </select>
          )}
          {!d.agreement && d.mode === "neighbors" && (
            <>
              <select
                aria-label="Depth"
                value={d.depth}
                onChange={(ev) => change({ depth: Number(ev.target.value) })}
              >
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n} hop{n === 1 ? "" : "s"}
                  </option>
                ))}
              </select>
              <select
                aria-label="Graph direction"
                value={d.direction}
                onChange={(ev) => change({ direction: ev.target.value })}
              >
                <option value="both">Both directions</option>
                <option value="in">Incoming</option>
                <option value="out">Outgoing</option>
              </select>
            </>
          )}
        </>
      )}
      <button onClick={() => show("Trace paths")} aria-pressed={trace}>
        <Route />
        Trace paths
      </button>
      <button onClick={() => show("Display")}>
        <Settings2 />
        Display{d.types.length ? " (" + d.types.length + ")" : ""}
      </button>
      <select
        aria-label="Layout"
        value={d.layout}
        onChange={(ev) => change({ layout: ev.target.value })}
      >
        <option value="hierarchical">Hierarchical</option>
        <option value="network">Network</option>
        <option value="layered">Layered</option>
      </select>
    </div>
  );
}
export function DataExplorer({
  hash,
  expand,
  chatToggle,
}: {
  hash: string;
  chatToggle: React.ReactNode;
  expand: () => void;
}) {
  const state = readData(hash);
  const { view, query: q, display: d, selection } = state;
  const [panel, show] = useState("");
  const [expandedAnchor, setExpandedAnchor] = useState("");
  const summary = useRef<HTMLButtonElement>(null);
  const compact = view === "Graph" && selection && selection === d.anchor;
  useEffect(() => {
    setExpandedAnchor("");
  }, [view, selection, d.anchor]);
  const [response, set] = useState<{ body: string; data: Result }>();
  const [error, fail] = useState("");
  const body = JSON.stringify(q);
  const data = response?.data;
  const pending = body !== response?.body;
  useEffect(() => {
    document.title = "Data Explorer · Atlas";
    try {
      fail("");
      set({ body, data: searchCatalog(q) });
    } catch (e) {
      fail(String(e));
    }
  }, [body]);
  useEffect(() => show(""), [hash]);
  function go(patch: Partial<DeskState>) {
    const next = address({ ...state, ...patch });
    if (next !== location.hash) location.hash = next;
    show("");
  }
  function update(query: Query, display = d) {
    const changed = JSON.stringify(query) !== body;
    go({
      query,
      display: changed
        ? {
            ...(display.anchor ? displayDefaults : display),
            groupBy: display.groupBy,
            expanded: [],
          }
        : display,
      edge: changed ? "" : state.edge,
    });
  }
  const change = (patch: Partial<Display>) =>
    go({ display: { ...d, ...patch } });
  const choose = (key: string) =>
    go({ selection: key === selection ? "" : key, edge: "" });
  const onEdge = (edge: DEdge) =>
    go({
      edge: state.edge === identity(edge) ? "" : identity(edge),
      selection: "",
    });
  const reset = () =>
    go({ query: defaults, selection: "", edge: "", display: displayDefaults });
  const chip = (label: string, clear: () => void) => (
    <button key={label} onClick={clear} aria-label={"Remove " + label}>
      {label}
      <X />
    </button>
  );
  const chips = [
    ...(q.text
      ? [chip("Search · " + q.text, () => update({ ...q, text: "" }))]
      : []),
    ...Object.entries(q.entities)
      .filter(([, v]) => v?.length)
      .map(([k, v]) =>
        chip(Array.isArray(v) ? v.join(" or ") : String(v), () => {
          const entities = { ...q.entities };
          delete entities[k as keyof typeof entities];
          if (k === "stream") delete entities.capability;
          update({ ...q, entities });
        }),
      ),
    ...q.hasRelationship.map((s, i) =>
      chip("Has " + stepName(s), () =>
        update({
          ...q,
          hasRelationship: q.hasRelationship.filter((_, j) => i !== j),
        }),
      ),
    ),
    ...(q.trace
      ? [
          chip(
            (q.trace.requirePath ? "Requires path" : "Trace") +
              " " +
              q.trace.steps.map(stepName).join(" "),
            () => update({ ...q, trace: undefined }),
          ),
        ]
      : []),
  ];
  const active = data?.nodes[selection];
  const edge =
    (state.edge && data?.edges.find((e) => identity(e) === state.edge)) ||
    undefined;
  const center = (key: string) =>
    go({
      view: "Graph",
      selection: key,
      edge: "",
      display: {
        ...(d.anchor ? d : displayDefaults),
        expanded: [],
        groupBy: d.groupBy,
        anchor: key,
        agreement: data?.nodes[key]?.kind === "Contract" && !d.types.length,
        layout: d.anchor ? d.layout : "network",
      },
    });
  const focused = view === "Graph" && !!d.anchor;
  const trace = !!q.trace && !focused;
  const graphOnly = data?.matches.filter((k) => k.includes("#")).length || 0;
  const scene =
    !data || view === "Records"
      ? null
      : view === "Schema" && !chips.length
        ? { nodes: Object.values(data.nodes), edges: data.edges }
        : neighborhood(data, view === "Schema" ? displayDefaults : d, trace);
  const props =
    scene && data
      ? {
          ...scene,
          matches: focused ? [d.anchor] : data.matches,
          selection,
          onSelect: choose,
          onEdge,
        }
      : null;
  const alternative = () =>
    go({
      view: "Graph",
      query: {
        ...q,
        hasRelationship: q.hasRelationship.filter(
          (s) => s.relationship !== "PROVIDES" || s.direction !== "out",
        ),
        trace: {
          steps: implementation,
          allowNonMatchingIntermediates: true,
          requirePath: false,
        },
      },
      display: displayDefaults,
      selection: "",
      edge: "",
    });
  return (
    <>
      <div className="crumbs">
        <button aria-label="Toggle navigation" onClick={expand}>
          <PanelLeft />
        </button>
        <div className="trail">
          <span>Enterprise Explorer</span>
          <ChevronRight />
          <b>Data Explorer</b>
        </div>
        {chatToggle}
      </div>
      <div className="dx-head">
        <div className="title-mark">
          <Database />
        </div>
        <h1>Data Explorer</h1>
        <SearchBox query={q} apply={(q) => update(q)} />
        <button onClick={() => show("Scope")} aria-label="Scope">
          <GitBranch />
          {scopeName(q.scope)}
        </button>
        <button onClick={() => show("Filters")}>
          <SlidersHorizontal />
          Filters
        </button>
      </div>
      {chips.length > 0 && (
        <div className="dx-chips">
          {chips}
          <button
            onClick={() =>
              update({ ...defaults, scope: q.scope }, displayDefaults)
            }
          >
            Clear filters
          </button>
        </div>
      )}
      <div
        className="perspectives dx-tabs"
        role="navigation"
        aria-label="Data perspectives"
      >
        {views.map((v, i) => {
          const Symbol = [Table2, Network, Workflow][i];
          return (
            <a
              key={v}
              aria-current={v === view ? "page" : undefined}
              href={address({ ...state, view: v })}
            >
              <Symbol />
              {v}
              {i === 0 && data && <small>{data.matches.length}</small>}
            </a>
          );
        })}
      </div>
      {panel && data && (
        <DataControls
          query={q}
          display={d}
          data={data}
          panel={panel}
          apply={update}
          close={() => show("")}
        />
      )}
      {error ? (
        <div className="dx-empty" role="alert">
          <p>{error}</p>
          <button onClick={reset}>Reset search</button>
          <button onClick={() => location.reload()}>Retry</button>
        </div>
      ) : !data || pending ? (
        <div className="dx-empty">Loading records and relationships…</div>
      ) : (
        <div
          className="ex-body dx-body"
          data-compact={!!compact && expandedAnchor !== selection}
        >
          <div className="dx-main">
            {compact && active && (
              <button
                ref={summary}
                className="dx-summary"
                aria-expanded={expandedAnchor === selection}
                onClick={() => {
                  setExpandedAnchor(selection);
                  requestAnimationFrame(() =>
                    document
                      .querySelector<HTMLButtonElement>(".dx-inspector button")
                      ?.focus(),
                  );
                }}
              >
                <strong>{active.name}</strong> View details{" "}
                <ChevronRight size={16} />
              </button>
            )}
            {view === "Graph" && (
              <GraphTools
                contract={data.nodes[d.anchor]?.kind === "Contract"}
                center={active ? () => center(active.key) : undefined}
                anchor={data.nodes[d.anchor]?.name}
                d={d}
                change={change}
                show={show}
                trace={trace}
              />
            )}
            {focused && q.trace && (
              <p role="status">
                Exit the neighborhood to return to your trace.
              </p>
            )}
            {data.truncated && (
              <p role="status">
                Path results are incomplete. Narrow the scope to see more.
              </p>
            )}
            {focused && !data.nodes[d.anchor] ? (
              <div className="dx-empty">
                This neighborhood is outside the current scope.{" "}
                <button onClick={() => change({ anchor: "" })}>
                  Show results
                </button>
              </div>
            ) : !data.matches.length && view !== "Schema" && !focused ? (
              <div className="dx-empty">
                <Search />
                <h2>No matching records</h2>
                {q.hasRelationship.some(
                  (x) => x.relationship === "PROVIDES" && x.direction === "out",
                ) &&
                q.entities.kinds?.includes("Capability") &&
                q.entities.capability === "Networking" ? (
                  <>
                    <p>
                      Follow incoming PROVIDES relationships to Blueprints and
                      their Products.
                    </p>
                    <button onClick={alternative}>
                      Trace through Blueprints
                    </button>
                  </>
                ) : (
                  <p>Try a broader scope or remove a filter.</p>
                )}
                <button onClick={reset}>Reset search</button>
              </div>
            ) : view === "Records" ? (
              <>
                <div className="dx-tools">
                  <span>
                    {total(data.matches.length - graphOnly, "record")}
                    {graphOnly > 0 && " · " + total(graphOnly, "graph node")}
                  </span>
                  <select
                    aria-label="Group results by"
                    value={d.groupBy}
                    onChange={(ev) => change({ groupBy: ev.target.value })}
                  >
                    <option value="">Group by…</option>
                    <option value="kind">Entity kind</option>
                    <option value="owner">Owner</option>
                    <option value="status">Lifecycle</option>
                    <option value="classification">Stream and bucket</option>
                  </select>
                </div>
                <RecordList
                  groupBy={d.groupBy}
                  data={data}
                  selection={selection}
                  choose={choose}
                />
              </>
            ) : props && view === "Schema" ? (
              <DataSchema {...props} />
            ) : (
              props && (
                <>
                  {trace && !data.paths.length && (
                    <p role="status">
                      No complete paths found. Your starting records are still
                      shown.
                    </p>
                  )}
                  {trace &&
                    data.paths.some((path) =>
                      path.some((i) => !props.edges.includes(data.edges[i])),
                    ) && (
                      <p role="status">Display settings hide part of a path.</p>
                    )}
                  {focused && props.nodes.length === 1 && (
                    <p role="status">
                      No direct connections at this depth for{" "}
                      {data.nodes[d.anchor].name}. {scopeName(q.scope)} ·{" "}
                      {total(d.depth, "hop")} ·{" "}
                      {d.direction === "both"
                        ? "Both directions"
                        : d.direction === "in"
                          ? "Incoming"
                          : "Outgoing"}
                      .
                      {data.nodes[d.anchor].kind === "Contract" &&
                        " Inspect the scoped architecture."}{" "}
                      <button
                        onClick={() =>
                          change({
                            mode: "neighbors",
                            depth: Math.max(2, d.depth),
                            types: [],
                            direction: "both",
                            expanded: [],
                          })
                        }
                      >
                        Explore all relationships at {Math.max(2, d.depth)} hops
                      </button>
                    </p>
                  )}
                  <DataGraph
                    {...props}
                    explore={!focused && !trace && !edge ? center : undefined}
                    anchor={d.anchor}
                    expanded={d.expanded}
                    onExpand={(key) =>
                      change({
                        expanded: d.expanded.includes(key)
                          ? d.expanded.filter((k) => k !== key)
                          : [...d.expanded, key],
                      })
                    }
                    layout={d.layout}
                    grouping={d.grouping}
                  />
                  <footer className="dx-stats">
                    {focused ? "1 center" : total(data.matches.length, "match")}{" "}
                    ·{" "}
                    {total(
                      props.nodes.length - props.matches.length,
                      focused ? "neighbor" : "contextual node",
                    )}{" "}
                    · {total(props.edges.length, "relationship")}
                    {trace && " · " + total(data.paths.length, "path")}
                    {d.types.length > 0 && (
                      <button onClick={() => change({ types: [] })}>
                        Show all relationships
                      </button>
                    )}
                  </footer>
                </>
              )
            )}
          </div>
          {(active || edge) && (
            <DataInspector
              key={selection + state.edge}
              scoped={q.scope.type !== "catalog"}
              trace={q.trace}
              node={active}
              edge={edge}
              data={data}
              close={() => {
                if (compact && summary.current?.offsetWidth) {
                  setExpandedAnchor("");
                  summary.current.focus();
                } else go({ selection: "", edge: "" });
              }}
              choose={choose}
              center={center}
              focus={(key) =>
                go({
                  view: "Records",
                  display: displayDefaults,
                  query: { ...defaults, scope: q.scope, entities: { key } },
                  selection: key,
                  edge: "",
                })
              }
            />
          )}
        </div>
      )}
    </>
  );
}
