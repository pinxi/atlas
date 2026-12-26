import type { AgreementSpec } from "./Agreement";
import type { Context } from "./navigation";
import { catalogRecords, workspace } from "./start";
import { mapFlows } from "./map-flows";
import { identity } from "./impact-context";
import type { Step, Exchange, Information } from "./workspace";

const catalog = new Map(catalogRecords.map(e => [[e.kind,e.id,e.version].join("/"),e]));
export function componentRequirements(c: Context) {
  const components = catalog.get(c.app.record)?.specification.components || [];
  return components.flatMap(component => (component.requires || []).flatMap(requirement =>
    typeof requirement === "string" ? [] : [{source:component.id,...requirement}]
  ));
}
function state(key: string) {
  const pin = workspace.contractStates[key];
  const spec = catalog.get(pin?.contract)?.specification as unknown as AgreementSpec | undefined;
  return spec?.states.find(s => s.id === pin.state);
}

export function pinnedImplementation(c: Context, key: string) {
  const ref = c.appId + "/" + c.app.snapshot;
  const id = workspace.contractStates[ref]?.components[key];
  return state(ref)?.implementations?.find(r => r.id === id);
}

export function pinnedWorkflow(c: Context, alias: string) {
  return state(c.appId + "/" + c.app.snapshot)?.workflows?.find(ref => (catalog.get(ref)?.metadata.key || ref.split("/")[1]) === alias);
}

export function platformFlows(c: Context) {
  const selected = state(c.id + "/" + c.pin);
  if (!selected || c.id !== "ecommerce") return [];
  const implementations = selected.implementations || [];
  const owner = (key:string) => implementations.find(r=>identity(r)===key)?.subjects?.[0]?.split("#")[0].split("/")[1];
  return mapFlows(selected, implementations.map(r=>({id:identity(r)})), catalogRecords).flatMap(flow=>{
    const source=owner(flow.from), target=owner(flow.to);
    if(!source || !target || source===target) return [];
    const object=catalog.get(flow.object)!;
    const representation = selected.representations?.find(r => r.object===flow.object);
    const endpoints = implementations.filter(r => [flow.from,flow.to].includes(identity(r))).map(r=>r.id);
    const bindings = selected.bindings?.filter(b=> representation ? b.representation===representation.id : endpoints.includes(b.from) && endpoints.includes(b.to));
    return [{...flow,source,target,bindings,representation,id:object.id,version:object.version,classification:String(object.specification.architecture?.classification || "Exchange")}];
  });
}

export function PlatformExchanges({c}:{c:Context}) {
  const flows=platformFlows(c).filter(f=>[f.source,f.target].includes(c.appId));
  if (!flows.length) return null;
  return <section className="ex-panel">
    <h3>{c.platformData.title} {c.pin.toUpperCase()} · Platform participation</h3>
    {flows.map(f=><a className="dep" key={f.object} href={c.route(0,c.appId,c.part.key,c.pin,"architecture","info:"+f.id)}>
      <span>{c.apps[f.source].name}</span>
      <span>{f.name}<small>{f.steps.join(" · ")}</small></span>
      <span>{c.apps[f.target].name}<small>{f.representation?.configuration?.topic || f.bindings?.[0]?.input}</small></span>→
    </a>)}
  </section>
}

export function platformWorkflow(c:Context) {
  if(c.id!=="ecommerce") return;
  const selected=state(c.id+"/"+c.pin);
  const pin=selected?.workflows?.find(ref=>{
    const apps = new Set(catalog.get(ref)?.specification.steps?.map(s=>s.performer.split("#")[0]));
    return apps.size>1 && apps.has("Application/"+c.appId);
  });
  if(!pin) return;
  const record=catalog.get(pin)!;
  const information=new Map<string, Information>();
  const exchanges:Exchange[]=[];
  const steps=(record.specification.steps as Step[]).map(s=>{
    const performer=s.performer.split("/")[1].replace("#","~");
    function objects(pins:string[],relationship:Exchange["relationship"]) {
      return pins.map(ref=>{
        const obj=catalog.get(ref)!;
        information.set(obj.id,{id:obj.id,name:obj.name,version:obj.version,classification:String(obj.specification.architecture?.classification)});
        exchanges.push({component:performer,relationship,object:obj.id,direct:false,evidence:[{workflow:pin!,step:s.id}]});
        return obj.id;
      });
    }
    return {...s,performer,requires:s.requires.map(r=>catalog.get(r)?.name||r),produces:objects(s.produces,"PRODUCES"),consumes:objects(s.consumes,"CONSUMES")};
  });
  return {pin,flow:{id:"platform-"+record.id,name:record.name,steps},information:[...information.values()],exchanges};
}
