import { ArrowRight } from "lucide-react";
import type { DeltaRow } from "./contract-delta";
import type { Entity } from "./Entity";
import "./map-workflow.css";

type Step = {
  id: string;
  name?: string;
  performer: string;
  transitions?: { condition?: string; to: string }[];
};

export function MapWorkflow({
  record,
  rows,
  select,
  selected,
}: {
  record: Entity;
  rows: DeltaRow[];
  select: (id: string) => void;
  selected?: string;
}) {
  const steps = (record.specification.steps || []) as Step[];
  const labels = new Map(steps.map((s) => [s.id, s.name || s.id]));
  return (
    <div className="mw-focus" aria-label={record.name} role="region">
      <div className="mw-heading">
        <b>{record.name}</b>
        <small>
          v{record.version} · {steps.length} steps
        </small>
      </div>
      {steps.map((step) => {
        const performers = rows.filter(
          (r) =>
            r.id === step.performer ||
            [r.before, r.after].some((i) =>
              i?.subjects?.includes(step.performer),
            ),
        );
        return (
          <div className="mw-step" key={step.id}>
            <div>
              <b>{labels.get(step.id)}</b>
              {performers.length ? (
                performers.map((r) => (
                  <button
                    key={r.id}
                    aria-pressed={selected === r.id}
                    onClick={() => select(r.id)}
                  >
                    {r.name}
                  </button>
                ))
              ) : (
                <small>{step.performer}</small>
              )}
            </div>
            <div>
              {step.transitions?.length ? (
                step.transitions.map(({ condition, to }, i) => (
                  <span className="mw-path" key={i}>
                    {condition && <em>{condition}</em>}
                    <ArrowRight size={14} aria-hidden />
                    {labels.get(to) || to}
                  </span>
                ))
              ) : (
                <small>End of workflow</small>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
