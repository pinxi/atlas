import type { Production } from "./contract-pair";
import type { ReactNode } from "react";
import { List, Network, LayoutDashboard, X, ChevronRight } from "lucide-react";
import type { AgreementSpec, ArchitecturalState } from "./Agreement";
import type { Entity } from "./Entity";
import type { DeltaRow, DeltaChange } from "./contract-delta";
import { classes, planImpact, type Exposure } from "./plan-impact";
import { DataGraph } from "./DataGraph";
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
const labels = {
  Changed: "Changed",
  Direct: "Directly affected",
  Information: "Information",
  Functional: "Workflows",
  Business: "Business",
  Potential: "Potential downstream",
  Supporting: "Supporting",
};
const modes = [
  ["Summary", LayoutDashboard],
  ["List", List],
  ["Graph", Network],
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
  const hits = planImpact(all, left, right, rows, changes, entity, production);
  const [m, key = "", group = "", type = "", expanded] = hash
    .split("/")
    .slice(8);
  const mode = modes.find(([v]) => v === m)?.[0] || "Summary";
  const downstream = expanded !== "direct";
  const upstream = hash.split("/")[13] === "upstream";
  const base = route + "Impact/Definition/" + pair + "/";
  const url = ({
    view = mode,
    id = key,
    classification = group,
    entity = type,
    more = downstream,
    includeUpstream = upstream,
  } = {}) =>
    base +
    [
      view,
      id,
      classification,
      entity,
      more ? "more" : "direct",
      includeUpstream ? "upstream" : "",
    ].join("/");
  const available = hits.filter(
    (h) =>
      (downstream || h.classification !== "Potential") &&
      (!h.upstream || upstream) &&
      (h.classification !== "Supporting" ||
        downstream ||
        [...h.supports].some((id) =>
          hits.some((x) => x.id === id && x.classification !== "Potential"),
        )),
  );
  const visible = available.filter(
    (h) => (!group || group === h.classification) && (!type || type === h.kind),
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
      h.classification === "Supporting"
        ? "Supporting dependencies"
        : appName(h.application) ||
          (h.kind === "Shared implementation"
            ? "Shared infrastructure"
            : "Platform and business");
    sections.set(label, [...(sections.get(label) || []), h]);
  }
  const selected = (mode === "Graph" ? available : visible).find(
    (h) => encodeURIComponent(h.id) === key,
  );
  const byId = new Map(hits.map((h) => [h.id, h]));
  function select(id: string) {
    const next = selected?.id === id && open ? "" : encodeURIComponent(id);
    show(!!next || innerWidth > 980);
    location.hash = url({ id: next });
  }
  function trace(h: Exposure, seen = new Set<string>()): string[] {
    if (seen.has(h.id)) return [];
    seen.add(h.id);
    const parent = [...h.parents]
      .map((id) => byId.get(id)!)
      .sort((a, b) => b.parents.size - a.parents.size)[0];
    return [...(parent ? trace(parent, seen) : []), h.name];
  }
  const requirements = (spec.requirements || []).filter((r) =>
    r.mappings?.some((id) =>
      [...(selected?.changes || [])].some((c) => c.mappingIds.includes(id)),
    ),
  );
  const counts = classes
    .map((c) => ({ c, items: visible.filter((h) => h.classification === c) }))
    .filter((g) => g.items.length);
  const review = route + "Architecture/Difference/" + pair + "/review//all";
  const graph = new Set(visible.map((h) => h.id));
  // Preserve supporting paths when a filter matches only the business end of a chain.
  for (const id of graph) byId.get(id)?.parents.forEach((p) => graph.add(p));
  for (const h of available)
    if ([...h.supports].some((id) => graph.has(id))) graph.add(h.id);
  const graphHits = available.filter((h) => graph.has(h.id));
  function ancestors(h: Exposure, found = new Set<string>()) {
    for (const id of h.parents)
      if (!found.has(id)) {
        found.add(id);
        ancestors(byId.get(id)!, found);
      }
    return found;
  }
  // Position sources just above their first dependent, including performers beside information.
  const levels: string[][] = [];
  const pending = new Set(graphHits.map((h) => h.id));
  while (pending.size) {
    const parents = new Set(
      graphHits.filter((h) => pending.has(h.id)).flatMap((h) => [...h.parents]),
    );
    for (const h of graphHits)
      if ([...h.supports].some((id) => pending.has(id))) parents.add(h.id);
    const ends = [...pending].filter((id) => !parents.has(id));
    if (!ends.length) {
      levels.unshift([...pending]);
      break;
    }
    levels.unshift(ends);
    ends.forEach((id) => pending.delete(id));
  }
  // Drop redundant shortcuts while retaining the complete evidence in the inspector.
  const links = graphHits.flatMap((h) =>
    [...h.parents]
      .filter(
        (p) =>
          ![...h.parents].some((other) => ancestors(byId.get(other)!).has(p)),
      )
      .map((from) => ({
        from,
        to: h.id,
        relationship: "Exposure",
        properties: {},
      })),
  );
  for (const h of graphHits)
    for (const id of h.supports)
      if (graph.has(id))
        links.push({
          from: h.id,
          to: id,
          relationship: "Supports",
          properties: {},
        });
  const item = (h: Exposure) => (
    <button
      className="pi-item"
      data-class={h.classification}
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
      {(mode === "List" || byApp) && (
        <span className="pi-tag" data-group={h.classification}>
          {labels[h.classification]}
        </span>
      )}
      <span>{[...h.reasons][0]}</span>
      <ChevronRight size={14} />
    </button>
  );
  return (
    <div className="ex-body">
      <div className="ex-canvas">
        <div className="bp-record ca pi">
          {single ? (
            <h2>
              This contract has a baseline only. A plan is needed to assess
              impact.
            </h2>
          ) : (
            <>
              {picker}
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
                <a href={review}>Review changes · {changes.length}</a>
              </div>
              <div className="pi-filters">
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
                <label>
                  <input
                    type="checkbox"
                    checked={downstream}
                    onChange={() =>
                      (location.hash = url({
                        more: !downstream,
                        classification: group === "Potential" ? "" : group,
                        entity: "",
                        id: "",
                      }))
                    }
                  />{" "}
                  Potential downstream (
                  {hits.filter((h) => h.classification === "Potential").length})
                </label>
                {hits.some((h) => h.upstream) && (
                  <label>
                    <input
                      type="checkbox"
                      checked={upstream}
                      onChange={() =>
                        (location.hash = url({
                          includeUpstream: !upstream,
                          classification: "",
                          entity: "",
                          id: "",
                        }))
                      }
                    />
                    Upstream dependencies
                  </label>
                )}
              </div>
              {byApp && (
                <p className="pi-note">
                  Supporting dependencies explain connections and are excluded
                  from impact totals.{" "}
                  {hits.some((h) =>
                    [...h.contexts].some((ctx) => ctx.source === "Baseline"),
                  ) &&
                    "Linked contracts without production pins use their agreed baselines."}
                </p>
              )}
              {!visible.length ? (
                <p>
                  {hits.length
                    ? "No matching entities."
                    : "No impact identified for this comparison."}
                </p>
              ) : mode === "Summary" ? (
                byApp ? (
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
                <div className="pi-group pi-list">{visible.map(item)}</div>
              ) : (
                <>
                  <p>
                    Arrows trace exposure from a change to affected entities.
                    Dimmed nodes show supporting paths.
                  </p>
                  <DataGraph
                    nodes={graphHits.map((h) => ({
                      key: h.id,
                      name: h.name,
                      kind: h.kind,
                      version: h.record?.split("/")[2] || "",
                      status: labels[h.classification],
                    }))}
                    edges={links}
                    matches={visible
                      .filter((h) => h.classification !== "Supporting")
                      .map((h) => h.id)}
                    selection={selected?.id || ""}
                    onSelect={select}
                    onEdge={(e) => select(e.to)}
                    expanded={[]}
                    layout="layered"
                    levels={levels}
                    grouping="revisions"
                    anchor={graphHits[0].id}
                  />
                </>
              )}
            </>
          )}
        </div>
      </div>
      {open && (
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
                {labels[selected.classification]} · {kind(selected.kind)}
              </small>
              <article>
                <b>Impact path</b>
                {[...selected.reasons].map((r) => (
                  <span key={r}>{r}</span>
                ))}
                {[...selected.parents].map((p) => (
                  <a
                    key={p}
                    href={url({
                      id: encodeURIComponent(p),
                      classification: "",
                      entity: "",
                    })}
                  >
                    {[...trace(byId.get(p)!), selected.name].join(" → ")}
                  </a>
                ))}
                {selected.record && (
                  <a href={"#records/" + selected.record}>Open record →</a>
                )}
              </article>
              {selected.technical.size > 0 && (
                <article>
                  <b>Technical path</b>
                  {[...selected.technical].map((t) => (
                    <span key={t}>{t}</span>
                  ))}
                </article>
              )}
              {selected.contexts.size > 0 && (
                <article>
                  <b>Related contracts</b>
                  {[...selected.contexts].map(
                    ({ contract: e, state, source }) => (
                      <a
                        key={e.id + e.version + state.id + source}
                        href={
                          "#records/Contract/" +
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
                </article>
              )}
              <article>
                <b>Supporting changes</b>
                {[...selected.changes].map((c, i) => (
                  <a
                    key={i}
                    href={
                      route +
                      "Architecture/Difference/" +
                      pair +
                      "/review/" +
                      encodeURIComponent(c.rowIds[0] || "") +
                      "/all"
                    }
                  >
                    {c.label} · {c.before || "Added"} → {c.after || "Removed"}
                  </a>
                ))}
              </article>
              <article>
                <b>Requirements and acceptance</b>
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
              </article>
            </>
          ) : (
            <>
              <p>
                Impact identifies exposure to a proposed change. Assessment
                determines whether action is required.
              </p>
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
