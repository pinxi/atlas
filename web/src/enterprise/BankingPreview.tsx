import { useState } from "react";

import {
  ChevronRight,
  GitBranch,
  FileText,
  ArrowDown,
  Radio,
  Cable,
} from "lucide-react";
import { workspace } from "./start";
import { Inspector } from "./Inspector";
import "../style.css";
import "./banking-preview.css";

const states = [
  {
    id: "p2",
    role: "Intermediate",
    name: "Hybrid",
    ledger: "PostgreSQL",
  },
  {
    id: "p3",
    role: "Target",
    name: "AWS",
    ledger: "Aurora",
  },
];
const resources = ["msk", "apigee", "cache"];
const alternative = {
  ...states[1],
  id: "p4",
  role: "Alternative",
  name: "New consumer group",
};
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

import { applications, settlementGroup } from "./workspace";
const { items } = workspace;
function GroupEditor({ pin }: { pin: string }) {
  const initial = settlementGroup(pin);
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
              body: JSON.stringify({ group, expectedGroup: initial }),
            },
          );
          if (!response.ok) throw Error();
          location.reload();
        } catch {
          setStatus("Save failed. Reload to check the binding.");
        }
      }}
    >
      <label>
        Consumer group
        <input
          value={group}
          required
          pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,63}"
          maxLength={64}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      <button disabled={initial === group || status === "Saving…"}>
        Save to {pin.toUpperCase()} draft
      </button>
      <small role="status">{status}</small>
    </form>
  );
}
function SymbolIcon({ id }: { id: string }) {
  const name = items[id].icon;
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
  const state = [...states, alternative].find((s) => s.id === pin) || states[1];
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
    : "YAML";
  const setMode = (m: string) => setModeKey(selected + "/" + m);

  const group = settlementGroup(state.id);
  const users: Record<string, string[]> = {
    msk: ["publisher", "worker"],
    apigee: ["api"],
    cache: ["lookup", "reports"],
  };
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
  const link = (to: string, focus = "", s = state.id) =>
    route(0, appId, part.key, s, to, focus);
  const choose = (id: string, impact = false) => {
    const clear = shown && selected === id && !impact;
    setModeKey(impact ? id + "/Impact" : "");
    show(true);
    location.hash = link(view, clear ? "" : id);
  };
  const snapshot = (a: string, s = state) => applications(s.id)[a].snapshot;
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
  const details = users[selected]
    ? ["YAML", "Effective", "Impact"]
    : ["YAML", "Relationships"];
  const definition =
    item?.yaml ||
    (item?.parent
      ? "type: Component\napplication: " +
        item.parent +
        "\nsnapshot: " +
        snapshot(item.parent)
      : apps.includes(selected)
        ? "type: ArchitectureState\nid: " +
          selected +
          "@" +
          snapshot(selected)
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
            {view === "roadmap" ? (
              <>
                <div className="bk-grid bk-roadmap">
                  <div className="bk-row">
                    <b>Application</b>
                    {[...states, alternative].map((s) => (
                      <a
                        key={s.id}
                        aria-current={s === state}
                        href={link(view, selected, s.id)}
                      >
                        {s.id.toUpperCase()} · {s.role}
                      </a>
                    ))}
                  </div>
                  {apps.map((a) => (
                    <div className="bk-row" key={a}>
                      <button
                        aria-pressed={selected === a}
                        onClick={() => choose(a)}
                      >
                        <SymbolIcon id={a} />
                        {items[a].name}
                      </button>
                      {[...states, alternative].map((s) => (
                        <a
                          key={s.id}
                          onClick={() => show(true)}
                          href={link(
                            view,
                            shown && s === state && selected === a ? "" : a,
                            s.id,
                          )}
                          aria-current={s === state && a === selected}
                        >
                          {a === "transaction" ? s.ledger : "Unchanged"} ·{" "}
                          {snapshot(a, s)}
                        </a>
                      ))}
                    </div>
                  ))}
                </div>
                <a
                  className="bk-alt"
                  href={link("network", "msk", alternative.id)}
                >
                  <GitBranch /> P4 · Alternative{" "}
                  <span>
                    Target pins · Consumer group {settlementGroup("p4")}
                  </span>
                  <ChevronRight />
                </a>
              </>
            ) : view === "flow" ? (
              <>
                <div className="bk-board">
                  <div className="bk-strip">
                    <b>Transaction Processing · {snapshot("transaction")}</b>
                    <span>{state.ledger} ledger</span>
                  </div>
                  <div className="bk-path">
                    {node("api")}
                    {arrow("Produces")}
                    {node("record")}
                    {arrow("Consumed by")}
                    {node("publisher")}
                  </div>
                  <div className="bk-down">
                    <ArrowDown /> Produces
                  </div>
                  <div className="bk-path bk-return">
                    {node("ledger")}
                    {arrow("Writes to", true)}
                    {node("worker")}
                    {arrow("Consumed by", true)}
                    {node("event")}
                  </div>
                  <div className="bk-strip">
                    <b>Settlement Processing · {snapshot("settlement")}</b>
                    <button onClick={() => choose("msk")}>
                      <ArrowDown /> Event binds to
                    </button>
                  </div>
                  <div className="bk-path bk-binding">
                    <span>
                      Transaction Completed · <code>transactions</code> topic
                    </span>
                    {node("msk")}
                  </div>
                </div>
              </>
            ) : view === "resources" ? (
              <>
                <div className="bk-grid">
                  <div className="bk-row bk-head">
                    <b>Resource</b>
                    <b>Connected components</b>
                    <b>Impact</b>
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
                    {arrow("mTLS · 443")}
                    {node("api")}
                  </div>
                </div>
                <div className="bk-lane">
                  <b>Event distribution</b>
                  <div>
                    {node("publisher")}
                    {arrow("TLS · 9098")}
                    {node("msk")}
                    {arrow("TLS · 9098", true)}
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
                    {arrow("TLS · 6379")}
                    {node("cache")}
                    {arrow("TLS · 6379", true)}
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
                  <a href={applicationLink(appKey, appComponent, state.id)}>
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
                    aria-pressed={
                      m === (details.includes(mode) ? mode : "YAML")
                    }
                  >
                    {m}
                  </button>
                ))}
              </div>
              {mode === "Impact" && users[selected] ? (
                <div className="bk-related">
                  <p>Direct connections in {state.id.toUpperCase()}</p>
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
                    "name: " +
                    item.name +
                    "\n" +
                    (mode === "Effective" && item.effectiveYaml
                      ? item.effectiveYaml
                      : definition)
                  )
                    .trimEnd()
                    .split("\n")
                    .map((line, i) => (
                      <div key={i}>
                        <b>{line.split(":")[0]}:</b>
                        {line.slice(line.indexOf(":") + 1)}
                      </div>
                    ))}
                </pre>
              )}
              {["event", "msk", "worker"].includes(selected) && (
                <div className="bk-scope">
                  <div className="bk-kicker">
                    <Cable /> Platform binding · {state.id}
                  </div>
                  <b>Transaction Completed</b>
                  <small>Shared MSK / transactions</small>
                  <b>Settlement Worker</b>
                  <GroupEditor key={state.id} pin={state.id} />
                  <a
                    href={link(view, selected, state.id === "p4" ? "p3" : "p4")}
                  >
                    {state.id === "p4"
                      ? "Return to P3 target"
                      : "Explore P4 alternative"}{" "}
                    <ChevronRight />
                  </a>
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
                  Inspect shared MSK <ChevronRight />
                </a>
              )}
            </div>
          )}
        </div>
      </section>
    </>
  );
}
