import { InspectorRecord } from "./InspectorRecord";
import { useEffect, useState } from "react";
import { loadScenarios, impactURL, roadmapRoots, type Scenario } from "./banking-scenarios";

import {
  ChevronRight,
  FileText,
  Radio,
  Cable,
} from "lucide-react";
import { contractRecords, workspace } from "./start";
import { Inspector } from "./Inspector";
import "../style.css";
import "./banking-preview.css";

const resources = ["msk", "apigee", "cache"];
const apps = workspace.platforms.banking.apps;
const visible: Record<string, string[]> = {
  roadmap: apps,
  flow: ["event", "publisher", "worker", "api", "record", "ledger", "msk"],
  network: [
    "msk",
    "publisher",
    "worker",
    "apigee",
    "api",
    "cache",
    "reports",
    "lookup",
  ],
  resources,
};

export const isBankingView = (view: string) => Object.hasOwn(visible, view);

export function bankingFocus(view: string, selection: string) {
  const id =
    selection === "info:transaction-completed"
      ? "event"
      : selection.replace(/^(resource|app):/, "");
  if (view === "architecture") {
    if (resources.includes(id)) return "resource:" + id;
    if (apps.includes(id)) return "app:" + id;
    if (id === "event") return "info:transaction-completed";
  }
  return visible[view]?.includes(id) ? id : "";
}

import { applications, eventPort, settlementGroup, networkLabel, stateItems } from "./workspace";

type DraftState = { id: string; bindings?: { from: string; input: string; properties?: {consumerGroup?: string} }[] };
const worker = "settlement/settlement-worker";
function draftGroup(spec: Record<string, unknown>, pin: string) {
  const states = (spec.declarations ?? spec.states) as DraftState[];
  return states?.find(s => s.id === pin)?.bindings?.find(b => b.from === worker && eventPort(b.input));
}
function GroupEditor({ pin }: { pin: string }) {
  return <>
    <small>Consumer group · {settlementGroup(pin)} · Published (read-only)</small>
    {pin === "p4" && contractRecords.map(draft => {
      if (draft.id !== "banking" || draft.lifecycle.status !== "Draft" || draft.lifecycle.supersededBy) return null;
      const binding = draftGroup(draft.specification, pin);
      const initial = binding?.properties?.consumerGroup;
      return binding && initial && <details key={draft.version}>
        <summary>Edit P4 draft · v{draft.version}</summary>
        <DraftGroup input={binding.input} pin={pin} version={draft.version} sequence={draft.audit.sequence} initial={initial}/>
      </details>;
    })}
  </>;
}
function DraftGroup({pin, version, sequence, initial,input}: {input:string;pin:string; version:string; sequence:number; initial:string}) {
  const [saved, setSaved] = useState(false);
  const [group, change] = useState(initial);
  const [status, setStatus] = useState("");
  return (
    <form
      className="binding-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setStatus("Saving…");
        try {
          const response = await fetch(
            "/api/banking/" + pin + "/consumer-group",
            {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ version, sequence, group, expectedGroup: initial, from: worker, input }),
            },
          );
          if (response.status === 409) {
            setStatus("Draft unavailable or changed. Reload before editing.");
            return;
          }
          if (!response.ok) throw Error();
          const read = await fetch("/api/entities/Contract/banking/" + version);
          if (!read.ok) throw Error();
          const updated = await read.json();
          if (draftGroup(updated.specification, pin)?.properties?.consumerGroup !== group) throw Error();
          const savedDraft = contractRecords.find(r => r.id === "banking" && r.version === version);
          if (savedDraft) Object.assign(savedDraft, updated);
          setSaved(true);
          setStatus("Saved to draft v" + version + ". Reload to edit again.");
        } catch {
          setStatus("Save failed. Reload to check the binding.");
        }
      }}
    >
      <label>
        Consumer group
        <input
          disabled={saved || status === "Saving…"} value={group}
          required
          pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,63}"
          maxLength={64}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      <button disabled={saved || initial === group || status === "Saving…"}>
        Save to {pin.toUpperCase()} draft
      </button>
      <small role="status">{status}</small>
    </form>
  );
}
function ResourceImpact({ pin, resource }: { pin: string; resource: string }) {
  const [rows, set] = useState<Scenario[]>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    loadScenarios(workspace.platformRecords["banking/" + pin], controller.signal)
      .then(scenarios => set(roadmapRoots(scenarios)))
      .catch(() => { if (!controller.signal.aborted) fail(true); });
    return () => controller.abort();
  }, [pin]);
  if (!rows) return <p>{failed ? "Unable to load scenarios." : "Loading scenarios…"}</p>;
  const implementation = stateItems("banking",pin)[resource].implementation;
  const impacted = rows.filter(s => s.changes.some(c => c.implementations.some(k=>k===implementation)));
  return (
    <>
      <p>Scenario impact · {impacted.length} direct changes</p>
      {impacted.map(s => (
        <a key={s.id} href={impactURL(s)}>{s.title} · {s.from.toUpperCase()} → {s.to.toUpperCase()}<ChevronRight /></a>
      ))}
    </>
  );
}
function SymbolIcon({ id }: { id: string }) {
  const name = workspace.items[id].icon;
  return name === "event" ? (
    <Radio />
  ) : name === "file" ? (
    <FileText />
  ) : (
    <img alt="" src={"/icons/" + name + ".svg"} />
  );
}
import { type Context } from "./navigation";
export function BankingPreview({
  context,
  shown,
  show,
}: {
  context: Context;
  shown: boolean;
  show: (o: boolean) => void;
}) {
  const { v: view, pin, selection: key, route, appId, part } = context;
  const items = stateItems(context.id,pin);
  const active = workspace.contractStates[context.id+"/"+pin];
  const agreement = contractRecords.find(c=>"Contract/"+c.id+"/"+c.version===active.contract);
  const states = (agreement?.specification.states || []) as {id:string;role:string}[];
  const other = states.find(s=>s.role === (states.find(r=>r.id===pin)?.role==="alternative" ? "target":"alternative"));
  const applicationLink = (id: string, component: string, pin: string) =>
    route(
      1,
      id,
      component,
      pin,
      "architecture",
      component ? "component:" + component : "",
    );
  const selected = visible[view].includes(key) ? key : "";
  const [modeKey, setModeKey] = useState("");
  const mode = modeKey.startsWith(selected + "/")
    ? modeKey.split("/")[1]
    : "Definition";
  const setMode = (m: string) => setModeKey(selected + "/" + m);

  const [technical, setTechnical] = useState(false);
  const bindingSelected = selected === "ledger" || selected === "msk";
  const group = settlementGroup(pin);
  const topic = workspace.informationRepresentations["banking/" + pin]?.[
    "transaction-completed"
  ]?.find((r) => r.implementation === "msk")?.configuration.topic;
  const connections = workspace.connections[context.id+"/"+pin];
  const components: Record<string,string> = {
    api:"Application/transaction#api",
    publisher:"Application/transaction#publisher",
    worker:"Application/settlement#worker",
    lookup:"Application/operations#api",
    reports:"Application/regulatory#reports",
  };
  function network(from: string, to: string) {
    const edge = connections.find(e=>(e.source || e.from)===(components[from] || from) &&
      (e.target || e.to)===(components[to] || to));
    return edge ? networkLabel(edge) : "No declared path";
  }
  const users = Object.fromEntries(resources.map(r=>[r,
    Object.keys(components).filter(id=>connections.some(e=>
      e.from===r && e.target===components[id] || e.to===r && e.source===components[id]
    ))
  ]));
  const item = items[selected];
  const appKey = item?.parent || (apps.includes(selected) ? selected : "");
  const appComponent =
    selected === "ledger"
      ? "db"
      : selected === "lookup"
        ? "api"
        : item?.parent
          ? selected
          : "";
  const link = (to: string, focus = "", s = pin) =>
    route(0, appId, part.key, s, to, focus);
  const choose = (id: string, impact = false) => {
    const clear = shown && selected === id && !impact;
    setModeKey(impact ? id + "/Relationships" : "");
    show(true);
    location.hash = link(view, clear ? "" : id);
  };
  const snapshot = (a: string) => applications(pin)[a].snapshot;
  const rel: Record<string, [string, string][]> = {
    event: [
      ["Produced by", "publisher"],
      ["Consumed by", "worker"],
      ["Binds to", "msk"],
    ],
    publisher: [
      ["Consumes", "record"],
      ["Produces", "event"],
      ["Connects to", "msk"],
    ],
    worker: [
      ["Consumes", "event"],
      ["Connects to", "msk"],
      ["Writes to", "ledger"],
    ],
    api: [
      ["Produces", "record"],
      ["Receives from", "apigee"],
    ],
    record: [
      ["Produced by", "api"],
      ["Consumed by", "publisher"],
    ],
    ledger: [["Written by", "worker"]],
    lookup: [["Connects to", "cache"]],
    reports: [["Connects to", "cache"]],
  };
  const related =
    rel[selected] ||
    Object.keys(items)
      .filter((k) => items[k].parent === selected)
      .map((k) => ["Includes", k]);
  const details = ["Definition","Effective","Record","Relationships"];
  const definition =
    item?.yaml ||
    (item?.parent
      ? "type: Component\napplication: " +
        item.parent +
        "\nsnapshot: " +
        snapshot(item.parent)
      : apps.includes(selected)
        ? "type: ArchitectureState\nid: " + selected + "@" + snapshot(selected)
        : "type: InformationObject\nversion: 1.0.0");
  const node = (id: string) => (
    <button
      key={id}
      className="bk-node"
      aria-pressed={selected === id}
      onClick={() => choose(id)}
    >
      <SymbolIcon id={id} />
      <span>
        {items[id].name}
        <small>{items[id].detail}</small>
      </span>
    </button>
  );
  const arrow = (label: string, reverse = false) => (
    <span className="bk-arrow">
      {label}
      <i className={reverse ? "reverse" : ""} />
    </span>
  );
  return (
    <>
      <section className="bank" data-open={shown}>
        <div className="bk-content">
          <div className="bk-main" key={view}>
            {view === "flow" ? (
              <>
                <div className="bk-board">
                  <div className="bk-strip">
                    <b>1 · Transaction Processing · {snapshot("transaction")}</b>
                    <label>
                      <input
                        type="checkbox"
                        checked={technical || bindingSelected}
                        onChange={e => {
                          setTechnical(e.target.checked);
                          if (!e.target.checked && bindingSelected) location.hash = link(view);
                        }}
                      /> Technical bindings
                    </label>
                  </div>
                  <div className="bk-path">
                    {node("api")}
                    {arrow("Produces")}
                    {node("record")}
                    {arrow("Consumed by")}
                    {node("publisher")}
                  </div>
                  <div className="bk-strip">
                    <b>2 · Delivery to Settlement Processing · {snapshot("settlement")}</b>
                  </div>
                  <div className="bk-path">
                    <span className="bk-continuation">From {items.publisher.name}</span>
                    {arrow("Produces")}
                    {node("event")}
                    {arrow("Consumed by")}
                    {node("worker")}
                  </div>
                  {(technical || bindingSelected) && (
                    <section className="bk-technical">
                      <b>Technical bindings · {pin.toUpperCase()}</b>
                      <div>
                        <span>{items.event.name}<small>{topic}</small></span>
                        {arrow("Binds to")}
                        {node("msk")}
                      </div>
                      <div>
                        <span>{items.worker.name}<small>Group · {group}</small></span>
                        {arrow("Writes to")}
                        {node("ledger")}
                      </div>
                    </section>
                  )}
                </div>
              </>
            ) : view === "resources" ? (
              <>
                <div className="bk-grid">
                  <div className="bk-row bk-head">
                    <b>Resource</b>
                    <b>Connected components</b>
                    <b>Direct connections</b>
                  </div>
                  {resources.map((id) => (
                    <div className="bk-row" key={id}>
                      {node(id)}
                      <span>
                        {users[id].map((key) => items[key].name).join(", ")}
                      </span>
                      <button onClick={() => choose(id, true)}>
                        {users[id].length} connection
                        {users[id].length > 1 ? "s" : ""}
                        <ChevronRight />
                      </button>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className="bk-lane">
                  <b>Transaction ingress</b>
                  <div>
                    {node("apigee")}
                    {arrow(network("apigee", "api"))}
                    {node("api")}
                  </div>
                </div>
                <div className="bk-lane">
                  <b>Event distribution</b>
                  <div>
                    {node("publisher")}
                    {arrow(network("publisher", "msk"))}
                    {node("msk")}
                    {arrow(network("worker", "msk"), true)}
                    {node("worker")}
                  </div>
                  <button className="bk-group" onClick={() => choose("msk")}>
                    Consumer group <code>{group}</code>
                    <ChevronRight />
                  </button>
                </div>
                <div className="bk-lane">
                  <b>Customer attributes</b>
                  <div>
                    {node("lookup")}
                    {arrow(network("lookup", "cache"))}
                    {node("cache")}
                    {arrow(network("reports", "cache"), true)}
                    {node("reports")}
                  </div>
                </div>
              </>
            )}
          </div>
          {shown && !selected && (
            <Inspector c={context} selected="" close={() => show(false)} />
          )}
          {shown && selected && (
            <div className="bk-inspect" key={selected}>
              <div className="bk-kicker">
                Inspector{" "}
                <button
                  onClick={() => show(false)}
                  aria-label="Close inspector"
                >
                  ×
                </button>
              </div>
              <h3>{item.name}</h3>
              <small>{item.detail}</small>
              {appKey && (
                <div className="bk-related">
                  <a href={applicationLink(appKey, appComponent, pin)}>
                    Open {items[appKey].name}
                    <ChevronRight />
                  </a>
                </div>
              )}
              <div className="bk-modes">
                {details.map((m) => (
                  <button
                    key={m}
                    onClick={() => setMode(m)}
                    aria-pressed={m===mode}
                  >
                    {m}
                  </button>
                ))}
              </div>
              {mode === "Record" ? <InspectorRecord /> : mode === "Relationships" && users[selected] ? (
                <div className="bk-related">
                  <ResourceImpact key={pin} pin={pin} resource={selected} />
                  <p>Direct connections in {pin.toUpperCase()}</p>
                  {users[selected].map((id) => (
                    <a key={id} href={link("network", id)}>
                      {items[id].name}
                      <ChevronRight />
                    </a>
                  ))}
                </div>
              ) : mode === "Relationships" && !users[selected] ? (
                <div className="bk-related">
                  {related.map(([label, id]) => (
                    <a
                      key={id}
                      href={link(
                        visible[view].includes(id)
                          ? view
                          : visible.flow.includes(id)
                            ? "flow"
                            : "network",
                        id,
                      )}
                    >
                      <span>
                        <small>{label}</small>
                        {items[id].name}
                      </span>
                      <ChevronRight />
                    </a>
                  ))}
                </div>
              ) : (
                <pre>
                  {(
                    (item.yaml ? "" : "name: " + item.name + "\n") +
                    (mode === "Effective" && item.effectiveYaml
                      ? item.effectiveYaml
                      : definition)
                  )
                    .trimEnd()
                  }
                </pre>
              )}
              {["event", "msk", "worker"].includes(selected) && (
                <div className="bk-scope">
                  <div className="bk-kicker">
                    <Cable /> Platform binding · {pin}
                  </div>
                  <b>Transaction Completed</b>
                  <small>{items.msk.name} / {topic}</small>
                  <b>Settlement Worker</b>
                  <GroupEditor key={pin} pin={pin} />
                  {other && <a href={link(view,selected,other.id)}>
                    {other.role==="target" ? "Return to" : "Explore"} {other.id.toUpperCase()} {other.role} <ChevronRight />
                  </a>}
                </div>
              )}
              {users[selected] && (
                <a
                  href={link(
                    view === "network" ? "resources" : "network",
                    selected,
                  )}
                >
                  {view === "network" ? "Open resource" : "Trace connections"}{" "}
                  <ChevronRight />
                </a>
              )}
              {selected === "event" && (
                <a href={link("network", "msk")}>
                  Inspect {items.msk.name} <ChevronRight />
                </a>
              )}
            </div>
          )}
        </div>
      </section>
    </>
  );
}
