import { DecisionSummary } from "./DecisionSummary";
import { ProviderComparison } from "./ProviderComparison";
import { entityPath } from "./entity-path";
import { ConfigurationOrigins, ProviderEvidence } from "./ConnectionEvidence";
import { PlanImpact } from "./PlanImpact";
import { useContext } from "react";
import { RoadContext, scenarioFor, impactURL } from "./banking-scenarios";
import { impactGroups } from "./impact-groups";
import { planImpact } from "./plan-impact";
import { mapEdges } from "./map-edges";
import { MapInspector } from "./MapInspector";
import { ArchitectureMap } from "./ArchitectureMap";
import { decisionReview } from "./DecisionReview";
import type { ReactNode } from "react";
import { ArrowRight, Columns2, Network, ListChecks, X } from "lucide-react";
import { Icon, yaml } from "./Orders";
import type { Entity } from "./Entity";
import type { AgreementSpec, ArchitecturalState, Implementation } from "./Agreement";
import { useContractPair } from "./contract-pair";
import { contractDelta, type DeltaRow } from "./contract-delta";
import { ContractTopology } from "./ContractTopology";
import "./contract-architecture.css";

// The Contract owns each binding. Group it by consuming input only for inspection.
function effectiveSelection(state: ArchitecturalState, item: Implementation, spec: AgreementSpec) {
  const origins = spec.origins?.[state.id];
  const bindings: Record<string, unknown> = {};
  state.bindings?.forEach((b, index) => {
    if (b.from !== item.id || !b.input) return;
    const pin = state.providers?.[b.to]?.exports[b.output || ""];
    const row = {
      to: b.to, output: b.output,
      properties: b.properties && Object.keys(b.properties).length ? b.properties : undefined,
      origin: origins?.bindings?.[index] ?? b.origin,
      provider: pin,
    };
    const prior = bindings[b.input];
    bindings[b.input] = prior ? [prior, row].flat() : row;
  });
  return {
    id: item.id,
    blueprint: item.blueprint,
    origin: origins?.implementations?.[item.id],
    specifies: item.specifies ?? item.subjects?.map(target => ({target, role:item.role || "primary"})),
    configuration: item.configuration,
    bindings,
    connectivity: state.connectivity?.filter(c=>c.from===item.id),
  };
}

type Props = {
  entity: Entity;
  all: Entity[];
  hash: string;
  route: string;
  open: boolean;
  show: (v: boolean) => void;
  record: string;
  definition: string;
  relationships: ReactNode;
};
const changed = (r: DeltaRow) => !["Unchanged", "Preserved"].includes(r.status);
export function ContractArchitecture({
  entity,
  all,
  hash,
  route,
  open,
  show,
  record,
  definition,
  relationships,
}: Props) {
  const scenarios = useContext(RoadContext);
  const spec = entity.specification as unknown as AgreementSpec;
  const {
    source,
    production,
    productionUrl,
    plan,
    sources,
    plans,
    sourceId,
    planId,
    notice,
    loading,
    baselineId,
  } = useContractPair(entity, all, hash);
  if (loading || !(source || plan))
    return (
      <div className="ex-canvas">
        {loading ? "Resolving production…" : "No architecture defined."}
      </div>
    );
  const left = (source || plan)!,
    right = plan || left;
  const single = !plans.length;

  const [, , , , page, tab, , origin = "", mode = "", key = "", filter] =
    hash.split("/");
  const current = origin.startsWith("from:");
  const scenario = scenarioFor(
    route + "Impact/Definition/" + planId + "/from:" + sourceId,
    scenarios,
  );
  const { rows, links, changes } = contractDelta(left, right, spec, all, scenario);
  const model =
    page !== "Impact" &&
    page !== "Consumers" &&
    scenario &&
    !!right.platforms?.length
      ? impactGroups(
          scenario,
          entity,
          all,
          rows,
          changes,
          planImpact(all, left, right, rows, changes, entity, production),
        )
      : undefined;
  const group = model?.groups.find(
    (g) =>
      g.key === key ||
      g.parts.some((p) => "part:" + encodeURIComponent(p.id) === key),
  );
  const grouped = !!model;

  const view =
    grouped &&
    (mode === "changes" || (!mode && (!origin || current))) &&
    page !== "Changes"
      ? "changes"
      : grouped && mode === "map"
        ? "map"
        : !single && page === "Changes"
          ? "review"
          : mode === "network"
            ? "diagram"
            : mode === "diagram" || (!single && mode === "review")
              ? mode
              : "comparison";
  const only =
    !single && filter === "changed" && (!grouped || view === "comparison");
  const visible = rows.filter((r) => !only || changed(r));
  const selected = visible.find((r) =>
    current
      ? encodeURIComponent(r.id) === key
      : origin && (r.before?.id === origin || r.after?.id === origin),
  );
  const settings = hash.split("/").slice(11).join("/") || "flow/Changes//";
  const edges =
    view === "map" && model
      ? mapEdges(left, right, rows, links, all, spec, model)
      : [];
  const edge = edges.find((e) => encodeURIComponent(e.id) === key);
  const focus = edge?.id || group?.node.id || selected?.id || "";
  const inspectable = selected && !edge && !group && (selected.after || selected.before);
  const panels = ["Difference", "Definition", ...(inspectable ? ["Effective"] : []), "Record", "Relationships"];
  const detail =
    panels.includes(tab) &&
    current &&
    !(grouped && tab === "Definition" && !mode)
      ? tab
      : "Difference";
  const url = ({
    target = planId,
    from = sourceId,
    display = view,
    row = focus,
    subset = only,
    panel = detail,
  } = {}) =>
    route +
    [
      "Architecture",
      panel,
      target,
      "from:" + from,
      display,
      model?.groups.find((g) => g.node.id === row)?.key ||
        encodeURIComponent(row),
      subset ? "changed" : "all",
    ].join("/") +
    (display === "map"
      ? "/" +
        settings.split("/").slice(0, 4).join("/") +
        "/" +
        (edges.find((e) => e.id === row)?.group || "")
      : "");
  function select(id: string) {
    const next = open && focus === id ? "" : id;
    show(!!next || innerWidth > 980);
    location.hash = url({ row: next, panel: "Difference" });
  }
  const catalog = new Map(
    all.map((e) => [[e.kind, e.id, e.version].join("/"), e]),
  );
  const name = (id: string) => catalog.get(id)?.name || id;
  function selectionView(state: ArchitecturalState, item?: Implementation) {
    if (!item) return;
    if (detail === "Effective") return effectiveSelection(state, item, spec);
    const pin = spec.origins?.[state.id]?.implementations?.[item.id];
    const [key, stage] = pin?.split("#") ?? [];
    const source = (catalog.get(key)?.specification as unknown as AgreementSpec) ?? spec;
    const authored = source.declarations?.find(s=>s.id===(stage || state.id));
    return authored?.implementations?.find(r=>r.id===item.id) ?? item;
  }
  function implementation(r?: Implementation, compact = false, defaults = false) {
    if (!r) return <span className="ca-muted">—</span>;
    const b = catalog.get(r.blueprint);
    const products = new Set<string>();
    const seen = new Set<string>();
    let pattern = b;
    while (pattern && !seen.has(pattern.id)) {
      seen.add(pattern.id);
      for (const part of pattern.specification.includes || []) {
        if (typeof part !== "string" && part.product)
          products.add(name(part.product));
      }
      pattern = catalog.get(pattern.specification.specializes || "");
    }
    const settings = Object.entries(r.configuration || {}).map(
      ([k, v]) =>
        k.replace(/([A-Z])/g, " $1").toLowerCase() +
        " " +
        (typeof v === "object" ? JSON.stringify(v) : v),
    );
    return (
      <span className="ca-impl">
        {b?.metadata.icon && <Icon name={b.metadata.icon} />}
        <span>
          {name(r.blueprint)} <small>v{r.blueprint.split("/")[2]}</small>
          {!compact && products.size > 0 && (
            <small title={[...products].join(", ")}>
              {[...products].slice(0, 2).join(" · ")}
              {products.size > 2 ? " +" + (products.size - 2) : ""}
            </small>
          )}
          {defaults && settings.length > 0 && (
            <small>{settings.join(" · ")}</small>
          )}
        </span>
      </span>
    );
  }
  const badge = (r: DeltaRow) => (
    <small className="ca-status" data-status={r.status}>
      {r.status}
    </small>
  );
  const title = (id: string) => rows.find((r) => r.id === id)?.name || id;
  const mappings = (ids: string[]) =>
    ids.map((id) => (
      <a key={id} href={route + "Acceptance/Definition/" + id + "/" + planId + "/from:" + sourceId}>
        {[
          id,
          ...(spec.requirements || [])
            .filter((r) => r.mappings?.includes(id) && (!r.options || r.options.includes(planId)))
            .map((r) => r.id),
        ].join(" → ")}
      </a>
    ));
  const diff = (a: string, b: string) => {
    const [field, old] = a.split(" → "),
      [next, value] = b.split(" → ");
    if (field === next && old && value)
      return (
        <span className="ca-diff">
          {field} · <del>{old}</del> → <strong>{value}</strong>
        </span>
      );
    return (
      <span className="ca-diff">
        {a !== b && (
          <>
            <del>{a || "Added"}</del> →{" "}
          </>
        )}
        <strong>{b || "Removed"}</strong>
      </span>
    );
  };
  const sourceLabel = sources.find((s) => s.id === sourceId)?.label || left.id;
  const planLabel =
    plans.find((s) => s.id === planId)?.label || right.name || right.id;
  const scope = [...(right.platforms || []), ...(right.applications || [])];
  const first =
    sourceId === "production"
      ? "Desired production"
      : sourceId === baselineId
        ? "Agreed baseline"
        : "Compare from";
  const field = key.startsWith("field:") ? decodeURIComponent(key.slice(6)) : "";
  const reviewed =
    field && view==="review" && changes.some(c=>c.field===field)
      ? changes.filter(c=>c.field===field)
      : group && view === "review"
      ? changes.filter((c) => group.fields.has(c))
      : changes;
  const categories = [...new Set(reviewed.map((c) => c.category))];
  const adjacent = links.filter(
    (l) => selected && [l.from, l.to].includes(selected.id),
  );
  const inventory = (
    <details className="ca-more">
      <summary>Technical details</summary>
      <div className="cw-views">
        {["Implementations", "Blueprints", "Compare", "Production"]
          .filter(
            (k) => k !== "Compare" || (!single && sourceId !== "production"),
          )
          .map((k) => (
            <a
              key={k}
              href={
                route +
                k +
                "/Definition/" +
                right.id +
                (k === "Compare" ? "/" + sourceId : "")
              }
            >
              {(
                {
                  Implementations: "Implementation inventory",
                  Compare: "Compare contract fields",
                  Production: "Production history",
                } as Record<string, string>
              )[k] || k}
            </a>
          ))}
      </div>
    </details>
  );
  const impact = page === "Impact" || page === "Consumers";
  const [baselineContract, baselineState] = spec.baseline?.basedOn?.split("#") ?? [];
  const picker = (
    <>
      {" "}
      <div className="ca-pair">
        <label>
          Compare from
          <select
            aria-label="Comparison source"
            value={sourceId}
            onChange={(ev) =>
              (location.hash = pairUrl(planId, ev.target.value))
            }
          >
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        {!single && (
          <>
            <ArrowRight />
            <label>
              Plan · {right.role}
              <select
                aria-label="Plan"
                value={planId}
                onChange={(ev) =>
                  (location.hash = pairUrl(
                    ev.target.value,
                    spec.declarations?.find((s) => s.id === ev.target.value)
                      ?.basedOn ||
                      (ev.target.value === sourceId ? "production" : sourceId),
                  ))
                }
              >
                {plans.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      {spec.options && baselineContract && baselineState && (
        <div className="ca-notice">
          All options start from{" "}
          <a href={entityPath(baselineContract) + "/Implementations/Definition/" + baselineState}>
            {name(baselineContract)} · v{baselineContract.split("/")[2]} · {baselineState}
          </a>
        </div>
      )}
      {!!production?.providerComparisons?.length && (
        <ProviderComparison key={productionUrl} checks={production.providerComparisons} all={all} url={productionUrl}/>
      )}
      {notice && (
        <div className="ca-notice">
          {notice}{" "}
          {sourceId === "production" && baselineId && baselineId !== planId && (
            <a href={url({ from: baselineId, display: "review", row: "" })}>
              Review baseline differences
            </a>
          )}
        </div>
      )}
    </>
  );
  function pairUrl(target: string, from: string) {
    return impact
      ? route + "Impact/Definition/" + target + "/from:" + from + "/" + mode
      : url({ target, from, row: "", panel: "Difference", subset: false });
  }
  if (impact)
    return (
      <PlanImpact
        {...{
          all,
          route,
          hash,
          open,
          show,
          spec,
          rows,
          changes,
          left,
          right,
          picker,
          single,
          production,
          entity,
        }}
        pair={planId + "/from:" + sourceId}
      />
    );
  const review =
    model && scenario
      ? decisionReview({
          model,
          mapMode: view === "map" ? settings.split("/")[1] : undefined,
          name,
          spec,
          left,
          right,
          rows,
          changes,
          implementation,
          select,
          focus,
          group,
          selected,
          impact: impactURL(scenario),
          url,
          show,
        })
      : undefined;
  return (
    <div className="ex-body">
      <div className="ex-canvas">
        <div className="bp-record ca">
          {spec.scope?.objective && <h2 className="ca-objective">{spec.scope.objective}</h2>}
          {view === "map" &&
          edges.some((e) => e.host && e.before && e.after) ? (
            <details className="am-pair">
              <summary>
                Compare states · {left.id.toUpperCase()} →{" "}
                {right.id.toUpperCase()}
              </summary>
              {picker}
            </details>
          ) : (
            picker
          )}
              {scenario && <DecisionSummary scenario={scenario} spec={spec} route={route} />}
          {[...new Set([left.id, right.id])].map((state) =>
            spec.findings?.[state]?.length ? (
              <section role="alert" key={state}>
                <strong>Resolution findings · {state}</strong>
                <ul>
                  {spec.findings[state].map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              </section>
            ) : null,
          )}
          <div className="ca-toolbar">
            <div>
              {(grouped
                ? ([
                    ["changes", "Changes", ListChecks],
                    ["map", "Map", Network],
                    ["comparison", "Comparison", Columns2],
                  ] as const)
                : ([
                    ["comparison", "Comparison", Columns2],
                    ["diagram", "Diagram", Network],
                    ["review", "Review changes", ListChecks],
                  ] as const)
              ).map(([k, label, I]) =>
                single && k === "review" ? null : (
                  <a
                    key={k}
                    aria-current={
                      view === k ||
                      (grouped && k === "comparison" && view === "review")
                        ? "page"
                        : undefined
                    }
                    href={url({ display: k })}
                  >
                    <I size={15} />
                    {single && k === "comparison" ? "Responsibilities" : label}
                    {k === "review" && <b>{changes.length}</b>}
                  </a>
                ),
              )}
            </div>
            {grouped && (
              <a
                className="ca-fields"
                href={url({
                  display: view === "review" ? "comparison" : "review",
                  row: "",
                  panel: "Difference",
                })}
              >
                {view === "review"
                  ? "Compare responsibilities"
                  : "Review " +
                    changes.length +
                    (changes.length === 1 ? " difference" : " differences")}
              </a>
            )}
            {!single &&
              view !== "review" &&
              (!grouped || view === "comparison") && (
                <label>
                  <input
                    type="checkbox"
                    checked={only}
                    onChange={() =>
                      (location.hash = url({
                        subset: !only,
                        row: selected && changed(selected) ? selected.id : "",
                      }))
                    }
                  />{" "}
                  Changed only
                </label>
              )}
          </div>
          {view === "changes" && review ? (
            review.body
          ) : view === "map" && model ? (
            <ArchitectureMap
              key={sourceId + planId}
              selections={spec.selections}
              scenarios={scenarios.filter((s) => s.group !== "Application")}
              scenario={scenario!}
              {...{ left, right, rows, edges, all, select, settings }}
              update={(next, id) => {
                location.hash =
                  url({ display: "map", row: id, panel: "Difference" })
                    .split("/")
                    .slice(0, 11)
                    .join("/") +
                  "/" +
                  next;
              }}
              selected={focus}
              branches={model.branches}
            />
          ) : view === "review" ? (
            <div className="ca-review">
              {field && <a href={url({ display:"review",row:"" })}>Show all fields</a>}
              {group && (
                <h2>
                  {group.title} · {reviewed.length}{" "}
                  {reviewed.length === 1 ? "difference" : "differences"}{" "}
                  <a href={url({ display: "review", row: "" })}>Show all</a>
                </h2>
              )}
              {!reviewed.length && <p>No differences between these states.</p>}
              {categories.map((category) => (
                <section key={category} id={"review-" + category}>
                  <h2>
                    {category} ·{" "}
                    {reviewed.filter((c) => c.category === category).length}
                  </h2>
                  {reviewed
                    .filter((c) => c.category === category)
                    .map((c, i) => (
                      <div className="ca-change" key={c.field || i} data-field={c.field} data-contract={c.contract}>
                        {c.rowIds.length ? (
                          <button onClick={() => select(c.rowIds[0])}>
                            {c.label}
                          </button>
                        ) : (
                          <b>{c.label}</b>
                        )}
                        {diff(c.before, c.after)}
                        {c.field && <details className="ca-evidence"><summary>Field · {c.contract}</summary><code>{c.field}</code><pre >{JSON.stringify(scenario?.differences?.[c.field], null, 2)}</pre></details>}
                        {mappings(c.mappingIds)}
                      </div>
                    ))}
                </section>
              ))}
            </div>
          ) : !visible.length ? (
            <p>No matching responsibilities.</p>
          ) : view === "diagram" ? (
            <ContractTopology
              rows={visible}
              links={links}
              selected={selected?.id || ""}
              onSelect={select}
              renderRow={(r) => (
                <span className="ca-node">
                  <b>{r.name}</b>
                  {!single && badge(r)}
                  {r.before && r.before.blueprint !== r.after?.blueprint && (
                    <small>
                      {name(r.before.blueprint)} v
                      {r.before.blueprint.split("/")[2]} →
                    </small>
                  )}
                  {implementation(r.after, true)}
                </span>
              )}
            />
          ) : (
            <div className={"ca-list" + (single ? " ca-single" : "")}>
              <div className="ca-head">
                <span>Responsibility</span>
                <span>
                  {first}
                  {sourceId === "production" ? "" : " · " + left.id}
                </span>
                {!single && <span>{planLabel}</span>}
              </div>
              {visible.map((r) => (
                <button
                  key={r.id}
                  className="cw-node ca-row"
                  aria-pressed={selected === r}
                  onClick={() => select(r.id)}
                >
                  <span>
                    <b>{r.name}</b>
                    {review ? review.status(r) : !single && badge(r)}
                  </span>
                  <span>
                    <small className="ca-mobile">{first}</small>
                    {implementation(r.before)}
                  </span>
                  {!single && (
                    <span>
                      <small className="ca-mobile">{right.role}</small>
                      {r.before &&
                      r.after &&
                      !["Changed", "Added"].includes(r.status) ? (
                        <>
                          <span className="ca-same">
                            {name(r.after.blueprint)} v
                            {r.after.blueprint.split("/")[2]}
                          </span>
                          {grouped ? (
                            <small>
                              {changes
                                .filter((c) => c.rowIds.includes(r.id))
                                .map((c) => c.label)
                                .filter((v, i, a) => a.indexOf(v) === i)
                                .join(" · ")}
                            </small>
                          ) : (
                            changes
                              .filter(
                                (c) =>
                                  c.rowIds.includes(r.id) &&
                                  c.category === "Connectivity",
                              )
                              .slice(0, 1)
                              .map((c) => (
                                <small key={c.label}>
                                  {diff(c.before, c.after)}
                                </small>
                              ))
                          )}
                        </>
                      ) : (
                        implementation(r.after)
                      )}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
          {inventory}
        </div>
      </div>
      {open && (
        <aside className="ex-side entity ca-side" key={focus}>
          <div className="ex-sub">
            <span className="ex-label">Inspector</span>
            <button aria-label="Close inspector" onClick={() => show(false)}>
              <X />
            </button>
          </div>
          <h2>
            {edge
              ? edge.flow?.name || title(edge.from) + " → " + title(edge.to)
              : group?.title ||
                selected?.name ||
                (single ? "Architecture" : "Change summary")}
          </h2>
          <div className="ex-ins-tabs">
            {panels.map(
              (t) => (
                <button
                  key={t}
                  aria-pressed={detail === t}
                  onClick={() => (location.hash = url({ panel: t }))}
                >
                  {single && t === "Difference" ? "Details" : t}
                </button>
              ),
            )}
          </div>
          {detail === "Record" ? (
            <pre>{record}</pre>
          ) : detail === "Relationships" ? (
            relationships
          ) : detail === "Definition" || detail === "Effective" ? (
            <pre>
              {edge
                ? yaml(edge)
                : group
                  ? yaml({
                      changes: [...group.fields].map(
                        ({ label, before, after }) => ({
                          label,
                          before,
                          after,
                        }),
                      ),
                    })
                  : selected
                    ? yaml(single ? selectionView(left, selected.before || selected.after) : {
                        source: selectionView(left, selected.before),
                        plan: selectionView(right, selected.after),
                      })
                    : definition}
            </pre>
          ) : edge && model && scenario ? (
            <MapInspector
              {...{ edge, edges, left, right, rows, select, name }}
              groups={model.groups}
              impact={impactURL(scenario)}
            />
          ) : review ? (
            review.inspector
          ) : selected ? (
            <>
              {!single && badge(selected)}
              <ProviderEvidence state={right.providers?.[selected.id] ? right : left} id={selected.id}/>
              {[selected.before, selected.after].map((r, i) =>
                !r || (single && i) ? null : (
                  <article key={i}>
                    <strong>{i ? planLabel : sourceLabel}</strong>
                    <a href={"#records/" + r.blueprint}>{implementation(r, false, true)}</a>
                    <ConfigurationOrigins implementation={r}/>
                    {spec.origins?.[i ? right.id : left.id]?.implementations?.[
                      r.id
                    ] && (
                      <small>
                        Defined by ·{" "}
                        {
                          spec.origins[i ? right.id : left.id].implementations[
                            r.id
                          ]
                        }
                      </small>
                    )}
                  </article>
                ),
              )}
              {changes
                .filter(
                  (c) =>
                    c.rowIds.includes(selected.id) &&
                    !["Implementation", "Bindings", "Connectivity"].includes(
                      c.category,
                    ),
                )
                .map((c, i) => (
                  <article key={i}>
                    {c.label}
                    {diff(c.before, c.after)}
                  </article>
                ))}
              {right.representations
                ?.filter(
                  (x) =>
                    selected.after &&
                    (x.implementation) === selected.after.id,
                )
                .map((x) => (
                  <article key={x.id || x.object}>
                    <small>Information object · {x.role}</small>
                    {x.configuration?.topic && (
                      <b>
                        {x.configuration.topic}
                        {x.configuration.partitions &&
                          " · " + x.configuration.partitions + " partitions"}
                      </b>
                    )}
                    <a href={"#records/" + x.object}>{name(x.object)}</a>
                  </article>
                ))}
              {adjacent.map((l, i) => (
                <article key={i}>
                  <small>{l.kind}</small>
                  <b>
                    {title(l.from)} → {title(l.to)}
                  </b>
                  {diff(l.before, l.after)}
                </article>
              ))}
              {selected.mappingIds.length > 0 && (
                <article>
                  <b>Acceptance</b>
                  {mappings(selected.mappingIds)}
                </article>
              )}
            </>
          ) : (
            <>
              <article>
                <b>State boundary · {right.boundary?.coverage}</b>
                {scope.map((id) => (
                  <a key={id} href={"#records/" + id}>
                    {name(id)} v{id.split("/")[2]}
                  </a>
                ))}
              </article>
              {!single && (
                <article>
                  <b>
                    {rows.filter(changed).length} of {rows.length}{" "}
                    responsibilities changed or affected
                  </b>
                  {categories.map((c) => (
                    <a
                      href={url({ display: "review" })}
                      key={c}
                      onClick={() => {
                        if (innerWidth <= 980) show(false);
                        requestAnimationFrame(() =>
                          requestAnimationFrame(() =>
                            document
                              .getElementById("review-" + c)
                              ?.scrollIntoView({ block: "nearest" }),
                          ),
                        );
                      }}
                    >
                      {c} · {changes.filter((x) => x.category === c).length}
                    </a>
                  ))}
                </article>
              )}
              {!!right.workflows?.length && (
                <article>
                  <b>Workflows</b>
                  {right.workflows?.map((w) => (
                    <a key={w} href={"#records/" + w}>
                      {name(w)}
                    </a>
                  ))}
                </article>
              )}
              <article>
                {spec.requirements?.some(r => r.acceptanceCriteria?.length) && (
                  <a href={route + "Acceptance/Definition/all/" + planId + "/from:" + sourceId}>Review acceptance criteria →</a>
                )}
                <a href={route + "Agreement/Definition/" + planId + "/from:" + sourceId}>Open agreement →</a>
              </article>
            </>
          )}
        </aside>
      )}
    </div>
  );
}
