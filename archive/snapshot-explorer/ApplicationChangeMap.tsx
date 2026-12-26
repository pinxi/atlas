import { ConfigurationOrigins, ConnectionEvidence } from "./ConnectionEvidence";
import { PlatformPaths, type Paths } from "./PlatformPaths";
import { ArrowRight, ChevronRight } from "lucide-react";
import { Icon } from "./Orders";
import type { TreeNode } from "./roadmap-tree";
import type { Comparison } from "./banking-scenarios";
import { lenses, type ChangeGraph, type GraphSettings, type Wire } from "./change-graph";
import "./application-change-map.css";

type Props = {
  graph: ChangeGraph;
  paths?: Paths;
  current: Comparison;
  parents: TreeNode[];
  settings: GraphSettings;
  update:(v:Partial<GraphSettings>)=>void;
  focus?:TreeNode;
  pick:(node:TreeNode)=>void;
};

export function ApplicationChangeMap({paths,graph,current,parents,settings,update,focus,pick}:Props) {
  const {vertices,wires,layers,workflowNodes,steps}=graph;
  const {lens,unchanged,connections}=settings;
  const selected=[...wires,...steps].find(w=>w.node===focus);
  const hot=new Set<string>();
  if(selected) {
    hot.add(selected.from);
    hot.add(selected.to);
  } else if(focus) {
    for(const [id,v] of vertices) if(v.node===focus)hot.add(id);
    for(const w of [...wires,...steps]) {
      if(vertices.get(w.from)?.node===focus || vertices.get(w.to)?.node===focus) {
        hot.add(w.from);hot.add(w.to);
      }
    }
  }
  const lit=(w:Wire)=>!hot.size||selected===w||(!selected&&
    (vertices.get(w.from)?.node===focus || vertices.get(w.to)?.node===focus));
  const node=(id:string)=>{
    const v=vertices.get(id)!;
    return <button key={id} className="rm-node ag-node" data-status={v.status}
      data-dim={hot.size>0&&!hot.has(id)} data-highlight={hot.has(id)}
      aria-pressed={focus===v.node} onClick={()=>pick(v.node)}>
      {v.owner && <b className="pp-owner">{v.owner}{v.role && " · "+v.role}</b>}
      <span className="ag-name"><Icon name={v.icon}/><strong>{v.node.title}</strong></span>
      {v.prior && <s>{v.prior}</s>}
      <span className="ag-plan">{v.plan}</span>
      <small>{v.status}</small>
    </button>;
  };
  function edge(w:Wire) {
    const title=w.node.title+" · "+w.label;
    return <button key={w.node.id} className="rm-node ag-edge" aria-label={title} title={title}
      data-retained={w.retained} data-dim={!lit(w)} aria-pressed={focus===w.node}
      onClick={()=>pick(w.node)}>
      <span>{w.label}{w.extra>0 && <b>+{w.extra}</b>}</span>
    </button>;
  }
  const position=(row:string[],key:string)=>(row.indexOf(key)+0.5)*100/row.length;
  function connectionsBetween(row:string[],next:string[]) {
    const list=wires.filter(w=>row.includes(w.from)&&next.includes(w.to))
      .sort((a,b)=>row.indexOf(a.from)-row.indexOf(b.from)||next.indexOf(a.to)-next.indexOf(b.to));
    if(!list.length)return null;
    return <div className="ag-band">
      {list.map((w,i)=>{
        const x=position(row,w.from),y=position(next,w.to),mid=(i+.5)*100/list.length;
        return <svg key={w.node.id} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden
          data-active={focus===w.node} data-dim={!lit(w)} data-retained={w.retained}>
          <path onClick={()=>pick(w.node)} d={`M${x} 0 C${x} 22 ${mid} 14 ${mid} 40 V60 C${mid} 86 ${y} 78 ${y} 100`}/>
        </svg>;
      })}
      {next.filter(id=>list.some(w=>w.to===id)).map(id=>
        <i key={id} style={{left:position(next,id)+"%"}} aria-hidden/>)}
      <div className="ag-labels">{list.map(edge)}</div>
    </div>;
  }
  const separate=wires.filter(w=>!layers.some((row,i)=>row.includes(w.from)&&layers[i+1]?.includes(w.to)));
  return <div className={paths?"ar-map ag pp-map":"ar-map ag"} data-scenario={paths?undefined:current.id}>
    <div className="ag-context">
      {parents.map(n=><button className="rm-node" key={n.id} aria-pressed={focus===n} onClick={()=>pick(n)}>
        <strong>{n.title}</strong> {n.detail} <ChevronRight size={13}/>
      </button>)}
      <a href={current.root+"/Architecture/Definition/"+current.to}>{current.e.name} · v{current.e.version}</a>
    </div>
    <div className="ag-lenses" role="group" aria-label="Architecture lens">
      {lenses.map(l=><button key={l} aria-pressed={lens===l} onClick={()=>update({lens:l})}>{l}</button>)}
    </div>
    <div className="ag-options">
      <label><input type="checkbox" checked={unchanged} onChange={()=>update({unchanged:!unchanged})}/>Unchanged components</label>
      <label><input type="checkbox" checked={connections} onChange={()=>update({connections:!connections})}/>Unchanged relationships</label>
    </div>
    {paths && <PlatformPaths paths={paths} graph={graph} lens={lens} focus={focus} pick={pick}/>}
    {lens==="Functional" && graph.flowChoices.length>1 &&
      <label className="ag-select">Workflow
        <select value={graph.flowKey} onChange={e=>update({flow:e.target.value})}>
          {graph.flowChoices.map(({pin,label})=><option key={pin} value={pin}>{label}</option>)}
        </select>
      </label>}
    {paths && graph.findings.length>0 && (lens==="All changes"||lens==="Connectivity") &&
      <div className="pp-review"><strong>Recovery review</strong>{graph.findings.map(f=><span key={f}>{f}</span>)}</div>}
    {(!paths || layers.length>0) && <div className="ag-canvas">
      {paths && <h3>{lens==="Functional"?(workflowNodes.length?"Workflow detail":"Information objects"):"Application implementations"}</h3>}
      {workflowNodes.map(n=><button key={n.id} className="ag-flow" aria-pressed={focus===n} onClick={()=>pick(n)}>
        <strong>{n.title}</strong> · {n.detail}
      </button>)}
      {!layers.length && <p>No {lens.toLowerCase()} changes for this transition.</p>}
      <div className="ag-scroll">
      <div style={{minWidth:Math.max(0,...layers.map(r=>r.length*135),
        ...layers.map((row,i)=>wires.filter(w=>row.includes(w.from)&&layers[i+1]?.includes(w.to)).length*82))}}>
      {layers.map((row,i)=>{
        const transitions=steps.filter(w=>row.includes(w.from));
        return <div key={row.join("|")}>
          {i>0 && connectionsBetween(layers[i-1],row)}
          <div className="ag-tier">{row.map(node)}</div>
          {transitions.length>0 && <div className="ag-transitions">
            {row.map(id=>wires.some(w=>w.from===id&&layers[i+1]?.includes(w.to)) &&
              <i key={id} aria-hidden style={{left:position(row,id)+"%"}}/>)}
            {transitions.map(w=><button key={w.node.id} className="ag-step" aria-pressed={focus===w.node} onClick={()=>pick(w.node)}>
            {vertices.get(w.from)?.node.title} <ArrowRight size={14}/> {vertices.get(w.to)?.node.title}
            {w.label!=="Transitions to" && " · "+w.label}
            </button>)}
          </div>}
        </div>;
      })}
      </div></div>
      {separate.map(w=><div className="ag-cross" key={w.node.id}>{w.node.title}{edge(w)}</div>)}
      {lens==="All changes" && graph.functionalNotes.length>0 &&
        <section className="ag-notes"><h3>Functional context</h3>
          {graph.functionalNotes.map(n=><button key={n.id} onClick={()=>pick(n)} aria-pressed={focus===n}>{n.title} · {n.detail}</button>)}
        </section>}
      <div className="ag-summary">
        {lens==="Functional" ? (wires.length+steps.length)+(workflowNodes.length?" workflow connections":" object bindings") :
          current.rows.filter(r=>["Implementation changed","Added","Removed"].includes(vertices.get(r.id)?.status||"")).length+
          " implementation changes · "+[...wires,...graph.external].filter(w=>!w.retained).length+" changed connections"}
        {" · "}{graph.hidden} {graph.hidden===1?"component":"components"} hidden
      </div>
    </div>}
  </div>;
}

export function ConnectionDetails({wire,graph,current}:{wire:Wire;graph:ChangeGraph;current:Comparison}){
  return <>
    <h2>{wire.node.title}</h2>
    <p>{wire.changes.some(c=>c.before!==c.after)?"Connection comparison":"Unchanged connection"}</p>
    <table className="ag-compare">
      <thead><tr><th>Property</th><th>{current.from.toUpperCase()}</th><th>{current.to.toUpperCase()}</th></tr></thead>
      <tbody>{wire.changes.map(change=><tr key={change.name}>
        <th>{change.name}</th><td>{change.before||"—"}</td>
        <td data-changed={change.before!==change.after}>{change.after||"—"}</td>
      </tr>)}</tbody>
    </table>
    <ConnectionEvidence from={wire.from} to={wire.to} rows={current.rows} left={graph.left} right={graph.right}/>
    <h3>Related implementations</h3>
    {[wire.from,wire.to].map(id=>{
      const v=graph.vertices.get(id)!;
      return <div key={id}><p><strong>{v.node.title}</strong><br/>{v.prior && v.prior+" → "}{v.plan}</p>
        <ConfigurationOrigins implementation={v.node.implementation}/></div>;
    })}
    <a href={current.root+"/Architecture/Definition/"+current.to}>Open contract</a>
    {wire.node.links.map(l=><a key={l.href} href={l.href}>{l.label}</a>)}
  </>;
}
