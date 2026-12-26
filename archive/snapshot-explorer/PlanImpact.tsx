import { DecisionSummary } from "./DecisionSummary";
import {
  comparisons,
  scenarioFor,
  roadmapRoots,
  impactURL,
  RoadContext,
  partKey,
  constituentChanges,
  comparisonLabel,
} from "./banking-scenarios";
import type { Production } from "./contract-pair";
import { impactGroups } from "./impact-groups";
import { useContext, useMemo, useState, type ReactNode } from "react";
import { List, Network, LayoutDashboard, X, ChevronRight, SlidersHorizontal } from "lucide-react";
import type { AgreementSpec, ArchitecturalState } from "./Agreement";
import type { Entity } from "./Entity";
import type { DeltaRow, DeltaChange } from "./contract-delta";
import { classes, planImpact, type Exposure } from "./plan-impact";
import {
  ImpactMap,
  roles as labels,
  business,
  changeText,
  lineage,
} from "./ImpactMap";
import "./plan-impact.css";

type Props = {
  route: string;
  hash: string;
  pair: string;
  picker: ReactNode;
  open: boolean;
  show: (b: boolean) => void;
  single: boolean;
  all: Entity[];
  entity: Entity;
  production?: Production;
  left: ArchitecturalState;
  right: ArchitecturalState;
  spec: AgreementSpec;
  rows: DeltaRow[];
  changes: DeltaChange[];
};
const modes = [
  ["Graph", Network],
  ["Summary", LayoutDashboard],
  ["List", List],
] as const;
const kind = (k: string) =>
  k === "InformationObject" ? "Information object" : k;
export function PlanImpact({
  route,
  hash,
  pair,
  picker,
  open,
  show,
  single,
  all,
  entity,
  production,
  left,
  right,
  spec,
  rows,
  changes,
}: Props) {
  const [
    m,
    key = "",
    group = "",
    type = "",
    expanded,
    up,
    source = "",
    flags = "",
    application = "",
  ] = hash.split("/").slice(8);
  const mode = modes.find(([v]) => v === m)?.[0] || "Graph";
  const downstream = expanded !== "direct",
    upstream = up === "upstream",
    support = flags.includes("s"),
    direct = !flags.includes("d"),
    rollups = flags.includes("b");
  const index =
    source !== "" && changes[Number(source)] ? Number(source) : undefined;
  const base = route + "Impact/Definition/" + pair + "/";
  const scenarios = useContext(RoadContext);
  const scenario = scenarioFor(base, scenarios);
  const roots = roadmapRoots(scenarios);
  const options = [
    { label: "Platform scenarios", rows: roots },
    { label: "Incorporated applications", rows: scenarios.filter(s => !roots.includes(s)) },
  ];
  const baselineLinks = single && !entity.lifecycle.supersededBy
    ? comparisons(all, roots).flatMap(item => {
        const pins = (item.e.specification as unknown as AgreementSpec).selections?.[item.to];
        if (pins?.[entity.id] !== "Contract/" + entity.id + "/" + entity.version + "#" + left.id) return [];
        return (left.applications || []).flatMap(pin => {
          const affected = item.impactHits.some(hit =>
            hit.application === pin && hit.classification !== "Supporting");
          const app = all.find(e => [e.kind, e.id, e.version].join("/") === pin);
          if (!affected || !app) return [];
          const target = item.impact + "/List////more////" + encodeURIComponent(pin);
          return [<p key={target}><a href={target}>
            Review {app.name} in {item.e.name} · {item.from.toUpperCase()} → {item.to.toUpperCase()}
          </a></p>];
        });
      })
    : [];
  const part = scenario?.changes?.find((p) => partKey(p) === source);
  const model = useMemo(
    () =>
      scenario?.group === "Platform" && scenario.changes.length > 1
        ? impactGroups(
            scenario,
            entity,
            all,
            rows,
            changes,
            planImpact(all, left, right, rows, changes, entity, production),
          )
        : undefined,
    [scenario, entity, all, left, right, rows, changes, production],
  );
  const active = model?.groups.find((g) => g.key === source);
  const raw =
    model && !source
      ? model.impactHits
      : planImpact(
          all,
          left,
          right,
          rows,
          part
            ? constituentChanges(part, changes, rows)
            : active
              ? [...active.fields]
              : changes,
          entity,
          production,
          index,
        );

  const hits = model?.project(raw) ?? raw;
  const url = ({
    view = mode,
    id = key,
    classification = group,
    entity = type,
    more = downstream,
    origin = source,
    showSupport = support,
    showDirect = direct,
    showBusiness = rollups,
    includeUpstream = upstream,
    app = application,
  } = {}) =>
    base +
    [
      view,
      id,
      classification,
      entity,
      more ? "more" : "direct",
      includeUpstream ? "upstream" : "",
      origin,
      (showSupport ? "s" : "") +
        (showDirect ? "" : "d") +
        (showBusiness ? "b" : ""),
    ].join("/") + (app ? "/" + app : "");
  const available = hits.filter(
    (h) =>
      (downstream || h.classification !== "Potential") &&
      (h.classification !== "Direct" || direct) &&
      (h.classification !== "Supporting" ||
        (h.upstream ? upstream : support)) &&
      (mode !== "Graph" ||
        rollups ||
        !business(h) ||
        !!type ||
        h.classification === "Changed") &&
      (h.classification !== "Supporting" ||
        downstream ||
        [...h.supports].some((id) =>
          hits.some((x) => x.id === id && x.classification !== "Potential"),
        )),
  );
  const visible = available.filter(
    (h) => (!group || group === h.classification) && (!type || type === h.kind)
      && (!application || encodeURIComponent(h.application || "") === application),
  );
  const byApp = available.some(
    (h) =>
      h.classification === "Supporting" ||
      h.kind === "Shared implementation" ||
      h.classification === "Potential",
  );
  const appName = (pin?: string) =>
    all.find((e) => [e.kind, e.id, e.version].join("/") === pin)?.name;
  const sections = new Map<string, Exposure[]>();
  for (const h of visible) {
    const label =
      model?.presentation(h).boundary ??
      (h.classification === "Supporting"
        ? "Supporting dependencies"
        : appName(h.application) ||
          (h.kind === "Shared implementation"
            ? "Shared infrastructure"
            : "Platform and business"));
    sections.set(label, [...(sections.get(label) || []), h]);
  }

  const byId = new Map(hits.map((h) => [h.id, h]));
  function select(id: string) {
    const next = selected?.id === id && open ? "" : encodeURIComponent(id);
    show(!!next || innerWidth > 980);
    location.hash = url({ id: next });
  }
  const graph = new Set(visible.map((h) => h.id));
  if (group || type || application)
    for (const h of visible)
      for (const id of lineage(h.id, byId)) graph.add(id);
  for (const h of available)
    if ([...h.supports].some((id) => graph.has(id))) graph.add(h.id);
  const graphHits = available.filter((h) => graph.has(h.id));
  const selected = (mode === "Graph" ? graphHits : visible).find(
    (h) => encodeURIComponent(h.id) === key,
  );
  const trace = selected
    ? [...lineage(selected.id, byId)]
        .reverse()
        .map((id) => byId.get(id)!)
        .filter(Boolean)
    : [];
  const toggle = (options: Parameters<typeof url>[0]) =>
    (location.hash = url({
      id: "",
      entity: "",
      classification: "",
      ...options,
    }));
  const shared = hits.filter(
    (h) => h.classification === "Supporting" && !h.upstream,
  );
  const platforms = hits
    .filter((h) => h.kind === "Platform")
    .map((h) => h.name);
  const requirements = (spec.requirements || []).filter((r) =>
    (!r.options || r.options.includes(right.id)) &&
    r.mappings?.some((id) =>
      [...(selected?.changes || [])].some((c) => c.mappingIds.includes(id)),
    ),
  );
  const counts = classes
    .map((c) => ({ c, items: visible.filter((h) => h.classification === c) }))
    .filter((g) => g.items.length);
  const review = route + "Architecture/Difference/" + pair + "/review//all";
  const item = (h: Exposure) => (
    <button
      className="pi-item"
      data-class={h.classification}
      data-origin={model?.presentation(h).origin}
      key={h.id}
      aria-pressed={selected === h}
      onClick={() => select(h.id)}
    >
      <span>
        <b>{h.name}</b>
        <small>
          {kind(h.kind)}
          {h.record ? " · v" + h.record.split("/")[2] : ""}
        </small>
      </span>
      {(model || mode === "List" || byApp) && (
        <span className="pi-tag" data-group={h.classification}>
          {model?.presentation(h).label ?? labels[h.classification]}
        </span>
      )}
      <span>{model?.presentation(h).detail || [...h.reasons][0]}</span>
      <ChevronRight size={14} />
    </button>
  );
  const card = selected && model?.presentation(selected);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterSummary = [
    index !== undefined && changes[index].label,
    application && appName(hits.find(h => encodeURIComponent(h.application || "") === application)?.application),
    type && kind(type),
    group || "Changed",
    !group && direct && "Direct",
    !group && downstream && "Downstream",
    support && "Supporting",
    upstream && "Upstream",
    mode === "Graph" && rollups && "Rollups",
  ].filter(Boolean).join(" · ");
  return (
    <div className="ex-body">
      <div className="ex-canvas">
        <div className="bp-record ca pi">
          {single ? (
            <section>
              <h2>This contract has a baseline only. A plan is needed to assess impact.</h2>
              {baselineLinks.length > 0 && <p>The application is retained in these platform changes.</p>}
              {baselineLinks}
            </section>
          ) : (
            <>
              <div className="pi-pair">
                {scenario && (
                  <label className="rm-picker">
                    Scenario
                    <select
                      aria-label="Scenario"
                      value={scenario.id}
                      onChange={(ev) => {
                        const next = scenarios.find(
                          (s) => s.id === ev.target.value,
                        )!;
                        location.hash =
                          impactURL(next) +
                          "/" +
                          [mode, "", "", "", expanded, up, "", flags]
                            .join("/")
                            .replace(/\/+$/, "");
                      }}
                    >
                      {options.map(({ label, rows }) => rows.length > 0 && (
                        <optgroup key={label} label={label}>
                          {rows.map((s) => {
                            const agreement = all.find(e => e.kind === "Contract" && e.id + "/" + e.version === s.contract);
                            return (
                              <option key={s.id} value={s.id}>
                                {comparisonLabel(s, agreement).title} · {s.from.toUpperCase()} → {s.to.toUpperCase()} · {agreement?.name}
                              </option>
                            );
                          })}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                )}
                {model && scenario && (
                  <details>
                    <summary>
                      {scenario.from.toUpperCase()} →{" "}
                      {scenario.to.toUpperCase()}
                    </summary>
                    {picker}
                  </details>
                )}
              </div>
              {scenario && <DecisionSummary scenario={scenario} spec={spec} route={route} />}
              {part && (!active || part.origin === "incorporated") && (
                <p>
                  {part.origin === "incorporated" ? (
                    <a href={impactURL(part)}>
                      Open defining Contract · {part.from} → {part.to}
                    </a>
                  ) : (
                    "Local change · " + part.title
                  )}
                </p>
              )}
              {!model && picker}
              <div className="ca-toolbar">
                <div>
                  {modes.map(([v, I]) => (
                    <a
                      key={v}
                      href={url({ view: v })}
                      aria-current={v === mode ? "page" : undefined}
                    >
                      <I size={15} />
                      {v}
                    </a>
                  ))}
                </div>
                <a href={review}>Review {changes.length} {changes.length===1?"field":"fields"}</a>
              </div>
              {model && (
                <div
                  className="pi-sources"
                  role="group"
                  aria-label="Change groups"
                >
                  <button
                    aria-pressed={!source}
                    onClick={() => toggle({ origin: "" })}
                  >
                    All changes
                  </button>
                  {model.groups.map((g) => (
                    <button
                      key={g.key}
                      data-origin={g.node.kind}
                      aria-pressed={
                        g === active || (!!part && g.parts.includes(part))
                      }
                      onClick={() =>
                        toggle({ origin: g === active ? "" : g.key })
                      }
                    >
                      {g.title}
                    </button>
                  ))}
                </div>
              )}
              <button className="pi-filter-toggle" aria-expanded={filtersOpen}
                aria-controls="impact-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
                <SlidersHorizontal size={15} /> Filters
                <span>{filterSummary}</span>
                <ChevronRight size={15} />
              </button>
              <div id="impact-filters">
                <div className="pi-filters">
                  <label className="pm-source">
                    Source of change
                    <select
                      aria-label="Source of change"
                      value={active || part ? source : (index ?? "")}
                      onChange={(e) => toggle({ origin: e.target.value })}
                    >
                      <option value="">All changes ({changes.length})</option>
                      {model?.groups
                        .filter((g) => g.parts.length > 1)
                        .map((g) => (
                          <option key={g.key} value={g.key}>
                            {g.title}
                          </option>
                        ))}
                      {scenario &&
                        (scenario.changes.length > 1 ||
                          scenario.changes[0]?.origin === "incorporated") && (
                          <optgroup label="Constituent changes">
                            {scenario.changes.map((p) => (
                              <option key={p.id} value={partKey(p)}>
                                {p.title} · {p.origin}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      {changes.map((c, i) => (
                        <option key={i} value={i}>
                          {c.label} · {c.category}
                        </option>
                      ))}
                    </select>
                  </label>
                  <select
                    aria-label="Impact classification"
                    value={group}
                    onChange={(e) =>
                      (location.hash = url({
                        classification: e.target.value,
                        id: "",
                      }))
                    }
                  >
                    <option value="">All classifications</option>
                    {classes
                      .filter((c) =>
                        available.some((h) => h.classification === c),
                      )
                      .map((c) => (
                        <option key={c} value={c}>
                          {labels[c]}
                        </option>
                      ))}
                  </select>
                  <select
                    aria-label="Affected application"
                    value={application}
                    onChange={e => location.hash = url({app: e.target.value, id: ""})}
                  >
                    <option value="">All applications</option>
                    {[...new Set(hits.map(h => h.application))].map(pin => pin &&
                      <option value={encodeURIComponent(pin)} key={pin}>{appName(pin) || pin}</option>)}
                  </select>
                  <select
                    aria-label="Entity type"
                    value={type}
                    onChange={(e) =>
                      (location.hash = url({ entity: e.target.value, id: "" }))
                    }
                  >
                    <option value="">All entity types</option>
                    {[...new Set(available.map((h) => h.kind))].map((k) => (
                      <option key={k} value={k}>
                        {kind(k)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="pm-controls">
                  <label>
                    <input
                      type="checkbox"
                      checked={direct}
                      onChange={() => toggle({ showDirect: !direct })}
                    />
                    Direct impact
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={downstream}
                      onChange={() => toggle({ more: !downstream })}
                    />
                    Potential downstream
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={support}
                      disabled={!shared.length}
                      onChange={() => toggle({ showSupport: !support })}
                    />
                    Supporting dependencies ({shared.length})
                  </label>
                  {hits.some((h) => h.upstream) && (
                    <label>
                      <input
                        type="checkbox"
                        checked={upstream}
                        onChange={() => toggle({ includeUpstream: !upstream })}
                      />
                      Upstream dependencies
                    </label>
                  )}
                  {mode === "Graph" && (
                    <label>
                      <input
                        type="checkbox"
                        checked={rollups}
                        onChange={() => toggle({ showBusiness: !rollups })}
                      />
                      Business rollups
                    </label>
                  )}
                </div>
              </div>
              {!visible.length ? (
                <p>
                  {hits.length
                    ? "No matching entities."
                    : "No impact identified for this comparison."}
                </p>
              ) : mode === "Summary" ? (
                model ? (
                  [...sections].map(([name, items]) => (
                    <section key={name} className="pi-group pi-brief">
                      <h2>{name}</h2>
                      {classes.map((c) => {
                        const entries = items.filter(
                          (h) => h.classification === c,
                        );
                        return entries.length ? (
                          <div key={c}>
                            <strong>
                              {model.presentation(entries[0]).label}
                            </strong>
                            <div>
                              {entries.map((h) => (
                                <button
                                  className="pi-brief-link"
                                  key={h.id}
                                  aria-pressed={h === selected}
                                  onClick={() => select(h.id)}
                                >
                                  {h.name}
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : null;
                      })}
                    </section>
                  ))
                ) : byApp ? (
                  [...sections].map(([name, items]) => (
                    <div key={name} className="pi-group pi-list">
                      <h2>
                        {name} · {items.length}
                      </h2>
                      {items.map(item)}
                    </div>
                  ))
                ) : (
                  counts.map(({ c, items }) => (
                    <div key={c} className="pi-group">
                      <h2 data-group={c}>
                        {labels[c]} · {items.length}
                      </h2>
                      {items.map(item)}
                    </div>
                  ))
                )
              ) : mode === "List" ? (
                model ? (
                  [...sections].map(([name, items]) => (
                    <details key={name} open className="pi-group pi-list">
                      <summary>
                        {name} · {items.length}
                      </summary>
                      {items.map(item)}
                    </details>
                  ))
                ) : (
                  <div className="pi-group pi-list">{visible.map(item)}</div>
                )
              ) : (
                <ImpactMap
                  presentation={model?.presentation}
                  items={graphHits}
                  allHits={hits}
                  selected={selected}
                  select={select}
                  appName={appName}
                  platforms={platforms}
                />
              )}
              {hits.some((h) =>
                [...h.contexts].some((ctx) => ctx.source === "Baseline"),
              ) && (
                <p className="pi-note">
                  Linked contracts without production pins use their agreed
                  baselines.
                </p>
              )}
            </>
          )}
        </div>
      </div>
      {open && !single && (
        <aside className="ex-side entity ca-side" key={selected?.id}>
          <div className="ex-sub">
            <span className="ex-label">Impact inspector</span>
            <button aria-label="Close inspector" onClick={() => show(false)}>
              <X />
            </button>
          </div>
          <h2>{selected?.name || "Exposure to change"}</h2>
          {selected ? (
            <>
              <small>
                {card?.label ?? labels[selected.classification]} ·{" "}
                {kind(selected.kind)}
              </small>
              {card && model && (
                <article>
                  <b>{card.boundary}</b>
                  {card.child && <span>{card.child.detail}</span>}
                  {card.child?.facts
                    .filter(
                      ([k]) =>
                        card.child?.kind === "local" ||
                        k.endsWith("product") ||
                        [
                          "Consumes",
                          "Produces",
                          "Performs",
                          "Product",
                        ].includes(k),
                    )
                    .map(([k, v], i) => (
                      <span key={i}>
                        {k} · {v}
                      </span>
                    ))}
                  {model
                    .sources(selected)
                    .filter((g) => g !== active)
                    .map((g) => (
                      <a
                        key={g.key}
                        href={
                          g.node.kind === "incorporated"
                            ? impactURL(g.parts[0])
                            : url({
                                origin: g.key,
                                id: "",
                                classification: "",
                                entity: "",
                              })
                        }
                      >
                        {g.node.kind === "incorporated"
                          ? "Open defining Contract"
                          : "Trace"}{" "}
                        · {g.title} →
                      </a>
                    ))}
                </article>
              )}
              {selected.classification !== "Changed" && (
                <article>
                  <b>
                    Why is this{" "}
                    {selected.classification === "Supporting"
                      ? "shown"
                      : "affected"}
                    ?
                  </b>
                  {model && selected.reasons.size > 3 ? (
                    <details>
                      <summary>
                        Relationship evidence · {selected.reasons.size}
                      </summary>
                      {[...selected.reasons].map((r) => (
                        <span key={r}>{r}</span>
                      ))}
                    </details>
                  ) : (
                    [...selected.reasons].map((r) => <span key={r}>{r}</span>)
                  )}
                  {trace.length > 1 && (
                    <>
                      <b>
                        {model
                          ? "Contributing changes and impact"
                          : "Impact path"}
                      </b>
                      <div className="pm-trace">
                        {trace.map((h) => (
                          <a
                            key={h.id}
                            data-origin={model?.presentation(h).origin}
                            data-role={h.classification}
                            href={url({
                              id: encodeURIComponent(h.id),
                              classification: "",
                              entity: "",
                            })}
                          >
                            {h.name}
                            <small>
                              {h === selected
                                ? labels[h.classification]
                                : model?.presentation(h).detail ||
                                  [...h.reasons][0]}
                            </small>
                          </a>
                        ))}
                      </div>
                    </>
                  )}
                  {selected.record && (
                    <a href={"#records/" + selected.record}>Open record →</a>
                  )}
                </article>
              )}
              <details open={!model || selected.changes.size < 4}>
                <summary>Source changes · {selected.changes.size}</summary>
                {[...selected.changes].map((c, i) => (
                  <a
                    key={i}
                    href={
                      route +
                      "Architecture/Difference/" +
                      pair +
                      "/review/" +
                      (c.field ? "field:"+encodeURIComponent(c.field) : encodeURIComponent(c.rowIds[0] || "")) +
                      "/all"
                    }
                  >
                    {c.label} · {changeText(c)}
                  </a>
                ))}
              </details>
              {selected.technical.size > 0 && (
                <details>
                  <summary>Supporting dependencies</summary>
                  {[...selected.technical].map((t) => (
                    <span key={t}>{t}</span>
                  ))}
                </details>
              )}
              {selected.contexts.size > 0 && (
                <details>
                  <summary>Related contracts</summary>
                  {[...selected.contexts].map(
                    ({ contract: e, state, source }) => (
                      <a
                        key={e.id + e.version + state.id + source}
                        href={
                          "#entities/Contracts/" +
                          e.id +
                          "/" +
                          e.version +
                          "/Architecture/Definition/" +
                          state.id
                        }
                      >
                        {e.name} v{e.version} · {source} {state.id}
                      </a>
                    ),
                  )}
                </details>
              )}
              <details>
                <summary>Requirements and acceptance</summary>
                {!requirements.length && "No linked requirements."}
                {requirements.map((r) => {
                  const mapping = r.mappings.find((id) =>
                    [...selected.changes].some((c) =>
                      c.mappingIds.includes(id),
                    ),
                  );
                  return (
                    <div key={r.id}>
                      <a
                        href={
                          route +
                          "Acceptance/Definition/" +
                          mapping +
                          "/" +
                          pair
                        }
                      >
                        {mapping} → {r.id} · {r.description}
                      </a>
                      {r.acceptanceCriteria?.map((ac) => (
                        <p key={ac.id}>
                          {ac.id} · {ac.description}
                        </p>
                      ))}
                    </div>
                  );
                })}
              </details>
            </>
          ) : (
            <>
              <p>
                {model
                  ? "Select an entity to see which changes affect it and why."
                  : "Select a node to trace its exposure to the proposed changes."}
              </p>
              {!model && shared.length > 0 && (
                <article>
                  <b>Supporting dependencies · {shared.length}</b>
                  {shared.map((h) => (
                    <span key={h.id}>{h.name} · unchanged</span>
                  ))}
                </article>
              )}
              {!single && (
                <article>
                  <b>
                    {
                      visible.filter((h) => h.classification !== "Supporting")
                        .length
                    }{" "}
                    affected entities
                  </b>
                  {counts.map(({ c, items }) => (
                    <a href={url({ classification: c, view: "List" })} key={c}>
                      {labels[c]} · {items.length}
                    </a>
                  ))}
                  <a href={review}>Review supporting changes →</a>
                </article>
              )}
            </>
          )}
        </aside>
      )}
    </div>
  );
}
