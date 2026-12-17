import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  MarkerType,
  type Node,
  type Edge,
} from "@xyflow/react";
import { Server, Terminal, ChevronDown, ChevronRight } from "lucide-react";
import AwsIcon from "./AwsIcon";
import { pairs, type D } from "./data";
import { useState } from "react";
const titles: D = {
  api: "API",
  web: "Web",
  db: "Database",
  batch: "Batch",
  bucket: "Bucket",
  oracle: "Oracle",
  writer: "Writer",
  reader: "Reader",
  bucketArn: "Bucket ARN",
  endpoint: "API endpoint",
};
function display(key: string) {
  return (
    titles[key] ||
    key
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[-_]+/g, " ")
      .replace(/^./, (c) => c.toUpperCase())
  );
}
function Card({ data: d }: { data: D }) {
  return (
    <>
      {[Position.Top, Position.Bottom, Position.Left, Position.Right].flatMap(
        (p) =>
          (["source", "target"] as const).map((t) => (
            <Handle key={p + t} id={p + t} position={p} type={t} />
          )),
      )}
      <button
        className={"tile " + d.kind + (d.active ? " active" : "")}
        onClick={d.click}
      >
        {d.icon ? <AwsIcon name={d.icon} size={32} /> : <Server size={19} />}
        <span>
          <small>{d.caption}</small>
          <strong>{d.label}</strong>
        </span>
      </button>
      {d.extra && <div className="extra">{d.extra}</div>}
    </>
  );
}
const nodeTypes = { card: Card };
export default function Graph({
  record: r,
  expanded: x,
  db,
  pick,
  selected,
}: {
  record: D;
  expanded: D;
  db: D;
  pick: (id: string) => void;
  selected: string;
}) {
  const [shown, set] = useState<string[]>([]);
  const nodes: Node[] = [],
    edges: Edge[] = [];
  function node(
    id: string,
    label: string,
    caption: string,
    kind: string,
    left: number,
    top: number,
    extra?: string,
  ) {
    nodes.push({
      id,
      type: "card",
      position: { x: left, y: top },
      data: {
        label,
        caption,
        kind,
        icon:
          kind === "legacy"
            ? label === "Oracle"
              ? "oracle"
              : null
            : x.instances
              ? db[db[x.instances[id].variant]?.parent]?.label
              : kind === "root" || kind === "variant"
                ? r.label
                : id,
        active: selected === id,
        extra,
        click: () => pick(id),
      },
    });
  }
  function edge(source: string, target: string, label: string, left = false) {
    const id = source + " → " + target + " · " + label;
    const start = nodes.find((n) => n.id === source)!.position,
      end = nodes.find((n) => n.id === target)!.position;
    const side = left || start.y === end.y;
    const outgoing = side
      ? start.x > end.x
        ? "left"
        : "right"
      : start.y > end.y
        ? "top"
        : "bottom";
    const incoming = side
      ? start.x > end.x
        ? "right"
        : "left"
      : start.y > end.y
        ? "bottom"
        : "top";
    edges.push({
      source,
      target,
      id,
      sourceHandle: outgoing + "source",
      targetHandle: incoming + "target",
      type: side ? "default" : "smoothstep",
      label: left ? undefined : label,
      markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
      style: {
        stroke: selected === id ? "#ed7800" : "#879eb5",
        strokeWidth: 1.5,
      },
      labelStyle: { fontSize: 12, fontWeight: 600 },
      labelBgPadding: [6, 4],
    });
  }
  if (x.instances) {
    let y = 0,
      col = 0;
    for (const [group, ref] of pairs(r.subsystems).sort(
      ([a], [b]) =>
        (({ app: 0, data: 1, storage: 2, batch: 3 }) as D)[a] -
        ({ app: 0, data: 1, storage: 2, batch: 3 } as D)[b],
    )) {
      const list = pairs(x.instances).filter(([k]) =>
        k.startsWith(group + "."),
      );
      if (col && list.length > 1) {
        y += 216;
        col = 0;
      }
      const height = shown.includes(group) ? 174 : 127;
      nodes.push({
        id: "sub:" + group,
        type: "default",
        position: { x: col * 324 - 18, y: y - 41 },
        style: {
          width: Math.max(1, list.length) * 324 - 90,
          height,
          background: "#e8f0f888",
          border: "1px dashed #95abc3",
          borderRadius: 12,
          textAlign: "left",
          boxShadow: "none",
        },
        data: {
          label: (
            <button
              className="fold"
              onClick={() =>
                set(
                  shown.includes(group)
                    ? shown.filter((i) => i !== group)
                    : [...shown, group],
                )
              }
            >
              {shown.includes(group) ? <ChevronDown /> : <ChevronRight />}
              {db[ref]?.label} · {db[ref]?.version}
            </button>
          ),
        },
      });
      list.forEach(([key, v], i) =>
        node(
          key,
          display(key.split(".").pop()!),
          v.existing
            ? "On premises"
            : db[v.variant]?.label + " · " + db[v.variant]?.version,
          v.existing ? "legacy" : "",
          (i + col) * 324,
          y,
          shown.includes(group) ? v.variant || "On premises" : undefined,
        ),
      );
      col += list.length;
      if (col >= 2) {
        y += shown.length ? 249 : 202;
        col = 0;
      }
    }
    for (const b of r.bindings || [])
      edge(
        b.source,
        b.target,
        display(b.output) + (b.transport ? " · " + b.transport : ""),
      );
  } else {
    const list = pairs(x.components);
    const gap = shown.length ? 127 : 95;
    const mid = ((Math.ceil(list.length / 2) - 1) * gap) / 2;
    const specialized = x.record?.type === "Variant";
    node(
      "$",
      r.label,
      "Blueprint · " + r.version,
      "root",
      244,
      mid + (specialized ? 70 : 0),
    );
    if (specialized) {
      node(
        "#",
        x.record.label,
        "Variant · " + x.record.version,
        "variant",
        244,
        mid - 70,
      );
      edge("#", "$", "Specializes");
    }
    list.forEach(([key, id], i) => {
      const s = db[id];
      node(
        key,
        s.label,
        "Service · " + s.version,
        "",
        i % 2 ? 488 : 0,
        Math.floor(i / 2) * gap,
        shown.length
          ? db[s.core]?.label + " · " + db[s.core]?.version
          : undefined,
      );
      edge(
        specialized && x.record.components?.[key] ? "#" : "$",
        key,
        "Configures",
        true,
      );
    });
  }
  return (
    <div className="diagram">
      {!x.instances && (
        <button
          className="corner"
          onClick={() => set(shown.length ? [] : ["core"])}
        >
          <Terminal />
          {shown.length ? "Hide" : "Show"} Core
        </button>
      )}
      <ReactFlow
        key={shown.join()}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        onEdgeClick={(_, edge) => pick(edge.id)}
        fitView
        fitViewOptions={{ padding: 0.12, maxZoom: x.instances ? 1.15 : 1.2 }}
        minZoom={0.15}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={18} color="#b9c8d7" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
