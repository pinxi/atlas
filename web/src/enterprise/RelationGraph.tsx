import dagre from "@dagrejs/dagre";
import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Minus, Plus, Maximize } from "lucide-react";
import "./relation-graph.css";

export type Wire = {
  key: string;
  from: string;
  to: string;
  caption: string;
  status?: string;
  type: string;
};

// Keep independent networks separate so unrelated endpoints never share a line.
// Use a multigraph: a producer may also read its own information, and two
// binding slots can have identical endpoints.
function layout(edges: Wire[], width: number) {
  const base = new dagre.graphlib.Graph();
  for (const { from, to } of edges) base.setEdge(from, to);
  return dagre.graphlib.alg.components(base).map((ids) => {
    const links = edges.filter((e) => ids.includes(e.from));
    function arrange(horizontal: boolean) {
      const graph = new dagre.graphlib.Graph({ multigraph: true });
      graph.setGraph({
        rankdir: horizontal ? "LR" : "TB",
        nodesep: 24,
        edgesep: 16,
        ranksep: 40,
        marginx: 14,
        marginy: 16,
      });
      for (const id of ids)
        graph.setNode(id, { width: width < 540 ? 158 : 192, height: 86 });
      links.forEach(({ from, to, caption, status }, i) => {
        const length = caption.length;
        graph.setEdge(
          from,
          to,
          {
            width: Math.min(
              158,
              Math.max(80, length * 6.6 + 20, status ? 86 : 0),
            ),
            height: (status ? 18 : 0) + (length > 23 ? 44 : 26),
            labelpos: "c",
          },
          String(i),
        );
      });
      dagre.layout(graph);
      return {
        width: graph.graph().width!,
        height: graph.graph().height!,
        nodes: ids.map((id) => ({ id, ...graph.node(id) })),
        wires: links.map((e, i) => {
          const { x, y, width, points } = graph.edge(e.from, e.to, String(i));
          return { ...e, x, y, width, points };
        }),
      };
    }
    const down = arrange(false);
    if (width < 500) return down;
    const across = arrange(true);
    return across.width <= width &&
      (down.width > width || across.height <= down.height)
      ? across
      : down;
  });
}

export function RelationGraph({
  edges,
  selected,
  renderNode,
  onEdge,
  label,
}: {
  edges: Wire[];
  selected: string;
  renderNode: (key: string, related: boolean) => ReactNode;
  onEdge: (id: string) => void;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(760);
  const [zoom, setZoom] = useState(0);
  const [hover, highlight] = useState("");
  const uid = useId().replaceAll(":", "");
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width)
        setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  const graphs = useMemo(() => layout(edges, width), [edges, width]);
  const widest = Math.max(1, ...graphs.map((g) => g.width));
  const scale = zoom || Math.max(0.82, Math.min(1, width / widest));
  // Preview the complete path at crossings without changing the inspector.
  const hot = (e: Wire) => [e.key, e.from, e.to].includes(hover || selected);
  const nodeId = (id: string) => uid + "-node-" + encodeURIComponent(id);
  const related = new Set(edges.filter(hot).flatMap((e) => [e.from, e.to]));
  return (
    <div className="rg" ref={ref} role="region" aria-label={label}>
      {(widest > width || zoom > 0) && (
        <div className="rg-zoom">
          <button
            aria-label="Zoom out"
            disabled={scale <= 0.5}
            onClick={() => setZoom(Math.max(0.5, scale - 0.15))}
          >
            <Minus />
          </button>
          <button
            aria-label="Fit width"
            onClick={() => setZoom(Math.min(1, width / widest))}
          >
            <Maximize />
            {Math.round(scale * 100)}%
          </button>
          <button
            aria-label="Zoom in"
            disabled={scale >= 1.45}
            onClick={() => setZoom(scale + 0.15)}
          >
            <Plus />
          </button>
        </div>
      )}
      {graphs.map((g, index) => (
        <div
          className="rg-size"
          key={g.nodes[0].id}
          style={{ width: g.width * scale, height: g.height * scale }}
        >
          <div
            className="rg-scene"
            style={{
              width: g.width,
              height: g.height,
              transform: "scale(" + scale + ")",
            }}
          >
            <svg width={g.width} height={g.height} aria-hidden="true">
              <defs>
                {["normal", "hot"].map((t) => (
                  <marker
                    key={t}
                    id={uid + index + t}
                    markerWidth="8"
                    markerHeight="8"
                    refX="8"
                    refY="4"
                    orient="auto"
                    markerUnits="userSpaceOnUse"
                  >
                    <path
                      d="M0,0 L8,4 L0,8Z"
                      fill={t === "hot" ? "#155dcc" : "#546f94"}
                    />
                  </marker>
                ))}
              </defs>
              {g.wires.map((e) => (
                <polyline
                  key={e.key}
                  data-key={e.key}
                  data-kind={e.type}
                  data-hot={hot(e)}
                  markerEnd={
                    "url(#" + uid + index + (hot(e) ? "hot" : "normal") + ")"
                  }
                  points={e.points.map((p) => p.x + "," + p.y).join(" ")}
                />
              ))}
            </svg>
            {g.nodes.map((n) => (
              <div
                className="rg-node"
                key={n.id}
                id={nodeId(n.id)}
                data-id={n.id}
                onMouseEnter={() => highlight(n.id)}
                onMouseLeave={() => highlight("")}
                style={{
                  left: n.x,
                  top: n.y,
                  width: n.width,
                  height: n.height,
                }}
              >
                {renderNode(n.id, related.has(n.id))}
              </div>
            ))}
            {g.wires.map((e) => (
              <button
                className="rg-edge"
                key={e.key}
                data-key={e.key}
                data-from={e.from}
                data-to={e.to}
                data-kind={e.type}
                data-status={e.status}
                data-hot={hot(e)}
                title={e.caption}
                aria-labelledby={[
                  nodeId(e.from),
                  uid + "-label-" + encodeURIComponent(e.key),
                  nodeId(e.to),
                ].join(" ")}
                onMouseEnter={() => highlight(e.key)}
                onMouseLeave={() => highlight("")}
                onFocus={() => highlight(e.key)}
                onBlur={() => highlight("")}
                aria-pressed={selected === e.key}
                style={{ left: e.x, top: e.y, width: e.width }}
                onClick={() => onEdge(e.key)}
              >
                <span id={uid + "-label-" + encodeURIComponent(e.key)}>
                  {e.status && <strong>{e.status}</strong>}
                  {e.caption}
                </span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
