import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MultiDirectedGraph } from "graphology";
import Sigma from "sigma";
import { ArrowUpRight, RotateCcw, Search } from "lucide-react";
import { api } from "./data";
import "./explorer.css";
import PlatformMap from "./PlatformMap";
import { InspectorToggle, PlatformIcon } from "./Workbench";
import { ChevronRight, Network, X, SlidersHorizontal } from "lucide-react";
import type { D } from "./data";

import Perspectives from "./Perspectives";
export type Entity = {
  layer: string;
  icon?: string;
  id: string;
  label: string;
  type: string;
  owner: string;
  unit: string;
  version: string;
};
export type Link = {
  id: string;
  type: string;
  source: string;
  target: string;
  label: string;
};
const colors: Record<string, string> = {
  Platform: "#0b6358",
  Resource: "#d88928",
  Snapshot: "#b15c24",
  Subsystem: "#687da2",
  Variant: "#205cc0",
  Blueprint: "#13375a",
  Service: "#008475",
  Core: "#6751a6",
  Dependency: "#8e9aaa",
};
const fields = {
  type: "Entity type",
  unit: "Business unit",
  owner: "Owner",
  version: "Version",
  relation: "Relationship",
};
const verb = (kind: string) =>
  kind
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/^./, (s) => s.toUpperCase());
export const canOpen = (n: Entity) =>
  !n.id.startsWith("scale/") &&
  ["Blueprint", "Variant", "Snapshot", "Platform", "Resource"].includes(n.type);

async function topology(seq: number, signal: AbortSignal) {
  async function batch<T>(kind: string) {
    const result: T[] = [];
    for (;;) {
      const response = await fetch(
        "/api/topology?id=" + kind + "&offset=" + result.length,
        { signal },
      );
      if (!response.ok) throw Error("Topology unavailable");
      const { items, seq: at } = await response.json();
      if (at !== seq) throw Error("Projection changed while loading topology");
      result.push(...items);
      if (items.length < 5000) return result;
    }
  }
  const [nodes, edges] = await Promise.all([
    batch<Entity>("nodes"),
    batch<Link>("edges"),
  ]);
  const graph = new MultiDirectedGraph();
  // Assign deterministic lanes to catalog types and compact disks to scale business units.
  const groups = new Map<string, Entity[]>();
  const units = [
    ...new Set(
      nodes.filter((n) => n.id.startsWith("scale/")).map((n) => n.unit),
    ),
  ].sort();
  nodes.sort((a, b) => a.id.localeCompare(b.id));
  for (const n of nodes) {
    const key = n.id.startsWith("scale/") ? n.unit : n.type;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(n);
  }
  const lanes = [...groups.keys()].filter((key) => !units.includes(key)).sort();
  for (const [key, group] of groups) {
    const lane = lanes.indexOf(key);
    const angle = (2 * Math.PI * units.indexOf(key)) / units.length;
    group.forEach((n, i) => {
      const radius = 4 * Math.sqrt((i + 1) / group.length);
      const pos =
        lane < 0
          ? {
              x: 12 * Math.cos(angle) + radius * Math.cos(i * 2.39996),
              y: 12 * Math.sin(angle) + radius * Math.sin(i * 2.39996),
            }
          : {
              x: (lane - (lanes.length - 1) / 2) * 1.15,
              y:
                (0.5 - (i + 0.5) / group.length) *
                Math.min(18, group.length * 1.65),
            };
      graph.addNode(n.id, {
        ...pos,
        label: [n.label, n.version].filter(Boolean).join(" · "),
        color: colors[n.type] || "#497194",
        size: lane < 0 ? 1.35 : n.type === "Blueprint" ? 9 : 6,
      });
    });
  }
  for (const e of edges)
    graph.addDirectedEdgeWithKey(e.id, e.source, e.target, {
      kind: e.type,
      label: verb(e.type),
      description: e.label,
      color: e.source.startsWith("scale/") ? "#7c9fd506" : "#c2cfdc",
      size: 0.6,
    });
  const choices = Object.fromEntries(
    Object.keys(fields).map((k) => [
      k,
      [
        ...new Set(
          k === "relation"
            ? edges.map((e) => e.type)
            : nodes.map((n) => n[k as keyof Entity]),
        ),
      ]
        .filter((v): v is string => !!v)
        .sort(),
    ]),
  );
  return {
    nodes,
    edges,
    graph,
    choices,
    byID: new Map(nodes.map((n) => [n.id, n])),
  };
}

type Props = {
  focus: string;
  onOpen: (id: string) => void;
  active?: boolean;
  seq?: number;
  impactMode?: boolean;
  inspect?: string;
  scope?: string;
};
export default function Explorer(props: Props) {
  const catalog = useQuery({
    queryKey: ["catalog"],
    queryFn: () => api("catalog"),
    enabled: !!props.active,
  });
  const platforms: D[] =
    catalog.data?.records
      .filter((d: D) => d.type === "Platform")
      .sort(
        (a: D, b: D) =>
          Number(b.logical === "platform/ecommerce") -
          Number(a.logical === "platform/ecommerce"),
      ) || [];
  const [all, setAll] = useState(!!props.impactMode || !!props.inspect);
  const [choice, pick] = useState(props.focus);
  const route = props.inspect
    ? "inspect/" + props.inspect + "/" + props.scope
    : props.impactMode
      ? "impact/" + props.focus
    : props.focus;
  const previous = useRef(route);
  useEffect(() => {
    if (props.active && previous.current !== route) {
      previous.current = route;
      setAll(!!props.impactMode || !!props.inspect);
      find(false);
      if (!props.inspect && !props.impactMode && props.focus) pick(props.focus);
    }
  }, [route, props.active]);
  const platform = platforms.find((p) => p.id === choice) || platforms[0];
  const [mounted, mount] = useState(all);
  useEffect(() => {
    if (all) mount(true);
  }, [all]);
  const [finding, find] = useState(false);
  return (
    <div className="enterprise workbench">
      <aside className="platform-switch">
        <button
          className="search"
          title="Find entity"
          aria-label="Find entity"
          aria-expanded={all && finding}
          onClick={() => {
            find(!all || !finding);
            setAll(true);
          }}
        >
          <Search />
        </button>
        {platforms.map((p) => (
          <button
            key={p.id}
            className="row"
            title={p.label}
            aria-label={p.label}
            aria-pressed={!all && p === platform}
            onClick={() => {
              pick(p.id);
              setAll(false);
            }}
          >
            <PlatformIcon logical={p.logical} />
            {p.label}
          </button>
        ))}
        <button
          className="row"
          title="All entities"
          aria-label="All entities"
          aria-pressed={all}
          onClick={() => setAll(true)}
        >
          <Network />
          All entities
        </button>
      </aside>
      <div style={{ display: all ? "none" : "block", height: "100%" }}>
        {platform ? (
          <PlatformMap
            key={platform.id}
            platform={platform}
            open={props.onOpen}
          />
        ) : (
          <p>{catalog.error?.message || "Loading platforms…"}</p>
        )}
      </div>
      {mounted && (
        <div style={{ display: all ? "block" : "none", height: "100%" }}>
          <Topology
            finding={finding}
            find={find}
            {...props}
            active={props.active && all}
            focus={
              props.inspect ||
              (props.impactMode ? props.focus : platform?.id || "")
            }
            onOpen={(id) => {
              const record = catalog.data?.records.find((r: D) => r.id === id);
              if (record?.type === "Platform" || record?.type === "Resource") {
                pick(record.platform || id);
                setAll(false);
              } else props.onOpen(id);
            }}
          />
        </div>
      )}
    </div>
  );
}
function Topology({
  focus,
  inspect,
  scope,
  impactMode,
  onOpen,
  active = true,
  seq,
  finding,
  find,
}: Props & { finding: boolean; find: (value: boolean) => void }) {
  const [view, setView] = useState(inspect ? "Relationships" : "Graph");
  const [center, centerOn] = useState(inspect || "");
  const [shown, show] = useState(true);
  const toggle = <InspectorToggle shown={shown} show={show} />;
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (active && finding) input.current?.focus();
  }, [active, finding]);
  const host = useRef<HTMLDivElement>(null);
  const sigma = useRef<Sigma | null>(null);
  const [selected, select] = useState(focus);
  const [phrase, search] = useState("");
  const [filters, set] = useState<Record<string, string>>({});
  const [local, near] = useState(!!focus && !focus.startsWith("platform/"));
  const [path, trace] = useState<string[]>([]);
  const [error, fail] = useState("");
  const [count, showCount] = useState("");
  const [page, turn] = useState(0);
  const topologyQuery = useQuery({
    queryKey: ["topology", seq],
    enabled: active && seq !== undefined,
    queryFn: ({ signal }) => topology(seq!, signal),
    gcTime: 0,
    staleTime: Infinity,
  });
  const data = topologyQuery.data;
  const detail = useQuery({
    queryKey: ["detail", selected],
    queryFn: () => api("detail?id=" + encodeURIComponent(selected)),
    enabled: active && !!data,
  });
  const impact = useQuery({
    queryKey: ["impact", selected, seq],
    queryFn: () => api("impact?id=" + encodeURIComponent(selected)),
    enabled: active && !!data,
  });
  function choose(id: string) {
    show(true);
    select(id);
    trace([]);
    near(false);
  }
  const destination =
    (inspect ? "inspect/" + scope + "/" : impactMode ? "impact/" : "") + focus;
  const prior = useRef(destination);
  useEffect(() => {
    if (active && prior.current !== destination) {
      prior.current = destination;
      setView(inspect ? "Relationships" : "Graph");
      centerOn(inspect || "");
      find(false);
      choose(focus);
      near(!focus.startsWith("platform/"));
      search("");
      set({});
    }
  }, [destination, active]);
  useEffect(() => {
    if (!data || !host.current || view !== "Graph") return;
    fail("");
    showCount("");
    let renderer: Sigma;
    try {
      renderer = new Sigma(data.graph, host.current, {
        allowInvalidContainer: true,
        labelFont: "system-ui",
        labelSize: 12,
        labelRenderedSizeThreshold: 8,
        labelDensity: 0.8,
        hideEdgesOnMove: data.graph.order > 2000,
        minCameraRatio: 0.008,
        maxCameraRatio: 3,
        defaultEdgeType: data.graph.order > 2000 ? "line" : "arrow",
      });
    } catch {
      fail(
        "WebGL renderer unavailable. Use the entity list to inspect the graph.",
      );
      return;
    }
    sigma.current = renderer;
    renderer.on("clickNode", ({ node }) => choose(node));
    renderer.once("afterRender", () =>
      showCount(data.graph.order + " nodes · " + data.graph.size + " edges"),
    );
    renderer.scheduleRefresh();
    return () => {
      renderer.kill();
      sigma.current = null;
    };
  }, [data, view]);
  const matches = useMemo(() => {
    if (!data) return [];
    const q = phrase.toLowerCase().trim();
    const { graph } = data;
    const neighbors =
      local && graph.hasNode(selected)
        ? new Set([selected, ...graph.neighbors(selected)])
        : null;
    const related = filters.relation ? new Set<string>() : null;
    if (related)
      graph.forEachEdge((_, attr, a, b) => {
        if (attr.kind === filters.relation) {
          related.add(a);
          related.add(b);
        }
      });
    return data.nodes.filter(
      (n) =>
        (!neighbors || neighbors.has(n.id)) &&
        (!related || related.has(n.id)) &&
        (!q || (n.id + " " + n.label).toLowerCase().includes(q)) &&
        (!filters.type || filters.type === n.type) &&
        (!filters.owner || filters.owner === n.owner) &&
        (!filters.version || filters.version === n.version) &&
        (!filters.unit || filters.unit === n.unit),
    );
  }, [data, phrase, filters, local, selected]);
  useEffect(() => turn(0), [matches]);
  useEffect(() => {
    const renderer = sigma.current;
    if (!renderer || !active || !data) return;
    const visible = new Set(matches.map((n) => n.id));
    const graph = data.graph;
    const neighbors = graph.hasNode(selected)
      ? new Set(graph.neighbors(selected))
      : new Set<string>();
    renderer.setSetting("nodeReducer", (id, node) => {
      if (id === selected && visible.has(id))
        return { ...node, forceLabel: true, size: 9, color: "#e46b18" };
      if (!visible.has(id)) return { ...node, hidden: true };
      if (matches.length < 15) return { ...node, size: 7, forceLabel: true };
      return neighbors.has(id) ? node : { ...node, color: node.color + "88" };
    });
    renderer.setSetting("edgeReducer", (id, edge) => {
      if (filters.relation && edge.kind !== filters.relation)
        return { ...edge, hidden: true };
      if (graph.order < 2000 && graph.hasExtremity(id, selected))
        return { ...edge, color: "#4777b4", size: 1.4 };
      return edge;
    });
    renderer.resize();
    renderer.scheduleRefresh();
  }, [active, data, matches, selected, path, filters, shown, view]);
  function clear() {
    set({});
    near(false);
    trace([]);
    search("");
    sigma.current?.getCamera().animatedReset();
  }
  const item = data?.byID.get(selected);
  const model = useQuery({
    queryKey: ["model", seq],
    queryFn: () => api("model"),
    enabled: active && seq !== undefined && view !== "Graph",
  });
  function switchView(next: string) {
    if (view === next) return;
    if (next === "Graph" && center) choose(center);
    if (view === "Graph")
      centerOn(
        !inspect && focus === selected && item?.type === "Platform"
          ? ""
          : selected,
      );
    find(false);
    setView(next);
  }
  const paths: string[][] = impact.data?.paths || [];
  return (
    <section
      className="explorer work"
      data-docked={shown}
      onKeyDown={(e) => {
        if (e.key === "Escape") find(false);
      }}
    >
      <aside className="filters" hidden={!finding}>
        <div className="dock">
          <span className="heading">Find entity</span>
          <button aria-label="Close filters" onClick={() => find(false)}>
            <X />
          </button>
        </div>
        <label className="search">
          <Search />
          <input
            ref={input}
            type="search"
            placeholder="Find entity"
            aria-label="Find entity"
            value={phrase}
            onChange={(e) => {
              search(e.target.value);
              trace([]);
            }}
          />
        </label>
        {Object.entries(fields).map(([key, title]) => (
          <label key={key}>
            {title}
            <select
              value={filters[key] || ""}
              onChange={(e) => {
                set({ ...filters, [key]: e.target.value });
                trace([]);
              }}
            >
              <option value="">All</option>
              {data?.choices[key].map((v) => (
                <option key={v} value={v}>
                  {key === "relation" ? verb(v) : v}
                </option>
              ))}
            </select>
          </label>
        ))}
        {data && (
          <>
            <h3 data-testid="matches">{matches.length} results</h3>
            {matches.slice(page * 30, page * 30 + 30).map((n) => (
              <button
                key={n.id}
                className={"row " + (selected === n.id ? "active" : "")}
                onClick={() => {
                  if (view === "Graph") choose(n.id);
                  else centerOn(n.id);
                  find(false);
                }}
              >
                <span style={{ color: colors[n.type] }}>●</span>
                {n.label}
                <small>{n.version}</small>
              </button>
            ))}
            {!!page && <button onClick={() => turn(page - 1)}>Previous</button>}
            {matches.length > (page + 1) * 30 && (
              <button onClick={() => turn(page + 1)}>Next</button>
            )}
          </>
        )}
      </aside>
      <header>
        Enterprise Explorer <ChevronRight /> <b>All entities</b>
        <div className="bar views">
          {["Graph", "Layers", "Relationships"].map((v) => (
            <button
              key={v}
              aria-pressed={v === view}
              className={v === view ? "active" : ""}
              onClick={() => switchView(v)}
            >
              {v}
            </button>
          ))}
        </div>
        {view === "Graph" && (
          <small data-testid="counts">{data && count}</small>
        )}
        <span className="spacer" />
        {view === "Graph" && (
          <div className="bar">
            <button
              aria-expanded={finding}
              className={
                finding || phrase || Object.values(filters).some(Boolean)
                  ? "active"
                  : ""
              }
              onClick={() => find(!finding)}
            >
              <SlidersHorizontal />
              Filters
            </button>
            <button onClick={clear}>
              <RotateCcw />
              Reset
            </button>
            <button
              className={local ? "active" : ""}
              onClick={() => {
                trace([]);
                near(!local);
              }}
            >
              Neighborhood
            </button>
          </div>
        )}
        {!shown && toggle}
      </header>
      <div className="canvas">
        {seq === undefined ? (
          <p>Waiting for a current projection…</p>
        ) : topologyQuery.error ? (
          <p role="alert">
            {topologyQuery.error.message}{" "}
            <button onClick={() => topologyQuery.refetch()}>Retry</button>
          </p>
        ) : !data ? (
          <p>Loading topology…</p>
        ) : error && view === "Graph" ? (
          <p role="alert">{error}</p>
        ) : null}
        {view !== "Graph" &&
          data &&
          (model.error ? (
            <p role="alert">{model.error.message}</p>
          ) : !model.data ? (
            <p>Loading architecture states…</p>
          ) : (
            <Perspectives
              view={view}
              data={data}
              model={model.data}
              center={center}
              setCenter={centerOn}
              shown={shown}
              toggle={toggle}
              open={onOpen}
              canOpen={canOpen}
              inspect={inspect}
              key={destination}
              scope={scope}
              seq={seq}
              active={active}
              platform={focus}
            />
          ))}
        {view === "Graph" && (
          <>
            <div
              ref={host}
              style={{
                position: "relative",
                flex: 1,
                minHeight: 0,
                display: path.length ? "none" : "block",
              }}
            />
            {path.length > 0 && data && (
              <article className="impact-chain">
                <header>
                  <b>Dependency path</b>
                  <span className="spacer" />
                  <button onClick={() => trace([])}>Clear path</button>
                </header>
                {[...path].reverse().map((id, i, ids) => {
                  const n = data.byID.get(id);
                  const link =
                    ids[i + 1] &&
                    data.graph
                      .outEdges(id, ids[i + 1])
                      .map((k) => data.graph.getEdgeAttributes(k))
                      .find((e) =>
                        [
                          "REQUIRES",
                          "INCLUDES",
                          "COMPRISES",
                          "SPECIALIZES",
                          "IMPLEMENTS",
                          "BINDS_TO",
                          "SPECIFIES",
                          "PROVIDES",
                        ].includes(e.kind),
                      );
                  return (
                    <div key={id}>
                      <button
                        aria-label={id}
                        disabled={!n || !canOpen(n)}
                        onClick={() => onOpen(id)}
                      >
                        <small>
                          {n?.type} · {n?.version}
                        </small>
                        <b>{n?.label}</b>
                        <code>{id}</code>
                      </button>
                      {link && (
                        <p>
                          ↓ {link.label} · {link.description}
                        </p>
                      )}
                    </div>
                  );
                })}
              </article>
            )}
          </>
        )}
      </div>
      {view === "Graph" && (
        <aside className="inspector" hidden={!shown}>
          <div className="dock">
            <span className="heading">Inspector</span>
            {toggle}
          </div>
          {item && (
            <>
              <h3>
                {item.type} · {item.version}
              </h3>
              <h2>{item.label}</h2>
              <code>{selected}</code>
              <p>{[item.unit, item.owner].filter(Boolean).join(" · ")}</p>
              {canOpen(item) && (
                <button className="primary" onClick={() => onOpen(selected)}>
                  Open structure <ArrowUpRight />
                </button>
              )}
              <details>
                <summary>Record details</summary>
                <pre>
                  {detail.error?.message ||
                    JSON.stringify(detail.data, null, 2)}
                </pre>
              </details>
              {data && data.graph.outDegree(selected) > 0 && (
                <details
                  open={item.type === "Resource" || item.type === "Platform"}
                >
                  <summary>
                    Outgoing relationships · {data.graph.outDegree(selected)}
                  </summary>
                  {data.graph.outEdges(selected).map((id) => {
                    const target = data.graph.target(id);
                    return (
                      <button
                        className="relation-row"
                        key={id}
                        onClick={() => choose(target)}
                      >
                        <small>
                          {data.graph.getEdgeAttribute(id, "label")}
                        </small>
                        {data.byID.get(target)?.label} ·{" "}
                        {data.byID.get(target)?.version}
                      </button>
                    );
                  })}
                </details>
              )}
              <h3>Impact paths</h3>
              {impact.error ? (
                <p role="alert">{impact.error.message}</p>
              ) : !impact.data ? (
                <p>Tracing…</p>
              ) : (
                <>
                  {impact.data.truncated && <p>Results truncated</p>}
                  {!paths.length && <p>No consumers</p>}
                  {paths.map((p) => (
                    <button
                      key={p.join("|")}
                      className={"row " + (p === path ? "active" : "")}
                      onClick={() => trace(p)}
                    >
                      {p.length === 2 ? "Direct" : "Transitive"} ·{" "}
                      {p.slice(1).join(" ← ")}
                    </button>
                  ))}
                </>
              )}
            </>
          )}
        </aside>
      )}
    </section>
  );
}
