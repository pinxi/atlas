import type { Entity } from "./Entity";
import type {
  ArchitecturalState,
  Realization,
  AgreementSpec,
} from "./Agreement";

export type DeltaRow = {
  id: string;
  name: string;
  before?: Realization;
  after?: Realization;
  status:
    | "Changed"
    | "Affected"
    | "Unchanged"
    | "Preserved"
    | "Added"
    | "Removed";
  mappingIds: string[];
};
export type DeltaChange = {
  category: string;
  consumerOnly?: boolean;
  pin?: string;
  label: string;
  before: string;
  after: string;
  rowIds: string[];
  mappingIds: string[];
};
export type DeltaLink = {
  from: string;
  to: string;
  kind: "binding" | "connectivity";
  before: string;
  after: string;
};

const unique = (values: string[]) => [...new Set(values)];
const key = (r: Realization) =>
  r.responsibility || r.subjects?.slice().sort().join(" + ") || r.id;
const title = (name: string) =>
  name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase());
function describe(value: unknown): string {
  if (value === undefined) return "";
  if (Array.isArray(value)) return value.map(describe).join(", ") || "[]";
  if (value && typeof value === "object")
    return Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => title(k) + " " + describe(v))
      .join(" · ");
  return String(value) || '""';
}

function index(state: ArchitecturalState) {
  const managed = new Map((state.realizations || []).map((r) => [key(r), r]));
  const ids = new Map((state.realizations || []).map((r) => [r.id, key(r)]));
  const resolve = (id: string) => ids.get(id) || id;
  const refs = new Set(managed.keys());
  const edges = new Map<
    string,
    {
      from: string;
      to: string;
      kind: DeltaLink["kind"];
      values: string[];
      inputs: string[];
      sharedValues: string[];
    }
  >();
  function add(
    kind: DeltaLink["kind"],
    a: string,
    b: string,
    label: string,
    input?: string,
    sharedValue?: string,
  ) {
    const from = resolve(a),
      to = resolve(b);
    refs.add(from);
    refs.add(to);
    const id = JSON.stringify([kind, from, to]);
    const edge = edges.get(id) || {
      from,
      to,
      kind,
      values: [] as string[],
      inputs: [] as string[],
      sharedValues: [] as string[],
    };
    edge.values.push(label);
    edge.sharedValues.push(sharedValue ?? label);
    if (input) edge.inputs.push(input);
    edges.set(id, edge);
  }
  for (const b of state.bindings || []) {
    const { input, output, ...properties } = b.properties || {};
    const field = b.input || input;
    add(
      "binding",
      b.from,
      b.to,
      [
        [field, b.output || output].filter(Boolean).join(" → "),
        describe(properties),
      ]
        .filter(Boolean)
        .join(" · ") || "Bound",
      field,
      describe({
        ...b.properties,
        consumerGroup: undefined,
        input: field,
        output: b.output || output,
      }),
    );
  }
  for (const c of state.connectivity || []) {
    const { from, to, protocol, port, encryption, ...rest } = c;
    add(
      "connectivity",
      from,
      to,
      [protocol?.toUpperCase(), port, encryption, describe(rest)]
        .filter(Boolean)
        .join(" ") || "Connected",
    );
  }
  const info = new Map<
    string,
    { owner: string; object: string; values: string[] }
  >();
  for (const r of state.representations || []) {
    const { object, implementation, realization, ...details } = r;
    if (!implementation && !realization) continue;
    const owner = resolve(implementation || realization!);
    refs.add(owner);
    const id = JSON.stringify([owner, object]);
    const row = info.get(id) || { owner, object, values: [] as string[] };
    row.values.push(
      describe(
        Object.fromEntries(
          Object.entries(details).filter(([, v]) => describe(v)),
        ),
      ) || "Bound",
    );
    info.set(id, row);
  }
  return { managed, refs, edges, info };
}

export function contractDelta(
  source: ArchitecturalState,
  plan: ArchitecturalState,
  spec: AgreementSpec,
  all: Entity[],
) {
  const a = index(source),
    b = index(plan);
  const names = new Map(
    all.map((e) => [[e.kind, e.id, e.version].join("/"), e.name]),
  );
  for (const pin of [
    ...(source.applications || []),
    ...(plan.applications || []),
    ...(plan.externalReferences || []),
  ]) {
    const app = all.find((e) => [e.kind, e.id, e.version].join("/") === pin);
    for (const component of app?.specification.components || [])
      names.set(
        pin.split("/").slice(0, 2).join("/") + "#" + component.id,
        component.name || component.id,
      );
  }
  const pinName = (pin?: string) =>
    pin
      ? (names.get(pin) || pin.split("/")[1] || pin) + " v" + pin.split("/")[2]
      : "";
  const mappings = (spec.mappings || []).filter(
    (m) =>
      (!m.fromState || m.fromState === source.id) &&
      (!m.toState || m.toState === plan.id),
  );
  const direct = (subjects: string[]) =>
    mappings.filter((m) =>
      [m.subject, ...(m.from || []), ...(m.to || [])].some(
        (x) => x && subjects.includes(x),
      ),
    );
  const refs = (id: string) => [
    id,
    ...(a.managed.get(id)?.subjects || []),
    ...(b.managed.get(id)?.subjects || []),
  ];
  const changes: DeltaChange[] = [];
  const links: DeltaLink[] = [];
  function change(
    category: string,
    label: string,
    before: string,
    after: string,
    rowIds: string[],
    matches: typeof mappings,
    pin?: string,
    consumerOnly = false,
  ) {
    if (before !== after)
      changes.push({
        category,
        consumerOnly,
        pin,
        label,
        before,
        after,
        rowIds,
        mappingIds: matches.map((m) => m.id),
      });
  }
  const rows: DeltaRow[] = unique([...b.refs, ...a.refs]).map((id) => {
    const before = a.managed.get(id),
      after = b.managed.get(id);
    const name = after?.name || before?.name || names.get(id) || id;
    const matches = direct(refs(id));
    const start = changes.length;
    change(
      "Implementation",
      name,
      pinName(before?.blueprint),
      pinName(after?.blueprint),
      [id],
      matches,
    );
    const left = before?.configuration || {},
      right = after?.configuration || {};
    for (const field of unique([...Object.keys(left), ...Object.keys(right)]))
      change(
        "Configuration",
        name + " · " + title(field),
        describe(left[field]),
        describe(right[field]),
        [id],
        matches,
      );
    change(
      "Configuration",
      name + " · External service",
      describe(before?.externalRef),
      describe(after?.externalRef),
      [id],
      matches,
    );
    if (before && after) {
      const subjects = (r: Realization) =>
        r.subjects
          ?.slice()
          .sort()
          .map((s) => names.get(s) || s)
          .join(", ") || "";
      change(
        "Implementation",
        name + " · Responsibilities",
        subjects(before),
        subjects(after),
        [id],
        matches,
      );
    }
    const status =
      !before && after
        ? "Added"
        : before && !after
          ? "Removed"
          : changes.length > start
            ? "Changed"
            : matches.some((m) => m.disposition === "retain")
              ? "Preserved"
              : "Unchanged";
    return {
      id,
      name,
      before,
      after,
      status,
      mappingIds: matches.map((m) => m.id),
    };
  });
  const rowName = (id: string) => rows.find((r) => r.id === id)?.name || id;
  const value = (entry?: { values: string[] }) =>
    entry?.values.sort().join(" · ") || "";
  for (const id of unique([...a.edges.keys(), ...b.edges.keys()])) {
    const left = a.edges.get(id),
      right = b.edges.get(id);
    const { from, to, kind } = (right || left)!;
    const before = value(left),
      after = value(right);
    links.push({ from, to, kind, before, after });
    const inputs = [...(left?.inputs || []), ...(right?.inputs || [])];
    const matches = mappings.filter(
      ({ relationship: r }) =>
        r &&
        r.type === (kind === "binding" ? "BINDS_TO" : "CONNECTS_TO") &&
        refs(from).includes(r.from) &&
        refs(to).includes(r.to) &&
        (!r.input || inputs.includes(r.input)),
    );
    change(
      kind === "binding" ? "Bindings" : "Connectivity",
      rowName(from) + " → " + rowName(to),
      before,
      after,
      [from, to],
      matches,
      undefined,
      kind === "binding" &&
        !!left &&
        !!right &&
        JSON.stringify(left.sharedValues.sort()) ===
          JSON.stringify(right.sharedValues.sort()),
    );
  }
  for (const id of unique([...a.info.keys(), ...b.info.keys()])) {
    const left = a.info.get(id),
      right = b.info.get(id);
    const { owner, object } = (left || right)!;
    change(
      "Representations",
      pinName(object) + " · " + rowName(owner),
      value(left),
      value(right),
      [owner],
      direct([object]),
      object,
    );
  }
  for (const field of [
    "workflows",
    "applications",
    "platforms",
    "externalReferences",
  ] as const) {
    for (const pin of unique([
      ...(source[field] || []),
      ...(plan[field] || []),
    ])) {
      const category = field === "workflows" ? "Workflows" : "Scope";
      change(
        category,
        names.get(pin) || pin,
        source[field]?.includes(pin) ? pinName(pin) : "",
        plan[field]?.includes(pin) ? pinName(pin) : "",
        [],
        direct([pin]),
        pin,
      );
    }
  }
  for (const row of rows) {
    const related = changes.filter(
      (c) =>
        c.rowIds.includes(row.id) &&
        (!c.consumerOnly || c.rowIds[0] === row.id),
    );
    if (related.some((c) => c.consumerOnly)) row.status = "Changed";
    if (
      related.length &&
      (row.status === "Unchanged" || row.status === "Preserved")
    )
      row.status = "Affected";
    row.mappingIds = unique([
      ...row.mappingIds,
      ...related.flatMap((c) => c.mappingIds),
    ]);
  }
  return { rows, changes, links };
}
