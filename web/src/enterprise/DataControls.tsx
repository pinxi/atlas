import { useEffect, useRef, useState } from "react";
import { X, Plus, Trash2, ArrowRight } from "lucide-react";
import { decisionData, items } from "./start";
import { workspace } from "./start";
import {
  type Query,
  type Result,
  type Step,
  type Scope,
  type Display,
  displayDefaults,
} from "./data-model";

export const implementation: Step[] = [
  { direction: "in", relationship: "PROVIDES", kind: "Blueprint" },
  {
    direction: "out",
    relationship: "INCLUDES",
    kind: "Product",
  },
];
const presets: Record<string, Step[]> = {
  "Blueprint delivery": [...implementation.slice(1)],
  "Application structure": [
    { direction: "out", relationship: "DEFINES", kind: "Component" },
  ],
  "Contract scope": [{ direction: "out", relationship: "SCOPES" }],
  "Information consumers": [
    { direction: "in", relationship: "REQUIRES", kind: "Component" },
  ],
  "Capability providers": [
    { direction: "in", relationship: "PROVIDES", kind: "Component" },
  ],
  "Policy scope": [{ direction: "out", relationship: "SCOPES" }],
  "Platform applications": [
    { direction: "out", relationship: "INCLUDES", kind: "Application" },
    { direction: "out", relationship: "DEFINES", kind: "Component" },
  ],
};
const consumers: Step[] = [
  {
    direction: "in",
    relationship: "INCLUDES",
    kind: "Blueprint",
    name: "Private API",
  },
  { direction: "in", relationship: "BINDS_TO" },
];
const blank: Step = { direction: "out", relationship: "INCLUDES" };
const unique = (values: (string | undefined)[]) =>
  Array.from(new Set(values.filter(Boolean) as string[])).sort();
export function scopeName(s: Scope) {
  const key =
    s.type === "platform"
      ? "Platform/" + Object.keys(s.pins || {})[0]
      : s.contract;
  return key ? items[key]?.name || key : "Entire catalog";
}
export function stepName(s: Step) {
  return (
    (s.direction === "in" ? "← " : "→ ") +
    s.relationship +
    " " +
    (s.name || s.key?.split("/")[1]?.replaceAll("-", " ") || s.kind || "") +
    Object.entries(s.properties || {})
      .map(([k, v]) => " " + k + "=" + v)
      .join("")
  );
}
function Field({
  title,
  value,
  list,
  change,
  empty,
}: {
  title: string;
  value?: string;
  list: string[];
  change: (s: string) => void;
  empty?: string;
}) {
  return (
    <label>
      {title}
      <select value={value || ""} onChange={(e) => change(e.target.value)}>
        {empty && <option value="">{empty}</option>}
        {list.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
}
function Condition({
  s,
  set,
  data,
  remove,
}: {
  s: Step;
  set: (s: Step) => void;
  data: Result;
  remove?: () => void;
}) {
  const links = data.edges.filter((e) => e.relationship === s.relationship);
  const targets = unique(
    links.map((e) => (s.direction === "out" ? e.to : e.from)),
  )
    .map((k) => data.nodes[k])
    .filter(Boolean);
  const kinds = unique(targets.map((n) => n.kind));
  const names = unique(
    targets.filter((n) => n.kind === s.kind).map((n) => n.name),
  );
  const props = unique(links.flatMap((e) => Object.keys(e.properties || {})));
  const update = (patch: Partial<Step>) => set({ ...s, ...patch });
  return (
    <div className="dx-step">
      <div className="dx-line">
        <select
          aria-label="Direction"
          value={s.direction}
          onChange={() =>
            set({
              direction: s.direction === "in" ? "out" : "in",
              relationship: s.relationship,
            })
          }
        >
          <option value="out">Outgoing</option>
          <option value="in">Incoming</option>
        </select>
        <select
          aria-label="Relationship"
          value={s.relationship}
          onChange={(e) =>
            set({ direction: s.direction, relationship: e.target.value })
          }
        >
          {unique([
            ...data.edges.map((x) => x.relationship),
            s.relationship,
          ]).map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        {remove && (
          <button type="button" aria-label="Remove condition" onClick={remove}>
            <Trash2 />
          </button>
        )}
      </div>
      <div className="dx-pair">
        <Field
          title="Connected kind"
          empty="Any kind"
          list={unique([...kinds, s.kind])}
          value={s.kind}
          change={(kind) => update({ kind, key: undefined, name: undefined })}
        />
        <label>
          Connected entity
          <select
            disabled={!s.kind}
            value={s.key || s.name || ""}
            onChange={(e) =>
              update(
                e.target.value.includes("/")
                  ? { key: e.target.value, name: undefined }
                  : { name: e.target.value, key: undefined },
              )
            }
          >
            <option value="">Any entity</option>
            {names.map((name) => (
              <option key={name}>{name}</option>
            ))}
            {targets
              .filter((n) => n.kind === s.kind)
              .map((n) => (
                <option key={n.key} value={n.key}>
                  {n.name} · {n.version}
                </option>
              ))}
          </select>
        </label>
      </div>
      {props.length > 0 && (
        <details open={!!Object.keys(s.properties || {}).length}>
          <summary>Relationship properties</summary>
          {props.map((k) => (
            <Field
              key={k}
              title={k}
              value={s.properties?.[k]}
              list={unique(
                links.map((e) =>
                  e.properties?.[k] == null ? "" : String(e.properties[k]),
                ),
              )}
              empty="Any value"
              change={(v) => {
                const p = { ...s.properties };
                if (v) p[k] = v;
                else delete p[k];
                update({ properties: p });
              }}
            />
          ))}
        </details>
      )}
    </div>
  );
}
function toggle(values: string[] | undefined, key: string) {
  return values?.includes(key)
    ? values.filter((k) => k !== key)
    : [...(values || []), key];
}
function ScopeFields({
  scope,
  set,
}: {
  scope: Scope;
  set: (s: Scope) => void;
}) {
  return (
    <label>
      Scope
      <select
        aria-label="Scope"
        value={
          scope.type === "platform"
            ? "Platform/" + Object.keys(scope.pins || {})[0]
            : scope.contract || ""
        }
        onChange={(ev) => {
          const key = ev.target.value;
          set(
            !key
              ? { type: "catalog" }
              : key.startsWith("Contract/")
                ? { type: "contract", contract: key }
                : {
                    type: "platform",
                    pins: { [key.split("/")[1]]: "current" },
                  },
          );
        }}
      >
        <option value="">Entire catalog</option>
        {["Platform", "Contract"].map((kind) => (
          <optgroup key={kind} label={kind + "s"}>
            {decisionData.records
              .filter((r) => r.kind === kind)
              .map((r) => (
                <option key={r.key} value={r.key}>
                  {r.name}
                  {r.version ? " · v" + r.version : ""}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
export function DataControls({
  panel,
  query,
  display,
  data,
  apply,
  close,
}: {
  panel: string;
  query: Query;
  display: Display;
  data: Result;
  apply: (q: Query, d: Display) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const [q, change] = useState(query);
  const [d, displayChange] = useState(display);
  const [trace, editTrace] = useState(
    query.trace || {
      steps:
        (
          {
            Application: presets["Application structure"],
            Platform: presets["Platform applications"],
            Policy: presets["Policy scope"],
            Information: presets["Information consumers"],
            Contract: presets["Contract scope"],
            Blueprint: presets["Blueprint delivery"],
          } as Record<string, Step[]>
        )[query.entities.kinds?.[0] || ""] ||
        (query.entities.capability === "Networking" ||
        query.entities.kinds?.includes("Capability")
          ? implementation
          : [blank]),
      allowNonMatchingIntermediates: true,
      requirePath: false,
    },
  );
  const e = q.entities;
  const update = (patch: Partial<typeof e>) =>
    change({ ...q, entities: { ...e, ...patch } });
  const nodes = Object.values(data.nodes);
  const filter = panel === "Filters",
    path = panel === "Trace paths";
  const steps = path ? trace.steps : q.hasRelationship;
  const setSteps = (steps: Step[]) =>
    path
      ? editTrace({ ...trace, steps })
      : change({ ...q, hasRelationship: steps });
  const conditions = (
    <>
      {steps.map((s, i) => (
        <div key={i}>
          {path && <b>Step {i + 1}</b>}
          <Condition
            data={data}
            s={s}
            set={(next) => setSteps(steps.map((x, j) => (i === j ? next : x)))}
            remove={
              !path || steps.length > 1
                ? () => setSteps(steps.filter((_, j) => i !== j))
                : undefined
            }
          />
        </div>
      ))}
      <button
        type="button"
        disabled={steps.length >= 6}
        onClick={() => setSteps([...steps, blank])}
      >
        <Plus />
        {path ? "Add step" : "Add condition"}
      </button>
    </>
  );
  const choose = (patch: Partial<Display>) => displayChange({ ...d, ...patch });
  const reset = () => {
    if (filter) change({ ...q, entities: {}, hasRelationship: [] });
    else if (path) {
      apply({ ...q, trace: undefined }, d);
    } else if (panel === "Display") displayChange(displayDefaults);
    else change({ ...q, scope: { type: "catalog" } });
  };
  return (
    <dialog
      className="dx-drawer"
      ref={dialog}
      aria-label={panel}
      onCancel={close}
      onClick={(ev) => {
        if (ev.target === dialog.current) close();
      }}
    >
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          apply(path ? { ...q, trace } : q, d);
        }}
      >
        <header>
          <h2>{panel}</h2>
          <button type="button" aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        <div className="dx-fields">
          {panel === "Scope" && (
            <ScopeFields
              scope={q.scope}
              set={(scope) => change({ ...q, scope })}
            />
          )}
          {filter && (
            <>
              <b>Entities</b>
              <div className="dx-pair">
                <Field
                  title="Stream"
                  empty="All streams"
                  list={unique([
                    ...workspace.streams.map((x) => x.name),
                    ...nodes.flatMap(
                      (n) => n.classifications?.map((c) => c.stream) || [],
                    ),
                  ])}
                  value={e.stream}
                  change={(stream) => update({ stream, capability: undefined })}
                />
                <Field
                  title="Bucket"
                  empty="All buckets"
                  list={workspace.streams
                    .filter((x) => !e.stream || e.stream === x.name)
                    .flatMap((x) => x.buckets.map((b) => b.name))}
                  value={e.capability}
                  change={(capability) =>
                    update({
                      capability,
                      stream:
                        workspace.streams.find((x) =>
                          x.buckets.some((b) => b.name === capability),
                        )?.name || e.stream,
                    })
                  }
                />
              </div>
              <details open>
                <summary>Entity kind</summary>
                <p>
                  Components and named bindings are embedded. Blueprints,
                  Policies and Contracts are versioned.
                </p>
                <div className="dx-kinds">
                  {unique(nodes.map((n) => n.kind)).map((k) => {
                    const count = nodes.filter(
                      (n) =>
                        n.kind === k &&
                        (!(e.stream || e.capability) ||
                          n.classifications?.some(
                            (c) =>
                              (!e.stream || c.stream === e.stream) &&
                              (!e.capability || c.capability === e.capability),
                          )),
                    ).length;
                    return (
                      <label className="dx-check" key={k}>
                        <input
                          type="checkbox"
                          checked={!!e.kinds?.includes(k)}
                          onChange={() =>
                            update({ kinds: toggle(e.kinds || [], k) })
                          }
                        />
                        {k}
                        <small>{count}</small>
                      </label>
                    );
                  })}
                </div>
              </details>
              <div className="dx-pair">
                <Field
                  title="Lifecycle"
                  empty="Any status"
                  list={unique(nodes.map((n) => n.status))}
                  value={e.status}
                  change={(status) => update({ status })}
                />
                <label>
                  Version
                  <select
                    value={e.versions || "all"}
                    onChange={(ev) => update({ versions: ev.target.value })}
                  >
                    <option value="all">All revisions</option>
                    <option value="published">Published revisions</option>
                    <option value="latest">Highest version</option>
                    <option value="active">Active only</option>
                  </select>
                </label>
              </div>
              <Field
                title="Owner"
                empty="Any owner"
                list={unique(nodes.map((n) => n.owner))}
                value={e.owner}
                change={(owner) => update({ owner })}
              />

              <b>Has relationship</b>
              {conditions}
            </>
          )}
          {path && (
            <>
              <b>Start from matching entities</b>
              <div className="dx-line">
                <button
                  type="button"
                  onClick={() => editTrace({ ...trace, steps: implementation })}
                >
                  Capability <ArrowRight /> Product
                </button>
                <button
                  type="button"
                  onClick={() => editTrace({ ...trace, steps: consumers })}
                >
                  Private API consumers
                </button>
              </div>
              <select
                aria-label="Catalog trace"
                value=""
                onChange={(ev) =>
                  editTrace({ ...trace, steps: presets[ev.target.value] })
                }
              >
                <option value="" disabled>
                  More catalog paths…
                </option>
                {Object.keys(presets).map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
              {conditions}
              <label className="dx-check">
                <input
                  type="checkbox"
                  checked={trace.allowNonMatchingIntermediates}
                  onChange={() =>
                    editTrace({
                      ...trace,
                      allowNonMatchingIntermediates:
                        !trace.allowNonMatchingIntermediates,
                    })
                  }
                />
                Allow non-matching intermediate entities
              </label>
              <label className="dx-check">
                <input
                  type="checkbox"
                  checked={trace.requirePath}
                  onChange={() =>
                    editTrace({ ...trace, requirePath: !trace.requirePath })
                  }
                />
                Keep only matches with a path
              </label>
            </>
          )}
          {panel === "Display" && (
            <>
              <label>
                Revisions
                <select
                  value={d.grouping}
                  onChange={(ev) => choose({ grouping: ev.target.value })}
                >
                  <option value="adaptive">Adaptive</option>
                  <option value="logical">Logical</option>
                  <option value="revisions">Individual revisions</option>
                </select>
              </label>

              <b>Show relationships</b>
              <label className="dx-check">
                <input
                  type="checkbox"
                  checked={!d.types.length}
                  onChange={() => choose({ types: [] })}
                />
                All relationship types
              </label>
              {unique(data.edges.map((x) => x.relationship)).map((t) => (
                <label key={t} className="dx-check">
                  <input
                    type="checkbox"
                    checked={d.types.includes(t)}
                    onChange={() => choose({ types: toggle(d.types, t) })}
                  />
                  {t}
                </label>
              ))}
            </>
          )}
        </div>
        <footer>
          <button type="button" onClick={reset}>
            {path ? "Clear trace" : "Reset"}
          </button>
          <button
            className="dx-primary"
            disabled={
              (q.scope.type === "platform" &&
                !Object.keys(q.scope.pins || {}).length) ||
              q.scope.states?.length === 0
            }
          >
            {path
              ? "Trace paths"
              : filter
                ? "Apply filters"
                : panel === "Scope"
                  ? "Apply scope"
                  : "Apply display"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
