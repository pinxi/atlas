import { roadmapTransports } from "./roadmap-transport";
import { recoveryReview, rolePairs } from "./implementation-roles";
import type { AgreementSpec, ArchitecturalState } from "./Agreement";
import type { Entity } from "./Entity";
import type { Comparison } from "./banking-scenarios";
import type { DeltaLink } from "./contract-delta";
import type { TreeNode } from "./roadmap-tree";
import type { applicationTree } from "./application-roadmap";
import { entityPath } from "./entity-path";

export const lenses = ["All changes","Functional","Bindings","Connectivity"];
export type GraphSettings = {lens:string; unchanged:boolean; connections:boolean; flow:string};
type Change = {name:string; before:string; after:string};
export type Vertex = {
  node:TreeNode;
  icon:string;
  status:string;
  role?:string;
  owner?:string;
  application?:string;
  prior?:string;
  plan:string;
};
export type Wire = {
  node:TreeNode;
  from:string;
  to:string;
  label:string;
  extra:number;
  changes:Change[];
  aliases:string[];
  retained:boolean;
};
type Step = {
  id:string; name:string; performer:string; consumes?:string[]; produces?:string[];
  transitions?:{to:string;condition?:string}[];
};
const changed = (l:DeltaLink) => l.before!==l.after;
const kind = (l:DeltaLink) => l.kind==="binding"?"Bindings":"Connectivity";
function summary(l:DeltaLink) {
  if (!l.before) return "New · "+l.after;
  if (!l.after) return "Removed · "+l.before;
  if (!changed(l)) return l.after;
  const [input,a]=l.before.split(" → "), [next,b]=l.after.split(" → ");
  if (input===next && a && b) return a+" → "+b;
  return l.kind==="connectivity" ? "Connectivity changed" : l.before+" → "+l.after;
}
function compare(l:DeltaLink,left:ArchitecturalState,right:ArchitecturalState,ids:Map<string,string>):Change[] {
  if(l.kind==="connectivity"){
    const find=(s:ArchitecturalState)=>s.connectivity?.filter(v=>
      (ids.get(v.from)||v.from)===l.from && (ids.get(v.to)||v.to)===l.to) || [];
    const a=find(left),b=find(right);
    const known=(x:object)=>Object.keys(x).every(k=>["from","to","protocol","port","encryption","transport","authentication","origin","evidence"].includes(k));
    if(a.length<=1 && b.length<=1 && a.length+b.length && [...a,...b].every(known)){
      return (["protocol","port","encryption","transport","authentication","origin"] as const)
        .filter(key=>key==="port"||a[0]?.[key]||b[0]?.[key]).map(key=>{
        const value=(v:typeof a[number])=>v?String(v[key]??"Unspecified"):"";
        return {name:key[0].toUpperCase()+key.slice(1),before:value(a[0]),after:value(b[0])};
      });
    }
  }
  const original = {name:kind(l),before:l.before,after:l.after};
  if (l.kind==="binding") {
    const [a,b]=l.before.split(" → "), [x,y]=l.after.split(" → ");
    if ((!l.before || b) && (!l.after || y) && ![l.before,l.after].some(v=>v.includes(" · ")))
      return [{name:"Input",before:a,after:x},{name:"Output",before:b,after:y}];
  }
  return [original];
}

export function changeGraph(item:Comparison, tree:ReturnType<typeof applicationTree>, all:Entity[], settings:GraphSettings) {
  const {lens,connections,unchanged}=settings;
  const catalog=new Map(all.map(e=>[[e.kind,e.id,e.version].join("/"),e]));
  const states=(item.e.specification as unknown as AgreementSpec).states;
  const left=states.find(s=>s.id===item.from)!;
  const right=states.find(s=>s.id===item.to)!;
  const before=new Set(left.workflows);
  const workflows=[...new Set([...(right.workflows||[]),...before])];
  const changedFlows=workflows.filter(pin=>before.has(pin)!==!!right.workflows?.includes(pin));
  const platform=!!(right.platforms?.length || left.platforms?.length);
  const transports=platform?roadmapTransports(item,left,right,all):[];
  const paired=rolePairs(item.rows,false);
  const findings:string[]=[];
  const recoveryAdded=platform && item.rows.some(r=>r.after?.role==="recovery"&&!r.before);
  const functional=lens==="Functional";
  const vertices=new Map<string,Vertex>();
  const wires:Wire[]=[];
  const steps:Wire[]=[];
  const records=new Map<string,TreeNode>();
  const name=(pin:string)=>catalog.get(pin)?.name||pin.split("/")[1];
  const version=(pin:string)=>name(pin)+" v"+pin.split("/")[2];
  const rowNodes=tree.implementations;
  const linked=new Set(item.links.filter(changed).flatMap(l=>[l.from,l.to]));
  const implById=new Map<string,string>();
  for(const row of item.rows) {
    const node=rowNodes.get(row.id);
    const target=row.after||row.before;
    const provider = right.providers?.[row.id] || left.providers?.[row.id];
    if (provider && !target) {
      const providerNode = makeNode("provider:"+row.id,row.name,"Provider interface");
      providerNode.kind = "retained";
      for (const [port,pin] of Object.entries(provider.exports)) {
        const [contract,stage] = pin.state.split("#");
        providerNode.facts.push([port, pin.implementation+" · "+pin.output]);
        providerNode.links.push({label:"Open "+name(contract)+" · "+stage,href:entityPath(contract)+"/Implementations/Definition/"+stage});
      }
      vertices.set(row.id,{node:providerNode,icon:"component",status:"External provider",
        owner:"Provider", application:row.id.split("#")[0], plan:Object.keys(provider.exports).join(", ")});
      continue;
    }
    if(!node || !target) continue;
    for(const r of [row.before,row.after]) if(r) implById.set(r.id,row.id);
    const status=node.kind!=="retained" ? (!row.before?"Added":!row.after?"Removed":"Implementation changed")
      : linked.has(row.id)?"Relationship changed":"Unchanged";
    const prior=row.before?.blueprint;
    const plan=row.after?.blueprint;
    const icon=catalog.get(target.blueprint)?.metadata.icon||"component";
    const app=target.subjects?.find(s=>s.startsWith("Application/"))?.split("#")[0];
    const owner=platform ? (app ? all.find(e=>e.kind==="Application"&&"Application/"+e.id===app)?.name : "Shared platform") : undefined;
    const partner=paired.get(row.id)?.after;
    const role=partner ? (target.role==="recovery"?"Recovery":"Primary") : undefined;
    if(role && partner) {
      node.facts.push(["Role",role]);
      if(role==="Recovery" && !row.before){
        const review=recoveryReview(right,target.id,partner.id);
        for(const text of review.findings){
          findings.push(text);
          node.facts.push(["Review",text]);
        }
      }
    }
    vertices.set(row.id,{node,icon,status,role,owner,application:app,
      prior:prior && prior!==plan ? version(prior) : undefined,
      plan:!plan?"Removed":prior===plan && node.kind!=="retained" ? version(plan)+" · "+node.detail : version(plan)});
  }
  function makeNode(id:string,title:string,detail:string):TreeNode {
    return {id,title,detail,kind:"local",children:[],facts:[],links:[]};
  }
  const actions=[{label:"Review changes",href:item.review},{label:"Explore impact",href:item.impact}];
  function connect(from:string,to:string,label:string,retained=false) {
    const a=vertices.get(from), b=vertices.get(to);
    if(!a||!b) return;
    const id=JSON.stringify([from,to,label]);
    if(wires.some(w=>w.node.id===id))return;
    const node=makeNode(id,a.node.title+" → "+b.node.title,label);
    node.links=actions;
    node.facts=[["Relationship",label],["Source",a.node.title],["Target",b.node.title]];
    wires.push({node,from,to,label,extra:0,changes:[],aliases:[],retained});
  }
  const technical:Wire[]=[];
  const pairs=new Map<string,DeltaLink[]>();
  for(const link of item.links){
    const key=JSON.stringify([link.from,link.to]);
    const list=pairs.get(key)||[];
    list.push(link);
    pairs.set(key,list);
  }
  for(const list of pairs.values()) {
    const {from,to}=list[0];
    const a=vertices.get(from), b=vertices.get(to);
    if(!a||!b) continue;
    const deltas=list.filter(changed);
    const transport=transports.find(t=>(t.host===to||t.broker===to)&&(t.flow.to===from||(!t.consumerOnly&&t.flow.from===from)));
    const primaryPath=recoveryAdded &&
      (b.role==="Primary"||a.role==="Primary");
    const shown=list.filter(l=>(lens==="All changes"||lens===kind(l))&&(changed(l)||connections||transport||primaryPath));
    if(!shown.length)continue;
    const primary=shown.find(changed)||shown[0];
    const aliases=deltas.map(l=>item.changes.findIndex(d=>d.category===kind(l)&&d.rowIds[0]===from&&d.rowIds[1]===to))
      .filter(index=>index>=0).map(index=>"relationship:"+index);
    const id=aliases[0]||JSON.stringify([from,to]);
    const consumer=transport && transport.flow.to===from && primary.kind==="binding";
    const label=consumer && transport.group ? "Consumer group · "+transport.groups :
      transport && primary.kind==="binding" ? "Topic · "+transport.topic :
      lens==="Connectivity" && primary.before && primary.after && changed(primary)
      ? primary.before+" → "+primary.after : summary(primary);
    const node=makeNode(id,a.node.title+" → "+b.node.title,label);
    node.links=actions;
    const changes=list.flatMap(l=>compare(l,left,right,implById));
    if(consumer && transport.group){
      changes.splice(0,1,{name:"Consumer group",before:transport.oldGroup||"",after:transport.group});
    }
    technical.push({node,from,to,label,aliases,changes,extra:shown.length-1,retained:!shown.some(changed)});
  }
  const cross=(from:string,to:string)=>platform && vertices.get(from)?.application!==vertices.get(to)?.application;
  const external=technical.filter(w=>cross(w.from,w.to));
  if(!functional) wires.push(...technical.filter(w=>!cross(w.from,w.to)));

  const functionalNotes:TreeNode[]=[];
  const hosts=new Set<string>();
  const actors=new Set<string>();
  const workflowNodes:TreeNode[]=[];
  const objectPins=new Set<string>();
  const availableFlows=[...changedFlows,...workflows.filter(pin=>connections&&!changedFlows.includes(pin))];
  const flowKey=availableFlows.includes(settings.flow)?settings.flow:availableFlows[0];
  const flowChoices=availableFlows.map(pin=>({pin,label:version(pin)}));
  function object(pin:string) {
    if(vertices.has(pin))return;
    const node=makeNode(pin,name(pin),"Information object");
    node.links=[{label:"Open information object",href:entityPath(pin)}];
    vertices.set(pin,{node,icon:"file",status:"Information object",plan:"v"+pin.split("/")[2]});
    objectPins.add(pin);
  }
  function hostOf(r:NonNullable<ArchitecturalState["representations"]>[number]){
    return implById.get(r.implementation||"");
  }
  if(functional) for(const pin of availableFlows.filter(p=>p===flowKey)) {
    const flow=catalog.get(pin);
    if(!flow)continue;
    const state=right.workflows?.includes(pin)?right:left;
    const revision=workflows.some(p=>p!==pin&&p.split("/")[1]===flow.id);
    const status=!changedFlows.includes(pin)?"Retained":state===right
      ? (revision?"Updated":"Added") : (revision?"Previous":"Removed");
    const node=makeNode(pin,flow.name,status+" workflow · v"+flow.version);
    node.links=[{label:"Open workflow",href:entityPath(pin)},...actions];
    workflowNodes.push(node);
    const rows=(flow.specification.steps||[]) as Step[];
    for(const step of rows) {
      const key=pin+"#"+step.id;
      const actor=item.rows.find(r=>(state===right?r.after:r.before)?.subjects?.includes(step.performer));
      const n=makeNode(key,step.name,flow.name);
      n.links=node.links;
      n.facts=[["Workflow",flow.name],["Performed by",actor?.name||step.performer]];
      vertices.set(key,{node:n,icon:"workflow",status:"Workflow step",plan:flow.name});
      if(actor) { actors.add(actor.id);connect(actor.id,key,"Performs"); }
      for(const verb of ["consumes","produces"] as const) for(const info of step[verb]||[]){
        object(info);
        connect(key,info,verb==="produces"?"Produces":"Consumes");
      }
    }
    for(const step of rows) for(const t of step.transitions||[]){
      const from=pin+"#"+step.id,to=pin+"#"+t.to;
      if(!vertices.has(to))continue;
      const label=t.condition||"Transitions to";
      const n=makeNode(from+"→"+to,step.name+" → "+vertices.get(to)!.node.title,label);
      n.links=node.links;
      steps.push({node:n,from,to,label,aliases:[],changes:[],extra:0,retained:false});
    }
  }
  for(const n of tree.relationships) {
    const d=item.changes[Number(n.id.split(":")[1])];
    if(!["Workflows","Representations","Scope"].includes(d.category))continue;
    if(!platform && lens==="All changes") {
      const status=!d.before?"Added":!d.after?"Removed":"Changed";
      functionalNotes.push({...n,detail:status});
    }
    if(functional && !flowKey && d.category==="Representations" && d.pin && !transports.some(t=>t.flow.object===d.pin))object(d.pin);
  }
  if(functional) {
    for(const s of [right,left])for(const r of s.representations||[]){
      const host=hostOf(r);
      if(!host || !objectPins.has(r.object))continue;
      hosts.add(host);
      const same=[left,right].every(state=>state.representations?.some(v=>v.object===r.object && hostOf(v)===host));
      const label=r.role==="authoritative"?"Authoritative":r.role==="recovery"?"Recovery copy":"Binds to";
      connect(r.object,host,label,same);
    }
  }
  const active=new Set(wires.flatMap(w=>[w.from,w.to]));
  const ids=[...rowNodes.keys()].filter(id=>vertices.has(id));
  const outside=new Set(external.flatMap(w=>[w.from,w.to]));
  const included=ids.filter(id=> {
    if(active.has(id))return true;
    const v=vertices.get(id)!;
    if(outside.has(id) && (v.status==="Relationship changed"||!v.application||v.status==="Unchanged"))return false;
    return unchanged||(!functional&&v.status!=="Unchanged");
  });
  const tiers:string[][]=[];
  if(functional) {
    tiers.push([...actors], [...vertices.keys()].filter(k=>k.includes("#")&&!rowNodes.has(k)),[...objectPins],
      [...hosts].filter(id=>!actors.has(id)),included.filter(id=>!hosts.has(id)&&!actors.has(id)));
  }else{
    // Rank against the complete topology so changing lenses keeps the same lanes.
    const ranks=new Map<string,number>();
    function rank(id:string,seen=new Set<string>()):number {
      if(seen.has(id))return -1;
      if(ranks.has(id))return ranks.get(id)!;
      const next=item.links.filter(l=>l.from===id&&rowNodes.has(l.to)&&!cross(l.from,l.to));
      const level=Math.max(0,...next.map(l=>1+rank(l.to,new Set([...seen,id]))));
      ranks.set(id,level);
      return level;
    }
    ids.forEach(id=>rank(id));
    for(const level of [...new Set(included.map(id=>ranks.get(id)!))].sort((a,b)=>b-a))
      tiers.push(included.filter(id=>ranks.get(id)===level));
  }
  const layers=tiers.filter(row=>row.length);
  for(const key of layers.flat()) {
    const v=vertices.get(key);
    if(v)records.set(v.node.id,v.node);
  }
  for(const id of outside) {
    const n=vertices.get(id)!.node;
    records.set(n.id,n);
  }
  for(const t of transports)records.set(t.node.id,t.node);
  for(const n of [...workflowNodes,...functionalNotes])records.set(n.id,n);
  for(const w of [...wires,...external,...steps]) for(const id of [w.node.id,...w.aliases])records.set(id,w.node);
  return {left,right,transports,findings,scenario:item.id,vertices,wires,external,steps,layers,records,workflowNodes,functionalNotes,flowChoices,flowKey,
    hidden:ids.filter(id=>!included.includes(id)&&!outside.has(id)).length};
}
export type ChangeGraph=ReturnType<typeof changeGraph>;
