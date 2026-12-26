import { agreementPath } from "./contract-pair";
import type { AgreementSpec, Implementation } from "./Agreement";
import type { Comparison } from "./banking-scenarios";
import type { Context } from "./navigation";
import type { Entity } from "./Entity";
import type { TreeNode } from "./roadmap-tree";
import { entityPath } from "./entity-path";
import { workspace } from "./start";

const spec = (entity: Entity) => entity.specification as unknown as AgreementSpec;
const ref = (entity: Entity) => [entity.kind,entity.id,entity.version].join("/");
const link = (label:string, href:string) => ({label,href});
function node(id:string, title:string, detail:string, kind:TreeNode["kind"]="local"):TreeNode {
  return {id,title,detail,kind,children:[],facts:[],links:[]};
}
export function blueprintPath(pin:string) {
  return "#entities/Blueprints/" + pin.split("/").slice(1).join("/") + "/catalog/overview";
}
export function applicationItem(item: Comparison, id:string) {
  return spec(item.e).states.some(s => s.id === item.to && !s.platforms?.length &&
    s.applications?.some(pin => pin.split("/")[1] === id));
}
export const isProposal = (item:Comparison) => ["Proposed","Draft"].includes(item.status);
export const transitionLabel = (item:Comparison) => item.from.toUpperCase()+" → "+item.to.toUpperCase();

function implementation(r:Implementation, catalog:Map<string,Entity>, root:string, state:string) {
  const blueprint = catalog.get(r.blueprint);
  const label = (blueprint?.name || r.blueprint.split("/")[1])+" v"+r.blueprint.split("/")[2];
  const n = node("implementation:"+root+":"+r.id,r.name || r.id,label);
  n.implementation = r;
  n.links.push(link("Open "+label,blueprintPath(r.blueprint)),
    link("Inspect implementation", root+"/Architecture/Definition/"+state+"/"+r.id));
  n.facts.push(["Blueprint",label]);
  for (const [k,v] of Object.entries(r.configuration || {})) n.facts.push([k,JSON.stringify(v)]);
  return n;
}

export function applicationComposition(c:Context, all:Entity[], items:Comparison[],
  search:string, status:string, component:string) {
  const catalog = new Map(all.map(e=>[ref(e),e]));
  const platform = workspace.contractStates[c.id+"/"+c.pin];
  const selected = workspace.contractStates[c.appId+"/"+c.app.snapshot];
  const appPrefix = "Application/"+c.appId+"#";
  const owns = (r:Implementation) => r.subjects?.some(s=>s.startsWith(appPrefix) &&
    (!component || s === appPrefix+component));
  const matches = (...text:string[]) => text.join(" ").toLowerCase().includes(search.trim().toLowerCase());
  const pins = new Set<string>();
  const parents:TreeNode[] = [];
  // Resolve the actual selected revision, including independently pinned partial contracts.
  const parent = catalog.get(platform?.contract);
  if (parent) {
    const selections = spec(parent).selections?.[platform.state] || {};
    for (const pin of Object.values(selections)) {
      const [key,state] = pin.split("#");
      const e = catalog.get(key);
      if (!e || !spec(e).states.some(s=>s.id===state && s.applications?.includes(c.app.record))) continue;
      pins.add(pin);
      const n = node("parent:"+pin,parent.name,c.pin.toUpperCase()+" → "+state,"incorporated");
      n.links.push(link("Open "+c.platformData.title+" roadmap","#entities/Platforms/"+c.id+"/"+c.pin+"/roadmap"),
        link("Open platform contract",entityPath(platform.contract)+"/Architecture/Definition/"+platform.state));
      if ((!status || parent.lifecycle.status===status) && matches(n.title,n.detail,c.platformData.title)) parents.push(n);
    }
  }
  if (selected) pins.add(selected.contract+"#"+selected.state);
  const contracts:TreeNode[] = [];
  const missing:string[] = [];
  for (const pin of pins) {
    const [key,id] = pin.split("#");
    const e = catalog.get(key);
    const s = e && spec(e).states.find(s=>s.id===id);
    if (!e || !s) {missing.push(pin);continue;}
    if (status && status!==e.lifecycle.status) continue;
    const root = entityPath(key);
    const n = node(pin,e.name,"v"+e.version+" · "+s.id+" · "+e.lifecycle.status);
    n.links.push(link("Open contract",root+"/Architecture/Definition/"+s.id), link("Open agreement",agreementPath(root,s,spec(e))));
    n.children = (s.implementations || []).filter(owns).map(r=>implementation(r,catalog,root,id));
    if (component && !n.children.length) continue;
    if (!matches(n.title,n.detail,c.app.name)) {
      n.children = n.children.filter(x=>matches(x.title,x.detail));
      if (!n.children.length) continue;
    }
    contracts.push(n);
  }
  const options = items.filter(i=> !pins.has(ref(i.e)+"#"+i.to) && (i.alternative || isProposal(i)));
  return {contracts,parents,missing,options};
}

export function applicationTree(item:Comparison, all:Entity[], c?:Context) {
  const catalog = new Map(all.map(e=>[ref(e),e]));
  const local:TreeNode[] = [], retained:TreeNode[] = [], relationships:TreeNode[] = [];
  const details = (before:string,after:string) => !before ? "Added · "+after :
    !after ? "Removed · "+before : before+" → "+after;
  const direct = (category:string) => category==="Implementation" || category==="Configuration";
  const components = new Map<string,string[]>();
  const implementations = new Map<string,TreeNode>();
  for (const row of item.rows) {
    const r = row.after || row.before;
    if (!r) continue;
    const ids = [...(row.before?.subjects || []),...(row.after?.subjects || [])]
      .filter(s=>!c || s.startsWith("Application/"+c.appId+"#")).map(s=>s.split("#")[1]);
    components.set(row.id,ids);
    if (c && !ids.length) continue;
    const n = implementation(r,catalog,item.root,row.after ? item.to : item.from);
    implementations.set(row.id,n);
    const changes = item.changes.filter(d=>direct(d.category) && d.rowIds.includes(row.id));
    if (!changes.length) {
      n.kind = "retained";
      retained.push(n);
      continue;
    }
    const first = changes[0];
    n.detail = (first.category==="Configuration" ? first.label.split(" · ").slice(1).join(" · ")+" · " : "")+
      details(first.before,first.after);
    n.facts = changes.map(d=>[d.label,details(d.before,d.after)]);
    if (row.before && row.before.blueprint!==row.after?.blueprint && row.after)
      n.links.push(link("Previous Blueprint",blueprintPath(row.before.blueprint)));
    local.push(n);

  }
  item.changes.forEach((d,index)=>{
    if (direct(d.category)) return;
    const before = d.before.split(" → "), after = d.after.split(" → ");
    const sameInput = d.category==="Bindings" && before.length===2 && after.length===2 && before[0]===after[0];
    const n = node("relationship:"+index,d.label,sameInput ? details(before[1],after[1]) : details(d.before,d.after));
    n.facts.push(["Type",d.category],["Current",d.before || "Absent"],["Plan",d.after || "Removed"]);
    n.links.push(link("Review changes",item.review),link("Explore impact",item.impact));
    relationships.push(n);
  });
  const parents = (c ? item.overlaps || [] : []).filter(o=>o.classification==="incorporated").map(o=>{
    const e = catalog.get("Contract/"+o.contract);
    const n = node("platform:"+o.contract+":"+o.to,c!.platformData.title,
      o.from.toUpperCase()+" → "+o.to.toUpperCase(),"incorporated");
    n.facts.push(["Transition",o.title],["Contract",e?.name || o.contract]);
    const query = new URLSearchParams({view:"Changes",selected:[...o.contract.split("/"),o.from,o.to].join(":")});
    n.links.push(link("Open platform transition","#entities/Platforms/"+c!.id+"/"+o.to+"/roadmap?"+query),
      link("Open platform contract","#entities/Contracts/"+o.contract+"/Architecture/Definition/"+o.to));
    return n;
  });
  return {local,retained,relationships,parents,components,implementations};
}
