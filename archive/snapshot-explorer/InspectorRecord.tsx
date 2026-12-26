import { entityPath } from "./entity-path";
import { createContext, useContext, useEffect, useState } from "react";

export const inspectorTabs = ["Definition", "Effective", "Record", "Relationships"];
export const RecordReference = createContext("");

export function InspectorRecord() {
  const [ref, path] = useContext(RecordReference).split("#");
  const [result, set] = useState<{ref:string; yaml?:string}>();
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/entities/" + ref + "?format=yaml", {signal: controller.signal})
      .then(response => {
        if (!response.ok) throw Error();
        return response.text();
      })
      .then(yaml => set({ref, yaml}))
      .catch(() => { if (!controller.signal.aborted) set({ref}); });
    return () => controller.abort();
  }, [ref]);
  return (
    <div className="ins-record">
      <a href={"#records/" + ref}>Open full record · {ref.split("/")[0]}</a>
      {path && <p><code>{path}</code></p>}
      {result?.ref !== ref ? <p role="status">Loading record…</p>
        : result.yaml ? <pre>{result.yaml}</pre>
        : <p role="alert">Unable to load this record.</p>}
    </div>
  );
}

type Relation = { from:string; to:string; relationship:string; properties?:Record<string,unknown> };

export function InspectorRelationships() {
  const [ref] = useContext(RecordReference).split("#");
  const [result,set] = useState<{ref:string;rows?:Relation[]}>();
  useEffect(()=>{
    const controller = new AbortController();
    fetch("/api/entities/"+ref+"/relationships", {signal:controller.signal})
      .then(response => {
        if (!response.ok) throw Error();
        return response.json();
      })
      .then(rows => set({ref,rows:rows || []}))
      .catch(()=>{if(!controller.signal.aborted)set({ref})});
    return ()=>controller.abort();
  },[ref]);
  if (result?.ref!==ref) return <p role="status">Loading relationships…</p>;
  if (!result.rows) return <p role="alert">Unable to load relationships.</p>;
  if (!result.rows.length) return <p>No relationships recorded.</p>;
  return <div className="ins-record">
    {result.rows.map((row,i)=>{
      const incoming = row.to.split("#")[0]===ref;
      const other = incoming ? row.from : row.to;
      const key = other.split("#")[0];
      return <p key={i} style={{overflowWrap:"anywhere"}}>
        {incoming ? "← " : "→ "}{row.relationship}<br/>
        {key.startsWith("Identity/") ? other : <a href={entityPath(key)}>{other}</a>}
        {!!Object.keys(row.properties||{}).length && <details><summary>Evidence</summary><pre>{JSON.stringify(row.properties,null,2)}</pre></details>}
      </p>;
    })}
  </div>;
}
