import type { ArchitecturalState } from "./Agreement";
import type { Comparison } from "./banking-scenarios";
import type { Entity } from "./Entity";
import { mapFlows } from "./map-flows";
import { identity } from "./impact-context";
import { entityPath } from "./entity-path";
import type { TreeNode } from "./roadmap-tree";

// Keep an existing transport in context only when its exchange or a client
// participates in this transition. A group change is local to the consumer.
export function roadmapTransports(item:Comparison, left:ArchitecturalState, right:ArchitecturalState, all:Entity[]) {
  const affected=new Set(item.impactHits.filter(h=>h.classification!=="Supporting").map(h=>h.id));
  const resolve=(id?:string)=>right.implementations?.find(r=>r.id===id);
  const transports=[];
  for(const rep of right.representations||[]) {
    if(rep.role!=="transport"||!rep.id)continue;
    const prior=left.representations?.find(r=>r.id===rep.id&&r.object===rep.object);
    const host=resolve(rep.implementation);
    if(!prior||!host)continue;
    const binding=(s:ArchitecturalState,id:string)=>s.bindings?.find(b=>b.representation===rep.id&&b.from===id);
    for(const flow of mapFlows(right,item.rows,all).filter(f=>f.object===rep.object)){
      const consumer=item.rows.find(r=>r.id===flow.to);
      const producer=item.rows.find(r=>r.id===flow.from);
      if(!consumer?.after||!producer?.after)continue;
      const client=binding(right,consumer.after.id);
      if(client?.to!==host.id || binding(right,producer.after.id)?.to!==host.id)continue;
      const broker=right.connectivity?.find(c=>c.evidence?.via===host.id)?.to;
      const group=client.properties?.consumerGroup;
      const oldGroup=consumer.before&&binding(left,consumer.before.id)?.properties?.consumerGroup;
      const partitions=rep.configuration?.partitions, oldCount=prior.configuration?.partitions;
      const scaled=oldCount!==partitions, regrouped=oldGroup!==group;
      if(!scaled&&!regrouped&&![flow.object,flow.from,flow.to].some(id=>affected.has(id)))continue;
      const consumerOnly=regrouped&&!scaled&&!affected.has(flow.from);
      const delta=(a:unknown,b:unknown)=>a===b?String(b):String(a??"—")+" → "+String(b??"—");
      const count=delta(oldCount,partitions), groups=delta(oldGroup,group);
      const node:TreeNode={
        id:"transport:"+JSON.stringify([rep.id,flow.from,flow.to]),title:flow.name,
        detail:scaled?"Partitions · "+count:regrouped?"Consumer group · "+groups:"Retained exchange",
        kind:scaled||regrouped?"local":"retained",children:[],
        facts:[["Transport",host.name||host.id],["Topic",rep.configuration?.topic||rep.id],
          ["Partitions",count],["Consumer group",groups],["Consumer",consumer.name]],
        links:[{label:"Open information object",href:entityPath(flow.object)},{label:"Explore impact",href:item.impact}]
      };
      if(!consumerOnly)node.facts.unshift(["Producer",producer.name]);
      transports.push({node,flow,consumerOnly,broker,host:identity(host),group,oldGroup,scaled,regrouped,
        topic:rep.configuration?.topic||rep.id,count,groups});
    }
  }
  return transports;
}
