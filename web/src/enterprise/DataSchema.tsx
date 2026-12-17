import { useEffect, useState } from "react";
import {
  ArrowRight,
  Network,
  Table2,
  ListTree,
  ChevronRight,
} from "lucide-react";
import type { DNode, DEdge } from "./data-model";
import "./data-schema.css";

type Rule = [string, string, string, string, string, string];
type Schema = { rules: Rule[]; fields: Record<string, Record<string, string>> };
type Props = {
  nodes: DNode[];
  edges: DEdge[];
  matches: string[];
  selection: string;
  onSelect: (key: string) => void;
  onEdge: (edge: DEdge) => void;
};
const embedded = [
  "Component",
  "WorkflowStep",
  "ArchitectureState",
  "Realization",
  "Subsystem",
];
const stored = (k: string) => k !== "Identity" && !embedded.includes(k);
const accepts = (pattern: string, k: string) =>
  pattern === "Record" ? stored(k) : pattern.split("|").includes(k);
const label = (s: string) =>
  s.replaceAll("|", " or ").replace(/([a-z])([A-Z])/g, "$1 $2");

export function DataSchema({
  nodes,
  edges,
  matches,
  selection,
  onSelect,
  onEdge,
}: Props) {
  const [schema, setSchema] = useState<Schema>();
  const [error, fail] = useState(false);
  const [full, setFull] = useState(!matches.length);
  const [tab, change] = useState("Entity model");
  const [chosen, choose] = useState("");
  const [open, setOpen] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/data-explorer/schema", { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(setSchema)
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, []);
  if (!schema)
    return (
      <p>
        {error ? "Schema unavailable. Reload to retry." : "Loading schema…"}
      </p>
    );
  const keyed = new Map(nodes.map((n) => [n.key, n]));
  const roots = new Set(matches);
  const context = [...new Set(nodes.map((n) => n.kind))];
  const all = [
    ...new Set(
      schema.rules.flatMap(([a, , b]) => [a, b].flatMap((v) => v.split("|"))),
    ),
  ]
    .filter((k) => k !== "Record")
    .sort();
  const kinds = full ? all : context;
  const selected = keyed.get(selection)?.kind;
  const kind = kinds.includes(chosen) ? chosen : (selected ?? kinds[0]);
  const relevant = (s: string) =>
    s === "Record"
      ? context.some(stored)
      : s.split("|").some((k) => context.includes(k));
  const rows = schema.rules
    .filter(
      ([a, verb, b]) =>
        full ||
        (relevant(a) &&
          relevant(b) &&
          (!["REVISION_OF", "DERIVED_FROM"].includes(verb) ||
            edges.some((e) => e.relationship === verb))),
    )
    .map((rule) => {
      const [a, verb, b] = rule;
      const examples = edges.filter(
        (e) =>
          e.relationship === verb &&
          accepts(a, keyed.get(e.from)?.kind || "") &&
          accepts(b, keyed.get(e.to)?.kind || ""),
      );
      return { rule, examples };
    })
    .sort((a, b) => Number(!a.examples.length) - Number(!b.examples.length));
  function typeButton(t: string) {
    const group = nodes.filter((n) => accepts(t, n.kind));
    const count = group.filter((n) => roots.has(n.key)).length;
    const first =
      group.find((n) => n.key === selection) ??
      group.find((n) => roots.has(n.key)) ??
      group[0];
    const target =
      first?.kind ?? (t === "Record" ? all.find(stored)! : t.split("|")[0]);
    return (
      <button
        className="ds-type"
        data-match={count > 0}
        aria-pressed={!!selected && accepts(t, selected)}
        onClick={() => {
          choose(target);
          if (first) onSelect(first.key);
          else change("Properties");
        }}
      >
        {label(t)}
        <small>
          {count
            ? count + " match" + (count === 1 ? "" : "es")
            : group.length
              ? group.length + " in context"
              : "Declared"}
        </small>
      </button>
    );
  }
  function properties(k: string) {
    const fields: Record<string, string> = { ...schema!.fields[k] };
    const fromCapability = "Derived from Capability";
    const isNested = embedded.includes(k);
    if (isNested) {
      fields.id = "String";
      fields.name = "String";
    }
    for (const [a, verb, , size, f] of schema!.rules) {
      if (verb === "PERFORMS" && k === "WorkflowStep") {
        fields.performer = "Reference";
        continue;
      }
      if (
        a !== k ||
        ["PERFORMS", "BINDS_TO", "CONNECTS_TO"].includes(verb) ||
        f === "exchanges"
      )
        continue;
      fields[f] = ["components", "states", "steps", "transitions"].includes(f)
        ? "Object[]"
        : size === "1" || size === "0..1"
          ? ["implements", "requires", "includes"].includes(f)
            ? "Reference[]"
            : "Reference"
          : "Reference[]";
    }
    if (k === "Contract") {
      for (const key of ["approvals", "evidence"])
        fields["governance." + key] = "External references[]";
      fields.scope = "Objective, capabilities and exclusions";
      for (const key of [
        "mappings",
        "dependencies",
        "assumptions",
        "constraints",
        "risks",
        "requirements",
        "requirements[].acceptanceCriteria",
        "testing",
        "approvalRequirements",
        "evidenceRequirements",
      ])
        fields[key] = "Object[]";
      fields.states = "Embedded architecture states with role and local ID";
    }
    if (k === "ArchitectureState")
      fields.boundary = "Optional · omit for complete coverage";
    if (k === "ArchitectureState")
      for (const f of ["bindings", "connectivity", "exchanges"])
        fields[f] = "Object[]";
    const props = { ...fields, ...(stored(k) ? schema!.fields.Record : {}) };
    return (
      <>
        <div className="ds-properties">
          {Object.entries(props).map(([f, t]) => {
            const inherited = f.startsWith("classifications");
            const record =
              stored(k) &&
              (f in schema!.fields.Record || f.startsWith("metadata."));
            return (
              <div key={f}>
                <code>
                  {record ||
                  f.startsWith("governance.") ||
                  inherited ||
                  isNested ||
                  k === "Identity"
                    ? f
                    : "specification." + f}
                </code>
                <span>{t}</span>
                <span>
                  {inherited
                    ? fromCapability
                    : isNested
                      ? "Embedded"
                      : k === "Identity"
                        ? "Derived"
                        : schema!.rules.some((r) => r[4] === f) ||
                            ["exchanges", "bindings", "connectivity"].includes(
                              f,
                            )
                          ? "Stored · relationship"
                          : "Stored"}
                </span>
              </div>
            );
          })}
        </div>
      </>
    );
  }
  return (
    <div className="ds-view">
      <div className="ds-controls">
        {(
          [
            ["Entity model", Network],
            ["Relationships", ListTree],
            ["Properties", Table2],
          ] as const
        ).map(([name, Icon]) => (
          <button
            key={String(name)}
            aria-pressed={tab === name}
            onClick={() => change(String(name))}
          >
            <Icon />
            {String(name)}
          </button>
        ))}
        <select
          aria-label="Schema scope"
          value={full ? "full" : "relevant"}
          onChange={(e) => setFull(e.target.value === "full")}
        >
          <option value="relevant">Relevant schema</option>
          <option value="full">Full schema</option>
        </select>
      </div>
      {tab === "Properties" ? (
        <>
          <div className="ds-controls">
            <label>
              Entity type{" "}
              <select value={kind} onChange={(e) => choose(e.target.value)}>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {label(k)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {kind && properties(kind)}
        </>
      ) : (
        <>
          <div className="ds-legend">
            <span>
              {kinds.length} types · {rows.length} rules
            </span>
            <span>Observed</span>
            <span>Permitted only</span>
          </div>
          <div className="ds-rules">
            {rows.map(
              ({ rule: [a, verb, b, size, field, condition], examples }) => {
                const key = a + verb + b;
                const count = examples.length;
                const reveal = () => setOpen(open === key ? "" : key);
                return (
                  <div className="ds-rule" key={key} data-empty={!count}>
                    {tab === "Entity model" ? (
                      <div className="ds-flow">
                        {typeButton(a)}
                        <button
                          className="ds-wire"
                          aria-expanded={open === key}
                          onClick={reveal}
                        >
                          {verb} · {count}
                          <span>
                            <ArrowRight />
                          </span>
                        </button>
                        {typeButton(b)}
                      </div>
                    ) : (
                      <button
                        className="ds-row"
                        aria-expanded={open === key}
                        onClick={reveal}
                      >
                        <span>{label(a)}</span>
                        <b>{verb}</b>
                        <span>{label(b)}</span>
                        <span>
                          {size} {["PERFORMS"].includes(verb) ? "incoming" : ""}
                        </span>
                        <span>{count} observed</span>
                        <ChevronRight />
                      </button>
                    )}
                    {open === key && (
                      <div className="ds-evidence">
                        <p>
                          <b>
                            {size}{" "}
                            {["PERFORMS"].includes(verb)
                              ? "incoming"
                              : "per source"}
                          </b>{" "}
                          · <code>{field}</code> {condition}
                        </p>
                        {!count && (
                          <p>
                            Permitted by the schema. No occurrences in these
                            results.
                          </p>
                        )}
                        {examples.map((e, i) => (
                          <button key={i} onClick={() => onEdge(e)}>
                            {[e.from, e.to].map((id, j) => {
                              const n = keyed.get(id);
                              return (
                                <span key={j}>
                                  {j === 1 && "→ "}
                                  {n?.name} {n?.version}
                                </span>
                              );
                            })}
                            {String(e.properties?.scope || "")}
                            <ChevronRight />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              },
            )}
          </div>
          {!rows.length && (
            <p>
              No relationship rules between these types. Explore Properties or
              switch to Full schema.
            </p>
          )}
        </>
      )}
    </div>
  );
}
