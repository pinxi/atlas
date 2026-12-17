import { Fragment, useState, type ReactNode } from "react";
import { ArrowRight, Cable, Link2 } from "lucide-react";
import type { DeltaRow, DeltaLink } from "./contract-delta";
import "./contract-topology.css";

type Props = {
  rows: DeltaRow[];
  links: DeltaLink[];
  selected: string;
  onSelect: (id: string) => void;
  renderRow: (row: DeltaRow) => ReactNode;
};

// Work back from the sinks so that peer clients of the same store line up.
// Cyclic and long links use named destinations rather than crossing other nodes.
function layers(rows: DeltaRow[], links: DeltaLink[]) {
  const pending = new Set(rows.map((r) => r.id));
  const levels: DeltaRow[][] = [];
  while (pending.size) {
    const remaining = rows.filter((r) => pending.has(r.id));
    const sinks = remaining.filter(
      (r) => !links.some((l) => l.from === r.id && pending.has(l.to)),
    );
    const level = sinks.length ? sinks : remaining;
    levels.unshift(level);
    level.forEach((r) => pending.delete(r.id));
  }
  return levels;
}

function caption(link: DeltaLink) {
  const { before, after } = link;
  if (before === after) return after;
  if (!before) return "+ " + after;
  if (!after) return "− " + before;
  if (link.kind === "binding") {
    const [input, previous] = before.split(" → ");
    const [next, output] = after.split(" → ");
    if (input === next && previous && output)
      return `${input} · ${previous} → ${output}`;
  }
  return before + " → " + after;
}

export function ContractTopology({
  rows,
  links,
  selected,
  onSelect,
  renderRow,
}: Props) {
  const [visible, setVisible] = useState({ binding: true, connectivity: true });
  const nodes = new Map(rows.map((r) => [r.id, r]));
  const edges = links.filter(
    (l) => visible[l.kind] && nodes.has(l.from) && nodes.has(l.to),
  );
  const levels = layers(rows, edges);
  return (
    <div className="ct-topology">
      <div className="ct-layers">
        {(["binding", "connectivity"] as const).map((kind) => (
          <label key={kind}>
            <input
              type="checkbox"
              checked={visible[kind]}
              onChange={() =>
                setVisible({ ...visible, [kind]: !visible[kind] })
              }
            />
            {kind === "binding" ? (
              <>
                <Link2 size={14} />
                Bindings
              </>
            ) : (
              <>
                <Cable size={14} />
                Connectivity
              </>
            )}
          </label>
        ))}
      </div>
      <div className="ct-grid">
        {levels.map((level, i) => {
          const next = levels[i + 1] || [];
          const paths = level.flatMap((row) => {
            const out = edges.filter((l) => l.from === row.id);
            return [...new Set(out.map((l) => l.to))]
              .map((id) => ({
                from: row,
                to: nodes.get(id)!,
                labels: out.filter((l) => l.to === id),
              }))
              .sort((a, b) => next.indexOf(a.to) - next.indexOf(b.to));
          });
          const compact =
            level.length > 2 ||
            next.length > 2 ||
            paths.length > 4 ||
            paths.some((p) => !next.includes(p.to));
          const starts = level.map((_, j) => (100 * (j + 0.5)) / level.length);
          const ends = next.map((_, j) => (100 * (j + 0.5)) / next.length);
          return (
            <Fragment key={i}>
              <div className={"ct-level" + (compact ? " ct-compact" : "")}>
                {level.map((row) => (
                  <div key={row.id} className="ct-slot">
                    <button
                      className="ct-node"
                      aria-pressed={selected === row.id}
                      onClick={() => onSelect(row.id)}
                    >
                      {renderRow(row)}
                    </button>
                    {paths
                      .filter((path) => path.from === row)
                      .map((path) => (
                        <button
                          key={path.to.id}
                          className="ct-jump"
                          onClick={() => onSelect(path.to.id)}
                        >
                          <strong>
                            <ArrowRight size={14} /> {path.to.name}
                          </strong>
                          {path.labels.map((l, j) => (
                            <span key={j} data-changed={l.before !== l.after}>
                              {caption(l)}
                            </span>
                          ))}
                        </button>
                      ))}
                  </div>
                ))}
              </div>
              {!compact && paths.length > 0 && (
                <div className="ct-routes">
                  {paths.map(({ from, to, labels }, j) => {
                    const x = (100 * (j + 0.5)) / paths.length;
                    const start = starts[level.indexOf(from)];
                    const end = ends[next.indexOf(to)];
                    const changed = labels.some((l) => l.before !== l.after);
                    return (
                      <div
                        className="ct-route"
                        key={j}
                        data-changed={changed}
                        data-focus={selected === from.id || selected === to.id}
                      >
                        <svg
                          className="ct-line"
                          viewBox="0 0 100 40"
                          preserveAspectRatio="none"
                          aria-hidden
                        >
                          <path
                            d={`M ${start} 0 C ${start} 18 ${x} 22 ${x} 40`}
                          />
                        </svg>
                        <button
                          className="ct-edge"
                          aria-label={
                            from.name +
                            " → " +
                            to.name +
                            " · " +
                            labels.map(caption).join(", ")
                          }
                          onClick={() => onSelect(from.id)}
                        >
                          {labels.map((l, k) => (
                            <span key={k} data-changed={l.before !== l.after}>
                              {l.kind === "binding" ? (
                                <Link2 size={12} />
                              ) : (
                                <Cable size={12} />
                              )}{" "}
                              {caption(l)}
                            </span>
                          ))}
                        </button>
                        <svg
                          className="ct-line"
                          viewBox="0 0 100 40"
                          preserveAspectRatio="none"
                          aria-hidden
                        >
                          <path d={`M ${x} 0 C ${x} 20 ${end} 18 ${end} 38`} />
                        </svg>
                        <i style={{ left: end + "%" }} />
                      </div>
                    );
                  })}
                </div>
              )}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
