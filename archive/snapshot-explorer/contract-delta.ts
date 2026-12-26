import type { Entity } from "./Entity";
import type {
  ArchitecturalState,
  Implementation,
  AgreementSpec,
} from "./Agreement";

export type DeltaRow = {
  id: string;
  name: string;
  before?: Implementation;
  after?: Implementation;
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
  field?: string;
  contract?: string;
  category: string;
  directKey?: string;
  consumerOnly?: boolean;
  representation?: string;
  representationId?: string;
  pin?: string;
  priorPin?: string;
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
const key = (r: Implementation) =>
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
  const managed = new Map((state.implementations || []).map((r) => [key(r), r]));
  const ids = new Map((state.implementations || []).map((r) => [r.id, key(r)]));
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
        b.representation,
        describe(properties),
      ]
        .filter(Boolean)
        .join(" · ") || "Bound",
      field,
      describe({
        ...b.properties,
        representation: b.representation,
        consumerGroup: undefined,
        input: field,
        output: b.output || output,
      }),
    );
  }
  for (const c of state.connectivity || []) {
    const { from, to, protocol, port, encryption, origin, evidence, ...rest } = c;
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
    {
      localId?: string;
      owner: string;
      object: string;
      values: string[];
      transport?: {
        id: string;
        topic: string;
        configuration: Record<string, unknown>;
      };
    }
  >();
  for (const r of state.representations || []) {
    const { id: localId, object, implementation, ...details } = r;
    if (!implementation) continue;
    const owner = resolve(implementation);
    refs.add(owner);
    const id = JSON.stringify([owner, object, localId]);
    if (localId && r.role === "transport" && r.configuration?.topic) {
      info.set(id, {
        localId,
        owner,
        object,
        values: [describe(details)],
        transport: {
          id: localId,
          topic: r.configuration.topic,
          configuration: r.configuration,
        },
      });
      continue;
    }
    const row = info.get(id) || {
      localId,
      owner,
      object,
      values: [] as string[],
    };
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
  scenario?: import('./banking-scenarios').Scenario,
) {
  const a = index(source),
    b = index(plan);
  const names = new Map(
    all.map((e) => [[e.kind, e.id, e.version].join("/"), e.name]),
  );
  for (const pin of [
    ...(source.applications || []),
    ...(plan.applications || []),
    ...(source.platforms || []),
    ...(plan.platforms || []),
    ...(source.externalReferences || []),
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
    representation?: string,
  ) {
    if (before !== after)
      changes.push({
        category,
        consumerOnly,
        representation,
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
    // An added or removed implementation carries its settings in the detail.
    if (before && after)
      for (const field of unique([...Object.keys(left), ...Object.keys(right)])) {
        change(
          "Configuration",
          name + " · " + title(field),
          describe(left[field]),
          describe(right[field]),
          [id],
          matches,
        );
      }
    change(
      "Configuration",
      name + " · External service",
      describe(before?.externalRef),
      describe(after?.externalRef),
      [id],
      matches,
    );
    if (before && after) {
      const subjects = (r: Implementation) =>
        (r.specifies ?? r.subjects?.map(target => ({target, role: r.role})))
          ?.map(({target, role}) => (names.get(target) || target) + " · " + (role || "primary"))
          .sort()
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
      !a.refs.has(id) && b.refs.has(id)
        ? "Added"
        : a.refs.has(id) && !b.refs.has(id)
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
    if (left?.transport && right?.transport) {
      const before = left.transport.configuration;
      const after = right.transport.configuration;
      for (const field of unique([
        ...Object.keys(before),
        ...Object.keys(after),
      ])) {
        // A topic implementation owns its settings. Older cluster-based
        // agreements instead carry independently configured representations.
        if (Object.hasOwn(a.managed.get(owner)?.configuration || {}, field) ||
            Object.hasOwn(b.managed.get(owner)?.configuration || {}, field)) continue;
        change(
          "Representations",
          [pinName(object), right.transport.topic, title(field)].join(" · "),
          describe(before[field]),
          describe(after[field]),
          [owner],
          direct([object]),
          object,
          false,
          right.transport.id,
        );
      }
      continue;
    }
    const previous = changes.length;
    change(
      "Representations",
      pinName(object) + " · " + rowName(owner),
      value(left),
      value(right),
      [owner],
      direct([object]),
      object,
      false,
      (right || left)?.transport?.id,
    );
    if (changes.length > previous)
      changes[previous].representationId = (right || left)?.localId;
  }
  function exchanges(state: ArchitecturalState) {
    return new Map((state.direct || []).map((d) => [
      `direct[${d.from} ${d.relationship} ${d.to}]`, d,
    ]));
  }
  const previous = exchanges(source), next = exchanges(plan);
  for (const directKey of unique([...previous.keys(), ...next.keys()])) {
    if (previous.has(directKey) && next.has(directKey)) continue;
    const d = (next.get(directKey) || previous.get(directKey))!;
    const actor = rowName(d.from);
    const action = d.relationship.toLowerCase();
    changes.push({
      category: "Exchanges",
      directKey,
      pin: d.to,
      label: `${actor} ${action} ${pinName(d.to)}`,
      before: previous.has(directKey) ? "Direct declaration" : "",
      after: next.has(directKey) ? "Direct declaration" : "",
      rowIds: [d.from],
      mappingIds: direct([d.from, d.to]).map((m) => m.id),
    });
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
  // The API owns field membership and origin. Preserve friendly labels and
  // relationship evidence for the diagram, including grouped network edges.
  if (scenario?.differences) {
    const display = changes.splice(0);
    for (const part of scenario.changes) for (const field of part.fields) {
      const diff = scenario.differences[field];
      const [bucket, rest = ""] = field.split("[");
      const [identifier, suffix = ""] = rest.split("]");
      const [from, target] = identifier.split(" → ");
      const to = target?.split(" ")[0];
      const row = rows.find(r => r.id === from);
      const attr = suffix.split(".")[1];
      const category = bucket === "implementations"
        ? (attr === "configuration" || attr === "externalRef" ? "Configuration" : "Implementation")
        : bucket === "direct" ? "Exchanges"
        : ["bindings","connectivity","representations","workflows"].includes(bucket)
          ? title(bucket) : "Scope";
      const match = display.find(c => {
        if (c.category !== category) return false;
        if (c.directKey) return c.directKey === field;
        if (bucket === "implementations")
          return c.rowIds[0] === from && (attr !== "configuration" ||
            c.label === row?.name + " · " + title(suffix.split(".")[2]));
        if (to) return c.rowIds[0] === from && c.rowIds[1] === to;
        if (bucket === "representations")
          return c.representationId === identifier || identifier.startsWith(c.rowIds[0]+" "+c.pin+" ");
        return c.pin?.startsWith(identifier + "/");
      });
      const pin = typeof diff.after === "string" ? diff.after : typeof diff.before === "string" ? diff.before : "";
      const label = names.get(pin.split("#")[0]) || row?.name || identifier || bucket;
      const displayValue = (v:unknown) => v == null ? "" : describe(v);
      const change:DeltaChange = match ? {...match} : {
        category, label, before: displayValue(diff.before), after: displayValue(diff.after),
        rowIds: row ? [from] : to ? [from,to] : [], mappingIds: [],
        pin: category === "Scope" ? pin : undefined,
      };
      if (["workflows","externalReferences","platforms","applications","requires"].includes(bucket)) {
        change.pin = pin;
        change.priorPin = typeof diff.before === "string" ? diff.before : undefined;
        change.before = bucket==="requires" ? displayValue(diff.before) : pinName(change.priorPin);
        change.after = bucket==="requires" ? displayValue(diff.after) : pinName(typeof diff.after==="string"?diff.after:undefined);
        change.mappingIds = unique(direct([pin,change.priorPin||""]).map(m=>m.id));
      }
      if (bucket === "connectivity" && attr) {
        change.label += " · " + title(attr);
        change.before = displayValue(diff.before);
        change.after = displayValue(diff.after);
      }
      changes.push({...change, field, contract: part.contract});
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
