import { useId, useRef, useState, useLayoutEffect } from "react";
import { Maximize2 } from "lucide-react";
import { Icon } from "./Orders";
import { type Scenario } from "./banking-scenarios";
import { MapWorkflow } from "./MapWorkflow";
import type { ArchitecturalState } from "./Agreement";
import type { Entity } from "./Entity";
import type { DeltaRow } from "./contract-delta";
import type { TreeNode } from "./roadmap-tree";
import type { MapEdge } from "./map-edges";
import { rolePairs, recoveryReview } from "./implementation-roles";
import "./architecture-map.css";

type Props = {
  left: ArchitecturalState;
  right: ArchitecturalState;
  rows: DeltaRow[];
  edges: MapEdge[];
  branches: TreeNode[];
  scenarios: Scenario[];
  scenario: Scenario;
  selections?: Record<string, Record<string, string>>;
  all: Entity[];
  selected: string;
  select: (id: string) => void;
  settings: string;
  update: (settings: string, id: string) => void;
};
const lenses = {
  flow: "Functional",
  binding: "Bindings",
  connectivity: "Connectivity",
};
const owner = (r: DeltaRow) =>
  (r.after || r.before)?.subjects?.find(s=>s.startsWith("Application/"))?.split("#")[0] || "";
type Point = { x: number; y: number };
function label(edge: MapEdge, mode: string) {
  if (edge.kind === "flow") return edge.flow!.name;
  if (edge.kind === "binding" && /Consumer Group/i.test(edge.after)) {
    const group = (v: string) => v.split(/Consumer Group /i).at(-1)?.split(" · ")[0];
    if (mode === "Changes" && edge.before !== edge.after)
      return group(edge.before) + " → " + group(edge.after);
    return "broker · " + group(mode === "Current" ? edge.before : edge.after);
  }
  // Keep the complete transport and authentication comparison in the inspector.
  if(edge.kind==="connectivity"){
    const compact=(value:string)=>value.split(/ (Authentication|Transport|Network|Tls Minimum Version) /)[0];
    const a=compact(edge.before),b=compact(edge.after);
    if(mode==="Current")return a;
    return mode==="Changes"&&a&&b&&a!==b?a+" → "+b:b||a;
  }
  const { before: a, after: b } = edge;
  if (mode === "Current") return a;
  if (mode === "Plan" || !a || !b || a === b) return b || a;
  const [input, old] = a.split(" → "),
    [next, value] = b.split(" → ");
  return old && value && input === next
    ? input + " · " + old + " → " + value
    : a + " → " + b;
}

export function ArchitectureMap({
  left,
  right,
  rows,
  edges,
  branches,
  scenarios,
  scenario,
  selections,
  all,
  selected,
  select,
  settings,
  update,
}: Props) {
  const [lens = "flow", mode = "Changes", flags = "", workflow = ""] =
    settings.split("/");
  const changes = mode === "Changes",
    current = mode === "Current",
    implement = !flags.includes("i"),
    details = flags.includes("u");
  const state = current ? left : right;
  const change = (
    values: { l?: string; m?: string; f?: string; w?: string },
    id = "",
  ) =>
    update(
      [
        values.l || lens,
        values.m || mode,
        values.f ?? flags,
        values.w ?? workflow,
      ].join("/"),
      id,
    );
  const catalog = new Map(
    all.map((e) => [[e.kind, e.id, e.version].join("/"), e]),
  );
  const workflows = (state.workflows || [])
    .map((pin) => catalog.get(pin))
    .filter((e): e is Entity => !!e);
  const activeWorkflow = workflows.find((w) => w.id === workflow);
  const branch = (id: string) =>
    branches.find((n) => n.application?.startsWith(id + "/"));
  const hosts = rows.filter((r) => !owner(r));
  const ownerOf = (id: string) => {
    const row = rows.find((r) => r.id === id);
    return row ? owner(row) : "";
  };
  const cross = edges.filter(
    (e) => e.kind === "flow" && ownerOf(e.from) !== ownerOf(e.to),
  );
  const transport = cross.find((e) => e.host && e.before && e.after);
  const pair = transport
    ? [ownerOf(transport.from), ownerOf(transport.to)]
    : [];
  const appIDs = [...new Set(rows.map(owner).filter(Boolean))].sort(
    (a, b) => Number(!!branch(b)?.parts) - Number(!!branch(a)?.parts),
  );
  const apps = [...new Set([...pair, ...appIDs])].filter(
    (id) =>
      !transport ||
      details ||
      !changes ||
      pair.includes(id) ||
      rows.some((r) => owner(r) === id && r.status === "Changed"),
  );
  const summary =
    transport &&
    (transport.partitions !== transport.priorPartitions
      ? "Partitions · " +
        transport.priorPartitions +
        " → " +
        transport.partitions
      : transport.consumerGroup !== transport.priorGroup
        ? "Consumer group · " +
          transport.priorGroup +
          " → " +
          transport.consumerGroup
        : "Retained exchange");
  const [space, setSpace] = useState(780);
  const technical = !!transport && lens !== "flow";
  const compact = space < (technical ? 1000 : 650);
  const pairs = rolePairs(rows, current);
  const recovery = (r: DeltaRow) =>
    pairs.has(r.id) && (current ? r.before : r.after)?.role === "recovery";
  const nodeWidth = compact ? 118 : technical ? 170 : 204,
    nodeHeight = compact ? (transport ? 164 : 144) : transport ? 128 : 106,
    pitch = compact ? (technical ? 236 : 286) : transport ? 224 : 204,
    laneWidth = nodeWidth + (compact ? 16 : 42),
    gap = technical ? nodeWidth + (compact ? 246 : 300) : compact ? 140 : 262;
  const anchorIds = new Set(cross.flatMap((e) => [e.from, e.to]));
  // Pair applications around shared infrastructure. Keep primary and
  // recovery implementations in separate slots even for the same subject.
  const lanes = apps.map((id) => {
    const list = rows.filter(
      (r) =>
        owner(r) === id &&
        (!transport ||
          (!recovery(r) && (current ? r.before : changes || r.after))),
    );
    if (transport && changes && !details && scenario.group !== "Platform")
      return list.filter((r) => anchorIds.has(r.id));
    if (!transport) return list;
    const first = list.find((r) => anchorIds.has(r.id));
    if (!first) {
      const sharedClient = (r: DeltaRow) =>
        edges.some((e) => e.from === r.id && hosts.some((h) => h.id === e.to));
      return list.sort(
        (a, b) => Number(sharedClient(b)) - Number(sharedClient(a)),
      );
    }
    const database = edges.find(
      (e) =>
        e.from === first.id && e.kind === "binding" && ownerOf(e.to) === id,
    )?.to;
    const rank = (r: DeltaRow) =>
      r === first
        ? 0
        : r.id === database
          ? technical
            ? 1
            : 2
          : technical
            ? 2
            : 1;
    return list.sort((a, b) => rank(a) - rank(b));
  });
  const split = technical && lanes[0]?.some((r) => pairs.has(r.id));
  const extension = split ? laneWidth + (compact ? 122 : 148) : 0;
  const header = transport ? (compact ? 80 : 62) + (split ? 34 : 0) : 58;
  const anchor = lanes.map((l) =>
    Math.max(
      0,
      l.findIndex((r) => anchorIds.has(r.id)),
    ),
  );
  const top = Math.max(0, ...anchor);
  const positions = new Map<string, Point>();
  let offset = 0;
  const offsets: number[] = [];
  for (let i = 0; i < lanes.length; i += 2) {
    const band = lanes.slice(i, i + 2);
    band.forEach((lane, k) => {
      offsets.push(offset);
      lane.forEach((r, j) =>
        positions.set(r.id, {
          x: extension + (compact ? 20 : 33) + k * (laneWidth + gap),
          y: offset + header + pitch * (top - anchor[i + k] + j),
        }),
      );
    });
    offset +=
      Math.max(...band.map((l) => l.length)) * pitch +
      (transport ? header : 40);
  }
  if (split) {
    for (const row of lanes[0]) {
      const other = pairs.get(row.id);
      if (other) {
        const pos = positions.get(row.id)!;
        positions.set(other.id, { x: pos.x - extension, y: pos.y });
      }
    }
  }
  const neighbors = (id: string) =>
    edges
      .flatMap((e) => (e.from === id ? [e.to] : e.to === id ? [e.from] : []))
      .filter((k) => positions.has(k));
  const sharedRows = new Set<number>();
  hosts.forEach((r, i) => {
    const clients = neighbors(r.id);
    if (transport && !clients.length) return;
    let y = transport
      ? Math.max(...clients.map((c) => positions.get(c)!.y)) +
        (technical ? 0 : pitch)
      : 58 + pitch * (top + 1 + i);
    while ([...sharedRows].some(occupied => Math.abs(y - occupied) < nodeHeight + 12)) y += pitch;
    sharedRows.add(y);
    const x = extension + 12 + laneWidth + (gap - nodeWidth) / 2;
    positions.set(r.id, { x, y });
  });
  const width = extension + 2 * laneWidth + gap + 24;
  const height =
    Math.max(...[...positions.values()].map((p) => p.y), 0) + nodeHeight + 32;
  const viewport = useRef<HTMLDivElement>(null);

  const [fit, setFit] = useState(false);
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSpace(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeWorkflow]);
  const zoom = Math.min(
    1,
    Math.max(fit ? 0 : technical ? 0.77 : 0.82, (space - 2) / width),
    fit ? Math.max(360, innerHeight * 0.62) / height : 1,
  );
  const chosen = edges.find((e) => e.id === selected);
  const focusedTransport = chosen?.host ? chosen : transport;
  const showHost =
    lens !== "flow" || !!chosen?.host || hosts.some((r) => r.id === selected);
  const shown = edges.filter(
    (e) =>
      e.kind === lens &&
      (current
        ? e.before
        : !changes
          ? e.after
          : technical ||
            details ||
            e.before !== e.after ||
            e.id === selected ||
            (!!transport &&
              (e === transport ||
                (e.kind === "flow" &&
                  ownerOf(e.from) === pair[0] &&
                  scenario.group === "Platform")))),
  );
  const extra =
    chosen?.host && lens === "flow"
      ? edges.filter(
          (e) =>
            e.kind === "connectivity" &&
            e.to === chosen.host &&
            [chosen.from, chosen.to].includes(e.from) &&
            (current ? e.before : e.after),
        )
      : [];
  const wires = [...shown, ...extra];
  const focus = chosen || rows.some((r) => r.id === selected) ? selected : "";
  const peers = new Set(
    chosen
      ? [chosen.from, chosen.to, chosen.host]
      : [
          selected,
          ...wires
            .filter((e) => [e.from, e.to].includes(selected))
            .flatMap((e) => [e.from, e.to]),
        ],
  );
  const counterpart = pairs.get(selected);
  if (counterpart) peers.add(counterpart.id);
  const visibleHosts = hosts.filter(
    (r) =>
      positions.has(r.id) &&
      showHost &&
      (technical
        ? wires.some((e) => e.from === r.id || e.to === r.id)
        : chosen?.host === r.id || selected === r.id),
  );
  const reviews = split
    ? lanes[0].flatMap((row) => {
        const side = current ? "before" : "after";
        const twin = pairs.get(row.id)?.[side];
        return twin && row[side]
          ? recoveryReview(state, twin.id, row[side].id).findings
          : [];
      })
    : [];
  const marker = useId().replaceAll(":", "");
  const name = (id: string) => rows.find((r) => r.id === id)?.name || id;
  const lines = wires.flatMap((edge) => {
    const a = positions.get(edge.from),
      b = positions.get(edge.to);
    if (!a || !b) return [];
    const parallel = shown.filter(
      (e) =>
        [e.from, e.to].includes(edge.from) && [e.from, e.to].includes(edge.to),
    );
    const n = parallel.indexOf(edge),
      shift = (n - (parallel.length - 1) / 2) * (compact ? 46 : 32);
    const active =
      !focus || chosen
        ? !chosen || edge === chosen || extra.includes(edge)
        : edge.from === selected || edge.to === selected;
    let d = "",
      x = 0,
      y = 0;
    if (a.x === b.x) {
      const down = a.y < b.y,
        sy = a.y + (down ? nodeHeight : 0),
        ey = b.y + (down ? 0 : nodeHeight);
      const long = Math.abs(a.y - b.y) > pitch;
      const cx =
        a.x +
        nodeWidth / 2 +
        (parallel.length > 1 ? (n % 2 ? 1 : -1) * (nodeWidth / 2 - 12) : 0);
      x = a.x + nodeWidth / 2;
      y = (sy + ey) / 2 + shift;
      if (
        parallel.length === 1 &&
        wires.some(
          (e) =>
            e.from === edge.from &&
            positions.get(e.to)?.x !== a.x &&
            (positions.get(e.to)?.y ?? 0) >= b.y,
        )
      )
        y += down ? 12 : -12;
      if (transport && extra.length && edge.kind === "flow" && !long)
        y += down ? 18 : 21;
      if (long && transport) {
        // Use the outside channel for links which bypass the primary ledger.
        const rail = a.x - (compact ? 7 : 14);
        x = a.x + nodeWidth / 2;
        y = sy + ((down ? 1 : -1) * (pitch - nodeHeight)) / 2;
        d =
          "M" +
          x +
          " " +
          sy +
          " V" +
          y +
          " H" +
          rail +
          " V" +
          (b.y + nodeHeight / 2) +
          " H" +
          b.x;
      } else if (long) {
        const sign = a.x < width / 2 ? 1 : -1;
        const port = a.x + (sign > 0 ? nodeWidth : 0),
          rail = port + sign * (compact ? 6 : 17);
        x = rail + sign * 62;
        y = ey + (down ? -32 : 32);
        d =
          "M" +
          port +
          " " +
          (a.y + nodeHeight / 2) +
          " H" +
          rail +
          " V" +
          (b.y + nodeHeight / 2) +
          " H" +
          port;
      } else d = "M" + cx + " " + sy + " V" + ey;
    } else if (a.y === b.y) {
      const forward = b.x > a.x;
      x = (a.x + b.x + nodeWidth) / 2;
      y = a.y + nodeHeight / 2 + shift;
      d =
        "M" +
        (a.x + (forward ? nodeWidth : 0)) +
        " " +
        y +
        " H" +
        (b.x + (forward ? 0 : nodeWidth));
    } else {
      const forward = b.x > a.x;
      const start = a.x + nodeWidth / 2,
        end = b.x + (forward ? 0 : nodeWidth);
      const sy = a.y + (a.y < b.y ? nodeHeight : 0),
        ey = b.y + nodeHeight / 2;
      const via = sy + (a.y < b.y ? 1 : -1) * (compact ? 34 : 25);
      const bend = end + (forward ? -1 : 1) * (compact ? 8 : 14);
      x = end + (forward ? -70 : 70);
      y = via;
      d =
        "M" +
        start +
        " " +
        sy +
        " V" +
        via +
        " H" +
        bend +
        " V" +
        ey +
        " H" +
        end;
    }
    return [{ edge, d, x, y, active }];
  });
  const switchLens = (l: string) => {
    const row = rows.find((r) => r.id === selected);
    const keep =
      row && counterpart
        ? l === "flow" && recovery(row)
          ? counterpart.id
          : row.id
        : "";
    change({ l, w: "" }, keep);
  };
  const toggle = (flag: string) =>
    change(
      { f: flags.includes(flag) ? flags.replace(flag, "") : flags + flag },
      flag === "u" && details ? "" : selected,
    );
  return (
    <div className="am">
      {transport && (
        <label className="am-scenario">
          Scenario
          <select
            aria-label="Map scenario"
            value={scenario.id}
            onChange={(event) => {
              const next = scenarios.find((s) => s.id === event.target.value)!;
              location.hash =
                "#entities/Contracts/" +
                next.contract +
                "/Architecture/Difference/" +
                next.to +
                "/from:" +
                next.from +
                "/map//all/" +
                lens +
                "/Changes";
            }}
          >
            {scenarios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="am-controls">
        <div role="group" aria-label="Map state">
          {["Current", "Changes", "Plan"].map((m) => (
            <button
              key={m}
              aria-pressed={mode === m}
              onClick={() => change({ m })}
            >
              {m}
              {m !== "Changes" &&
                " · " + (m === "Current" ? left : right).id.toUpperCase()}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Relationship lens">
          {Object.entries(lenses).map(([k, v]) => (
            <button
              key={k}
              aria-pressed={!activeWorkflow && k === lens}
              onClick={() => switchLens(k)}
            >
              {v}
            </button>
          ))}
        </div>
        {!!workflows.length && (
          <select
            aria-label="Workflow focus"
            value={activeWorkflow?.id || ""}
            onChange={(e) => change({ w: e.target.value })}
          >
            <option value="">Workflow focus</option>
            {workflows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} · v{w.version}
              </option>
            ))}
          </select>
        )}
      </div>
      {activeWorkflow ? (
        <MapWorkflow
          record={activeWorkflow}
          rows={rows}
          select={select}
          selected={selected}
        />
      ) : (
        <>
          <div className="am-options">
            <label>
              <input
                type="checkbox"
                checked={implement}
                onChange={() => toggle("i")}
              />
              Implementations
            </label>
            <label>
              <input
                type="checkbox"
                checked={details}
                onChange={() => toggle("u")}
              />
              Unchanged details
            </label>
            <button onClick={() => setFit(!fit)} aria-pressed={fit}>
              <Maximize2 size={14} />
              {fit ? "Actual size" : "Fit"}
            </button>
          </div>
          {transport && lens === "flow" && counterpart && (
            <button className="am-expand" onClick={() => switchLens("binding")}>
              Show primary and recovery bindings →
            </button>
          )}
          {technical && width * zoom > space + 1 && (
            <div
              className="am-pan"
              role="group"
              aria-label="Pan architecture map"
            >
              <button onClick={() => viewport.current?.scrollTo({ left: 0 })}>
                {split ? "Recovery & primary" : "Producer"}
              </button>
              <button
                onClick={() =>
                  viewport.current?.scrollTo({
                    left:
                      (extension + laneWidth + gap / 2 + 12) * zoom - space / 2,
                  })
                }
              >
                Shared platform
              </button>
              <button
                onClick={() => viewport.current?.scrollTo({ left: width })}
              >
                Consumer
              </button>
            </div>
          )}
          {technical && changes && (
            <div className="am-context">
              {lines.filter((l) => l.edge.before !== l.edge.after).length}{" "}
              changed ·{" "}
              {lines.filter((l) => l.edge.before === l.edge.after).length}{" "}
              retained {lens === "binding" ? "bindings" : "connections"}
            </div>
          )}
          {reviews.length > 0 && (
            <div className="am-review">
              <b>Review · {state.id.toUpperCase()}</b> {reviews.join(" · ")}
            </div>
          )}
          {!shown.length && (
            <p>
              No matching relationships. Enable unchanged details to see
              retained links.
            </p>
          )}
          <div className="am-frame" ref={viewport}>
            <div
              style={{
                overflow: "hidden",
                width: width * zoom,
                height: height * zoom,
                margin: "auto",
              }}
            >
              <div
                className="am-board"
                data-compact={compact}
                data-technical={technical}
                style={{ width, height, transform: "scale(" + zoom + ")" }}
              >
                {apps.map((id, i) => {
                  const b = branch(id),
                    part = b?.parts?.[0];
                  const label =
                    b?.title ||
                    all.find((e) => e.kind + "/" + e.id === id)?.name ||
                    id;
                  const status = changes
                    ? b?.detail
                    : part
                      ? current
                        ? part.from
                        : part.to
                      : b?.detail.replace(" retained", "");
                  const pinned =
                    selections?.[right.id]?.[id.split("/")[1]]?.split("#")[1];
                  const end = positions.get(lanes[i].at(-1)!.id)!;
                  return (
                    <section
                      key={id}
                      className="am-lane"
                      data-origin={part ? "incorporated" : "retained"}
                      style={{
                        top: 12 + offsets[i],
                        left:
                          12 +
                          (i === 0 ? 0 : extension) +
                          (i % 2) * (laneWidth + gap),
                        width: laneWidth + (i === 0 ? extension : 0),
                        height: end.y + nodeHeight + 6 - offsets[i],
                      }}
                    >
                      <b>{label}</b>
                      <span>
                        {status ||
                          (pinned && pinned + (changes ? " retained" : ""))}
                      </span>
                    </section>
                  );
                })}
                {split &&
                  ["Recovery", "Primary"].map((role, i) => (
                    <div
                      className="am-role"
                      key={role}
                      style={{
                        left: 16 + i * extension,
                        width: laneWidth - 8,
                        top: header - 32,
                        height:
                          positions.get(lanes[0].at(-1)!.id)!.y +
                          nodeHeight -
                          header +
                          40,
                      }}
                    >
                      {role}
                    </div>
                  ))}
                {transport && visibleHosts.length > 0 && (
                  <div
                    className="am-shared"
                    style={{
                      left: positions.get(visibleHosts[0].id)!.x - 5,
                      width: nodeWidth + 10,
                      top:
                        Math.min(
                          ...visibleHosts.map((r) => positions.get(r.id)!.y),
                        ) - 40,
                      bottom: 14,
                    }}
                  >
                    Shared platform
                  </div>
                )}
                <svg width={width} height={height} aria-hidden="true">
                  <defs>
                    <marker
                      id={marker}
                      viewBox="0 0 8 8"
                      refX="8"
                      refY="4"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto"
                    >
                      <path d="M0 0L8 4L0 8Z" fill="#38669b" />
                    </marker>
                  </defs>
                  {lines.map(({ edge, d, active }) => (
                    <path
                      key={edge.id}
                      d={d}
                      fill="none"
                      opacity={
                        !active
                          ? 0.18
                          : technical &&
                              changes &&
                              edge.before === edge.after &&
                              !focus
                            ? 0.54
                            : 1
                      }
                      stroke={edge.id === selected ? "#005ceb" : "#38669b"}
                      strokeWidth="1.8"
                      markerEnd={"url(#" + marker + ")"}
                      strokeDasharray={
                        edge.kind === "flow"
                          ? undefined
                          : edge.kind === "binding"
                            ? "7 4"
                            : "2 4"
                      }
                    />
                  ))}
                  {chosen?.host &&
                    lens === "flow" &&
                    lines
                      .filter((line) => line.edge === chosen)
                      .map(({ x, y }) => (
                        <path
                          key="transport"
                          d={
                            "M" +
                            x +
                            " " +
                            (y + 14) +
                            " L" +
                            (positions.get(chosen.host!)!.x + nodeWidth / 2) +
                            " " +
                            positions.get(chosen.host!)!.y
                          }
                          fill="none"
                          stroke="#255db6"
                          strokeDasharray="7 4"
                          strokeWidth={1.8}
                          markerEnd={"url(#" + marker + ")"}
                        />
                      ))}
                </svg>
                {rows.map((row) => {
                  const r = current
                    ? row.before
                    : row.after || (changes ? row.before : undefined);
                  const platform = !owner(row);
                  const external = state.providers?.[row.id];
                  if (
                    (!r && !external) ||
                    !positions.has(row.id) ||
                    (platform &&
                      (transport ? !visibleHosts.includes(row) : !showHost))
                  )
                    return null;
                  const b = r && catalog.get(r.blueprint),
                    pos = positions.get(row.id)!;
                  const recovery = r?.role === "recovery";
                  const changed =
                    changes &&
                    row.status === "Changed" &&
                    !(
                      transport &&
                      transport.to === row.id &&
                      transport.consumerGroup !== transport.priorGroup
                    );
                  return (
                    <button
                      className="am-card"
                      key={row.id}
                      style={{
                        left: pos.x,
                        top: pos.y,
                        width: nodeWidth,
                        height: nodeHeight,
                      }}
                      data-dim={!!focus && !peers.has(row.id)}
                      data-platform={platform}
                      data-role={r?.role}
                      aria-pressed={selected === row.id}
                      onClick={() => select(row.id)}
                    >
                      <b>
                        {implement && b?.metadata.icon && (
                          <Icon name={b.metadata.icon} />
                        )}
                        {row.name}
                      </b>
                      {external && <small>External provider</small>}
                      {implement && r && (
                        <small>
                          {changed &&
                            row.before &&
                            row.after?.blueprint !== row.before.blueprint &&
                            catalog.get(row.before.blueprint)?.name + " → "}
                          {b?.name} v{r.blueprint.split("/")[2]}
                        </small>
                      )}
                      {transport && lens === "flow" && pairs.has(row.id) && (
                        <small>
                          2 implementations
                          {changes &&
                            pairs.get(row.id)?.status === "Added" &&
                            " · + Recovery"}
                        </small>
                      )}
                      {changes && (
                        <span data-status={row.status}>
                          {transport &&
                            lens === "flow" &&
                            pairs.has(row.id) &&
                            "Primary · "}
                          {row.status === "Changed" && !changed
                            ? "Retained · Binding changed"
                            : row.status === "Affected"
                              ? "Retained · Affected"
                              : changed
                                ? "Δ Changed"
                                : row.status === "Added"
                                  ? recovery
                                    ? "+ Platform recovery"
                                    : "+ Added"
                                  : row.status === "Unchanged"
                                    ? "Retained"
                                    : row.status}
                        </span>
                      )}
                      {platform &&
                        (chosen?.host === row.id ||
                          transport?.host === row.id) && (
                          <small>
                            {focusedTransport?.topic} ·{" "}
                            {current
                              ? focusedTransport?.priorPartitions
                              : changes &&
                                  focusedTransport?.priorPartitions &&
                                  focusedTransport.priorPartitions !==
                                    focusedTransport.partitions
                                ? focusedTransport.priorPartitions +
                                  " → " +
                                  focusedTransport.partitions
                                : focusedTransport?.partitions}{" "}
                            partitions
                          </small>
                        )}
                    </button>
                  );
                })}
                {lines.map(({ edge, x, y, active }) => (
                  <button
                    key={edge.id}
                    className="am-edge"
                    style={{ left: x, top: y }}
                    data-dim={!active}
                    data-kind={edge.kind}
                    data-retained={changes && edge.before === edge.after}
                    aria-pressed={selected === edge.id}
                    aria-label={
                      name(edge.from) +
                      " → " +
                      name(edge.to) +
                      " · " +
                      label(edge, mode)
                    }
                    title={name(edge.from) + " → " + name(edge.to)}
                    onClick={() =>
                      edge.kind !== lens
                        ? change({ l: edge.kind }, edge.id)
                        : select(edge.id)
                    }
                  >
                    {changes && edge.before !== edge.after && (
                      <span>
                        {!edge.before ? "+ " : !edge.after ? "− " : "Δ "}
                      </span>
                    )}
                    {edge.kind === "flow" &&
                      positions.get(edge.from)?.x ===
                        positions.get(edge.to)?.x &&
                      (positions.get(edge.from)!.y > positions.get(edge.to)!.y
                        ? "↑ "
                        : "↓ ")}
                    {technical && /replicationSource/.test(label(edge, mode))
                      ? "Replication source · " +
                        label(edge, mode).split("Mode ").at(-1)
                      : label(edge, mode)}
                    {transport && edge === transport && (
                      <small className="am-scope">
                        {changes
                          ? summary
                          : scenario.group === "Integration"
                            ? current
                              ? transport.priorGroup
                              : transport.consumerGroup
                            : (current
                                ? transport.priorPartitions
                                : transport.partitions) + " partitions"}
                      </small>
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
