import { DecisionSummary } from "./DecisionSummary";
import { ConfigurationOrigins } from "./ConnectionEvidence";
import { platformPaths } from "./PlatformPaths";
import { changeGraph, lenses } from "./change-graph";
import { ApplicationChangeMap, ConnectionDetails } from "./ApplicationChangeMap";
import { applicationItem, applicationTree, applicationComposition, isProposal } from "./application-roadmap";
import { InspectorRecord } from "./InspectorRecord";
import { useState, useMemo, useLayoutEffect, useRef, useEffect } from "react";
import {

  ArrowRight,
  ChevronRight,
  Layers,
  X,
  Search,
  GitMerge,
  CircleDot,
  CircleDashed,
  Equal,
  TriangleAlert,
} from "lucide-react";
import {
  comparisons,
  loadScenarios,
  roadmapRoots,
  impactURL,
  type Scenario,
  rememberRoadmap,
  type Comparison,
} from "./banking-scenarios";
import { buildTree, type TreeNode } from "./roadmap-tree";
import { ContractComposition, composition, CompositionDetails } from "./ContractComposition";
import type { Context } from "./navigation";
import { catalogRecords, workspace } from "./start";
import type { Entity } from "./Entity";
import "./roadmap.css";

const initial = {
  view: "Contracts",
  component: "",
  retained: false,
  unchanged: false,
  connections: false,
  lens: "All changes",
  flow: "",
  search: "",
  app: "",
  status: "",
  selected: "",
  expanded: "",
  node: "",
  folded: "",
  collapsed: false,
};
type State = typeof initial;
const labels = {
  local: "Local",
  incorporated: "Incorporated",
  direct: "Direct",
  potential: "Potential",
  retained: "Retained",
};
const icons = {
  local: Layers,
  incorporated: GitMerge,
  direct: CircleDot,
  potential: CircleDashed,
  retained: Equal,
};
function transition(item: { from: string; to: string }) {
  return item.from.toUpperCase() + " → " + item.to.toUpperCase();
}
function Actions({ item }: { item: Comparison }) {
  return (
    <div className="rm-actions">
      <a href={item.review}>Review changes</a>
      <a href={item.impact}>
        Impact <ArrowRight size={14} />
      </a>
    </div>
  );
}
function Pin({ item }: { item: Comparison }) {
  return (
    <span className="rm-status">
      {item.alternative && !isProposal(item) ? "Alternative · " : ""}
      {item.status}
    </span>
  );
}
function flatten(nodes: TreeNode[]): TreeNode[] {
  return nodes.flatMap((n) => [n, ...flatten(n.children)]);
}
function Disclosure({
  title,
  expanded,
  toggle,
}: {
  title: string;
  expanded: boolean;
  toggle: () => void;
}) {
  return (
    <button
      className="rm-toggle"
      aria-expanded={expanded}
      aria-label={(expanded ? "Collapse " : "Expand ") + title}
      onClick={toggle}
    >
      <ChevronRight size={16} />
    </button>
  );
}

export function BankingRoadmap({
  c,
  open,
  show,
}: {
  c: Context;
  open: boolean;
  show: (v: boolean) => void;
}) {
  const [all, set] = useState<Entity[]>([]),
    [error, fail] = useState("");
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const application = c.index === 1;
  const platformPin =
    workspace.platformRecords[c.id + "/" + c.pin] || c.platformData.record;
  const canvas = useRef<HTMLDivElement>(null);
  const [state, save] = useState<State>(() => {
    const params = new URLSearchParams(location.hash.split("?")[1]);
    return {
      ...initial,
      ...Object.fromEntries(
        Object.keys(initial)
          .filter((k) => params.has(k))
          .map((k) => [k, params.get(k)]),
      ),
      view: params.get("view") || (params.has("selected") ? "Changes" : "Contracts"),
      lens: lenses.find(l=>l===params.get("lens")) || lenses[0],
      unchanged: params.get("unchanged")==="true",
      connections: params.get("connections")==="true",
      retained: params.get("retained") === "true",
      collapsed: params.get("collapsed") === "true",
    };
  });
  const contracts = state.view === "Contracts";
  const [record, showRecord] = useState(false);
  const { view, app, status, selected, search } = state;
  const update = (v: Partial<State>) => save((old) => ({ ...old, ...v }));
  useEffect(() => {
    const ctrl = new AbortController();
    loadScenarios(platformPin, ctrl.signal)
      .then((data) => {
        setScenarios(data);
        set(catalogRecords);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) fail(e.message);
      });
    return () => ctrl.abort();
  }, []);
  useLayoutEffect(() => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(state))
      if (v && (v !== initial[k as keyof State] || (k==="view" && state.selected))) params.set(k, String(v));
    const url = location.hash.split("?")[0] + (params.size ? "?" + params : "");
    history.replaceState(history.state, "", url);
    if (!application) rememberRoadmap(c.id, url);
  }, [state]);
  useLayoutEffect(() => {
    if (all.length && canvas.current)
      canvas.current.scrollTop = history.state?.roadScroll || 0;
  }, [all]);
  const items = useMemo(() => comparisons(all, scenarios).filter(i =>
    !application || applicationItem(i,c.appId)), [all, scenarios,application,c.appId]);
  const appTrees = useMemo(() => new Map(application ? items.map(i =>
    [i.id,applicationTree(i,all,c)] as const) : []), [items,all]);
  const trees = useMemo(
    () => new Map(items.map(i => {
      const a = appTrees.get(i.id);
      return [i.id,a ? {local:a.local, incorporated:a.parents, affected:[] as TreeNode[]} : buildTree(i,all)] as const;
    })),
    [items, all],
  );
  const statuses = new Set(items.map(i=>i.status));
  if (application) {
    const current = workspace.contractStates[c.appId+"/"+c.app.snapshot];
    const revision = all.find(e=>[e.kind,e.id,e.version].join("/")===current?.contract);
    if (revision) statuses.add(revision.lifecycle.status);
  }
  const apps = c.platformData.apps.map((k) => c.apps[k].record);
  const visible = items.filter((i) => {
    const tree = trees.get(i.id)!;
    const a = appTrees.get(i.id);
    if (a && state.component && !i.changes.some(d=>d.rowIds.some(id=>a.components.get(id)?.includes(state.component)))) return false;
    return (
      (!status || i.status === status) &&
      (!app || i.exposure.some((a) => a.pin === app)) &&
      [
        i.title,
        i.description,
        i.e.version,
        i.value,
        i.group,
        transition(i),
        i.e.name,
        ...i.parts.map((p) => p.title),
        ...flatten([
          ...tree.local,
          ...tree.incorporated,
          ...tree.affected,
        ]).flatMap((n) => [n.title, n.detail]),
        ...(a ? a.relationships.flatMap(n=>[n.title,n.detail]) : i.exposure.map(a=>a.name)),
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    );
  });
  const roots = application ? visible : roadmapRoots(visible);
  const appModel = contracts && application && all.length ?
    applicationComposition(c,all,visible,search,status,state.component) : null;
  const current =
    contracts
      ? undefined
      : roots.find((i) => i.id === selected) ||
        (application && (roots.find(i=>i.from===c.app.snapshot && !i.alternative && !isProposal(i)) ||
          roots.find(i=>i.to===c.app.snapshot))) ||
        roots.find((i) => i.to === c.pin && i.group === "Platform") ||
        roots.find((i) => i.to === c.pin) ||
        roots[0];
  const tree = current && trees.get(current.id);
  const appTree = current && appTrees.get(current.id);
  const nodes = appModel ? flatten([...appModel.contracts,...appModel.parents])
    : appTree ? [...appTree.local,...appTree.relationships,...appTree.parents,...appTree.retained]
    : tree
    ? flatten([...tree.local, ...tree.incorporated, ...tree.affected])
    : [];
  const mapTree = view==="Map" && current ? appTree || applicationTree(current,all) : null;
  const graph = current && mapTree ? changeGraph(current,mapTree,all,state) : null;
  const paths = !application && current && graph && tree ? platformPaths(current,tree,all,graph,state.connections) : undefined;
  const focus = graph ? graph.records.get(state.node) || paths?.exchanges.find(x=>x.node.id===state.node)?.node
    || (paths ? nodes : appTree?.parents)?.find(n=>n.id===state.node)
    : nodes.find(n=>n.id===state.node);
  const wire = graph && [...graph.external,...graph.wires].find(w=>w.node===focus && w.changes.length);
  const folded = new Set(state.folded.split("|").filter(Boolean));
  const choose = (item: Comparison, collapsed = false) => {
    update({ selected: item.id, flow:"", collapsed, node: "", folded: "" });
  };
  const pick = (node: TreeNode) => {
    showRecord(false);
    const clear = focus === node && open;
    update({ node: clear ? "" : node.id, selected: current?.id || selected });
    show(!clear || innerWidth > 980);
  };
  const field = (v: Partial<State>) =>
    update({
      selected: "",
      expanded: "",
      node: "",
      folded: "",
      collapsed: false,
      ...v,
    });
  const model = !application && contracts && all.length ? composition(c, all, items, visible, state) : null;
  const map = view === "Map";

  const describe = (n:TreeNode) => !application && nodes.includes(n) ? labels[n.kind] :
    graph && n.kind!=="incorporated" ? [...graph.vertices.values()].find(v=>v.node===n)?.status || n.facts[0]?.[1] || "Functional" :
    n.kind === "incorporated" ? "Platform" : n.kind === "retained" ? "Retained" :
    contracts ? (n.id.startsWith("implementation:") ? "Blueprint" : "Contract") :
    n.id.startsWith("relationship:") ? n.facts[0][1] : "Changed";
  function branch(n: TreeNode, depth = 0): React.ReactNode {
    const expandable = n.children.length > 0;
    const defaultOpen = depth === 0 && (application || n.kind !== "local");
    const expanded = defaultOpen !== folded.has(n.id);
    const Icon = icons[n.kind];
    const toggle = () => {
      if (folded.has(n.id)) folded.delete(n.id);
      else folded.add(n.id);
      const clear = expanded && focus && flatten(n.children).includes(focus);
      update({ folded: [...folded].join("|"), node: clear ? "" : state.node });
    };
    return (
      <div key={n.id} className="rm-branch" data-kind={n.kind}>
        <div className="rm-line">
          {expandable ? (
            <Disclosure title={n.title} expanded={expanded} toggle={toggle} />
          ) : (
            !map && <span className="rm-indent" />
          )}
          <button
            className="rm-node"
            aria-pressed={focus === n && open}
            onClick={() => pick(n)}
          >
            <Icon size={15} />
            <span>
              <strong>{n.title}</strong>
              {n.detail && <span>{n.detail}</span>}
            </span>
            <em>{describe(n)}</em>
          </button>
        </div>
        {expandable && expanded && (
          <div className="rm-children">
            {n.children.map((child) => branch(child, depth + 1))}
          </div>
        )}
      </div>
    );
  }
  const sections =
    tree &&
    current &&
    [
      {
        title:
          current.group === "Platform"
            ? "Platform changes"
            : "Contract changes",
        rows: tree.local,
      },
      { title: "Incorporated Contracts", rows: tree.incorporated },
      { title: "Downstream impact", rows: tree.affected },
    ].filter((s) => s.rows.length);
  function body() {
    if (!current || !sections || !tree) return null;
    if(mapTree && graph) {
      return <ApplicationChangeMap graph={graph} current={current} parents={appTree?.parents||[]} paths={paths}
        settings={state} focus={focus} pick={pick} update={v=>{
          const next = changeGraph(current,mapTree,all,{...state,...v});
          const exchange = paths?.exchanges.find(x=>x.node===focus);
          const keepFlow = exchange && ["Functional","All changes"].includes(v.lens||state.lens)
            && (exchange.node.kind!=="retained" || (v.connections??state.connections));
          const keep = next.records.has(state.node) || keepFlow || (focus && (appTree?.parents||nodes).includes(focus));
          // A topic binding and its provider connection share a client, but have different endpoints.
          const wire = graph.external.find(w => w.node === focus);
          const transport = wire && graph.transports.find(t => t.broker && (t.host === wire.to || t.broker === wire.to));
          const linked = transport && next.external.find(w => w.from === wire?.from && w.to === (v.lens === "Connectivity" ? transport.broker : transport.host));
          update({...v,node:keep ? state.node : linked?.node.id || ""});
          showRecord(false);
        }}/>;
    }
    if (appTree) {
      const group = (name:string, rows:TreeNode[]) => rows.length > 0 && (
        <section className="rm-section">
          <h3>{name} <span>{rows.length}</span></h3>
          <div className={map ? "rm-grid" : undefined}>{rows.map(n=>branch(n))}</div>
        </section>
      );
      const retained = appTree.retained;
      const unchanged = !!retained.length && <section className="rm-section">
        <button className="ar-retained" aria-expanded={state.retained} onClick={() => update({
          retained: !state.retained, node: focus?.kind==="retained" ? "" : state.node
        })}><ChevronRight size={15}/>Retained implementations ({retained.length})</button>
        {state.retained && <div className={map ? "rm-grid" : undefined}>{retained.map(n=>branch(n))}</div>}
      </section>;
      if (!map) return <>
        {group("Implementation changes",appTree.local)}
        {group("Relationship changes",appTree.relationships)}
        {unchanged}
        {group("Incorporated by",appTree.parents)}
      </>;
    }
    if (!map)
      return sections.map((section) => (
        <section key={section.title} className="rm-section">
          <h3>
            {section.title} <span>{section.rows.length}</span>
          </h3>
          {section.rows.map((n) => branch(n))}
        </section>
      ));
  }
  const conflicts = (item: Comparison) =>
    item.overlaps
      ?.filter((o) => o.classification === "conflicting")
      .map((o) => (
        <a className="rm-conflict" key={impactURL(o)} href={impactURL(o)}>
          <TriangleAlert size={14} /> Conflict with {o.title} · {transition(o)}
        </a>
      ));
  return (
    <div className="ex-body">
      <div
        ref={canvas}
        className="ex-canvas"
        onScroll={(ev) =>
          history.replaceState(
            { ...history.state, roadScroll: ev.currentTarget.scrollTop },
            "",
          )
        }
      >
        <div className="rm">
          <header>
            <h2>Contract roadmap</h2>
            <div className="lc-group">
              {["Contracts", "Changes", "Map"].map((v) => (
                <button
                  key={v}
                  aria-pressed={view === v}
                  onClick={() =>
                    update({
                      view: v,
                      collapsed: false,
                    })
                  }
                >
                  {v}
                </button>
              ))}
            </div>
          </header>
          <div className="rm-filters">
            <label>
              <Search size={15} />
              <input
                aria-label={contracts ? "Search contracts" : "Search roadmap"}
                type="search"
                value={search}
                placeholder={contracts ? "Search contracts" : "Search roadmap"}
                onChange={(e) => field({ search: e.target.value })}
              />
            </label>
            {application ? <select aria-label="Filter components" value={state.component}
              onChange={e=>field({component:e.target.value})}>
              <option value="">All components</option>
              {c.app.parts.map(p=><option key={p.key} value={p.key}>{p.name}</option>)}
            </select> : <select
              aria-label="Filter applications"
              value={app}
              onChange={(e) => field({ app: e.target.value })}
            >
              <option value="">All applications</option>
              {apps.map((pin) => (
                <option value={pin} key={pin}>
                  {all.find(
                    (e) => "Application/" + e.id + "/" + e.version === pin,
                  )?.name || pin}
                </option>
              ))}
            </select>}
            <select
              aria-label="Filter contract status"
              value={status}
              onChange={(e) => field({ status: e.target.value })}
            >
              <option value="">All statuses</option>
              {[...statuses].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
          {error ? (
            <p role="alert">{error}</p>
          ) : !all.length ? (
            <p>Loading roadmap…</p>
          ) : appModel ? (
            <div className="ar-composition">
              {appModel.missing.map(pin=><p key={pin} role="alert">Missing contract state · {pin}</p>)}
              {!!appModel.contracts.length && <section><h3>{c.app.snapshot} · Selected composition</h3>
                {appModel.contracts.map(n=><div className="ar-card" key={n.id}>
                  {branch(n)}
                  <div className="rm-actions">{n.links.map(l=><a key={l.href} href={l.href}>{l.label}</a>)}</div>
                </div>)}
              </section>}
              {!!appModel.parents.length && <section><h3>Incorporated by</h3>
                {appModel.parents.map(n=><div className="ar-card" key={n.id}>{branch(n)}
                  <div className="rm-actions">{n.links.map(l=><a key={l.href} href={l.href}>{l.label}</a>)}</div>
                </div>)}
              </section>}
              {[true,false].map(proposal=>{
                const rows = appModel.options.filter(i=>isProposal(i)===proposal);
                return rows.length>0 && <section key={String(proposal)}><h3>{proposal?"Proposals":"Alternatives"}</h3>
                  {rows.map(i=><div className="ar-card" key={i.id}>
                    <button className="ar-option" onClick={()=>update({view:"Changes",selected:i.id,node:"",collapsed:false})}>
                      <span>{transition(i)} · {i.title}<small>{i.e.name} · v{i.e.version} · {i.status}</small></span>
                      <ChevronRight size={16}/>
                    </button>
                  </div>)}
                </section>;
              })}
              {!appModel.contracts.length && !appModel.parents.length && !appModel.options.length &&
                <p>No matching contracts. <button onClick={()=>field({search:"",status:"",component:""})}>Clear filters</button></p>}
            </div>
          ) : model ? (
            <ContractComposition model={model} expanded={state.expanded}
              toggle={(key, scenario) => {
                showRecord(false);
                update({
                  expanded: state.expanded === key ? "" : key,
                  ...(scenario && scenario !== selected ? {selected: scenario, node: "", folded: ""} : {}),
                });
              }}
              clear={() => field({ app: "", search: "", status: "", component:"" })} />
          ) : application && !items.length ? (
            <p>No transitions are defined for {c.app.name}. <button onClick={() => update({view:"Contracts"})}>View selected contracts</button></p>
          ) : !visible.length ? (
            <p>
              No changes match this selection.{" "}
              <button
                onClick={() => field({ app: "", search: "", status: "", component:"" })}
              >
                Clear filters
              </button>
            </p>
          ) : map ? (
            <>
              <label className="rm-picker">
                Transition
                <select
                  value={current?.id}
                  onChange={(e) =>
                    choose(roots.find((i) => i.id === e.target.value)!)
                  }
                >
                  {roots.map((i) => (
                    <option key={i.id} value={i.id}>
                      {transition(i)} · {i.title}
                    </option>
                  ))}
                </select>
              </label>
              {current && conflicts(current)}
              {body()}
              {current && <Actions item={current} />}
            </>
          ) : (
            roots.map((i) => {
              const active = current === i && !state.collapsed;
              return (
                <article key={i.id} data-scenario={i.id} data-selected={active}>
                  <div className="rm-head">
                    <Disclosure
                      title={i.title}
                      expanded={active}
                      toggle={() => choose(i, active)}
                    />
                    <button
                      aria-pressed={active && !focus && open}
                      onClick={() => {
                        choose(i);
                        show(!(active && !focus && open) || innerWidth > 980);
                      }}
                    >
                      <span className="rm-stage">{transition(i)}</span>
                      <b>{i.title}</b>
                      <Pin item={i} />
                    </button>
                  </div>
                  {conflicts(i)}
                  {active && tree && (
                    <div className="rm-mobile-summary">
                      {[...tree.incorporated, ...tree.affected].map((n) => (
                        <span key={n.id}>
                          {n.title} · {n.detail}
                        </span>
                      ))}
                    </div>
                  )}
                  {active && (
                    <>
                      <DecisionSummary scenario={{...i,changes:i.parts}} spec={i.e.specification as unknown as import("./Agreement").AgreementSpec} route={i.root+"/"} />
                      {body()}
                      <footer>
                        <Actions item={i} />
                      </footer>
                    </>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
      {open && (
        <aside className="ex-side rm-side" key={focus?.id || current?.id}>
          <div className="ex-sub">
            <div className="ex-label">Inspector</div>
            <button
              aria-label="Close inspector"
              onClick={() => {
                update({ node: "" });
                show(false);
              }}
            >
              <X />
            </button>
          </div>
          <div className="ex-ins-tabs">
            <button aria-pressed={!record} onClick={() => showRecord(false)}>Details</button>
            <button aria-pressed={record} onClick={() => showRecord(true)}>Record</button>
          </div>
          {record ? <InspectorRecord /> : model ? (
            <CompositionDetails model={model} expanded={state.expanded} />
          ) : wire && graph && current ? (
            <ConnectionDetails wire={wire} graph={graph} current={current}/>
          ) : focus ? (
            <>
              <button className="rm-back" onClick={() => update({ node: "" })}>
                ‹ {current ? transition(current) : c.app.name} overview
              </button>
              <h2>{focus.title}</h2>
              <span className="rm-badge" data-kind={focus.kind}>
                {focus.kind === "potential"
                  ? "Potential downstream"
                  : focus.kind === "direct"
                    ? "Directly affected"
                    : describe(focus)}
              </span>
              <p>{focus.detail}</p>
              <dl>
                {focus.facts.map(([k, v], i) => (
                  <div key={i}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              <ConfigurationOrigins implementation={focus.implementation}/>
              {paths && focus.application && focus.parts?.map(part=>{
                const app=focus.application!.split("/")[1];
                const selected=[...part.contract.split("/"),part.from,part.to].join(":");
                const query=new URLSearchParams({view:"Map",selected,lens:state.lens});
                return <a key={selected} href={c.route(1,app,workspace.preferred[app],c.pin,"roadmap")+"?"+query}>
                  Open {focus.title} roadmap <ChevronRight/>
                </a>;
              })}
              {focus.links.map((l) => (
                <a key={l.label + l.href} href={l.href}>
                  {l.label}
                  <ChevronRight />
                </a>
              ))}
            </>
          ) : appModel ? (
            <>
              <h2>{c.app.name} · {c.app.snapshot}</h2>
              <p>{c.platformData.title} · {c.pin.toUpperCase()}</p>
              <p>Select a component to inspect its implementation and open the pinned Blueprint.</p>

            </>
          ) : current ? (
            <>
              <h2>{current.title}</h2>
              <p>
                {transition(current)} · {current.status}
              </p>
              {current.description && <p>{current.description}</p>}
              {tree && tree.local.length > 1 && (
                <>
                  <h3>
                    {current.group === "Platform"
                      ? "Platform changes"
                      : "Contract changes"}
                  </h3>
                  <p>{tree.local.map((n) => n.title).join(" · ")}</p>
                </>
              )}
              {current.parts.length === 1 && <p>{current.value}</p>}
              {!application && tree && tree.incorporated.length + tree.affected.length > 0 && (
                <>
                  <h3>Applications</h3>
                  {[...tree.incorporated, ...tree.affected].map((n) => (
                    <button
                      key={n.id}
                      className="rm-app"
                      onClick={() => pick(n)}
                    >
                      <strong>
                        {n.title} · {n.detail}
                      </strong>
                      <span>
                        {n.kind === "incorporated"
                          ? n.facts.find(
                              ([label]) => label === "Incorporated change",
                            )?.[1]
                          : n.children
                              .map((h) => h.title + " · " + labels[h.kind])
                              .join(", ")}
                      </span>
                    </button>
                  ))}
                </>
              )}
              {current.preserved.length > 0 && (
                <>
                  <h3>Unchanged</h3>
                  <dl>
                    {current.preserved.map(([k, v]) => (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  </dl>
                </>
              )}
              <h3>Defining Contract</h3>
              <a href={current.root}>
                {current.e.name} · v{current.e.version}
                <ChevronRight />
              </a>
              <Actions item={current} />
              {current.overlaps?.some(
                (o) => o.classification !== "incorporates",
              ) && (
                <details className="rm-overlaps">
                  <summary>Related comparisons</summary>
                  {current.overlaps
                    .filter((o) => o.classification !== "incorporates")
                    .map((o) => (
                      <a key={impactURL(o)} href={impactURL(o)}>
                        {o.classification} · {o.title} ({transition(o)})
                      </a>
                    ))}
                </details>
              )}
              {current.revisions && current.revisions.length > 1 && (
                <p>Equivalent revisions · {current.revisions.join(", ")}</p>
              )}
            </>
          ) : (
            <>
              <h2>{c.platformData.title}</h2>
              <p>
                {contracts ? "Select a contract to review its states and applications."
                  : "Select a comparison to inspect the change and its defining Contract."}
              </p>
            </>
          )}
        </aside>
      )}
    </div>
  );
}
