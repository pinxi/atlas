import { yaml } from "./Orders";
import { ChevronDown, ArrowRight } from "lucide-react";
import type { Entity } from "./Entity";
import type {
  ArchitecturalState as State,
  Realization,
  AgreementSpec,
} from "./Agreement";
import "./target.css";

// Match the backend's stable responsibility keys, including recovery roles.
const identity = (r: Realization) =>
  r.responsibility || r.subjects?.slice().sort().join(" + ") || r.id;

function index(state: State) {
  const rows = new Map((state.realizations || []).map((r) => [identity(r), r]));
  const ids = new Map(
    (state.realizations || []).map((r) => [r.id, identity(r)]),
  );
  const resolve = (id: string) => ids.get(id) || id;
  const fields = new Map<string, Map<string, string>>();
  function add(key: string, field: string, value: string) {
    if (!fields.has(key)) fields.set(key, new Map());
    const row = fields.get(key)!;
    row.set(field, row.has(field) ? row.get(field) + " · " + value : value);
  }
  for (const [key, r] of rows) {
    for (const [name, value] of Object.entries(r.configuration || {}))
      add(key, name, typeof value === "string" ? value : JSON.stringify(value));
    if (r.externalRef)
      add(
        key,
        "External service",
        r.externalRef.system + "/" + r.externalRef.id,
      );
    if (r.responsibility && r.subjects?.length)
      add(key, "Subjects", r.subjects.join(", "));
  }
  for (const b of state.bindings || []) {
    const from = resolve(b.from);
    const to = resolve(b.to);
    if (!rows.has(to) && !fields.has(to)) fields.set(to, new Map());
    const input = b.input || b.properties?.input || "Binding";
    const output = b.output || b.properties?.output;
    const label = output ? input + " → " + output : input;
    const properties = Object.entries(b.properties || {})
      .filter(([k]) => k !== "input" && k !== "output")
      .map(([k, v]) => k + " " + v);
    add(from, "Binding · " + input, [to, label, ...properties].join(" · "));
  }
  for (const c of state.connectivity || []) {
    if (!rows.has(resolve(c.to)) && !fields.has(resolve(c.to)))
      fields.set(resolve(c.to), new Map());
    add(
      resolve(c.from),
      "Network · " + resolve(c.to),
      [c.protocol?.toUpperCase(), c.port, c.encryption]
        .filter(Boolean)
        .join(" "),
    );
  }
  for (const r of state.representations || []) {
    const { implementation, realization, object, ...details } = r;
    const dest = implementation || realization;
    if (dest)
      add(
        resolve(dest),
        "Information · " + object,
        Object.values(details)
          .map((v) => (typeof v === "string" ? v : JSON.stringify(v)))
          .filter((v) => v !== "{}")
          .join(" · ") || "Bound",
      );
  }
  return { rows, fields, resolve };
}

// The focused Definition is a slice of the selected state, never a new record.
export function focusedDefinition(spec: AgreementSpec, hash: string) {
  const [, , , , , , to, , , focus] = hash.split("/");
  const state = spec.states.find((s) => s.id === to);
  if (!focus || !state) return;
  const { rows, resolve } = index(state);
  const key = [
    ...new Set([
      ...rows.keys(),
      ...(state.bindings || []).map((b) => resolve(b.from)),
      ...(state.representations || []).map((r) =>
        resolve(r.implementation || r.realization || ""),
      ),
      ...(state.connectivity || []).map((c) => resolve(c.from)),
    ]),
  ].find((k) => encodeURIComponent(k) === focus);
  if (!key) return;
  const selected = rows.get(key);
  return yaml({
    state: state.id,
    ...(selected ? { realization: selected } : { external: key }),
    bindings: (state.bindings || []).filter((b) =>
      [resolve(b.from), resolve(b.to)].includes(key),
    ),
    connectivity: (state.connectivity || []).filter((c) =>
      [resolve(c.from), resolve(c.to)].includes(key),
    ),
    representations: (state.representations || []).filter(
      (r) => resolve(r.implementation || r.realization || "") === key,
    ),
  });
}

export function Target({
  spec,
  all,
  route,
  hash,
}: {
  spec: AgreementSpec;
  all: Entity[];
  route: string;
  hash: string;
}) {
  const [, , , , , tab, to, from, filter, focus] = hash.split("/");
  const states = spec.states;
  const target =
    states.find((s) => s.id === to) || states.find((s) => s.role === "target")!;
  const baseline =
    states.find((s) => s.id === from) ||
    states.find((s) => s.role === "baseline")!;
  if (!target || !baseline)
    return <section>Choose a baseline and a target to review changes.</section>;
  const source = index(baseline),
    desired = index(target);
  const path = (t = target.id, b = baseline.id, f = filter, row = "") =>
    route +
    "Target/" +
    (tab || "Definition") +
    "/" +
    t +
    "/" +
    b +
    "/" +
    (f || "all") +
    (row ? "/" + row : "");
  const catalog = new Map(
    all.map((e) => [[e.kind, e.id, e.version].join("/"), e]),
  );
  const names = new Map<string, string>();
  for (const s of [baseline, target]) {
    for (const pin of [
      ...(s.applications || []),
      ...(s.externalReferences || []),
    ]) {
      for (const c of catalog.get(pin)?.specification.components || [])
        names.set(
          pin.split("/").slice(0, 2).join("/") + "#" + c.id,
          c.name || c.id,
        );
    }
  }
  const pretty = (s: string) =>
    s.replace(
      /Application\/[\w-]+#[\w-]+|InformationObject\/[\w.-]+\/[\w.-]+/g,
      (ref) => names.get(ref) || catalog.get(ref)?.name || ref,
    );
  const pin = (ref?: string) =>
    ref ? (
      <a href={"#records/" + ref}>
        {catalog.get(ref)?.name || ref.split("/")[1]} · {ref.split("/")[2]}
      </a>
    ) : (
      "—"
    );
  const items = [
    ...new Set([
      ...desired.rows.keys(),
      ...source.rows.keys(),
      ...desired.fields.keys(),
      ...source.fields.keys(),
    ]),
  ].map((key) => {
    const a = source.rows.get(key),
      b = desired.rows.get(key);
    const before = source.fields.get(key),
      after = desired.fields.get(key);
    const fields = [
      ...new Set([...(before?.keys() || []), ...(after?.keys() || [])]),
    ].map((label) => ({
      label,
      left: before?.get(label),
      right: after?.get(label),
    }));
    const changed = fields.filter((x) => x.left !== x.right);
    const external = !a && !b;
    const status = external
      ? "External"
      : !a
        ? "Added"
        : !b
          ? "Removed"
          : a.blueprint !== b.blueprint
            ? "Replaced"
            : changed.length
              ? "Updated"
              : "Unchanged";
    const name = b?.name || a?.name || pretty(key);
    const subjects = new Set([
      key,
      ...(a?.subjects || []),
      ...(b?.subjects || []),
    ]);
    const mappings = (spec.mappings || []).filter(
      (m) =>
        (!m.fromState || m.fromState === baseline.id) &&
        (!m.toState || m.toState === target.id) &&
        ((m.subject && subjects.has(m.subject)) ||
          (m.relationship &&
            (subjects.has(m.relationship.from) ||
              subjects.has(m.relationship.to))) ||
          [...(m.from || []), ...(m.to || [])].some((x) => subjects.has(x))),
    );
    return { key, a, b, name, status, external, fields, changed, mappings };
  });
  const isChange = (r: (typeof items)[number]) =>
    r.status !== "Unchanged" && (!r.external || r.changed.length > 0);
  const managed = items.filter((r) => !r.external);
  const external = items.filter((r) => r.external);
  const added = (target.workflows || []).filter(
    (w) => !baseline.workflows?.includes(w),
  );
  const removed = (baseline.workflows || []).filter(
    (w) => !target.workflows?.includes(w),
  );
  const picker = (
    label: string,
    selected: string,
    change: (v: string) => void,
  ) => (
    <label>
      {label}
      <select value={selected} onChange={(e) => change(e.target.value)}>
        {states.map((s) => (
          <option key={s.id} value={s.id}>
            {s.id} · {s.name || s.role}
          </option>
        ))}
      </select>
    </label>
  );
  const render = (r: (typeof items)[number]) => {
    const id = encodeURIComponent(r.key);
    const open = focus === id || focus === r.key;
    const bp = (row?: Realization) =>
      row
        ? (catalog.get(row.blueprint)?.name || row.blueprint.split("/")[1]) +
          " · " +
          row.blueprint.split("/")[2]
        : "—";
    const intent =
      baseline.role === "baseline" && target.role === "target"
        ? r.mappings.find((m) => m.subject && !m.relationship)?.disposition
        : undefined;
    const acceptance = r.mappings.filter((m) =>
      spec.requirements?.some((q) => q.mappings?.includes(m.id)),
    );
    return (
      <div className="tg-row" key={r.key}>
        <button
          className="tg-toggle"
          aria-expanded={open}
          onClick={() =>
            (location.hash = path(
              target.id,
              baseline.id,
              filter,
              open ? "" : id,
            ))
          }
        >
          <strong>{r.name}</strong>
          <span>{r.external ? "External dependency" : bp(r.b || r.a)}</span>
          <span className="tg-status" data-change={isChange(r)}>
            {r.external
              ? r.changed.length
                ? "Affected"
                : "Unchanged"
              : intent
                ? intent[0].toUpperCase() + intent.slice(1)
                : r.status}
          </span>
          <ChevronDown size={16} />
        </button>
        {open && (
          <div className="tg-details">
            {r.external && !r.fields.length && (
              <p>
                External endpoint. See the consuming responsibility for the
                binding.
              </p>
            )}
            <div className="tg-line">
              <strong>Selection</strong>
              <strong>{baseline.id}</strong>
              <strong>{target.id}</strong>
            </div>
            {!r.external && (
              <div className="tg-line">
                <b>Blueprint</b>
                <div>{pin(r.a?.blueprint)}</div>
                <div>{pin(r.b?.blueprint)}</div>
              </div>
            )}
            {r.fields.map((x) => (
              <div
                className="tg-line"
                data-change={x.left !== x.right}
                key={x.label}
              >
                <b>{pretty(x.label)}</b>
                <div>{pretty(x.left || "—")}</div>
                <div>{pretty(x.right || "—")}</div>
              </div>
            ))}
            {!!acceptance.length && (
              <div className="tg-criteria">
                <strong>Acceptance requirements</strong>
                {acceptance.map((m) => (
                  <a key={m.id} href={route + "Acceptance/Definition/" + m.id}>
                    {m.id} · {m.disposition} →{" "}
                    {spec.requirements
                      .filter((q) => q.mappings.includes(m.id))
                      .map((q) => q.id)
                      .join(", ")}
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };
  return (
    <div className="tg">
      <section>
        <header>
          <h2>Target architecture</h2>
          <a href={route + "Production/Definition/" + target.id}>
            Preview production <ArrowRight size={15} />
          </a>
        </header>
        <div className="tg-pickers">
          {picker(
            "Compare from",
            baseline.id,
            (v) => (location.hash = path(target.id, v)),
          )}
          {picker("Review state", target.id, (v) => (location.hash = path(v)))}
        </div>
        <p>
          {target.boundary?.coverage === "partial"
            ? "Partial agreement"
            : "Complete agreement"}{" "}
          · {managed.filter(isChange).length} of {managed.length}{" "}
          implementations changed
        </p>
        <div className="tg-filter">
          <button
            aria-pressed={filter !== "changed"}
            onClick={() =>
              (location.hash = path(target.id, baseline.id, "all"))
            }
          >
            All responsibilities
          </button>
          <button
            aria-pressed={filter === "changed"}
            onClick={() =>
              (location.hash = path(target.id, baseline.id, "changed"))
            }
          >
            Changed only
          </button>
        </div>
        {managed.filter((r) => filter !== "changed" || isChange(r)).map(render)}
        {filter === "changed" && !managed.some(isChange) && (
          <p>No implementation changes.</p>
        )}
        {external.some((r) => filter !== "changed" || isChange(r)) && (
          <>
            <h3>External dependencies</h3>
            <p>
              These implementations stay outside the agreement. Review their
              connections here.
            </p>
            {external
              .filter((r) => filter !== "changed" || isChange(r))
              .map(render)}
          </>
        )}
        {added.length + removed.length > 0 && (
          <>
            <h3>Workflow changes</h3>
            {added.map((ref) => (
              <div key={ref}>Added · {pin(ref)}</div>
            ))}
            {removed.map((ref) => (
              <div key={ref}>Removed · {pin(ref)}</div>
            ))}
          </>
        )}
        <footer>
          <a href={route + "Realizations/Definition/" + target.id}>
            View resolved state
          </a>
          <a
            href={route + "Compare/Definition/" + target.id + "/" + baseline.id}
          >
            All field changes
          </a>
        </footer>
      </section>
    </div>
  );
}
