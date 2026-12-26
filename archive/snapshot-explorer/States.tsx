import { entityPath } from "./entity-path";
import { ProviderPrerequisites, type ProviderCheck } from "./ProviderComparison";
import { useEffect, useState, type ReactNode } from "react";
import type { Entity } from "./Entity";
import type { AgreementSpec, ArchitecturalState } from "./Agreement";

type Selection = {
  contract: string;
  state: string;
  responsibility: string;
  implementation: string;
  blueprint: string;
  effectiveAt: string;
};
type Production = {
  providerComparisons?: ProviderCheck[];
  sequence: number;
  active: Selection[];
  preview: Selection[];
  previous: Record<string, string>;
  issues: string[];
  history: Selection[];
  links?: unknown[];
  previewLinks?: unknown[];
  affected?: string[];
};
type Comparison = {
  changes: { field: string; before: unknown; after: unknown }[];
};
function value(v: unknown): ReactNode {
  if (v == null) return "—";
  if (typeof v !== "object") return String(v);
  return Object.entries(v).map(([k, x]) => (
    <div key={k}>
      <small>{k}</small>
      {value(x)}
    </div>
  ));
}
function ProviderConsumers({ url, trail }: { url: string; trail: (id: string) => ReactNode }) {
  const [open, toggle] = useState(false);
  const [paths, set] = useState<{ key: string; path: string[] }[]>();
  const [error, report] = useState(false);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    report(false);
    fetch(url, { signal:controller.signal }).then(async response => {
      if (!response.ok) throw Error();
      const data = await response.json();
      if (!controller.signal.aborted) set((data || []).filter((row:{key:string})=>row.key.startsWith('Application/')));
    }).catch(() => { if (!controller.signal.aborted) report(true); });
    return () => controller.abort();
  }, [url, open]);
  return <details className="provider-consumers" onToggle={e => toggle(e.currentTarget.open)}>
    <summary>Dependent applications</summary>
    {error ? <p role="alert">Cannot load consumers.</p> : !paths ? <p>Loading…</p> :
      paths.length ? paths.map(({key,path}) => <div key={key}>
        <strong>{trail(key)}</strong>
        <small>{path.slice(1,-1).map((pin,i)=><span key={i}>{i>0 && " → "}{trail(pin)}</span>)}</small>
      </div>) : <p>No dependent applications.</p>}
  </details>;
}

export function States({
  entity,
  page,
  states,
  trail,
  hash,
}: {
  entity: Entity;
  page: string;
  states: ArchitecturalState[];
  trail: (k: string) => ReactNode;
  hash: string;
}) {
  const key = [entity.kind, entity.id, entity.version].join("/");
  const [, , , , , tab, target, source] = hash.split("/");
  const state =
    states.find((a) => a.id === target) ??
    states.find((a) => a.role === "target") ??
    states[0];
  const origins = (entity.specification as unknown as AgreementSpec).origins?.[state?.id];
  const baseline =
    states.find((a) => a.id === source) ??
    states.find((a) => a.role === "baseline") ??
    states[0];
  const [diff, compare] = useState<Comparison>();
  const [production, load] = useState<Production>();
  const [error, report] = useState("");
  const [busy, wait] = useState(false);
  const [confirm, ask] = useState("");
  const url = "/api/entities/" + key + "/";
  const route =
    entityPath(key) + "/" + page + "/" + (tab || "Definition") + "/";
  const id = state?.id;
  const from = baseline?.id;
  useEffect(() => {
    const controller = new AbortController();
    report("");
    compare(undefined);
    load(undefined);
    ask("");
    if (!state || page === "Implementations") return;
    const action =
      page === "Compare"
        ? "compare?" + new URLSearchParams({ from, to: id })
        : "production?" + new URLSearchParams({ state: id });
    fetch(url + action, { signal: controller.signal })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw Error(data.error || "Cannot resolve state");
        if (page === "Compare") compare(data);
        else load(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) report(e.message);
      });
    return () => controller.abort();
  }, [url, page, id, from]);
  if (!state) return <section>No states defined.</section>;
  const select = (
    label: string,
    selected: string,
    change: (v: string) => void,
  ) => (
    <label>
      {label}
      <select
        disabled={busy}
        value={selected}
        onChange={(e) => change(e.target.value)}
      >
        {states.map((a) => (
          <option key={a.id} value={a.id}>
            {a.id} · {a.name || a.role}
          </option>
        ))}
      </select>
    </label>
  );
  const refs = (keys?: string[]) =>
    keys?.map((k) => <div key={k}>{trail(k)}</div>);
  const rows = (items?: Selection[]) =>
    items?.length ? (
      items.map((r, i) => (
        <div className="contract-pin" key={i}>
          <div>
            {r.responsibility}
            <small>
              {r.state} / {r.implementation}
            </small>
            {trail(r.contract)}
          </div>
          <div>
            {r.blueprint && trail(r.blueprint)}
            <small>{r.effectiveAt}</small>
          </div>
        </div>
      ))
    ) : (
      <p>No designations.</p>
    );
  const progress = entity.lifecycle.implementationStatus || "Planned";
  const next = (
    {
      Planned: "InProgress",
      InProgress: "Validating",
      Validating: "Accepted",
    } as Record<string, string>
  )[progress];
  async function update(action: string) {
    wait(true);
    report("");
    try {
      const body =
        action === "production"
          ? {
              state: id,
              sequence: production?.sequence,
              previous: production?.previous,
            }
          : { implementationStatus: next, state:id };
      const r = await fetch(url + action, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, expected: entity.audit.sequence }),
      });
      if (!r.ok) throw Error((await r.json()).error || "Update rejected");
      location.reload();
    } catch (e) {
      report((e as Error).message);
      wait(false);
      ask("");
    }
  }
  return (
    <section className="state-view">
      <h2>
        {page === "Compare"
          ? "Compare architecture"
          : page === "Production"
            ? "Desired production architecture"
            : "Configured implementations"}
      </h2>
      <div className="state-pickers">
        {page === "Compare" &&
          select("From", from, (v) => (location.hash = route + id + "/" + v))}
        {select(
          page === "Compare" ? "To" : "State",
          id,
          (v) => (location.hash = route + v + "/" + from),
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {page === "Compare" && diff && (
        <>
          <p>
            {diff.changes?.length === 1
              ? "1 change"
              : (diff.changes?.length || 0) + " changes"}{" "}
            · {from} → {id}
          </p>
          {diff.changes?.map((c, i) => (
            <div className="ag-map" key={i}>
              <b>{c.field}</b>
              <div>
                <small>{from}</small>
                {value(c.before)}
              </div>
              <div>
                <small>{id}</small>
                {value(c.after)}
              </div>
            </div>
          ))}
        </>
      )}
      {page === "Production" && production && (
        <>
          <p>
            {entity.lifecycle.status} · {progress} · Selection revision{" "}
            {production.sequence}
          </p>
          <p>Agreed baseline · {states.find(s=>s.role==="baseline")?.id || "None"} · Selected state · {id} · {entity.lifecycle.current ? "Catalog current" : "Historical or proposed revision"}</p>
          <a href={entityPath(key)+"/Implementations/Definition/"+id}>Inspect resolved design</a>
          {!!production.providerComparisons?.length && <ProviderPrerequisites checks={production.providerComparisons}/>}
          <h3>{production.issues?.length ? "Production preview blocked" : "Proposed production view"}</h3>
          <p>
            Review the resulting responsibilities before replacing any current
            designations. This selection records desired architecture only.
          </p>
          {production.issues?.map((issue) => <p key={issue}>{issue}</p>)}
          {!production.issues?.length && <>
          <p>{production.affected?.length || 0} responsibilities affected</p>
          {rows(production.preview)}
          <details className="ag-term">
            <summary>Proposed bindings and connectivity</summary>
            {value(production.previewLinks)}
          </details>
          </>}
          {confirm ? (
            <p>
              {confirm === "production"
                ? "Supersede affected designations with " + id + "?"
                : "Advance this agreement to " + next + "?"}{" "}
              <button disabled={busy} onClick={() => update(confirm)}>
                Confirm
              </button>{" "}
              <button disabled={busy} onClick={() => ask("")}>
                Cancel
              </button>
            </p>
          ) : (
            <div className="state-pickers">
              {entity.lifecycle.status === "Published" && next && (
                <button disabled={next === "Accepted" && state.role !== "target" &&
                  !(state.role === "alternative" && state.decision === "selected")}
                  onClick={() => ask("progress")}>
                  Advance to {next}
                </button>
              )}
              <button
                disabled={
                  !!production.issues?.length ||
                  !production.preview?.length ||
                  entity.lifecycle.status !== "Published" ||
                  (state.role !== "baseline" &&
                    (progress !== "Accepted" || state.role !== "target"))
                }
                onClick={() => ask("production")}
              >
                Designate current
              </button>
            </div>
          )}
          <h3>Current responsibilities</h3>
          {rows(production.active)}
          <details className="ag-term">
            <summary>Current bindings and connectivity</summary>
            {value(production.links)}
          </details>
          <h3>Selection history</h3>
          {production.history?.map((r, i) => (
            <p key={i}>
              {trail(r.contract)} · {r.state} · {r.effectiveAt}
            </p>
          ))}
        </>
      )}
      {page === "Implementations" && (
        <>
          <dl>
            <dt>State boundary</dt>
            <dd>
              {state.boundary?.coverage || "complete"}{" "}
              {state.boundary?.subjects?.join(", ")}
            </dd>
            <dt>Subjects</dt>
            <dd>
              {refs(state.platforms)}
              {refs(state.applications)}
            </dd>
            <dt>Workflows</dt>
            <dd>{refs(state.workflows)}</dd>
            {!!state.externalReferences?.length && (
              <>
                <dt>External participants</dt>
                <dd>{refs(state.externalReferences)}</dd>
              </>
            )}
            {!!(state.requires ?? state.providerStates)?.length && <>
              <dt>Provider agreements</dt>
              <dd>{(state.requires ?? state.providerStates ?? []).map(pin=>{
                const [record, stage] = pin.split("#");
                return <div key={pin}><a className="entity-ref"
                  href={entityPath(record)+"/Implementations/Definition/"+stage}>{pin}</a></div>;
              })}</dd>
            </>}
          </dl>
          {state.implementations?.map((r) => (
            <details className="ag-term" key={r.id}>
              <summary>
                {r.name || r.id} · {r.id}
              </summary>
              <p>{r.specifies?.map(a=>a.target+" · "+(a.role || "primary")).join(", ") || r.subjects?.join(", ") || "Supporting implementation"}</p>
              {trail(r.blueprint)}
              {r.externalRef && (
                <p>
                  {r.externalRef.system} · {r.externalRef.id}
                </p>
              )}
              <div className="contract-pin">{value(r.configuration || {})}</div>
              {r.subjects?.some(s => s.startsWith("Platform/")) && (
                <ProviderConsumers key={state.id + r.id} trail={trail}
                  url={url + "impact?" + new URLSearchParams({state:state.id, implementation:r.id})}/>
              )}
            </details>
          ))}
          <h3>Bindings</h3>
          {state.bindings?.map((b, i) => (
            <div key={i} className="contract-pin">
              <div>
                {b.from}{b.input && ' · ' + b.input}
              </div>
              <div>
                → {b.to}{b.output && ' · ' + b.output}
                {b.representation && <small> · {b.representation}</small>}
                {value(b.properties || {})}
                {origins?.bindings?.[i] && <small>Defined by · {origins.bindings[i]}</small>}
              </div>
            </div>
          ))}
          <h3>Information representations</h3>
          {state.representations?.map((r, i) => (
            <div key={i} className="contract-pin">
              <div>{trail(r.object)}</div>
              {value(r)}
            </div>
          ))}
          <h3>Connectivity</h3>
          {state.connectivity?.map((c, i) => (
            <div key={i} className="contract-pin">
              {value(c)}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
