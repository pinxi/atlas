import { useLayoutEffect, useState, useRef, useId } from "react";
import { Plus, Minus, Scan, ChevronDown } from "lucide-react";
import { Icon } from "./Orders";
import type { DNode, DEdge } from "./data-model";
import "./data-graph.css";

type Props = {
  nodes: DNode[];
  edges: DEdge[];
  matches: string[];
  selection: string;
  onSelect: (key: string) => void;
  onEdge: (edge: DEdge) => void;
  expanded: string[];
  onExpand?: (key: string) => void;
  layout: string;
  grouping: string;
  anchor?: string;
  levels?: string[][];
  explore?: (key: string) => void;
};
type Tile = { x: number; y: number; id: string; rows: DNode[] };
const W = 196,
  H = 76;
const ranks = [
  "Contract",
  "Platform",
  "Application",
  "Component",
  "Binding",
  "Information",
  "Blueprint",

  "Product Capability",
  "Policy",
].map((s) => s.split(" "));
const icons: Record<string, string> = {
  Binding: "component",

  Product: "box",
  Capability: "group",
  Blueprint: "box",
  Information: "file",
  Policy: "file",
};
const colors: Record<string, string> = {
  BINDS_TO: "#158071",
  SCOPES: "#7658a7",
  REQUIRES: "#9a5a12",
  PROVIDES: "#8262b6",
  INCLUDES: "#4675bd",
};
const color = (r: string) => colors[r] || "#647994";
const verb = (r: string) =>
  r[0] + r.slice(1).toLowerCase().replaceAll("_", " ");

function position(
  nodes: DNode[],
  matches: Set<string>,
  layout: string,
  grouping: string,
  opened: string[],
  levels?: string[][],
) {
  const groups = new Map<string, DNode[]>();
  for (const n of nodes) {
    const k = !n.version ? n.key : n.key.slice(0, n.key.lastIndexOf("/"));
    groups.set(k, [...(groups.get(k) || []), n]);
  }
  const tiles: Tile[] = [],
    refs = new Map<string, Tile>();
  for (const [id, members] of groups) {
    const split =
      grouping === "revisions" ||
      opened.includes(id) ||
      (grouping === "adaptive" && members.some((n) => matches.has(n.key)));
    for (const rows of split ? members.map((m) => [m]) : [members]) {
      const t = { id, rows, x: 0, y: 0 };
      tiles.push(t);
      for (const m of rows) refs.set(m.key, t);
    }
  }
  const rank = (t: Tile) =>
    levels
      ? levels.findIndex((keys) => keys.includes(t.rows[0].key))
      : ranks.findIndex((a) => a.includes(t.rows[0].kind));
  const cols = [...new Set(tiles.map(rank))]
    .sort((a, b) => a - b)
    .map((i) =>
      tiles
        .filter((t) => rank(t) === i)
        .sort(
          (a, b) =>
            a.rows[0].kind.localeCompare(b.rows[0].kind) ||
            a.rows[0].name.localeCompare(b.rows[0].name),
        ),
    );
  const max = Math.max(1, ...cols.map((c) => c.length));
  cols.forEach((col, x) =>
    col.forEach((t, i) => {
      const y = i + (max - col.length) / 2;
      t.x = layout === "layered" ? y * 224 : x * 302;
      t.y = layout === "layered" ? x * (levels ? 143 : 164) : y * 130;
    }),
  );
  if (layout === "network") {
    const order = cols
      .flat()
      .sort(
        (a, b) =>
          Number(matches.has(b.rows[0].key)) -
          Number(matches.has(a.rows[0].key)),
      );
    if (order.length) order[0].x = order[0].y = 0;
    for (let r = 1, j = 1; j < order.length; r++) {
      const n = Math.min(6 * r, order.length - j);
      for (let i = 0; i < n; i++, j++) {
        const angle = (2 * Math.PI * (i + 0.5)) / n;
        order[j].x = 280 * r * Math.cos(angle);
        order[j].y = 155 * r * Math.sin(angle);
      }
    }
  }
  const left = Math.min(...tiles.map((t) => t.x)),
    top = Math.min(...tiles.map((t) => t.y));
  for (const t of tiles) {
    t.x += 32 - left;
    t.y += 32 - top;
  }
  return {
    tiles,
    refs,
    w: Math.max(0, ...tiles.map((t) => t.x)) + W + 64,
    h: Math.max(0, ...tiles.map((t) => t.y)) + H + 64,
  };
}

type Camera = { x: number; y: number; zoom?: number; opened: string[] };
function camera(key: string): Camera {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) || "null");
    if (value && Array.isArray(value.opened)) return value;
  } catch {
    // The graph remains usable with storage disabled.
  }
  return { x: 0, y: 0, opened: [] };
}

function contextLabel(node: DNode) {
  const [owner, child] = node.key.split("#");
  if (!child) return node.version ? "v" + node.version : node.kind;
  return owner.split("/").slice(-1)[0];
}

function TypeBrowser({
  nodes,
  explore,
  showAll,
}: {
  nodes: DNode[];
  explore: (key: string) => void;
  showAll: () => void;
}) {
  const [search, setSearch] = useState("");
  const groups = new Map<string, DNode[]>();
  const q = search.toLowerCase().trim();
  for (const n of nodes) {
    if (q && !(n.name + " " + n.key).toLowerCase().includes(q)) continue;
    if (!groups.has(n.kind)) groups.set(n.kind, []);
    groups.get(n.kind)!.push(n);
  }
  return (
    <div className="dg-browser">
      <header>
        <b>{nodes.length} nodes by type</b>
        <input
          type="search"
          aria-label="Find a graph node"
          placeholder="Find a node by name or ID"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button onClick={showAll}>Show full graph</button>
      </header>
      <p>
        Open a type, then select a node to explore its neighborhood within the
        current scope.
      </p>
      {!groups.size && <p role="status">No nodes match this search.</p>}
      <div>
        {[...groups]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([kind, rows]) => (
            <details key={kind + (q ? "-search" : "")} open={!!q}>
              <summary>
                {kind.replace(/([a-z])([A-Z])/g, "$1 $2")} · {rows.length}
              </summary>
              {rows.map((n) => (
                <button
                  key={n.key}
                  title={n.key}
                  onClick={() => explore(n.key)}
                >
                  <b>{n.name}</b>
                  <small>{n.key}</small>
                </button>
              ))}
            </details>
          ))}
      </div>
    </div>
  );
}

export function DataGraph(props: Props) {
  const params = new URLSearchParams(location.hash.split("?")[1]);
  params.delete("select");
  params.delete("edge");
  params.delete("display");
  if (props.levels) params.set("view", "impact");
  if (props.anchor) params.set("center", props.anchor);
  params.set("layout", props.layout);
  params.set("grouping", props.grouping);
  const cameraKey = "atlas.graph." + params;
  const [full, setFull] = useState("");
  const grouped = !!props.explore && props.nodes.length >= 100;
  if (grouped && props.explore && !props.selection && full !== cameraKey)
    return (
      <TypeBrowser
        key={cameraKey}
        nodes={props.nodes}
        explore={props.explore}
        showAll={() => setFull(cameraKey)}
      />
    );
  return (
    <Canvas
      key={cameraKey}
      cameraKey={cameraKey}
      {...props}
      browse={grouped && !props.selection ? () => setFull("") : undefined}
    />
  );
}

function Canvas({
  explore,
  browse,
  cameraKey,
  nodes,
  edges,
  matches,
  selection,
  onSelect,
  onEdge,
  expanded,
  anchor,
  levels,
  onExpand,
  layout,
  grouping,
}: Props & { cameraKey: string; browse?: () => void }) {
  const [saved] = useState(() => camera(cameraKey));
  const [opened, setOpened] = useState(saved.opened);
  const [size, resize] = useState([900, 520]);
  const [zoom, setZoom] = useState(saved.zoom);
  const [hover, focus] = useState("");
  const [hot, setHot] = useState("");
  const [menu, setMenu] = useState("");
  const id = useId().replaceAll(":", "");
  const frame = useRef<HTMLDivElement>(null),
    drag = useRef<number[]>([]);
  const match = new Set(matches);
  const { tiles, refs, w, h } = position(
    nodes,
    match,
    layout,
    grouping,
    opened,
    levels,
  );
  const fit = Math.min(1.16, size[0] / w, size[1] / h);
  const scale =
    zoom ??
    Math.min(1.03, Math.max(anchor && tiles.length <= 6 ? 0.5 : 0.68, fit));
  useLayoutEffect(() => {
    const el = frame.current!;
    const observer = new ResizeObserver(() =>
      resize([el.clientWidth, el.clientHeight]),
    );
    observer.observe(el);
    resize([el.clientWidth, el.clientHeight]);
    el.scrollTo(saved.x, saved.y);
    return () => observer.disconnect();
  }, []);
  const saveCamera = () => {
    const el = frame.current;
    if (!el) return;
    try {
      sessionStorage.setItem(
        cameraKey,
        JSON.stringify({ x: el.scrollLeft, y: el.scrollTop, opened, zoom }),
      );
    } catch {
      // Storage may be unavailable.
    }
  };
  useLayoutEffect(saveCamera, [zoom, opened]);
  useLayoutEffect(() => {
    if (!anchor || saved.x || saved.y || zoom !== undefined) return;
    const tile = refs.get(anchor),
      el = frame.current;
    if (tile && el)
      el.scrollTo(
        (tile.x + W / 2) * scale - el.clientWidth / 2,
        (tile.y + H / 2) * scale - el.clientHeight / 2,
      );
  }, [anchor, w, h, size[0], size[1]]);
  useLayoutEffect(() => {
    frame.current
      ?.querySelector(".dg-node[aria-pressed=true]")
      ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [selection, layout, grouping]);
  const active = refs.get(hover || selection);
  const groups = new Map<string, DEdge[]>(),
    near = new Set<Tile>();
  for (const e of edges) {
    const a = refs.get(e.from),
      b = refs.get(e.to);
    if (!a || !b) continue;
    const k = [a.rows[0].key, e.relationship, b.rows[0].key].join("|");
    groups.set(k, [...(groups.get(k) || []), e]);
    if (active === a || active === b) {
      near.add(a);
      near.add(b);
    }
  }
  const types = [...new Set(edges.map((e) => e.relationship))];
  function changeZoom(next: number) {
    const el = frame.current!;
    const x =
      (el.scrollLeft + el.clientWidth / 2) /
      Math.max(el.clientWidth, w * scale);
    const y =
      (el.scrollTop + el.clientHeight / 2) /
      Math.max(el.clientHeight, h * scale);
    setZoom(next);
    requestAnimationFrame(() =>
      el.scrollTo(
        x * w * next - el.clientWidth / 2,
        y * h * next - el.clientHeight / 2,
      ),
    );
  }
  const selected = refs.get(selection);
  function fitSelection() {
    const el = frame.current;
    if (!el || !selected) return;
    const next = Math.min(
      1.16,
      el.clientWidth / (W + 64),
      el.clientHeight / (H + 64),
    );
    setZoom(next);
    requestAnimationFrame(() =>
      el.scrollTo(
        (selected.x + W / 2) * next - el.clientWidth / 2,
        (selected.y + H / 2) * next - el.clientHeight / 2,
      ),
    );
  }
  const list = groups.get(menu);
  return (
    <div className="dg-view">
      <div
        className="dg-frame"
        ref={frame}
        onScroll={saveCamera}
        tabIndex={0}
        aria-label="Relationship graph"
        role="region"
        onPointerDown={(e) => {
          if (
            e.button !== 0 ||
            e.pointerType === "touch" ||
            (e.target as Element).closest("button,[role=button]")
          )
            return;
          const el = e.currentTarget;
          drag.current = [e.clientX, e.clientY, el.scrollLeft, el.scrollTop];
          el.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (
            e.currentTarget.hasPointerCapture(e.pointerId) &&
            drag.current.length
          ) {
            const [x, y, l, t] = drag.current;
            e.currentTarget.scrollTo(l + x - e.clientX, t + y - e.clientY);
          }
        }}
        onLostPointerCapture={() => (drag.current = [])}
      >
        <div
          style={{
            width: w * scale,
            height: h * scale,
            margin: "auto",
            overflow: "hidden",
            flex: "none",
          }}
        >
          <div
            className="dg-scene"
            style={{ width: w, height: h, transform: "scale(" + scale + ")" }}
          >
            <svg className="dg-wires" width={w} height={h}>
              <defs>
                {types.map((r) => (
                  <marker
                    key={r}
                    id={id + r}
                    refX={7}
                    refY={4}
                    markerWidth={8}
                    markerHeight={8}
                    orient="auto"
                    markerUnits="userSpaceOnUse"
                  >
                    <path fill={color(r)} d="M0 0L8 4L0 8Z" />
                  </marker>
                ))}
              </defs>
              {[...groups]
                .sort(([a], [b]) => Number(a === hot) - Number(b === hot))
                .map(([k, g]) => {
                  const e = g[0],
                    r = e.relationship,
                    a = refs.get(e.from)!,
                    b = refs.get(e.to)!;
                  const on = hot === k || active === a || active === b;
                  const dx = b.x - a.x,
                    dy = b.y - a.y;
                  const x = a.x + W / 2,
                    y = a.y + H / 2;
                  const v =
                    !dx ||
                    (layout === "layered" && dy) ||
                    (layout === "network" && Math.abs(dx) < W);
                  const shift =
                    r === "BINDS_TO" ? -9 : r === "REQUIRES" ? 9 : 0;
                  const sx = (Math.sign(dx) * W) / 2,
                    sy = (Math.sign(dy) * H) / 2;
                  const cx = x + dx / 2 + (v ? shift : 0),
                    cy = y + dy / 2 + (v ? 0 : shift);
                  const d =
                    !dx && !dy
                      ? `M${x - 32} ${a.y} c0 -34 64 -34 64 -2`
                      : v
                        ? `M${x + shift} ${y + sy} C${x + shift} ${cy} ${x + dx + shift} ${cy} ${x + dx + shift} ${y + dy - sy - 3 * Math.sign(dy)}`
                        : `M${x + sx} ${y + shift} C${cx} ${y + shift} ${cx} ${y + dy + shift} ${x + dx - sx - 3 * Math.sign(dx)} ${y + dy + shift}`;
                  const label = verb(r) + (g.length > 1 ? " ×" + g.length : "");
                  const title =
                    a.rows[0].name + " " + label + " " + b.rows[0].name;
                  const click = () => {
                    if (g.length === 1) {
                      onEdge(e);
                      setMenu("");
                    } else setMenu(menu === k ? "" : k);
                  };
                  return (
                    <g
                      key={k}
                      className="dg-link"
                      role="button"
                      tabIndex={0}
                      aria-label={title}
                      opacity={active && !on ? 0.22 : 1}
                      onPointerEnter={() => setHot(k)}
                      onPointerLeave={() => setHot("")}
                      onFocus={() => setHot(k)}
                      onBlur={() => setHot("")}
                      onClick={click}
                      onKeyDown={(ev) => {
                        if (ev.key === "Enter" || ev.key === " ") {
                          ev.preventDefault();
                          click();
                        }
                      }}
                    >
                      <title>{title}</title>
                      <path
                        d={d}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={12}
                      />
                      <path
                        d={d}
                        fill="none"
                        stroke={color(r)}
                        strokeWidth={on ? 2.8 : 1.5}
                        markerEnd={"url(#" + id + r + ")"}
                      />
                      {(hot === k ||
                        (groups.size < 50 &&
                          (v
                            ? !dx && Math.abs(dy) === 164
                            : !dy && Math.abs(dx) === 302))) && (
                        <g transform={"translate(" + cx + "," + cy + ")"}>
                          <rect
                            width={7 * label.length + 8}
                            x={-3.5 * label.length - 4}
                            y={-10}
                            height={20}
                            rx={5}
                            fill="#f8fafd"
                          />
                          <text
                            textAnchor="middle"
                            y={4}
                            fontSize={12}
                            fontWeight={550}
                            fill={color(r)}
                          >
                            {label}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}
            </svg>
            {tiles.map((t) => {
              const n =
                  t.rows.find((row) => row.key === selection) ?? t.rows[0],
                group = t.rows.length > 1;
              // Contract maps already identify the owning application in the node title.
              const caption =
                (explore || anchor) && n.key.includes("#")
                  ? contextLabel(n)
                  : n.kind.replace(/([a-z])([A-Z])/g, "$1 $2") +
                    (group
                      ? " · " + t.rows.length + " revisions"
                      : n.version
                        ? " · v" + n.version
                        : "");
              const toggle = () =>
                setOpened(
                  group ? [...opened, t.id] : opened.filter((k) => k !== t.id),
                );
              const more = expanded.includes(n.key);
              return (
                <div
                  key={t.rows[0].key}
                  className="dg-tile"
                  style={{ left: t.x, top: t.y, width: W, height: H }}
                  data-match={t.rows.some((m) => match.has(m.key))}
                  data-dim={!!active && t !== active && !near.has(t)}
                  onPointerEnter={() => focus(n.key)}
                  onPointerLeave={() => focus("")}
                >
                  <button
                    className="dg-node"
                    data-key={n.key}
                    title={n.name + " · " + n.key}
                    aria-pressed={n.key === selection}
                    onClick={() => {
                      setMenu("");
                      if (group && n.key !== selection) toggle();
                      else onSelect(n.key);
                    }}
                  >
                    <Icon name={n.icon || icons[n.kind] || "component"} />
                    <span>
                      <b>{n.name}</b>
                      <small>{caption}</small>
                    </span>
                  </button>
                  {(group || opened.includes(t.id)) &&
                    grouping !== "revisions" && (
                      <button
                        className="dg-fold"
                        aria-label={
                          "Toggle revisions of " +
                          n.name +
                          " · " +
                          contextLabel(n)
                        }
                        aria-expanded={!group}
                        onClick={toggle}
                      >
                        <ChevronDown />
                      </button>
                    )}
                  {!group && onExpand && (
                    <button
                      className="dg-expand"
                      aria-label={
                        (more ? "Collapse" : "Expand") +
                        " neighbors of " +
                        n.name +
                        " · " +
                        n.key
                      }
                      aria-pressed={more}
                      onClick={() => onExpand(n.key)}
                    >
                      {more ? <Minus /> : <Plus />}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {list && (
        <div className="dg-menu">
          <button onClick={() => setMenu("")}>
            Close · {list.length} relationships
          </button>
          {list.map((e, i) => (
            <button
              key={i}
              onClick={() => {
                onEdge(e);
                setMenu("");
              }}
            >
              {e.from} → {e.to}{" "}
              {String(e.properties?.scope ?? e.properties?.input ?? "")}
            </button>
          ))}
        </div>
      )}
      <div className="dg-bar">
        <div className="dg-legend">
          {types.map((r) => (
            <span key={r}>
              <i style={{ background: color(r) }} />
              {verb(r)}
            </span>
          ))}
        </div>
        <div className="dg-zoom">
          {browse && <button onClick={browse}>By type</button>}
          {selected && <button onClick={fitSelection}>Fit selection</button>}
          <button
            aria-label="Zoom out"
            disabled={scale < 0.1}
            onClick={() => changeZoom(scale / 1.2)}
          >
            <Minus />
          </button>
          <button aria-label="Reset zoom" onClick={() => changeZoom(1)}>
            {Math.round(scale * 100)}%
          </button>
          <button
            aria-label="Zoom in"
            disabled={scale > 2.4}
            onClick={() => changeZoom(scale * 1.2)}
          >
            <Plus />
          </button>
          <button onClick={() => changeZoom(fit)}>
            <Scan />
            Fit
          </button>
        </div>
      </div>
    </div>
  );
}
