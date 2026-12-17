import { useState, useMemo, useEffect, useRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Box,
  ChevronRight,
  Database,
  FileText,
  Layers,
  Network,
  Search,
  Users,
  Workflow,
} from "lucide-react";
import { api } from "./data";
import type { Entity, Link } from "./Explorer";
import AwsIcon from "./AwsIcon";

type State = {
  id: string;
  label: string;
  root: string;
  nodes: string[];
  edges: string[];
};
type Model = {
  dictionary: Record<
    string,
    { forward: string; reverse: string; family: string }
  >;
  contexts: State[];
};
type Props = {
  view: string;
  center: string;
  setCenter: (id: string) => void;
  shown: boolean;
  toggle: ReactNode;
  open: (id: string) => void;
  canOpen: (n: Entity) => boolean;
  inspect?: string;
  scope?: string;
  seq?: number;
  active: boolean;
  platform: string;
  data: { nodes: Entity[]; edges: Link[]; byID: Map<string, Entity> };
  model: Model;
};

const perspectives: Record<string, string[]> = {
  "All architecture": [],
  Information: ["PRODUCES", "CONSUMES", "BINDS_TO"],
  Implementation: [
    "INCLUDES",
    "REQUIRES",
    "IMPLEMENTS",
    "PROVIDES",
    "SPECIALIZES",
    "BINDS_TO",
    "COMPRISES",
  ],
  Workflow: ["PERFORMS", "COMPRISES", "PROVIDES", "INCLUDES", "REQUIRES"],
  Connectivity: ["CONNECTS_TO"],
  History: ["DERIVED_FROM", "REVISION_OF"],
};
const layerIcons = {
  Business: Users,
  Application: Workflow,
  Contract: FileText,
  Information: Database,
  Blueprint: Layers,
  Implementation: Box,
  Infrastructure: Network,
};
function icon(n: Entity) {
  const Icon = layerIcons[n.layer as keyof typeof layerIcons] || Box;
  const aws =
    n.icon ||
    (/auto scaling/i.test(n.label)
      ? "asg"
      : /aurora/i.test(n.label)
        ? "aurora"
        : /private api|public web|private worker/i.test(n.label)
          ? "ec2"
          : /^(Compute|Storage|Database)$/.test(n.label)
            ? n.label
            : "");
  return aws ? <AwsIcon name={aws} size={21} /> : <Icon />;
}

const typeName = (n: Entity) => n.type.replace(/([a-z])([A-Z])/g, "$1 $2");
const name = (n: Entity) => [n.label, n.version].filter(Boolean).join(" · ");
const history = (e: Link) => perspectives.History.includes(e.type);
const matches = (n: Entity, q: string) =>
  [n.label, n.id, n.type, n.owner, n.unit, n.version]
    .join(" ")
    .toLowerCase()
    .includes(q);
function via(path: string[], byID: Map<string, Entity>) {
  const component = path
    .map((key) => byID.get(key))
    .find((n) => n?.type === "Component");
  return component && path.length > 2 ? " · via " + component.label : "";
}
function initial({ inspect, scope, center, platform, model }: Props) {
  if (scope || inspect) return scope || "";
  const states = model.contexts;
  const hybrid = states.find((c) => c.id === "orders@hybrid");
  if (center)
    return hybrid?.nodes.includes(center)
      ? hybrid.id
      : states.find((c) => c.nodes.includes(center))?.id || "";
  const local = states.filter((c) => c.nodes.includes(platform));
  return (
    (
      local.find((c) => c === hybrid) ||
      local.find((c) => c.id === "transaction@target") ||
      local[0] ||
      hybrid
    )?.id || ""
  );
}

export default function Perspectives(props: Props) {
  const {
    model,
    data,
    view,
    center,
    setCenter,
    open,
    canOpen,
    seq,
    active,
    shown,
    toggle,
  } = props;
  const [scope, changeScope] = useState(() => initial(props));
  const [lens, filter] = useState("All architecture");
  const [query, search] = useState("");
  const [trail, record] = useState<string[]>([]);
  const [page, turn] = useState(0);
  const state = model.contexts.find((c) => c.id === scope);
  const layers = view === "Layers";
  const q = query.trim().toLowerCase();
  const [nodes, edges] = useMemo(() => {
    if (!state) return [data.nodes, data.edges] as const;
    const n = new Set(state.nodes),
      e = new Set(state.edges);
    return [
      data.nodes.filter((x) => n.has(x.id)),
      data.edges.filter(
        (x) => e.has(x.id) && n.has(x.source) && n.has(x.target),
      ),
    ] as const;
  }, [data, state]);
  const allowed = useMemo(() => new Set(nodes.map((n) => n.id)), [nodes]);
  const links = useMemo(
    () =>
      edges.filter((e) =>
        lens === "All architecture"
          ? !history(e)
          : lens === "Information"
            ? e.type === "PRODUCES" ||
              e.type === "CONSUMES" ||
              (["INCLUDES", "BINDS_TO"].includes(e.type) &&
                data.byID.get(e.source)?.type === "InformationObject")
            : perspectives[lens].includes(e.type),
      ),
    [edges, lens, data],
  );
  const participants = useMemo(
    () => new Set(links.flatMap((e) => [e.source, e.target])),
    [links],
  );
  const id =
    [
      center,
      state?.root,
      "application/orders",
      "information/order-record@3.1.0",
      links[0]?.source,
    ].find(
      (s): s is string =>
        !!s &&
        allowed.has(s) &&
        (lens === "All architecture" || participants.has(s)),
    ) || (allowed.has(center) ? center : nodes[0]?.id || "");
  const item = data.byID.get(id);
  const adjacent = links.filter((e) => e.source === id || e.target === id);
  const others = new Set(
    adjacent.map((e) => (e.source === id ? e.target : e.source)),
  );
  const results = nodes.filter(
    (n) =>
      matches(n, q) &&
      (lens === "All architecture"
        ? n.layer !== "History"
        : participants.has(n.id)),
  );
  const impact = useQuery<{ paths: string[][]; truncated: boolean }>({
    queryKey: ["scoped-impact", seq, scope, id],
    queryFn: () =>
      api(
        "impact?id=" +
          encodeURIComponent(id) +
          "&context=" +
          encodeURIComponent(scope),
      ),
    enabled:
      active && !!id && shown && lens !== "History" && (!scope || !!state),
  });
  const detail = useQuery({
    queryKey: ["detail", id],
    queryFn: () => api("detail?id=" + encodeURIComponent(id)),
    enabled: active && !!id && shown,
  });
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    body.current?.scrollTo(0, 0);
  }, [view, id, scope, lens]);
  useEffect(() => {
    if (id && id !== center) setCenter(id);
  }, [id, center]);
  if (scope && !state)
    return (
      <p role="alert">
        This architecture state is unavailable.{" "}
        <button onClick={() => changeScope("")}>Show all states</button>
      </p>
    );
  function select(next: string) {
    if (next !== id) record([...trail, id].slice(-12));
    setCenter(next);
    search("");
    turn(0);
  }
  function card(n: Entity, e?: Link, showVerb = false) {
    return (
      <button
        key={e?.id || n.id}
        className="entity-card"
        data-entity={n.id}
        title={n.id}
        aria-pressed={n.id === id}
        data-linked={others.has(n.id)}
        onClick={() => select(n.id)}
      >
        {icon(n)}
        <span>
          <small>{[typeName(n), n.version].filter(Boolean).join(" · ")}</small>
          <b>{n.label}</b>
          {e && showVerb && (
            <small>
              {
                model.dictionary[e.type]?.[
                  e.source === id ? "forward" : "reverse"
                ]
              }
            </small>
          )}
          {e?.label && !showVerb && <small>{e.label}</small>}
        </span>
        {n.id !== id && <ChevronRight />}
      </button>
    );
  }
  const groups = new Map<
    string,
    { label: string; reverse: boolean; links: Link[] }
  >();
  for (const e of adjacent) {
    const reverse = e.target === id;
    const k = e.type + reverse;
    if (!groups.has(k))
      groups.set(k, {
        label:
          model.dictionary[e.type]?.[reverse ? "reverse" : "forward"] || e.type,
        reverse,
        links: [],
      });
    groups.get(k)!.links.push(e);
  }
  function relationships(compact: boolean) {
    return (
      <div className={compact ? "linked-list" : "relationship-grid"}>
        {Array.from(groups, ([key, g]) => (
          <section key={key}>
            <h3>
              {g.reverse ? <ArrowLeft /> : <ArrowRight />}
              {g.label} · {g.links.length}
            </h3>
            {g.links
              .slice(0, 60)
              .map((e) =>
                card(data.byID.get(g.reverse ? e.source : e.target)!, e),
              )}
            {g.links.length > 60 && (
              <p>First 60 shown. Choose a state to narrow the list.</p>
            )}
          </section>
        ))}
        {!groups.size && <p>No direct relationships in this perspective.</p>}
      </div>
    );
  }
  const byLayer = new Map<string, Entity[]>();
  for (const n of results) {
    const key = n.layer || "Other";
    if (!byLayer.has(key)) byLayer.set(key, []);
    byLayer.get(key)!.push(n);
  }
  const order = [
    ...Object.keys(layerIcons),
    ...Array.from(byLayer.keys()).filter((k) => !(k in layerIcons)),
  ];
  const priority = (n: Entity) => (n.id === id ? 0 : others.has(n.id) ? 1 : 2);
  const producers = adjacent.filter(
    (e) => e.type === "PRODUCES" && e.target === id,
  );
  const consumers = adjacent.filter(
    (e) => e.type === "CONSUMES" && e.target === id,
  );
  const flow = producers.length > 0 && consumers.length > 0;
  return (
    <>
      <div className="perspectives">
        <div className="perspective-tools">
          <label>
            Architecture state
            <select
              aria-label="Architecture state"
              value={scope}
              onChange={(e) => {
                changeScope(e.target.value);
                record([]);
                search("");
                turn(0);
              }}
            >
              <option value="">All states</option>
              {model.contexts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Perspective
            <select
              aria-label="Perspective"
              value={lens}
              onChange={(e) => {
                filter(e.target.value);
                record([]);
                search("");
                turn(0);
              }}
            >
              {Object.keys(perspectives).map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="search">
            <Search />
            <input
              aria-label="Search architecture"
              placeholder="Find by name, ID or owner"
              type="search"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                turn(0);
              }}
            />
          </label>
        </div>
        <div className="trail">
          {trail.slice(-4).map((key, i, a) => (
            <span key={i}>
              <button
                onClick={() => {
                  setCenter(key);
                  record(trail.slice(0, trail.length - a.length + i));
                  search("");
                }}
              >
                {data.byID.get(key)?.label}
              </button>
              <ChevronRight />
            </span>
          ))}
          <strong>{item && name(item)}</strong>
        </div>
        <div
          ref={body}
          className="perspective-body"
          data-testid={layers ? "layers" : "relationships"}
        >
          {q ? (
            <>
              <h3>{results.length} results</h3>
              <div className="entity-results">
                {results.slice(page * 40, page * 40 + 40).map((n) => card(n))}
              </div>
              {page > 0 && (
                <button onClick={() => turn(page - 1)}>Previous</button>
              )}
              {results.length > (page + 1) * 40 && (
                <button onClick={() => turn(page + 1)}>Next</button>
              )}
            </>
          ) : !item ? (
            <p>No entities in this state.</p>
          ) : (
            <>
              {flow && (
                <div className="information-flow">
                  <div>
                    {producers.map((e) => card(data.byID.get(e.source)!))}
                  </div>
                  <ArrowRight />
                  {card(item)}
                  <ArrowRight />
                  <div>
                    {consumers.map((e) => card(data.byID.get(e.source)!))}
                  </div>
                </div>
              )}
              {layers ? (
                <div className="layer-list" key={id + scope + lens}>
                  {order.map((layer) => {
                    const rows = byLayer.get(layer);
                    if (!rows) return null;
                    rows.sort(
                      (a, b) =>
                        priority(a) - priority(b) ||
                        a.label.localeCompare(b.label),
                    );
                    return (
                      <details className="architecture-layer" open key={layer}>
                        <summary>
                          {layer} · {rows.length}
                        </summary>
                        <div className="lane">
                          {rows
                            .slice(0, 50)
                            .map((n) =>
                              card(
                                n,
                                id === n.id
                                  ? undefined
                                  : adjacent.find(
                                      (e) =>
                                        e.source === n.id || e.target === n.id,
                                    ),
                                true,
                              ),
                            )}
                          {rows.length > 50 && (
                            <p>First 50 shown. Search for any entity.</p>
                          )}
                        </div>
                      </details>
                    );
                  })}
                  {!results.length && (
                    <p>No entities match this perspective.</p>
                  )}
                </div>
              ) : (
                relationships(false)
              )}
            </>
          )}
        </div>
      </div>
      <aside className="inspector" hidden={!shown} key={id + scope}>
        <div className="dock">
          <span className="heading">Inspector</span>
          {toggle}
        </div>
        {item && (
          <>
            <h3>
              {item.layer} · {typeName(item)}
            </h3>
            <h2>{name(item)}</h2>
            <code>{id}</code>
            <p>{[item.unit, item.owner].filter(Boolean).join(" · ")}</p>
            {canOpen(item) && (
              <button className="primary" onClick={() => open(id)}>
                Open structure <ArrowUpRight />
              </button>
            )}
            <details>
              <summary>Record details</summary>
              <pre>
                {detail.error?.message || JSON.stringify(detail.data, null, 2)}
              </pre>
            </details>
            {layers && relationships(true)}
            {lens !== "History" && (
              <>
                <h3>Impact paths</h3>
                {impact.error ? (
                  <p role="alert">{impact.error.message}</p>
                ) : !impact.data ? (
                  <p>Tracing…</p>
                ) : (
                  <>
                    {impact.data.truncated && <p>Results truncated</p>}
                    {!impact.data.paths.length && (
                      <p>No impact paths in this view</p>
                    )}
                    {impact.data.paths.map((p) => (
                      <details key={p.join("|")} className="model-path">
                        <summary>
                          {p.length === 2 ? "Direct" : "Transitive"} ·{" "}
                          {data.byID.get(p.at(-1)!)?.label || p.at(-1)}
                          {via(p, data.byID)}
                        </summary>
                        {[...p].reverse().map((key, i) => (
                          <div key={key}>
                            {i > 0 && "↓ "}
                            <button
                              onClick={() => select(key)}
                              disabled={!allowed.has(key)}
                            >
                              {data.byID.get(key)
                                ? name(data.byID.get(key)!)
                                : key}
                              <small>{key}</small>
                            </button>
                          </div>
                        ))}
                      </details>
                    ))}
                  </>
                )}
              </>
            )}
          </>
        )}
      </aside>
    </>
  );
}
