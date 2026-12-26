import { useState } from "react";
import { ArrowRight, List, Network } from "lucide-react";
import type { Architecture, Edge, Finding, Review } from "./ContractDetail";
import { ImpactMap, type Exposure } from "./ImpactMap";
import "./contract-graph.css";

import { entityPath } from "./entity-path";
import { items } from "./start";
import { RelationGraph } from "./RelationGraph";
import { edgeKey, isAccess, isInformation, isReceived } from "./architecture";
import { Icon } from "./Orders";

export const recordURL = (key: string) => entityPath(key);
export const roadmapURL = (key: string) =>
  entityPath(key.split("#")[0], "roadmap") + "?view=Contracts";

export function DisplayToggle({
  graph,
  setGraph,
}: {
  graph: boolean;
  setGraph: (value: boolean) => void;
}) {
  return (
    <div className="cg-switch" role="group" aria-label="Display">
      <button aria-pressed={!graph} onClick={() => setGraph(false)}>
        <List />
        List
      </button>
      <button aria-pressed={graph} onClick={() => setGraph(true)}>
        <Network />
        Graph
      </button>
    </div>
  );
}

const pretty = (key: string) =>
  key.replaceAll("-", " ").replace(/^./, (s) => s.toUpperCase());
function sourceName(state: Architecture, key?: string) {
  if (!key) return;
  const [root, part] = key.split("#");
  const record = state.records[root];
  return part ? record?.specification.components?.[part]?.name : record?.name;
}
type Route<T> = {
  subject?: string;
  keys: string[];
  status: string;
  detail: string;
  item: T;
};
function Connected<T>({
  state,
  paths,
  selected,
  choose,
}: {
  state: Architecture;
  paths: Route<T>[];
  selected?: T;
  choose: (item: T, key: string, deselect: boolean) => void;
}) {
  const nodes = new Map<string, Exposure>();
  const byKey = new Map<string, Route<T>>();
  const [active, setActive] = useState("");
  for (const path of paths) {
    path.keys.forEach((key, i) => {
      const [root, part] = key.split("#");
      const owner = state.records[root];
      const name = sourceName(state, key) || pretty(part || key);
      const item: Exposure = nodes.get(key) || {
        id: key,
        kind: state.implementations[key]?.from
          ? "Binding"
          : part
            ? "Component"
            : owner?.kind || "Binding",
        name,
        parents: new Set(),
        reasons: new Set(),
        classification: "Potential",
      };
      nodes.set(key, item);
      if (i && key !== path.keys[i - 1]) item.parents.add(path.keys[i - 1]);
      const prev = byKey.get(key);
      if (
        !prev ||
        (path.subject === key && prev.subject !== key) ||
        (path.subject === key && path.status === "Blocked") ||
        (prev.status === "Retained" && path.status !== "Retained")
      )
        byKey.set(key, path);
      const route = byKey.get(key)!;
      const status = route.subject !== key ? "Context" : route.status;
      item.classification =
        status === "Blocked" || status === "Removed"
          ? "Direct"
          : status === "Exposed" || status === "Reassess"
            ? "Potential"
            : ["Context", "Retained", ""].includes(status)
              ? "Context"
              : "Changed";
      if (path.detail && key === path.subject) item.reasons.add(path.detail);
    });
  }
  const values = [...nodes.values()];
  const focused = values.find(
    (n) => n.id === active && byKey.get(n.id)?.item === selected,
  );
  return (
    <div className="pi cg-board">
      <ImpactMap
        items={values}
        selected={focused}
        select={(key) => {
          const deselect = focused?.id === key;
          setActive(deselect ? "" : key);
          choose(byKey.get(key)!.item, key, deselect);
        }}
        presentation={(node) => {
          const [root, part] = node.id.split("#");
          const record = state.records[root],
            selection = state.implementations[node.id];
          const source = sourceName(state, selection?.from);
          const pattern = state.records[selection?.blueprint];
          const path = byKey.get(node.id)!;
          const boundary = source || (part ? record?.name : record?.kind);
          const detail = [
            pattern && pattern.name + " · v" + pattern.version,
            record?.kind === "Blueprint" && "v" + record.version,
            selection?.allocation && pretty(selection.allocation),
            ...node.reasons,
          ]
            .filter(Boolean)
            .join(" · ");
          return {
            boundary: boundary || "Supporting infrastructure",
            detail,
            label:
              path.subject && path.subject !== node.id
                ? node.parents.size
                  ? "Context"
                  : "Change source"
                : path.status || node.kind,
            origin:
              node.classification === "Direct" ||
              node.classification === "Potential"
                ? "downstream"
                : record?.kind === "Platform"
                  ? "incorporated"
                  : "local",
          };
        }}
      />
    </div>
  );
}

export function FindingGraph({
  state,
  items,
  choose,
  selected,
}: {
  state: Architecture;
  items: Finding[];
  choose: (item: Finding, key?: string, deselect?: boolean) => void;
  selected?: Finding;
}) {
  // Keep the two sides of a publisher handoff distinct. Both lead to the
  // Information, never to a fictitious binding between publishers.
  const roles = new Map<string, string>();
  for (const { information, before, after } of items) {
    if (!information) continue;
    for (const key of before?.publishers || [])
      roles.set(
        key,
        after?.publishers?.includes(key)
          ? "Retained publisher"
          : "Previous publisher",
      );
    for (const key of after?.publishers || [])
      if (!before?.publishers?.includes(key))
        roles.set(key, "Proposed publisher");
  }
  const paths = items.flatMap((item) => {
    const route = {
      subject: item.subject,
      status: item.status,
      detail: roles.get(item.subject) || "",
      item,
    };
    const { information } = item;
    if (information && item.before) {
      const publishers = new Set<string>([
        ...(item.before?.publishers || []),
        ...(item.after?.publishers || []),
      ]);
      return [...publishers].map((publisher) => ({
        ...route,
        keys: [publisher, information, item.subject],
      }));
    }
    // The API returns consumer → provider. Impact reads in the opposite direction.
    const keys = item.path?.length ? [...item.path] : [item.subject];
    if (item.status !== "Dependency") keys.reverse();
    return [{ ...route, keys }];
  });
  return (
    <Connected
      state={state}
      paths={paths}
      selected={selected}
      choose={choose}
    />
  );
}

const lenses = [
  "Implementations",
  "Functional",
  "Bindings",
  "Connectivity",
] as const;
const modes = ["Changes", "Current", "Target"] as const;
type Lens = (typeof lenses)[number];
type Mode = (typeof modes)[number];
function edgeGroup(edge: Edge, lens: Lens) {
  if (lens === "Bindings")
    return edge.type === "BINDS_TO" && !edge.to.startsWith("Blueprint/");
  if (lens === "Connectivity") return isAccess(edge);
  if (lens === "Functional")
    return (
      edge.from.includes("#") &&
      ["REQUIRES", "PROVIDES"].includes(edge.type) &&
      !edge.to.startsWith("Policy/")
    );
  return (
    (edge.type === "BINDS_TO" &&
      (edge.to.startsWith("Blueprint/") ||
        ["provider", "from"].includes(edge.properties?.field))) ||
    (edge.from.startsWith("Platform/") && edge.type === "INCLUDES")
  );
}
const caption = (e: Edge, state: Architecture, lens: Lens) => {
  const p = e.properties;
  if (lens === "Connectivity" && isAccess(e) && p?.access === "ingress")
    return "Routes to";
  if (e.type === "BINDS_TO")
    return [
      p?.allocation ||
        p?.access ||
        (p?.requirement &&
        !p.requirement.includes("/") &&
        !p?.capabilities?.length
          ? p.requirement
          : "") ||
        (p?.capabilities?.length ? "" : "Binds to"),
      ...(p?.capabilities || []).map(
        (k: string) => state.records[k]?.name || k,
      ),
    ]
      .filter(Boolean)
      .join(" · ");
  if (isInformation(e)) {
    if (p?.field === "manages")
      return p.role ? "Manages · " + p.role : "Manages";
    const via = p?.via?.split("#");
    const delivery =
      via && state.records[via[0]]?.specification.components?.[via[1]]?.name;
    return (
      (isReceived(e) ? "Required by" : "Provides") +
      (delivery ? " via " + delivery : "")
    );
  }
  if (e.type === "REQUIRES" && p?.capabilities?.length)
    return p.capabilities
      .map((key: string) => state.records[key]?.name || key)
      .join(" · ");
  if (e.type === "REQUIRES" && p?.access) return "Requires " + p.access;
  return pretty(e.type.toLowerCase());
};

type Path = {
  from: string;
  to: string;
  caption: string;
  status: string;
  edge: Edge;
};
function routes(review: Review, lens: Lens, mode: Mode) {
  const before = review.beforeEdges || [],
    next = review.edges;
  // Limit each state independently to the changed subjects and their direct
  // neighbors. A provider is context, never a bridge to unrelated tenants.
  function index(edges: Edge[]) {
    const subjects = new Set<string>(
      review.changes.map((ch) => ch.key.split("|")[0]),
    );
    for (const key of review.contract.specification.scopes || [])
      subjects.add(key);
    const touches = (key: string) =>
      subjects.has(key) || subjects.has(key.split("#")[0]);
    for (const e of edges)
      if (
        e.type === "INCLUDES" &&
        subjects.has(e.from) &&
        e.to.startsWith("Application/")
      )
        subjects.add(e.to);
    const neighbors = new Set(
      edges.filter((e) => touches(e.from)).map((e) => e.to),
    );
    const selected = new Map<string, Edge>();
    const all = new Map<string, Edge>();
    for (const e of edges) {
      if (!edgeGroup(e, lens)) continue;
      const key = [
        e.from,
        e.type,
        e.to,
        e.properties?.field,
        e.properties?.requirement,
        e.properties?.via,
        e.properties?.role,
        e.properties?.target,
      ].join("|");
      all.set(key, e);
      if (
        touches(e.from) ||
        touches(e.to) ||
        neighbors.has(e.from) ||
        (isInformation(e) && neighbors.has(e.to))
      )
        selected.set(key, e);
    }
    return { selected, all };
  }
  const old = index(before),
    plan = index(next);
  const display =
    mode === "Current"
      ? old.selected
      : mode === "Target"
        ? plan.selected
        : new Map([...old.selected, ...plan.selected]);
  const rows: Path[] = [];
  for (const [key, visible] of display) {
    // A dependency can enter or leave the view without being created or
    // removed. Compare its identity against the complete state on each side.
    const a = old.all.get(key),
      b = plan.all.get(key),
      e = mode === "Changes" && b ? b : visible;
    const changed = review.changes.some(
      (ch) =>
        ch.section === "implementations" &&
        ch.key === e.from &&
        e.type === "BINDS_TO" &&
        lens === "Implementations",
    );
    const status =
      mode !== "Changes"
        ? ""
        : !a
          ? "Added"
          : !b
            ? "Removed"
            : changed ||
                JSON.stringify(a.properties) !== JSON.stringify(b.properties)
              ? "Changed"
              : "Retained";
    const label =
      a &&
      b &&
      mode === "Changes" &&
      caption(a, review.target, lens) !== caption(b, review.target, lens)
        ? caption(a, review.target, lens) +
          " → " +
          caption(b, review.target, lens)
        : caption(e, review.target, lens);
    // Traffic direction never changes the underlying provider selection.
    const reverse =
      isReceived(e) ||
      (lens === "Connectivity" && e.properties?.access === "ingress");
    const keys = reverse ? [e.to, e.from] : [e.from, e.to];
    rows.push({
      from: keys[0],
      to: keys[1],
      caption: label,
      status,
      edge: e,
    });
  }
  if (mode === "Changes" && lens === "Functional") {
    // Keep the changed exchange, its existing providers and consumers, and
    // comparable calls by the same client. Current and Target show full context.
    const delta = rows.filter((r) => r.status !== "Retained");
    if (delta.length) {
      const offerings = new Set(delta.map((r) => r.edge.to));
      return delta.concat(
        rows.filter(
          ({ edge, status }) =>
            status === "Retained" &&
            ((offerings.has(edge.to) && edge.properties?.field !== "manages") ||
              (edge.properties?.access &&
                delta.some(
                  ({ edge: change }) =>
                    change.from === edge.from &&
                    change.properties?.access === edge.properties?.access,
                ))),
        ),
      );
    }
  }
  return rows.sort(
    (a, b) => Number(a.status === "Retained") - Number(b.status === "Retained"),
  );
}

export function ContractGraph({
  review,
  select,
  selected,
}: {
  review: Review;
  select?: (
    e?: Edge,
    key?: string,
    state?: Architecture,
    edges?: Edge[],
    nodeSelection?: boolean,
  ) => void;
  selected?: Edge;
}) {
  const [lens, setLens] = useState<Lens>(
    review.changes.length &&
      review.changes.every(
        (change) => change.section === "logical" && change.key.includes("#"),
      )
      ? "Functional"
      : "Implementations",
  );
  const [mode, setMode] = useState<Mode>("Changes");
  const [focus, setFocus] = useState<Edge>();
  const rows = routes(review, lens, mode);
  const current =
    review.contract.lifecycle?.status === "Released"
      ? review.beforeRelease || review.current
      : review.current;
  const state = mode === "Current" ? current : review.target;
  const [selection, setSelection] = useState("");
  const active = select ? selected : focus;
  const highlighted =
    active && rows.some((row) => row.edge === active) ? selection : "";
  function choose(edge: Edge, id: string, node?: string) {
    const off = highlighted === id;
    setSelection(off ? "" : id);
    const value = off ? undefined : edge;
    const before = mode === "Current" || !review.edges.includes(edge);
    select?.(
      value,
      off ? undefined : node || edge.from,
      off ? undefined : before ? current : review.target,
      before ? review.beforeEdges : review.edges,
      !!node,
    );
    setFocus(value);
  }
  function card(id: string, adjacent: boolean) {
    const key = id;
    const [root, part] = key.split("#");
    const record = state.records[root] || current.records[root];
    const component =
      part &&
      (record?.specification.components?.[part] ||
        current.records[root]?.specification.components?.[part]);
    const impl =
      lens !== "Functional" &&
      (state.implementations[key] || current.implementations[key]);
    const pattern = impl ? state.records[impl.blueprint] : undefined;
    const name =
      component?.name || (part ? pretty(part) : record?.name) || pretty(key);
    const detail = impl
      ? pattern?.name ||
        (impl.allocation && pretty(impl.allocation)) ||
        sourceName(state, impl.provider) ||
        (impl.provider ? pretty(impl.provider.split("#").at(-1)) : "Binding")
      : part
        ? record?.name
        : record?.version
          ? "v" + record.version
          : record?.kind;
    const row =
      rows.find((r) => r.edge.from === id && r.status !== "Removed") ||
      rows.find((r) => r.edge.from === id) ||
      rows.find((r) => r.edge.to === id)!;
    return (
      <button
        className="pi-node mx-card"
        data-related={adjacent}
        aria-pressed={highlighted === id}
        data-category={impl ? "implementation" : record?.kind}
        title={name + " · " + detail}
        onClick={() => choose(row.edge, id, id)}
      >
        <Icon
          name={
            pattern?.metadata?.icon ||
            record?.metadata?.icon ||
            (record?.kind === "Information"
              ? "file"
              : impl
                ? "server"
                : "component")
          }
        />
        <span className="mx-text">
          <strong>{name}</strong>
          <small>{detail}</small>
        </span>
      </button>
    );
  }
  return (
    <div className="cg-map">
      <div className="cg-switch" role="group" aria-label="Architecture state">
        {modes.map((name) => (
          <button
            key={name}
            aria-pressed={name === mode}
            onClick={() => {
              if (name === mode) return;
              setMode(name);
              setFocus(undefined);
              select?.();
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="cg-switch" role="group" aria-label="Relationship lens">
        {lenses.map((name) => (
          <button
            key={name}
            aria-pressed={name === lens}
            onClick={() => {
              if (name === lens) return;
              setLens(name);
              setFocus(undefined);
              select?.();
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {!rows.length ? (
        <p>No matching relationships in this scope.</p>
      ) : (
        <div className="cg-board mx">
          <RelationGraph
            key={lens + mode}
            label={lens + " · " + mode}
            selected={highlighted}
            edges={rows.map(({ edge, ...rest }) => ({
              ...rest,
              key: edgeKey(edge),
              type: edge.type,
            }))}
            renderNode={card}
            onEdge={(id) =>
              choose(rows.find((r) => edgeKey(r.edge) === id)!.edge, id)
            }
          />
        </div>
      )}
      {active && highlighted && (
        <div className="cg-links">
          {[active.from, active.to]
            .filter((k) => items[k])
            .map((k) => (
              <a key={k} href={recordURL(k)}>
                {items[k]?.name || k} <ArrowRight />
              </a>
            ))}
        </div>
      )}
    </div>
  );
}
