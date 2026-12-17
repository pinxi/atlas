import { Fragment, useState, type ReactNode } from "react";
import { ChevronRight, FileCode2 } from "lucide-react";
import type { Entity } from "./Entity";
import "./agreement.css";
import { workspace } from "./start";
import { platformPath, platformIDs } from "./navigation";
import { address, defaults, displayDefaults } from "./data-model";

type Trail = (key: string) => ReactNode;
type Clause = { id: string; description: string };
type Condition = Clause & {
  subject?: string;
  owner?: string;
  affects?: string[];
  impact?: string;
  mitigation?: string;
};
type Mapping = {
  id: string;
  disposition: string;
  fromState?: string;
  toState?: string;
  subject?: string;
  relationship?: { type: string; from: string; to: string; input?: string };
  from?: string[];
  to?: string[];
};
type Signoff = {
  id: string;
  domain: string;
  purpose: string;
  authority: string;
  scope?: string;
  criteria?: string[];
  requirements?: string[];
};
type Criterion = Clause & {
  measurement?: {
    metric: string;
    operator: string;
    value: number;
    unit?: string;
  };
};
export type Realization = {
  responsibility?: string;
  id: string;
  name?: string;
  subjects?: string[];
  blueprint: string;
  configuration?: Record<string, unknown>;
  externalRef?: { system: string; id: string };
};
export type ArchitecturalState = {
  id: string;
  role: string;
  name?: string;
  decision?: string;
  sequence?: number;
  platforms?: string[];
  applications?: string[];
  externalReferences?: string[];
  workflows?: string[];
  boundary?: { coverage: string; subjects?: string[] };
  realizations?: Realization[];
  bindings?: {
    from: string;
    to: string;
    input?: string;
    output?: string;
    properties?: {
      input?: string;
      output?: string;
      consumerGroup?: string;
      value?: string;
    };
  }[];
  representations?: {
    object: string;
    implementation?: string;
    realization?: string;
    configuration?: { topic?: string };
  }[];
  connectivity?: {
    from: string;
    to: string;
    encryption?: string;
    protocol?: string;
    port?: number;
  }[];
};
export type AgreementSpec = {
  baseline?: {
    source: string;
    contract?: string;
    state?: string;
    sequence?: number;
  };
  states: ArchitecturalState[];
  scope: {
    objective: string;
    capabilities: { capability: string; intent: string }[];
    exclusions: Condition[];
  };
  mappings: Mapping[];
  dependencies: Condition[];
  assumptions: Condition[];
  constraints: Condition[];
  risks: Condition[];
  requirements: (Clause & {
    category: string;
    intent: string;
    mappings: string[];
    constraints?: string[];
    acceptanceCriteria: Criterion[];
  })[];
  testing: (Clause & { category: string; criteria: string[] })[];
  evidenceRequirements: {
    id: string;
    classification: string;
    issuer: string;
    tests?: string[];
    criteria?: string[];
  }[];
  approvalRequirements: Signoff[];
};

const words = (s: string) =>
  s.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ");
const list = (refs: string[], trail: Trail) =>
  refs.map((k, i) => (
    <Fragment key={k}>
      {i > 0 && " · "}
      {trail(k)}
    </Fragment>
  ));

export function ExternalDecisions({
  governance: g,
  obligations,
}: {
  governance: Entity["governance"];
  obligations: Signoff[];
}) {
  return (
    <>
      <section>
        <h2>Required sign-offs</h2>
        {obligations?.map((a) => (
          <article key={a.id}>
            <b>
              {a.id} · {a.domain} · {a.purpose}
            </b>
            <p>
              {a.authority} ·{" "}
              {a.scope
                ? words(a.scope)
                : [...(a.requirements || []), ...(a.criteria || [])].join(", ")}
            </p>
          </article>
        ))}
      </section>
      <section>
        <h2>External decisions and evidence</h2>
        {(
          ["approvals", "certifications", "exceptions", "evidence"] as const
        ).map((k) => (
          <details key={k}>
            <summary>
              {k[0].toUpperCase() + k.slice(1)} · {g[k]?.length || 0}
            </summary>
            {g[k]?.length ? (
              <pre>{JSON.stringify(g[k], null, 2)}</pre>
            ) : (
              <p>None recorded.</p>
            )}
          </details>
        ))}
      </section>
    </>
  );
}

function Traceability({
  spec: s,
  route,
}: {
  spec: AgreementSpec;
  route: string;
}) {
  const selected = location.hash.split("/")[6];
  const [mapping, select] = useState(
    s.mappings?.some((m) => m.id === selected) ? selected : "",
  );
  const visible = (s.requirements || []).filter(
    (r) => !mapping || r.mappings?.includes(mapping),
  );
  return (
    <>
      <section>
        <header>
          <h2>Acceptance</h2>
          <a href={route + "Governance"}>
            External decisions <ChevronRight />
          </a>
        </header>
        {!s.requirements?.length ? (
          <p>No acceptance requirements recorded for this revision.</p>
        ) : (
          <label>
            Transition mapping
            <select value={mapping} onChange={(ev) => select(ev.target.value)}>
              <option value="">All mappings</option>
              {s.mappings?.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id} · {m.disposition} ·{" "}
                  {m.subject || m.relationship?.input || m.from?.join(", ")}
                </option>
              ))}
            </select>
          </label>
        )}
        <p>
          {visible.length} requirements ·{" "}
          {visible.reduce((n, r) => n + (r.acceptanceCriteria?.length || 0), 0)}{" "}
          acceptance criteria
        </p>
      </section>
      {visible.map((r) => (
        <section key={r.id} className="ag-requirement">
          <header>
            <b>
              {r.id} · {r.category}
            </b>
            <span>
              {r.intent} · {r.mappings?.join(", ")}
            </span>
          </header>
          <h2>{r.description}</h2>
          {(s.constraints || [])
            .filter((c) => r.constraints?.includes(c.id))
            .map((c) => (
              <p key={c.id}>
                {c.id} · {c.description}
              </p>
            ))}
          {r.acceptanceCriteria?.map((c) => {
            const tests = (s.testing || []).filter((t) =>
              t.criteria.includes(c.id),
            );
            const evidence = (s.evidenceRequirements || []).filter(
              (e) =>
                e.criteria?.includes(c.id) ||
                tests.some((t) => e.tests?.includes(t.id)),
            );
            const approvals = (s.approvalRequirements || []).filter(
              (a) =>
                a.scope === "EntireContract" ||
                a.criteria?.includes(c.id) ||
                a.requirements?.includes(r.id),
            );
            const metric = c.measurement;
            return (
              <details key={c.id} open={!!mapping}>
                <summary>
                  <b>{c.id}</b> {c.description}
                </summary>
                <dl>
                  {metric && (
                    <>
                      <dt>Measurement</dt>
                      <dd>
                        {words(metric.metric)} {words(metric.operator)}{" "}
                        {metric.value} {metric.unit}
                      </dd>
                    </>
                  )}
                  {tests.map((t) => (
                    <Fragment key={t.id}>
                      <dt>
                        {t.id} · {words(t.category)}
                      </dt>
                      <dd>{t.description}</dd>
                    </Fragment>
                  ))}
                  {evidence.map((e) => (
                    <Fragment key={e.id}>
                      <dt>{e.id} · Evidence</dt>
                      <dd>
                        {words(e.classification)} · {e.issuer}
                      </dd>
                    </Fragment>
                  ))}
                  {approvals.map((a) => (
                    <Fragment key={a.id}>
                      <dt>
                        {a.id} · {a.purpose}
                      </dt>
                      <dd>
                        {a.authority} · {a.domain}
                      </dd>
                    </Fragment>
                  ))}
                </dl>
              </details>
            );
          })}
        </section>
      ))}
    </>
  );
}

// Only offer a full diagram when it renders this revision's exact snapshot.
function diagramFor(
  s: AgreementSpec,
  catalog: Map<string, Entity>,
  key: string,
) {
  const state =
    s.states?.find((a) => a.decision === "proposed") ??
    s.states?.find((a) => a.role === "target") ??
    s.states?.[0];
  if (!state || state.boundary?.coverage === "partial") return;
  const id = catalog.get(key)?.id;
  if (!id) return;
  const version = state.id;
  if (version.startsWith("p")) {
    const platform = platformIDs.find(
      (p) => p === id && workspace.platforms[p].states[version],
    );
    if (platform) return platformPath(platform, version) + "/roadmap";
  }

  const scope = workspace.scopes.find(
    (s) => workspace.snapshots[s.Members[id]]?.snapshot === version,
  );
  if (!scope) return;
  const root =
    "#" +
    [scope.Platform, scope.Pin, id, workspace.preferred[id], "contract"].join(
      "/",
    );
  if (id !== "orders") return root + "/overview/summary";
  const plan = Object.values(workspace.orderContracts).find(
    (p) => p.version === catalog.get(key)?.version,
  );
  if (!plan || !Object.values(plan.states).includes(id + "@" + version)) return;
  return root + "/roadmap/plan" + (s.states?.length === 1 ? "/baseline" : "");
}

export function Agreement({
  contractKey,
  spec: s,
  route,
  all,
  trail,
  trace,
}: {
  contractKey: string;
  spec: AgreementSpec;
  route: string;
  all: Entity[];
  trail: Trail;
  trace: boolean;
}) {
  const [, , , , , , target, source] = location.hash.split("/");
  const reviewPair = source?.startsWith("from:")
    ? "/" + target + "/" + source
    : "";
  if (trace) return <Traceability spec={s} route={route} />;
  const catalog = new Map<string, Entity>(
    all.map((e) => [[e.kind, e.id, e.version].join("/"), e]),
  );
  const name = (ref: string) => {
    const [root, id] = ref.split("#");
    const e =
      catalog.get(root) ??
      all.find((a) => a.kind + "/" + a.id === root && a.lifecycle.current);
    return id
      ? e?.specification.components?.find((c) => c.id === id)?.name || id
      : e?.name || ref;
  };
  const resolve = (state: ArchitecturalState, m: Mapping): ReactNode => {
    const items = state.realizations || [];
    const subjects = (id: string) =>
      items.find((r) => r.id === id)?.subjects || [id];
    const rel = m.relationship;
    if (rel) {
      const binding = state.bindings?.find(
        (b) =>
          subjects(b.from).includes(rel.from) &&
          subjects(b.to).includes(rel.to) &&
          (!rel.input || rel.input === (b.input ?? b.properties?.input)),
      );
      return binding
        ? (binding.output ?? binding.properties?.output ?? "Bound")
        : "—";
    }
    if (!m.subject) return "—";
    const selected = items.filter(
      (r) => r.subjects?.includes(m.subject!) || r.id === m.subject,
    );
    return selected.length
      ? list(
          selected.map((r) => r.blueprint),
          trail,
        )
      : state.workflows?.includes(m.subject)
        ? trail(m.subject)
        : "—";
  };
  const states = (s.states || []).filter((a) =>
    ["baseline", "target"].includes(a.role),
  );
  const subjects = [
    ...new Set(
      (s.states || []).flatMap((a) => [
        ...(a.platforms || []),
        ...(a.applications || []),
      ]),
    ),
  ];
  const diagram = diagramFor(s, catalog, contractKey);
  const terms: [string, Condition[]][] = [
    ["Exclusions", s.scope?.exclusions],
    ["Dependencies", s.dependencies],
    ["Constraints", s.constraints],
    ["Assumptions", s.assumptions],
    ["Risks", s.risks],
  ];
  return (
    <>
      <section>
        <header>
          <h2>Agreement</h2>
          <a href={route + "YAML"}>
            <FileCode2 /> Complete YAML
          </a>
        </header>
        {s.scope?.objective ||
          (s.states?.length === 1
            ? "Baseline only. No target has been defined."
            : "This revision records architecture states without formal acceptance criteria.")}
        <dl>
          {s.baseline && (
            <>
              <dt>Baseline source</dt>
              <dd>
                {s.baseline.contract
                  ? trail(s.baseline.contract)
                  : s.baseline.source}{" "}
                · {s.baseline.state || s.baseline.sequence}
              </dd>
            </>
          )}
          <dt>Subject</dt>
          <dd>
            {subjects.length ? list(subjects, trail) : "No subjects selected"}
          </dd>
          {s.scope && (
            <>
              <dt>Capabilities</dt>
              <dd>
                {(s.scope.capabilities || []).map((v) => (
                  <div key={v.capability}>
                    {trail(v.capability)} · {v.intent}
                  </div>
                ))}
              </dd>
            </>
          )}
        </dl>
        {s.states?.some((a) => a.role === "target") && (
          <a
            className="target-open"
            href={route + "Changes/Definition" + reviewPair}
          >
            Review changes <ChevronRight size={16} />
          </a>
        )}
        <div className="ag-states">
          {s.states?.map((a) => (
            <div key={a.id} className="ag-state" data-stage={a.role}>
              <small>
                {a.role}
                {a.sequence && " " + a.sequence}
                {a.decision && " · " + a.decision}
              </small>
              <a
                className="entity-ref"
                href={
                  route + "Architecture/Definition/" + encodeURIComponent(a.id)
                }
              >
                {a.name || a.id} · {a.realizations?.length || 0} implementations
              </a>
              <a
                aria-label={"View graph for " + a.id}
                className="ag-graph entity-ref"
                href={address({
                  view: "Graph",
                  query: {
                    ...defaults,
                    scope: {
                      type: "contract",
                      contract: contractKey,
                      states: [a.id],
                    },
                  },
                  selection: "",
                  display: displayDefaults,
                  edge: "",
                })}
              >
                View graph
              </a>
            </div>
          ))}
        </div>
        <footer>
          <a href={route + "Blueprints"}>
            Trace Blueprints <ChevronRight />
          </a>
          {diagram && (
            <a className="ag-diagram" href={diagram}>
              Open architecture diagram <ChevronRight />
            </a>
          )}
        </footer>
      </section>
      {s.scope && (
        <>
          <section>
            <header>
              <h2>Transition mappings</h2>
              <a href={route + "Acceptance"}>
                Trace requirements <ChevronRight />
              </a>
            </header>
            {s.mappings?.map((m) => (
              <div className="ag-map" key={m.id}>
                <div>
                  <small>
                    {m.id} · {m.disposition}
                  </small>
                  <b>
                    {m.subject
                      ? name(m.subject)
                      : m.relationship
                        ? name(m.relationship.from) +
                          " → " +
                          name(m.relationship.to)
                        : "Responsibility transfer"}
                  </b>
                </div>
                {(m.fromState && m.toState
                  ? [m.fromState, m.toState].flatMap((id) =>
                      s.states.filter((a) => a.id === id),
                    )
                  : states
                ).map((a) => (
                  <div key={a.id}>
                    <small>
                      {a.role}
                      {a.sequence && " " + a.sequence}
                      {a.decision && " · " + a.decision}
                    </small>
                    {m.from || m.to
                      ? list(
                          ((
                            m.fromState
                              ? a.id === m.fromState
                              : a.role === "baseline"
                          )
                            ? m.from
                            : m.to) || [],
                          trail,
                        )
                      : resolve(a, m)}
                  </div>
                ))}
              </div>
            ))}
          </section>
          <section>
            <h2>Terms and exclusions</h2>
            {terms.map(([title, rows]) => (
              <details key={title} className="ag-term">
                <summary>
                  {title} · {rows?.length || 0}
                </summary>
                {rows?.map((c) => (
                  <article key={c.id}>
                    <b>
                      {c.id} {c.subject && trail(c.subject)}
                    </b>{" "}
                    {c.description}
                    {c.owner && <p>Owner · {c.owner}</p>}
                    {c.affects && <p>Affects {c.affects.join(", ")}</p>}
                    {c.mitigation && (
                      <p>
                        {c.impact} impact · {c.mitigation}
                      </p>
                    )}
                  </article>
                ))}
              </details>
            ))}
          </section>
        </>
      )}
    </>
  );
}
