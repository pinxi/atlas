import { agreementPath } from "./contract-pair";
import { ChevronDown, Layers, Box, GitBranch, FileText } from "lucide-react";
import type { AgreementSpec } from "./Agreement";
import type { Entity } from "./Entity";
import type { Context } from "./navigation";
import type { Comparison } from "./banking-scenarios";
import { workspace } from "./start";

const spec = (e: Entity) => e.specification as unknown as AgreementSpec;
const proposed = (e?: Entity) => ["Draft", "Proposed"].includes(e?.lifecycle.status || "");

export function composition(c: Context, all: Entity[], items: Comparison[], visible: Comparison[],
  filters: {app: string; search: string; status: string}) {
  const catalog = new Map(all.map(e => [[e.kind, e.id, e.version].join("/"), e]));
  const source = workspace.contractStates[c.id + "/" + c.pin];
  const platform = catalog.get(source?.contract);
  const pins = platform && spec(platform).selections?.[source.state];
  const pin = c.pin.toUpperCase();
  const missing: string[] = [];
  const query = filters.search.trim().toLowerCase();
  function entry(reference: string, title: string, members: string[] = [], scenario?: Comparison, revisions: [string,string][] = []) {
    const [key, id] = reference.split("#");
    const e = catalog.get(key);
    const state = e && spec(e).states.find(s => s.id === id);
    if (!e || !state) {
      missing.push(reference);
      return [];
    }
    const proposedRevision = revisions.map(([,ref]) => catalog.get(ref.split("#")[0])).find(proposed);
    const proposal = proposed(e) || !!proposedRevision;
    if (scenario && !proposal && !scenario.alternative) return [];
    const status = proposedRevision?.lifecycle.status || e.lifecycle.status;
    if (filters.status && status !== filters.status) return [];
    if (filters.app && members.length && !members.includes(filters.app)) return [];
    if (scenario && filters.app && !visible.includes(scenario)) return [];
    const text = [title, e.name, e.version, id, status, scenario?.title, ...revisions.flatMap(([,ref]) => [ref, catalog.get(ref.split("#")[0])?.name])].join(" ").toLowerCase();
    if (!text.includes(query) && !(scenario && visible.includes(scenario))) return [];
    const root = "#entities/Contracts/" + e.id + "/" + e.version;
    return [{reference, title, e, state, root, scenario, status, members, proposal, revisions}];
  }
  const applications = Object.values(pins || {}).flatMap(reference => {
    const [key, id] = reference.split("#");
    const contract = catalog.get(key);
    const members = contract && spec(contract).states.find(s=>s.id===id)?.applications || [];
    const title = members.map(ref=>catalog.get(ref)?.name || ref).join(", ");
    return entry(reference, title || reference, members);
  }).sort((a,b) => a.title.localeCompare(b.title));
  const parent = source ? entry(source.contract + "#" + source.state, c.platformData.title) : [];
  const options = items.filter(i =>
    spec(i.e).states.some(s => s.id === i.to && s.platforms?.some(p => p.split("/")[1] === c.id)) &&
    !(source?.contract === "Contract/" + i.contract && source.state === i.to)
  ).flatMap(i => {
    const selections = spec(i.e).selections?.[i.to] || {};
    const revisions = Object.entries(selections).filter(([id, ref]) =>
      ref !== spec(i.e).selections?.[i.from]?.[id]);
    return entry("Contract/" + i.contract + "#" + i.to, i.title, [], i, revisions);
  });
  const proposals = options.filter(x => x.proposal);
  const alternatives = options.filter(x => !x.proposal);
  const rows = [...parent, ...applications, ...options];
  const role = platform && spec(platform).states.find(s => s.id === source.state)?.role;
  return {context:c, pin, role, parent, applications, proposals, alternatives, rows, missing, catalog,
    count: Object.keys(pins || {}).length, platform, pins};
}

type Model = ReturnType<typeof composition>;
type Row = Model["rows"][number];

export function ContractComposition({model, expanded, toggle, clear}: {
  model: Model; expanded: string; toggle: (key:string, scenario?:string) => void; clear: () => void;
}) {
  const {pin, role, parent, applications, proposals, alternatives, catalog} = model;
  function card(row: Row) {
    const {reference, e, state, root, title, scenario, status, members} = row;
    const active = reference === expanded;
    const Icon = scenario ? (row.proposal ? FileText : GitBranch) : members.length ? Box : Layers;
    return (
      <div className="lc-item" key={reference}>
        <button className="lc-summary" aria-expanded={active} onClick={() => toggle(reference, scenario?.id)}>
          <Icon size={18} />
          <span><strong>{title}</strong><small>{e.name} · v{e.version}</small>
            {scenario && row.revisions.map(([id, ref]) => {
              const [key, stage] = ref.split("#");
              return <small key={id}>{catalog.get(key)?.name || id} · v{key.split("/")[2]} · {stage}</small>;
            })}
          </span>
          <span className="cc-pin">{scenario && scenario.from.toUpperCase() + " → "}{state.id.toUpperCase()}</span>
          <span className="lc-status">{status}</span>
          <ChevronDown size={16} />
        </button>
        {active && <div className="lc-info">
          <p>{spec(e).scope?.objective}</p>
          <div className="lc-actions">
            {members.map(app => <a key={app} href={model.context.route(1,app.split("/")[1],workspace.preferred[app.split("/")[1]],model.context.pin,"roadmap")}>{members.length === 1 ? "Application" : model.catalog.get(app)?.name} roadmap</a>)}
            <a href={scenario && proposed(e) ? root : root + "/Architecture/Definition/" + state.id}>Open contract</a>
            {scenario && <><a href={scenario.review}>Review changes</a><a href={scenario.impact}>Impact</a></>}
          </div>
          {state.implementations?.map(r => <div className="lc-role" key={r.id}>
            <span>{r.name || r.id}</span>
            <a href={root + "/Architecture/Definition/" + state.id + "/" + r.id}>
              {catalog.get(r.blueprint)?.name || r.blueprint} · v{r.blueprint.split("/")[2]}
            </a>
          </div>)}
        </div>}
      </div>
    );
  }
  return <div className="lc cc">
    {(!model.platform || !model.pins) && <p role="alert">Missing contract composition for {pin}.</p>}
    {model.missing.map(ref => <p role="alert" key={ref}>Unresolved contract state · {ref}</p>)}
    {!!(parent.length || applications.length) && <section>
      <h3>{pin} · {role} composition</h3>
      {parent.map(card)}
      {!!applications.length && <div className="cc-tree">
        <div className="ex-label">Application contracts pinned by {pin}</div>
        {applications.map(card)}
      </div>}
    </section>}
    {!!proposals.length && <section className="cc-proposals"><h3>Proposals</h3>{proposals.map(card)}</section>}
    {!!alternatives.length && <section className="cc-alternatives"><h3>Alternatives</h3>{alternatives.map(card)}</section>}
    {!model.rows.length && <p>No matching contracts. <button onClick={clear}>Clear filters</button></p>}
  </div>;
}

export function CompositionDetails({model, expanded}: {model: Model; expanded: string}) {
  const row = model.rows.find(r => r.reference === expanded);
  if (!row) return <>
    <h2>{model.pin} composition</h2>
    <p>{model.platform?.name} · v{model.platform?.version}</p>
    <p>{model.count} application contracts pinned by {model.pin}.</p>
    <p>Expand a contract to see its selected architecture. Proposals and alternatives are outside this selection.</p>
  </>;
  return <>
    <h2>{row.e.name}</h2>
    <p>v{row.e.version} · {row.status}</p>
    <h3>{row.scenario ? row.proposal ? "Proposal" : "Alternative" : "Selected by " + model.pin}</h3>
    <p>{row.state.id.toUpperCase()} · {row.state.name || row.state.role}</p>
    <a href={row.root + "/Architecture/Definition/" + row.state.id}>Open architecture</a>
    <a href={agreementPath(row.root,row.state,spec(row.e))}>Open agreement</a>
  </>;
}
