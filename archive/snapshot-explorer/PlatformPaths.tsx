import { ArrowRight, ArrowLeft } from "lucide-react";
import type { AgreementSpec } from "./Agreement";
import type { Comparison } from "./banking-scenarios";
import type { ChangeGraph } from "./change-graph";
import type { Entity } from "./Entity";
import type { TreeNode, buildTree } from "./roadmap-tree";
import { mapFlows } from "./map-flows";
import { entityPath } from "./entity-path";

export function platformPaths(current:Comparison, tree:ReturnType<typeof buildTree>, all:Entity[], graph:ChangeGraph, connections:boolean) {
  const states=(current.e.specification as unknown as AgreementSpec).states;
  const flows=(id:string)=>mapFlows(states.find(s=>s.id===id)!,current.rows,all)
    .filter(f=>graph.vertices.get(f.from)?.application!==graph.vertices.get(f.to)?.application);
  const key=(f:ReturnType<typeof mapFlows>[number])=>JSON.stringify([f.from,f.object,f.to]);
  const before=new Map(flows(current.from).map(f=>[key(f),f]));
  const after=new Map(flows(current.to).map(f=>[key(f),f]));
  const exchanges=[];
  const apps=[...tree.incorporated,...tree.affected];
  const endpoints=new Map(apps.flatMap(a=>a.children.map(n=>[n.exposureId,n] as const)));
  const endpoint=(id:string)=>endpoints.get(id)||graph.vertices.get(id)!.node;
  for(const [id,f] of new Map([...before,...after])) {
    const status=!before.has(id)?"Added":!after.has(id)?"Removed":"Retained";
    if(graph.transports.some(t=>key(t.flow)===id))continue;
    if(status==="Retained"&&!connections)continue;
    const a=endpoint(f.from), b=endpoint(f.to);
    const n:TreeNode={id:"flow:"+id,title:f.name,detail:status+" exchange",kind:status==="Retained"?"retained":"local",
      children:[],facts:[["Producer",a.title],["Consumer",b.title],["Revision",f.object.split("/")[2]]],
      links:[{label:"Open information object",href:entityPath(f.object)}]};
    if(f.steps.length)n.facts.push(["Workflow steps",f.steps.join(" → ")]);
    const source=tree.local.find(x=>x.exchanges?.some(e=>e.from===f.from&&e.to===f.to&&e.name===f.name)
      || x.facts.some(([label,value])=>label==="Information object"&&value===f.name));
    n.links.push(source?.links.find(l=>l.label==="Explore impact")||{label:"Explore impact",href:current.impact});
    exchanges.push({from:f.from,to:f.to,node:n});
  }
  return {tree,apps,endpoint,exchanges};
}
export type Paths=ReturnType<typeof platformPaths>;

export function PlatformPaths({paths,graph,lens,focus,pick}:{
  paths:Paths;graph:ChangeGraph;lens:string;focus?:TreeNode;pick:(n:TreeNode)=>void;
}) {
  const {tree,apps,endpoint,exchanges}=paths;
  const brokerLinks=new Set(graph.external.filter(w=>graph.transports.some(t=>w.to===(lens==="Connectivity" && t.broker || t.host) &&
    (w.from===t.flow.to || (!t.consumerOnly&&w.from===t.flow.from)))));
  const button=(n:TreeNode,caption:string,sub=n.detail)=>
    <button key={n.id} className="rm-node" data-kind={n.kind} aria-pressed={focus===n} onClick={()=>pick(n)}>
      <small>{caption}</small><strong>{n.title}</strong>{sub&&<span>{sub}</span>}
    </button>;
  function end(id:string) {
    const v=graph.vertices.get(id)!;
    return button(endpoint(id),v.owner||"Platform",v.plan);
  }
  function routes(rows:typeof exchanges,title:string) {
    if(!rows.length)return null;
    const pairs=new Map<string,typeof rows>();
    for(const r of rows){
      const key=JSON.stringify([r.from,r.to].sort());
      const pair=pairs.get(key)||[];
      pair.push(r);
      pairs.set(key,pair);
    }
    return <>
      <h3>{title}</h3>
      {[...pairs].map(([key,pair])=>{
        const {from,to}=pair[0];
        const active=pair.some(r=>r.node===focus)||focus===endpoint(from)||focus===endpoint(to);
        return <div key={key} className="pp-route" data-active={active}>
          {end(from)}
          <div>{pair.map(r=>{
            const Arrow=r.from===from?ArrowRight:ArrowLeft;
            const wire=graph.external.find(w=>w.node===r.node);
            return <div className="pp-link" data-retained={wire?.retained} key={r.node.id}>
              <Arrow size={16}/>
              <button className="rm-node" aria-pressed={focus===r.node} onClick={()=>pick(r.node)}
                aria-label={endpoint(r.from).title+" → "+endpoint(r.to).title+" · "+(wire?wire.label:r.node.title)}>
                {wire ? (wire.retained?"Retained · ":"")+wire.label+(wire.extra?" +"+wire.extra:"") : r.node.title+" · "+r.node.detail.split(" ")[0]}
              </button>
              <Arrow size={16}/>
            </div>;
          })}</div>
          {end(to)}
        </div>;
      })}
    </>;
  }
  return <div className="pp rm-map" data-scenario={graph.scenario}>
    {tree.local.length>0&&<div className="rm-grid">
      {tree.local.map(n=>button(n,"Platform change"))}
    </div>}
    <div className="rm-boundaries">
      {apps.map(a=><section key={a.id} data-kind={a.kind}>
        {button(a,tree.incorporated.includes(a)?"Incorporated Contract":"Downstream impact")}
        {tree.incorporated.includes(a) && a.children.filter(n=>n.kind==="incorporated").map(n=>{
          const v=graph.vertices.get(n.exposureId!);
          return <div className="pp-effect" key={n.id}>
            {button(n,"Incorporated",v?.prior ? v.prior+" → "+v.plan : n.detail)}
          </div>;
        })}
        {a.children.filter(n=>n.kind==="potential"||n.kind==="local"||(n.kind==="direct"&&(!tree.incorporated.includes(a)||graph.transports.some(t=>t.flow.from===n.exposureId)))).map(n=>
          <div className="pp-effect" key={n.id}>
            {n.kind==="potential" ? <span>{n.facts.find(([k])=>k==="Impact path")?.[1].split(" → ")[0]} ⇢</span> : null}
            {button(n,n.kind==="local"?"Binding changed":n.kind==="direct"?"Directly affected":"Potential downstream","")}
          </div>)}
      </section>)}
    </div>
    {graph.transports.map(t=>{
      const clients=graph.external.filter(w=>w.to===(lens==="Connectivity" && t.broker || t.host) && (w.from===t.flow.to || (!t.consumerOnly&&w.from===t.flow.from)));
      const functional=lens==="Functional";
      return <section className="pp-transport" key={t.node.id}>
        <h3>{t.consumerOnly?"Consumer binding":t.scaled?"Shared topic change":"Downstream path"}</h3>
        <div className="pp-route">
          {!t.consumerOnly && <>{end(t.flow.from)}<ArrowRight size={16}/></>}
          {button(t.node,"Retained exchange",functional?"":t.topic+" · "+t.count+" partitions")}
          <ArrowRight size={16}/>{end(t.flow.to)}
        </div>
        {clients.length>0 && <div className="pp-broker">
          {clients.map(w=><div className="pp-link" key={w.node.id} data-retained={w.retained}>
            <button className="rm-node" aria-pressed={focus===w.node} onClick={()=>pick(w.node)}>
              <strong>{endpoint(w.from).title}</strong>
              {w.retained?"Retained · ":""}{w.label}{w.extra>0?" +"+w.extra:""}
            </button>
            <ArrowRight size={16}/>
          </div>)}
          {end(lens==="Connectivity" && t.broker || t.host)}
        </div>}
        <div className="pp-context">
          {functional && t.scaled && <strong>Partitions · {t.count}</strong>}
          {t.group && (functional||lens==="Connectivity") && <span>Consumer group · {t.groups}</span>}
          {lens==="Connectivity" && clients.length>0 && clients.every(w=>w.retained) &&
            <span>No change to broker connectivity</span>}
        </div>
      </section>;
    })}
    {(lens==="All changes"||lens==="Functional")&&routes(exchanges,"Cross-application exchanges")}
    {routes(graph.external.filter(w=>!brokerLinks.has(w)),"Platform "+(lens==="All changes"?"connections":lens.toLowerCase()))}
  </div>;
}
