import { useState } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  Shield,
  Workflow,
  Minus,
  Plus,
  Maximize,
} from "lucide-react";
import { InspectorToggle } from "./Workbench";
import AwsIcon from "./AwsIcon";
import type { D } from "./data";
import "./platform.css";

// Coordinates are presentation state. The records supply nodes and directed relationships.
const maps: Record<string, string[][]> = {
  banking: [
    ["client", "apigee", "api", "db"],
    ["", "", "publisher", ""],
    ["", "msk", "settlement", "book"],
    ["operations", "cache", "regulatory", "archive"],
  ],
  commerce: [
    ["buyer", "web", ""],
    ["db", "api", "billing"],
    ["batch", "bucket", "records"],
  ],
  zones: [
    ["internet", "gateway", "waf"],
    ["weba", "front", "webb"],
    ["apia", "internal", "apib"],
    ["dba", "sg", "dbb"],
  ],
  jobs: [
    ["ui", "cdn", "site", ""],
    ["auth", "api", "workflow", ""],
    ["table", "resolver", "stack", "templates"],
    ["", "dest", "worker", "image"],
  ],
  access: [
    ["ui", "auth", "", ""],
    ["api", "resolver", "workflow", ""],
    ["", "role", "stack", "templates"],
    ["key", "dest", "worker", "image"],
  ],
};
export default function PlatformMap({
  platform: p,
  open,
}: {
  platform: D;
  open: (id: string) => void;
}) {
  const [shown, show] = useState(true);
  const toggle = <InspectorToggle shown={shown} show={show} />;
  const [network, switchLayer] = useState(false);
  const [node, select] = useState("");
  const [step, trace] = useState(-1);
  const [zoom, scale] = useState(1);
  const hub = p.logical === "platform/transfer";
  const bank = p.logical === "platform/banking";
  const layout = bank
    ? maps.banking
    : hub
      ? network
        ? maps.access
        : maps.jobs
      : network
        ? maps.zones
        : maps.commerce;
  const points: Record<string, { x: number; y: number }> = {};
  layout.forEach((row, j) =>
    row.forEach((name, i) => {
      if (name) points[name] = { x: i * 268 + 124, y: j * 146 + 98 };
    }),
  );
  const w = layout[0].length * 268 - 20,
    h = layout.length * 146 + 12;
  const flows: D[] = p.flows.filter(
    (e: D) => e.layer === (network ? "network" : "functional"),
  );
  const selected = flows[step];
  const color = network ? "#00796a" : "#2664b9";
  const current = p.nodes[node];
  function choose(key: string) {
    show(true);
    select(shown && node === key ? "" : key);
    trace(-1);
  }
  function follow(i: number) {
    show(true);
    trace(shown && i === step ? -1 : i);
    select("");
  }
  function layer(next: boolean) {
    switchLayer(next);
    select("");
    trace(-1);
    scale(1);
  }
  const involved = new Set([
    node,
    ...flows
      .filter((e, i) => i === step || e.source === node || e.target === node)
      .flatMap((e) => [e.source, e.target]),
  ]);
  const zoned = network && !hub && !bank;
  const titles = bank
    ? ["Channels", "Shared services", "Processing", "Data stores"]
    : hub
      ? ["Customer account", "AWS managed account"]
      : network
        ? ["us-east-1a", "Shared", "us-east-1b"]
        : ["Orders · target", "Billing · hybrid"];
  const top = zoned ? 154 : 0;
  const friendly = (key: string) =>
    p.nodes[key].label +
    (zoned && ["weba", "webb", "apia", "apib"].includes(key)
      ? " · 1" + key.slice(-1)
      : "");
  const bands = bank || zoned
    ? titles.map((_, i) => [i, 1])
    : hub
      ? [
          [0, 3],
          [3, 1],
        ]
      : [
          [0, 2],
          [2, 1],
        ];
  return (
    <section
      className="platform-map work"
      data-structure="true"
      data-docked={shown}
    >
      <header>
        Enterprise Explorer <ChevronRight /> <b>{p.label}</b>{" "}
        <small>v{p.version}</small>
        <span className="spacer" />
        {p.owner}
        {!shown && toggle}
      </header>
      <div className="tabs">
        <button
          className={!network ? "active" : ""}
          aria-pressed={!network}
          onClick={() => layer(false)}
        >
          <Workflow />
          Functional flow
        </button>
        <button
          className={network ? "active" : ""}
          aria-pressed={network}
          onClick={() => layer(true)}
        >
          <Shield />
          Network & security
        </button>
      </div>
      <div className="map-main">
        <div className="map-scroll">
          <svg
            role="group"
            aria-label={p.label + " diagram"}
            width={zoom * 100 + "%"}
            height={zoom * 100 + "%"}
            viewBox={`-10 -10 ${w + 20} ${h + 20}`}
          >
            <defs>
              <marker
                id="arrow-tip"
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="4"
                orient="auto"
              >
                <path d="M0 0L8 4L0 8Z" fill={color} />
              </marker>
            </defs>
            {zoned && (
              <g>
                <rect
                  width={w}
                  height={145}
                  rx={11}
                  fill="#f0f3f7"
                  stroke="#b2becc"
                />
                <text
                  x={17}
                  y={27}
                  fill="#435870"
                  fontWeight={650}
                  fontSize={14}
                >
                  Public ingress · us-east-1
                </text>
              </g>
            )}
            {bands.map(([x, n], i) => (
              <g key={i} transform={`translate(0,${top})`}>
                <rect
                  x={x * 268}
                  y={0}
                  width={268 * n - 20}
                  height={h - top}
                  rx={11}
                  fill={i % 2 ? "#e9f5f2" : "#edf3fc"}
                  stroke={i % 2 ? "#80b5af" : "#92b2d9"}
                  strokeDasharray="6 4"
                />
                <text
                  x={x * 268 + 17}
                  y={27}
                  fill={i % 2 ? "#11655a" : "#305682"}
                  fontSize={14}
                  fontWeight={650}
                >
                  {titles[i]}
                </text>
              </g>
            ))}
            {flows.map((e, i) => {
              const a = points[e.source],
                b = points[e.target];
              if (!a || !b) return null;
              const dx = b.x - a.x,
                dy = b.y - a.y;
              const offset = Math.min(100 / Math.abs(dx), 34 / Math.abs(dy));
              const active =
                step === i || node === e.source || node === e.target;
              const x = a.x + dx / 2,
                y = a.y + dy / 2;
              return (
                <g
                  key={i}
                  opacity={active || (!node && !selected) ? 1 : 0.22}
                  onClick={() => follow(i)}
                  style={{ cursor: "pointer" }}
                >
                  <path
                    d={`M${a.x} ${a.y} L${b.x - dx * offset} ${b.y - dy * offset}`}
                    markerEnd="url(#arrow-tip)"
                    stroke={color}
                    strokeWidth={active ? 3 : 1.7}
                    strokeDasharray={network ? "6 3" : undefined}
                  />
                  <circle
                    cx={x}
                    cy={y}
                    r={13}
                    fill={active ? color : "white"}
                    stroke={color}
                    strokeWidth={1.5}
                  />
                  <text
                    x={x}
                    y={y + 4.5}
                    textAnchor="middle"
                    fill={active ? "white" : color}
                    fontSize={13}
                    fontWeight="bold"
                  >
                    {i + 1}
                  </text>
                </g>
              );
            })}
            {Object.entries(points).map(([key, { x, y }]) => {
              const n = p.nodes[key];
              return (
                <foreignObject
                  key={key}
                  x={x - 100}
                  y={y - 34}
                  width="200"
                  height="68"
                  opacity={node || selected ? (involved.has(key) ? 1 : 0.5) : 1}
                >
                  <button
                    className="map-node"
                    aria-pressed={
                      key === node || (selected && involved.has(key))
                    }
                    onClick={() => choose(key)}
                  >
                    <AwsIcon name={n.icon} size={38} />
                    <span>
                      <b>{n.label}</b>
                      <small>{n.caption}</small>
                    </span>
                  </button>
                </foreignObject>
              );
            })}
          </svg>
        </div>
        <div className="zoom-tools">
          <button
            aria-label="Zoom out"
            onClick={() => scale(Math.max(1, zoom - 0.25))}
          >
            <Minus />
          </button>
          <button aria-label="Fit diagram" onClick={() => scale(1)}>
            <Maximize />
          </button>
          <button
            aria-label="Zoom in"
            onClick={() => scale(Math.min(3, zoom + 0.25))}
          >
            <Plus />
          </button>
        </div>
      </div>
      <aside className="inspector" hidden={!shown}>
        <div className="dock">
          <span className="heading">Inspector</span>
          {toggle}
        </div>
        <h2>
          {bank
            ? network
              ? "Banking connectivity"
              : "MC-001 · Transaction flow"
            : network
              ? hub
                ? "Identity & permissions"
                : "Orders · target VPC"
              : "End-to-end sequence"}
        </h2>
        {current && (
          <div className="node-details">
            <b>{current.label}</b>
            <p>{current.description}</p>
            {current.snapshot && (
              <button onClick={() => open(current.snapshot)}>
                Open {current.snapshot}
                <ArrowUpRight />
              </button>
            )}
          </div>
        )}
        <h3>
          {network ? "Connections & controls" : "Sequence"} ·{" "}
          {node
            ? flows.filter((e) => e.source === node || e.target === node).length
            : flows.length}
        </h3>
        {flows.map((e, i) => (
          <button
            key={i}
            className="flow-step"
            aria-pressed={step === i}
            onClick={() => follow(i)}
            hidden={!!node && node !== e.source && node !== e.target}
          >
            <span style={{ background: color }}>{i + 1}</span>
            <div>
              <b>{e.label}</b>
              <small>
                {friendly(e.source)} → {friendly(e.target)}
              </small>
              {i === step && <p>{e.detail}</p>}
            </div>
          </button>
        ))}
        {node && (
          <button onClick={() => select("")}>Show all connections</button>
        )}
      </aside>
    </section>
  );
}
