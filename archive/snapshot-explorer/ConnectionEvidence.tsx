import type { ArchitecturalState, Implementation } from "./Agreement";
import type { DeltaRow } from "./contract-delta";
import { entityPath } from "./entity-path";
import "./connection-evidence.css";

function Source({ pin }: { pin: string }) {
  const [record, state] = pin.split("#");
  const href = entityPath(record) + (state && record.startsWith("Contract/")
    ? "/Architecture/Definition/" + state : "");
  return <a href={href}>{pin}</a>;
}

export function ProviderEvidence({state,id}: {state: ArchitecturalState;id:string}) {
  const provider = state.providers?.[id];
  if (!provider) return null;
  return <article>
    <strong>External provider</strong>
    {Object.entries(provider.exports).map(([port, pin])=>
      <div key={port} className="source-facts">
        <b>{port}</b> · {pin.implementation}.{pin.output}
        <Source pin={pin.state}/>
        <Source pin={pin.blueprint}/>
      </div>)}
  </article>;
}

export function ConfigurationOrigins({ implementation }: { implementation?: Implementation }) {
  const sources = Object.entries(implementation?.configurationOrigins || {});
  if (!sources.length) return null;
  return <details className="source-facts">
    <summary>Configuration sources</summary>
    {sources.map(([field, pin]) => <div key={field}>
      <b>{field}</b> · {JSON.stringify(implementation?.configuration?.[field])}
      <Source pin={pin} />
    </div>)}
  </details>;
}

// Compare by stable row identity while resolving each state's local endpoint IDs.
export function ConnectionEvidence({ from, to, rows, left, right }: {
  from: string; to: string; rows: DeltaRow[];
  left: ArchitecturalState; right: ArchitecturalState;
}) {
  const source = rows.find(r => r.id === from);
  const target = rows.find(r => r.id === to);
  function evidence(state: ArchitecturalState, side: "before" | "after") {
    const matches = (l: {from: string; to: string}) =>
      l.from === (source?.[side]?.id || from) && l.to === (target?.[side]?.id || to);
    const managed = state.bindings?.some(b => matches(b) && b.management === "product");
    const links = state.connectivity?.filter(matches) || [];
    return { managed: !!managed, links };
  }
  const before = evidence(left, "before");
  const after = evidence(right, "after");
  const same = JSON.stringify(before) === JSON.stringify(after);
  return <>{[before, after].map(({managed, links}, i) => {
    if ((!i && same) || (!managed && !links.length)) return null;
    const label = same ? left.id + " / " + right.id : i ? right.id : left.id;
    return <div key={i} className="source-facts">
      <b>{label.toUpperCase()} · Connectivity</b>
      {managed && <div>Product-managed replication</div>}
      {links.map(({origin, evidence: e, protocol, transport, port, encryption, authentication}, index) =>
        <div key={index}>
          <b>{origin || "declared"}</b> · {[protocol, transport, port, encryption, authentication].filter(Boolean).join(" · ")}
          {e?.input && <div>{e.input} → {e.output}</div>}
          {e?.consumer && <div>Consumer <Source pin={e.consumer}/></div>}
          {e?.via && <div>Via {e.via}</div>}
          {e?.providerState && <div>Provider agreement <Source pin={e.providerState}/></div>}
          {e?.provider && <div>Provider <Source pin={e.provider}/></div>}
          {e?.product && <div>Product <Source pin={e.product}/></div>}
        </div>)}
    </div>;
  })}</>;
}
