import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Badge } from "./ChatPanel";
import { helper, useChat } from "./chat";
import { workPath, type Workspace } from "./work";
import "./overview.css";

// GET /api/work/summary. design/DASHBOARD_MEASURES.md defines every value.
type Use = {
  withTokens: number; withTime: number; inputTokens: number; cachedTokens: number; outputTokens: number; seconds: number;
};
type Group = Use & { name: string; title?: string; sessions: number; shared?: number };
const groupings = ["task", "role", "client"] as const;
type By = (typeof groupings)[number];
type RunState = {
  id: string; recorder: string; client: string; agent: string; parentRunId: string;
  workedOn: { id: string; version: number }[];
  status: "Running" | "Finished" | "Failed" | "Stopped"; startedAt: string; endedAt: string;
};
type Summary = {
  now: string;
  days: number;
  work: {
    readAt: string; open: number; states: Record<string, number>; completed: number;
    needsUser: { id: string; title: string; question: string; holding: number; since: string }[];
    objectives: { id: string; title: string; status: string; done: number; total: number; blocked: string[] }[];
  };
  runs?: { readAt: string; running: RunState[]; ended: Record<string, number>; recent: RunState[] }; // An older API has none.
  sessions: (Use & { readAt: string; recorded: number } & Record<By, Group[]>) | null;
  limits: {
    client: string; readAt: string | null;
    windows: { name: string; usedPercent: number | null; resetsAt: string | null }[];
  }[] | null;
  sessionsGap?: "off" | "unavailable";
};

const minute = 60_000;
const stale = (at: string, now: number) => now - Date.parse(at) > 30 * minute;
const counted = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s");
const compact = (n: number) =>
  new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const clients: Record<string, string> = { claude: "Claude", codex: "Codex" };

function span(ms: number) {
  const minutes = Math.round(ms / minute);
  return minutes < 1 ? "under a minute" : minutes < 60 ? minutes + " min"
    : minutes < 1440 ? Math.round(minutes / 60) + " h" : counted(Math.round(minutes / 1440), "day");
}
const ago = (ms: number) => (ms < minute ? "just now" : span(ms) + " ago");
function duration(seconds: number) {
  return seconds < 60 ? Math.round(seconds) + " s" : seconds < 3570 ? Math.round(seconds / 60) + " min"
    : (seconds / 3600).toFixed(1) + " h";
}

function Age({ source, at, now }: { source?: string; at: string; now: number }) {
  const old = stale(at, now);
  return (
    <small title={new Date(at).toLocaleString()}>
      {source && source + " · "}
      <span className={old ? "ov-stale" : undefined}>{old ? "Stale, read " : "Read "}{ago(now - Date.parse(at))}</span>
    </small>
  );
}

function Card({ title, count, meta, wide, children }: {
  title: string; count?: number; meta?: ReactNode; wide?: boolean; children: ReactNode;
}) {
  return (
    <section className={wide ? "ov-card ov-wide" : "ov-card"} aria-label={title}>
      <header><h2>{title}{!!count && " · " + count}</h2>{meta}</header>
      {children}
    </section>
  );
}

const None = ({ title, children }: { title: string; children: ReactNode }) =>
  <div className="ov-none"><strong>{title}</strong>{children}</div>;
const Unknown = () => <span className="ov-unknown">Unknown</span>;

function Gap({ gap, what }: { gap: Summary["sessionsGap"]; what: string }) {
  return (
    <None title={what + " unavailable"}>
      {gap === "off" ? "Atlas is not connected to the development graph. Set ATLAS_DEV_GRAPH to connect it."
        : <>The development graph is off or was never refreshed. Run <code>just dev-graph-up</code>, then <code>just dev refresh</code>.</>} This is unknown, not zero.
    </None>
  );
}

function Capacity({ data, now }: { data: Summary; now: number }) {
  const refresh = data.limits?.some((c) => !c.readAt || stale(c.readAt, now));
  return (
    <Card title="Capacity left">
      {!data.limits ? <Gap gap={data.sessionsGap} what="Limits" /> : (
        <div className="ov-limits">
          {data.limits.map(({ client, readAt, windows }) => {
            const name = clients[client] ?? client;
            return (
              <div key={client} className="ov-client">
                <h3>{name}</h3>
                {windows.map((w) => {
                  const reset = !!w.resetsAt && Date.parse(w.resetsAt) <= now;
                  if (w.usedPercent === null || reset) return (
                    <div key={w.name} className="ov-limit">
                      <div><span>{w.name}</span><Unknown /></div>
                      <small>{reset ? "Reset since it was last read" : "Not reported by the client"}</small>
                    </div>
                  );
                  const left = Math.floor(100 - w.usedPercent), low = left <= 20;
                  return (
                    <div key={w.name} className="ov-limit" data-level={stale(readAt!, now) ? "stale" : low ? "low" : undefined}>
                      <div><span>{w.name}</span><b>{left}% left{low && " · Low"}</b></div>
                      <div className="ov-meter" role="meter" aria-label={name + " " + w.name + " capacity left"}
                        aria-valuemin={0} aria-valuemax={100} aria-valuenow={left}><i style={{ width: left + "%" }} /></div>
                      <small>{w.resetsAt ? "Resets " + new Date(w.resetsAt).toLocaleString("en",
                        { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "Reset time not reported"}</small>
                    </div>
                  );
                })}
                {readAt ? <Age source={"Reported by " + name} at={readAt} now={now} /> : <small>No limits recorded</small>}
              </div>
            );
          })}
        </div>
      )}
      <p className="ov-note">
        Your whole account, including work outside Atlas.
        {refresh && <> For current limits run <code>just dev limits</code>, then refresh.</>}
      </p>
    </Card>
  );
}

function Running({ data, work, now }: { data: Summary; work: Workspace; now: number }) {
  useChat();
  const { runs } = data;
  if (!runs) return (
    <Card title="Running agents" wide>
      <None title="Not available">This Atlas API does not list runs. Update it to see them here.</None>
    </Card>
  );
  // Only the helper knows whether a run it started is still going.
  const unsure = (run: RunState) => run.status === "Running" && run.recorder === "helper" && helper.state !== "ready";
  const row = (run: RunState) => (
    <li key={run.id}>
      <Badge status={unsure(run) ? "Unknown" : run.status} />
      <div>
        <strong>{run.agent || (run.parentRunId ? "Unidentified specialist" : "Unidentified agent")}</strong>
        <small>
          {[run.id, clients[run.client] ?? run.client, run.parentRunId && "Specialist for " + run.parentRunId,
            run.recorder === "session" && "Reported by the session"].filter(Boolean).join(" · ")}
        </small>
        <small>
          {!run.workedOn.length && "No linked task"}
          {run.workedOn.map(({ id }, i) => (
            <span key={id}>{i > 0 && " · "}<a href={workPath(id)}>{id}</a> {
              [...work.tasks, ...work.objectives].find((item) => item.id === id)?.title}</span>
          ))}
        </small>
      </div>
      <time dateTime={run.endedAt || run.startedAt} title={new Date(run.endedAt || run.startedAt).toLocaleString()}>
        {run.endedAt ? "Ended " : "Started "}{ago(now - Date.parse(run.endedAt || run.startedAt))}
      </time>
    </li>
  );
  const ended = Object.values(runs.ended).reduce((sum, n) => sum + n, 0);
  return (
    <Card title="Running agents" count={runs.running.length} wide meta={<Age source="Run records" at={runs.readAt} now={now} />}>
      {runs.running.length ? <ul className="ov-runs">{runs.running.map(row)}</ul>
        : <None title="No agents recorded as running">Runs started from chat, or recorded by a session, appear here.</None>}
      {ended > 0 && (
        <details className="ov-ended">
          <summary>Ended in {data.days} days · {["Finished", "Failed", "Stopped"].map((status) =>
            runs.ended[status] + " " + status.toLowerCase()).join(" · ")}</summary>
          <ul className="ov-runs">{runs.recent.map(row)}</ul>
          {ended > runs.recent.length && <small>Showing the latest {runs.recent.length}.</small>}
        </details>
      )}
      <p className="ov-note">
        {runs.running.some(unsure) && "The chat helper is not connected, so runs with status unknown may have ended. "}
        {runs.running.some((run) => run.recorder === "session") && "Nothing confirms that a run reported by its session is still going. "}
        Agents that record no run are missing.
      </p>
    </Card>
  );
}

function Usage({ data, now }: { data: Summary; now: number }) {
  const [by, setBy] = useState<By>("task");
  const use = data.sessions;
  const title = "Usage, last " + data.days + " days";
  if (!use) return <Card title={title} wide><Gap gap={data.sessionsGap} what="Usage" /></Card>;
  const total = (x: Use) => (x.withTokens ? x.inputTokens + x.outputTokens : null);
  const coverage = (n: number) => n === use.recorded ? counted(n, "session") : n + " of " + use.recorded + " sessions reported this";
  const partial = (n: number, group: Group) => n > 0 && n < group.sessions && <small>{n} of {group.sessions} reported</small>;
  const all = total(use);
  const top = Math.max(1, ...use[by].map((x) => total(x) ?? 0));
  return (
    <Card title={title} wide meta={<Age source="Development graph" at={use.readAt} now={now} />}>
      {!use.recorded ? <None title="No sessions recorded">Usage appears after an agent is started through Atlas.</None> : <>
        <div className="ov-totals">
          <div>
            <b>{all === null ? <Unknown /> : compact(all)}</b>Tokens
            <small>{coverage(use.withTokens)}.{all !== null && " " + compact(use.cachedTokens) + " of the input was cached."}</small>
          </div>
          <div>
            <b>{use.withTime ? duration(use.seconds) : <Unknown />}</b>Elapsed time
            <small>{coverage(use.withTime)}. Not working time, and parallel sessions overlap.</small>
          </div>
        </div>
        <div className="ov-by" role="group" aria-label="Group usage">
          {groupings.map((key) => <button key={key} aria-pressed={by === key} onClick={() => setBy(key)}>By {key}</button>)}
        </div>
        <table className="ov-use">
          <thead><tr>
            <th scope="col">{by[0].toUpperCase() + by.slice(1)}</th><td className="ov-share" />
            <th scope="col">Tokens</th><th scope="col">Time</th><th scope="col">Sessions</th>
          </tr></thead>
          <tbody>{use[by].map((x) => {
            const tokens = total(x);
            return (
              <tr key={x.name}>
                <th scope="row">
                  {!x.name ? by === "task" ? "No linked task" : "Not recorded"
                    : by === "task" ? <><a href={workPath(x.name)}>{x.name}</a> {x.title}</>
                    : by === "client" ? clients[x.name] ?? x.name : x.name}
                  {!!x.shared && <small>{x.shared} shared with other tasks</small>}
                </th>
                <td className="ov-share">{!!tokens && <i style={{ width: (tokens / top) * 100 + "%" }} />}</td>
                <td>{tokens === null ? <Unknown /> : compact(tokens)}{partial(x.withTokens, x)}</td>
                <td>{x.withTime ? duration(x.seconds) : <Unknown />}{partial(x.withTime, x)}</td>
                <td>{x.sessions}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </>}
      <p className="ov-note">
        Covers agents started through Atlas. Most chat and desktop sessions are missing.
        {stale(use.readAt, now) && <> For current usage run <code>just dev refresh</code>, then refresh.</>}
      </p>
    </Card>
  );
}

/** Reads the summary again whenever the page reads Tasks. */
export function Overview({ work, filter }: { work: Workspace; filter: (status: string) => void }) {
  const [read, setRead] = useState<{ data: Summary; at: number }>();
  const [failed, setFailed] = useState(false);
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/work/summary", { cache: "no-store", signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw Error();
      const data = await response.json();
      if (controller.signal.aborted) return;
      setRead({ data, at: Date.now() });
      setClock(Date.now());
      setFailed(false);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [work]);
  // Ages keep counting while the page stays open.
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), minute / 2);
    return () => clearInterval(timer);
  }, []);
  const alert = failed && <p role="alert">Unable to load the overview. {read ? "Showing the last reading." : "Try refreshing."}</p>;
  if (!read) return alert || <p>Loading overview…</p>;

  const { data } = read;
  const now = Date.parse(data.now) + Math.max(0, clock - read.at);
  const { needsUser, objectives, states, open, completed, readAt } = data.work;
  const tasksRead = <Age source="Tasks" at={readAt} now={now} />;
  const active = objectives.filter((o) => o.status !== "Backlog");
  const later = objectives.length - active.length;
  const list = (status: string, body: ReactNode) => (
    <a key={status} href="#tasks/backlog" onClick={(e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      filter(status);
    }}>{body}</a>
  );
  const count = (value: number, label: string, status = label) => list(status, <><b>{value}</b>{label}</>);
  return (
    <>
      {alert}
      <div className="ov">
        <Card title="Needs you" count={needsUser.length} meta={tasksRead}>
          {needsUser.map((x) => (
            <a key={x.id} className="ov-ask" href={workPath(x.id)}>
              <strong>{x.question || "No question recorded. Open it to see what it needs."}</strong>
              <small>{x.id} · {x.title} · waiting {span(now - Date.parse(x.since))}</small>
              {x.holding > 0 && <span>Holds up {counted(x.holding, "task")}</span>}
              <ChevronRight />
            </a>
          ))}
          {!needsUser.length && <None title="Nothing is marked as needing you">
            {open ? "Agents mark a task when they need your answer." : "Create an objective to start tracking work."}
            {!!states.Blocked && <> An agent can forget to. {list("Blocked", "Check why " + counted(states.Blocked, "task") + (states.Blocked === 1 ? " is" : " are") + " blocked")}.</>}
          </None>}
          {needsUser.length > 0 && <p className="ov-note">Answer in your Claude Code or Codex session. The agent then clears the item.</p>}
        </Card>
        <Capacity data={data} now={now} />
        <Card title="Moving and stuck" wide meta={tasksRead}>
          {!open && !completed && !objectives.length ? <None title="No open work">Tasks and objectives appear here once they exist.</None> : <>
            <div className="ov-counts">
              {["In progress", "Verification", "Blocked", "Waiting", "Not started"].map((state) => count(states[state] ?? 0, state))}
              {count(completed, "Done in " + data.days + " days", "Done")}
            </div>
            {active.map((o) => (
              <a key={o.id} className="ov-goal" href={workPath(o.id)}>
                <div>
                  <small>{o.id} · {o.status}{o.blocked.length > 0 && <> · <span className="ov-warn">Blocked: {o.blocked.join(", ")}</span></>}</small>
                  <strong>{o.title}</strong>
                </div>
                <div className="work-progress">
                  <progress max={o.total || 1} value={o.done} aria-label="Tasks completed" />
                  {o.total ? o.done + " of " + o.total + " done" : "No linked tasks"}
                </div>
                <ChevronRight />
              </a>
            ))}
            <p className="ov-note">
              Not started means no prerequisite is unfinished. Waiting means one is. Done does not prove quality.
              {later > 0 && <> <a href="#tasks/objectives">{counted(later, "objective")} in the backlog</a></>}
            </p>
          </>}
        </Card>
        <Running data={data} work={work} now={now} />
        <Usage data={data} now={now} />
      </div>
    </>
  );
}
