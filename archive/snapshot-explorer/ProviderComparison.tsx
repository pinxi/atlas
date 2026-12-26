import { useState } from "react";
import type { AgreementSpec } from "./Agreement";
import type { Entity } from "./Entity";
import { entityPath } from "./entity-path";

type Pin = { state: string; implementation: string; blueprint: string; output: string };
export type ProviderCheck = {
  from:string; input:string; to:string; output:string;
  capacity?:{memoryRequestGiB:number;parallelism:number;totalRequestGiB:number;allocatablePerNodeGiB:number;maximumNodes:number;maximumWorkers:number};
  requiredPlacement?:string;
  agreed:Pin; current?:Pin; proposed?:Pin;
  status:string; issue?:string; proposedStatus?:string; proposedIssue?:string;
};

function Selection({pin}:{pin:Pin}) {
  const [key,state]=pin.state.split("#");
  return <a href={entityPath(key)+"/Implementations/Definition/"+state}>
    {pin.implementation}.{pin.output} · {pin.state}
  </a>;
}

function PreviewLink({pin}:{pin:string}) {
  const [key,state] = pin.split("#");
  return <a href={entityPath(key)+"/Production/Definition/"+encodeURIComponent(state)}>{pin}</a>;
}

export function ProviderPrerequisites({checks}:{checks:ProviderCheck[]}) {
  const required = [...new Map(checks.map(c=>[c.to,c])).values()];
  const blocked = checks.some(c=>c.status==="No current selection" || c.status==="Incompatible");
  return <section className="provider-checks provider-prerequisites">
    <h3>Provider prerequisites</h3>
    <p>{blocked
      ? "The design resolves with its agreed providers. Desired production needs compatible provider selections before promotion."
      : "The selected providers satisfy these interfaces. Acceptance checks still apply."}
      {" "}Open a pin to preview it. Each provider is designated separately.</p>
    {required.map(c=><article key={c.to}>
      <strong>{c.to}</strong>
      <span>Required · <PreviewLink pin={c.agreed.state}/></span>
      <span>Desired production · {c.status} {c.current && <PreviewLink pin={c.current.state}/>}</span>
    </article>)}
  </section>;
}

export function ProviderComparison({checks,all,url}:{checks:ProviderCheck[];all:Entity[];url:string}) {
  const [options,setOptions]=useState<{value:string;rows?:ProviderCheck[];failed?:boolean}>({value:""});
  const platforms=new Set(checks.map(c=>c.to.split("#")[0]));
  const proposals=all.filter(e=>e.kind==="Contract").flatMap(e=>
    ((e.specification as unknown as AgreementSpec).states||[])
      .filter(s=>s.platforms?.some(pin=>platforms.has(pin.split("/").slice(0,2).join("/"))))
      .map(s=>({id:"Contract/"+e.id+"/"+e.version+"#"+s.id,label:e.name+" · "+e.version+" / "+s.id.toUpperCase()}))
  );
  async function preview(value:string) {
    setOptions({value});
    if(!value)return;
    try {
      const response=await fetch(url+"&providerState="+encodeURIComponent(value));
      if(!response.ok)throw Error();
      const rows=(await response.json()).providerComparisons;
      setOptions(old=>old.value===value?{value,rows}:old);
    } catch {
      setOptions(old=>old.value===value?{value,failed:true}:old);
    }
  }
  return <details className="ca-notice provider-checks">
    <summary>Provider interfaces · {checks.length} bindings</summary>
    <label>Preview provider state <select value={options.value} onChange={e=>preview(e.target.value)}>
      <option value="">Agreed and current</option>
      {proposals.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}
    </select></label>
    {options.value&&!options.rows&&<p role="status">{options.failed?"Provider comparison unavailable.":"Checking compatibility…"}</p>}
    {(options.rows||checks).map(c=><article key={c.from+"."+c.input}>
      <b>{c.from}.{c.input} → {c.to.split("#")[1]}.{c.output}</b>
      <span>Agreed · <Selection pin={c.agreed}/></span>
      {c.capacity&&<span>{c.capacity.parallelism} workers × {c.capacity.memoryRequestGiB} GiB = {c.capacity.totalRequestGiB} GiB requested. Up to {c.capacity.maximumWorkers} workers across {c.capacity.maximumNodes} nodes with {c.capacity.allocatablePerNodeGiB} GiB allocatable per node.</span>}
      {c.requiredPlacement==="restricted"&&<span>Restricted placement requires separate isolation evidence.</span>}
      <span>Production · {c.status} {c.current&&<Selection pin={c.current}/>} {c.issue}</span>
      {c.proposedStatus&&<span>Proposed · {c.proposedStatus} {c.proposed&&<Selection pin={c.proposed}/>} {c.proposedIssue}</span>}
    </article>)}
  </details>;
}
