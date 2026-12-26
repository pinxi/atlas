import { useId, useLayoutEffect, useRef, useState } from "react";
import { Box, FileText, Radio, Layers } from "lucide-react";
export type Exposure = {
  id: string;
  name: string;
  kind: string;
  classification: "Changed" | "Direct" | "Potential" | "Context";
  parents: Set<string>;
  reasons: Set<string>;
};
import "./impact-map.css";

export const business = (h: Exposure) =>
  ["Platform", "Application", "Capability"].includes(h.kind);
function lineage(id: string, hits: Map<string, Exposure>) {
  const found = new Set<string>([id]);
  for (const key of found) hits.get(key)?.parents.forEach((p) => found.add(p));
  return found;
}
function layers<T>(items: T[], parents: (x: T) => T[]) {
  const pending = new Set(items),
    result: T[][] = [];
  while (pending.size) {
    const ready = [...pending].filter(
      (x) => !parents(x).some((p) => pending.has(p)),
    );
    if (!ready.length) {
      result.push([...pending]);
      break;
    }
    result.push(ready);
    ready.forEach((x) => pending.delete(x));
  }
  return result;
}

type Props = {
  presentation: (h: Exposure) => {
    boundary: string;
    origin: "local" | "incorporated" | "downstream" | "supporting";
    detail: string;
    label: string;
  };
  items: Exposure[];
  selected?: Exposure;
  select: (id: string) => void;
};
type Wire = { d: string; active: boolean; potential: boolean };
export function ImpactMap({ presentation, items, selected, select }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const [wires, setWires] = useState<Wire[]>([]);
  const marker = useId().replaceAll(":", "");
  const byId = new Map(items.map((h) => [h.id, h]));
  const cards = new Map(items.map((h) => [h.id, presentation(h)]));
  const active = new Set<string>();
  if (selected) {
    lineage(selected.id, byId).forEach((id) => active.add(id));
    for (const item of items)
      if (lineage(item.id, byId).has(selected.id)) active.add(item.id);
  }
  const parents = (h: Exposure) =>
    items.filter(
      (p) =>
        h.parents.has(p.id) &&
        ![...h.parents].some(
          (other) => other !== p.id && lineage(other, byId).has(p.id),
        ),
    );
  const boundary = (h: Exposure) => cards.get(h.id)!.boundary;
  const groups = new Map<string, Exposure[]>();
  for (const h of items) {
    const key = boundary(h);
    groups.set(key, [...(groups.get(key) || []), h]);
  }
  const bands = layers([...groups.keys()], (key) =>
    groups
      .get(key)!
      .flatMap((h) => parents(h).map(boundary))
      .filter((k) => k !== key),
  );
  const links = items.flatMap((h) => parents(h).map((p) => [p.id, h.id]));
  const signature = JSON.stringify([
    items.map((h) => [h.id, boundary(h), h.classification]),
    links,
    [...active],
  ]);
  useLayoutEffect(() => {
    const root = frame.current!;
    const buttons = [...root.querySelectorAll<HTMLElement>(".pi-node")];
    const draw = () => {
      const area = root.getBoundingClientRect();
      const boxes = new Map(
        buttons.map((b) => [b.dataset.id, b.getBoundingClientRect()]),
      );
      setWires(
        links.flatMap(([from, to]) => {
          const a = boxes.get(from),
            b = boxes.get(to);
          if (!a || !b) return [];
          const horizontal =
            a.right <= b.left && a.top < b.bottom && b.top < a.bottom;
          if (!horizontal && b.top < a.bottom) return [];
          const x = (horizontal ? a.right : a.left + a.width / 2) - area.left;
          const y = (horizontal ? a.top + a.height / 2 : a.bottom) - area.top;
          const u =
            (horizontal ? b.left - 2 : b.left + b.width / 2) - area.left;
          const v = (horizontal ? b.top + b.height / 2 : b.top - 2) - area.top;
          const mid = (y + v) / 2;
          // Cards can wrap below another consumer on narrow screens.
          const blocked = [...boxes.values()].some(
            (box) =>
              box !== a &&
              box !== b &&
              box.right > area.left + Math.min(x, u) - 2 &&
              box.left < area.left + Math.max(x, u) + 2 &&
              box.bottom > area.top + Math.min(y, v) - 2 &&
              box.top < area.top + Math.max(y, v) + 2,
          );
          let d = horizontal
            ? `M${x} ${y} L${u} ${v}`
            : `M${x} ${y} C${x} ${mid} ${u} ${mid} ${u} ${v}`;
          if (blocked) {
            // Reach an outer card through its free margin. Never draw
            // across another node to get to the middle of a row.
            const left = b.left - area.left;
            const right = area.right - b.right;
            if (horizontal || Math.min(left, right) > 16) return [];
            const side = left <= right ? 0 : area.width;
            const end = left <= right ? left - 2 : area.width - right + 2;
            const center = b.top - area.top + b.height / 2;
            d = `M${x} ${y} v8 H${side} V${center} H${end}`;
          }
          return [
            {
              d,
              active: !active.size || (active.has(from) && active.has(to)),
              potential: byId.get(to)?.classification === "Potential",
            },
          ];
        }),
      );
    };
    const observer = new ResizeObserver(draw);
    observer.observe(root);
    buttons.forEach((b) => observer.observe(b));
    draw();
    return () => observer.disconnect();
  }, [signature]);
  function node(h: Exposure) {
    const card = cards.get(h.id);
    const Icon =
      h.kind === "Information"
        ? FileText
        : h.kind === "Shared implementation"
          ? Radio
          : business(h)
            ? Layers
            : Box;
    const highlighted = !active.size || active.has(h.id);
    return (
      <button
        key={h.id}
        data-id={h.id}
        data-role={h.classification}
        data-origin={card?.origin}
        className="pi-node"
        aria-pressed={selected === h}
        data-dim={!highlighted}
        onClick={() => select(h.id)}
      >
        <span className="pm-role">
          <Icon size={15} />
          {card?.label}
        </span>
        <b>{h.name}</b>
        {card?.detail && <span className="pm-reason">{card.detail}</span>}
      </button>
    );
  }
  return (
    <div className="pi-map" data-composed={!!presentation}>
      <div className="pm-frame" ref={frame}>
        <svg className="pm-wires" aria-hidden="true">
          <defs>
            <marker
              id={marker}
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M0 0L8 4L0 8Z" fill="#456a99" />
            </marker>
          </defs>
          {wires.map(({ d, active, potential }, i) => (
            <path
              key={i}
              fill="none"
              d={d}
              markerEnd={"url(#" + marker + ")"}
              stroke="#456a99"
              strokeDasharray={potential ? "4 3" : undefined}
              strokeWidth="1.65"
              opacity={active ? 1 : 0.16}
            />
          ))}
        </svg>
        {bands.map((band, i) => (
          <div
            className="pm-band"
            key={i}
            data-single={band.every((key) => groups.get(key)!.length === 1)}
          >
            {band.map((key) => {
              const members = groups.get(key)!;
              const origins = members.map((h) => cards.get(h.id)?.origin);
              const origin = origins.includes("incorporated")
                ? "incorporated"
                : origins.includes("local")
                  ? "local"
                  : origins[0];
              const levels = layers(members, parents);
              const chain =
                band.length === 1 &&
                levels.every((l) => l.length === 1) &&
                members.length <= 3;
              return (
                <div className="pi-boundary" data-origin={origin} key={key}>
                  <div className="pm-heading">{key}</div>
                  {(chain ? [levels.flat()] : levels).map((level, n) => (
                    <div key={n} className="pm-row">
                      {level.map(node)}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
