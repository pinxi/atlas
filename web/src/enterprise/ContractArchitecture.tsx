import { PlanImpact } from "./PlanImpact";
import type { ReactNode } from "react";
import { ArrowRight, Columns2, Network, ListChecks, X } from "lucide-react";
import { Icon, yaml } from "./Orders";
import type { Entity } from "./Entity";
import type { AgreementSpec, Realization } from "./Agreement";
import { useContractPair } from "./contract-pair";
import { contractDelta, type DeltaRow } from "./contract-delta";
import { ContractTopology } from "./ContractTopology";
import "./contract-architecture.css";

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
  const spec = entity.specification as unknown as AgreementSpec;
  const {
    source,
    production,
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
  const { rows, links, changes } = contractDelta(left, right, spec, all);
  const [, , , , page, tab, , origin = "", mode = "", key = "", filter] =
    hash.split("/");
  const current = origin.startsWith("from:");
  const view =
    !single && page === "Changes"
      ? "review"
      : mode === "network"
        ? "diagram"
        : mode === "diagram" || (!single && mode === "review")
          ? mode
          : "comparison";
  const only = !single && filter === "changed";
  const visible = rows.filter((r) => !only || changed(r));
  const selected = visible.find((r) =>
    current
      ? encodeURIComponent(r.id) === key
      : origin && (r.before?.id === origin || r.after?.id === origin),
  );
  const detail =
    ["Record", "Relationships", "Definition"].includes(tab) && current
      ? tab
      : "Difference";
  const url = ({
    target = planId,
    from = sourceId,
    display = view,
    row = selected?.id || "",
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
      encodeURIComponent(row),
      subset ? "changed" : "all",
    ].join("/");
  function select(id: string) {
    const next = open && selected?.id === id ? "" : id;
    show(!!next || innerWidth > 980);
    location.hash = url({ row: next, panel: "Difference" });
  }
  const catalog = new Map(
    all.map((e) => [[e.kind, e.id, e.version].join("/"), e]),
  );
  const name = (id: string) => catalog.get(id)?.name || id;
  function implementation(r?: Realization, compact = false) {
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
          {!compact && settings.length > 0 && (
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
      <a key={id} href={route + "Acceptance/Definition/" + id}>
        {[
          id,
          ...(spec.requirements || [])
            .filter((r) => r.mappings?.includes(id))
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
      ? "Current production"
      : sourceId === baselineId
        ? "Agreed baseline"
        : "Compare from";
  const categories = [...new Set(changes.map((c) => c.category))];
  const adjacent = links.filter(
    (l) => selected && [l.from, l.to].includes(selected.id),
  );
  const inventory = (
    <details className="ca-more">
      <summary>Technical details</summary>
      <div className="cw-views">
        {["Realizations", "Blueprints", "Compare", "Production"]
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
                  Realizations: "Implementation inventory",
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
                    ev.target.value === sourceId ? "production" : sourceId,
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
      : url({ target, from });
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
  return (
    <div className="ex-body">
      <div className="ex-canvas">
        <div className="bp-record ca">
          {spec.scope?.objective && <h2>{spec.scope.objective}</h2>}
          {picker}
          <div className="ca-toolbar">
            <div>
              {(
                [
                  ["comparison", "Comparison", Columns2],
                  ["diagram", "Diagram", Network],
                  ["review", "Review changes", ListChecks],
                ] as const
              ).map(([k, label, I]) =>
                single && k === "review" ? null : (
                  <a
                    key={k}
                    aria-current={view === k ? "page" : undefined}
                    href={url({ display: k })}
                  >
                    <I size={15} />
                    {single && k === "comparison" ? "Responsibilities" : label}
                    {k === "review" && <b>{changes.length}</b>}
                  </a>
                ),
              )}
            </div>
            {!single && view !== "review" && (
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
          {view === "review" ? (
            <div className="ca-review">
              {!changes.length && <p>No differences between these states.</p>}
              {categories.map((category) => (
                <section key={category} id={"review-" + category}>
                  <h2>
                    {category} ·{" "}
                    {changes.filter((c) => c.category === category).length}
                  </h2>
                  {changes
                    .filter((c) => c.category === category)
                    .map((c, i) => (
                      <div className="ca-change" key={i}>
                        {c.rowIds.length ? (
                          <button onClick={() => select(c.rowIds[0])}>
                            {c.label}
                          </button>
                        ) : (
                          <b>{c.label}</b>
                        )}
                        {diff(c.before, c.after)}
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
                    {!single && badge(r)}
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
                          {changes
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
                            ))}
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
        <aside className="ex-side entity ca-side" key={selected?.id}>
          <div className="ex-sub">
            <span className="ex-label">Inspector</span>
            <button aria-label="Close inspector" onClick={() => show(false)}>
              <X />
            </button>
          </div>
          <h2>
            {selected?.name || (single ? "Architecture" : "Change summary")}
          </h2>
          <div className="ex-ins-tabs">
            {["Difference", "Definition", "Record", "Relationships"].map(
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
          ) : detail === "Definition" ? (
            <pre>
              {selected
                ? yaml({ source: selected.before, plan: selected.after })
                : definition}
            </pre>
          ) : selected ? (
            <>
              {!single && badge(selected)}
              {[selected.before, selected.after].map((r, i) =>
                !r || (single && i) ? null : (
                  <article key={i}>
                    <strong>{i ? planLabel : sourceLabel}</strong>
                    <a href={"#records/" + r.blueprint}>{implementation(r)}</a>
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
                    (x.implementation || x.realization) === selected.after.id,
                )
                .map((x) => (
                  <article key={x.object}>
                    <small>Information object</small>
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
                <a href={route + "Acceptance"}>Review acceptance criteria →</a>
                <a href={route + "Agreement"}>Open agreement →</a>
              </article>
            </>
          )}
        </aside>
      )}
    </div>
  );
}
