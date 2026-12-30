import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, Check, CircleAlert, CodeXml, Network, LoaderCircle, MessageSquare, Square, Unplug, X } from "lucide-react";
import { decisionData, items } from "./start";
import { entityPath, nameOf } from "./entity-path";
import {
  canLaunch, pendingSave, setStartAfterCreation, startCreated,
  act, adopt, adoptions, ask, blocked, changes, changingHere, chatFor, chats, checkHelper, continueChat, evidenceOf, helper, kept, loadChange,
  reportStatus, rootRun, said, saveEvidence, setChanging, setDraft, stop, stopChange, useChat, type Action, type Change, type Chat, type Created, type Entry,
  type Notes, type Run, type Trace,
} from "./chat";
import { itemOf, objectiveOf, workChat, workId, workPath, type Work, type Workspace } from "./work";
import { RecordedWorkspace, WorkspaceSummary } from "./RecordedWorkspace";
import { ChatStatus } from "./ChatStatus";
import "./tasks.css";
import "./chat.css";

const common = ["Tell me about this", "What depends on this?", "What is unknown here?"];
const extra: Record<string, string> = {
  Contract: "What does this change?",
  Policy: "What does this apply to?",
  Information: "Who sends and receives this?",
  Capability: "What provides this?",
  Blueprint: "What does this provide?",
  Product: "What does this provide?",
};
const workActions = (item: Work) => ["Tell me about this", ...(["Done", "Cancelled"].includes(item.status)
  ? ["What evidence supports this?"] : ["What is left to do?", "What is blocking this?"])];
const known = (key: string) => Object.hasOwn(items, key);
const path = (key: string) => (workId.test(key) ? workPath(key) : workChat.test(key) ? "#tasks/" + key : entityPath(key));
const title = (key: string, work?: Workspace) => {
  if (key === "developer") return "Development requests";
  if (workChat.test(key)) {
    const id = itemOf(key), objective = objectiveOf(key);
    const item = work && [...work.tasks, ...work.objectives].find((w) => w.id === id);
    return (id.startsWith("T-") ? "Task " : "Objective ") + id + (objective && " in " + objective) + (item ? " · " + item.title : "");
  }
  const { kind, name, version } = items[key];
  return kind + " · " + name + (version ? " · v" + version : "");
};
const tooLong = (question: string) => new TextEncoder().encode(question).length > 4096;

const icons = { Running: LoaderCircle, Finished: Check, Failed: CircleAlert, Stopped: Square, Unknown: Unplug };
const colors: Record<string, string> = { Running: "In progress", Finished: "Done", Failed: "Blocked" };
export function Badge({ status }: { status: Run["status"] }) {
  const Icon = icons[status];
  return (
    <span className="work-state" data-status={colors[status]} data-run={status}>
      <Icon />{status === "Unknown" ? "Status unknown" : status}
    </span>
  );
}
function started(run: Run) {
  const at = new Date(run.startedAt);
  return isNaN(+at) ? "" : " · started " + at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
const progress = (run: Run) =>
  run.status === "Running" ? run.activity || "Working"
    : run.status === "Unknown" ? run.activity && "Last reported: " + run.activity : run.result;

const maybeSaved = (entry: Entry) => (entry.saving ? "Work was being saved, so it may be in the backlog."
  : "If you asked for work, a task may have been created.") + " Retry will not create a second one. An edited request could.";

function Retry({ entry, chat, retry, edit }: { entry: Entry; chat: Chat; retry: () => void; edit: () => void }) {
  const why = blocked(chat);
  return !entry.active && chat.entries.at(-1) === entry && (
    <div className="chat-row chat-actions">
      {entry.work?.retryable !== false && <button aria-disabled={!!why} onClick={() => !why && retry()}>Retry</button>}
      <button onClick={edit}>Edit request</button>
    </div>
  );
}

/** Moves an objective to the newer version of a task, on a click. */
function UseVersion({ chat, objective, task, needed, label, children }: {
  chat: string; objective: Work; task: Work; needed: number; label: string; children: ReactNode;
}) {
  const { busy, done, text } = adoptions.get(objective.id + "/" + task.id) || {};
  const pin = objective.links.find((link) => link.taskId === task.id)?.version;
  // The page can be behind the helper. It must not offer a version older than the one shown.
  const off = busy || task.version < needed;
  return (
    <div className="chat-newer">
      {!pin ? <p>{objective.id} no longer links {task.id}.</p>
        : pin >= needed ? <p><Check /> {done ? text : objective.id + " uses " + task.id + " at v" + pin + "."}</p> : <>
          <p>{children}</p>
          <p>Includes every change to <a href={"#tasks/" + objective.id + "/" + task.id}>{task.id}</a> since
            v{pin}, up to v{Math.max(task.version, needed)}.</p>
          <button aria-disabled={off} aria-label={label + ": " + task.id + " v" + task.version}
            onClick={() => !off && adopt(chat, objective, task)}>
            {busy ? "Saving…" : label}
          </button>
          {!busy && !done && text && <p className="work-warning"><CircleAlert />{text}</p>}
        </>}
    </div>
  );
}

// A cut list starts with a line such as "[18 earlier not shown]". Those still count.
const size = (lines: string[]) => {
  const hidden = /^\[(\d+) earlier not shown\]$/.exec(lines[0] || "");
  return lines.length + (hidden ? Number(hidden[1]) - 1 : 0);
};
const counted = (n: number, name: string) => n + " " + name + (n === 1 ? "" : "s");
const sentence = (text: string) => text.replace(/\.?$/, ".");

function NotesLine({ notes, chat, work }: { notes: Notes; chat: string; work?: Workspace }) {
  const { objective, tasks, open, truncated, reason } = notes;
  const openCut = open?.cut && "Earlier text of " + open.id + " was cut";
  if (!objective) {
    return (reason || openCut) ? (
      <small className="chat-notes">{reason && "No shared notes. " + sentence(reason)} {openCut && openCut + "."}</small>
    ) : null;
  }
  const all = [objective, ...tasks];
  const live = work?.objectives.find((o) => o.id === objective.id);
  const newer = tasks.filter((task) => task.latest);
  const missing = tasks.filter((task) => !task.status).map((task) => task.id + " at v" + task.version);
  const behind = open?.pinned && open.pinned < open.version ? open : undefined;
  // Only the first is on the closed line. What the run could not read comes before what is out of date.
  const warnings = [
    openCut, missing.length && missing.join(", ") + (missing.length === 1 ? " is" : " are") + " missing",
    reason, truncated && "Earlier text in these notes was cut",
  ].filter(Boolean) as string[];
  const first = warnings[0]?.replace(/\.$/, "") || (behind ? objective.id + " uses an older " + behind.id
    : newer.length > 0 && counted(newer.length, "task") + (newer.length === 1 ? " has" : " have") + " newer work");
  // Under the objective a task shows the evidence the objective uses.
  const href = (id: string) => (live?.links.some((link) => link.taskId === id) ? "#tasks/" + objective.id + "/" + id : workPath(id));
  const source = ({ id, version }: { id: string; version: number }) => <a href={href(id)}>{id} at v{version}</a>;
  const lines = (name: string, key: "decisions" | "questions") => all.some((n) => n[key].length) && (
    <>
      <h3>{name}</h3>
      <ul>{all.flatMap((n) => n[key].map((line, i) => <li key={n.id + i}>{line} <small>{source(n)}</small></li>))}</ul>
    </>
  );
  const update = (id: string, needed: number, says: string) => {
    const now = work?.tasks.find((t) => t.id === id);
    return live && now ? <UseVersion key={id} chat={chat} objective={live} task={now} needed={needed} label="Use latest">{says}</UseVersion>
      : <p key={id}>{says}</p>;
  };
  const results = all.filter((n) => n.results);
  return (
    <details className="chat-notes">
      <summary>
        Started with notes from {objective.id} v{objective.version}: {[
          counted(all.reduce((n, item) => n + size(item.decisions), 0), "decision"),
          counted(results.filter((n) => n.status).length, "result"),
          counted(all.reduce((n, item) => n + size(item.questions), 0), "open question"),
        ].join(", ")}{first && ". " + first}
      </summary>
      <div tabIndex={0} role="group" aria-label={"Notes from " + objective.id}>
        <p>The run was given these notes from saved records{open ? <>, and also {source(open)}, which is open here</>
          : ", and also the open item"}.</p>
        {warnings.length > 0 && <p className="work-warning"><CircleAlert />{warnings.map(sentence).join(" ")}
          {(truncated || openCut) && " Open an item to read all of it."}</p>}
        {behind && update(behind.id, behind.version, "This chat reads " + behind.id + " at v" + behind.version + ". " +
          objective.id + " uses v" + behind.pinned + ", so its other chats don't see the newer work.")}
        {newer.map((task) => update(task.id, task.latest!,
          task.id + " is now v" + task.latest + ". These notes use v" + task.version + "."))}
        {lines("Decisions", "decisions")}
        {lines("Open questions", "questions")}
        {results.length > 0 && <>
          <h3>Results</h3>
          <ul>{results.map((n) => <li key={n.id}><span className="chat-lines">{n.results}</span> <small>{source(n)}</small></li>)}</ul>
        </>}
        <h3>Objective</h3>
        <p>{objective.title} · {objective.status}</p>
        {objective.description && <p className="chat-lines">{objective.description}</p>}
        {objective.criteria && <p className="chat-lines">Criteria: {objective.criteria}</p>}
        {tasks.length > 0 && <>
          <h3>Tasks</h3>
          <ul>{tasks.map((n) => <li key={n.id}>{[n.title, n.status].filter(Boolean).join(" · ")} <small>{source(n)}</small></li>)}</ul>
        </>}
      </div>
    </details>
  );
}

function RunCard({ entry, actions, notes }: { entry: Entry; actions: ReactNode; notes: ReactNode }) {
  const run = rootRun(entry);
  const specialists = entry.runs.filter((r) => r.parentRunId);
  const status = run?.status || (entry.active ? "Running" : "Unknown");
  const label = entry.refused ? "Run not started" : status === "Unknown" ? "Run status unknown" : "Run " + status;
  return (
    <div className="chat-card" role="group" aria-label={label}>
      <div className="chat-row">
        <strong>{run?.agent || (entry.change ? "Code change" : "atlas_orchestrator")}</strong>
        {entry.refused ? <span className="work-state" data-status="Blocked">Not started</span> : <Badge status={status} />}
      </div>
      <small>{entry.change ? "Code change" : "Orchestrator"} · Claude Code{run && started(run)}</small>
      {entry.refused ? <p className="work-warning"><CircleAlert />{entry.refused}</p>
        : status === "Failed" ? <p className="work-warning"><CircleAlert />{run?.result || "No reason was reported"}.{!entry.change && " No answer was produced."}</p>
        : status === "Unknown" ? <p>The connection to the helper was lost{run ? "" : " before a run was reported"}. The run may {entry.change
          ? "still be going. " : "have ended without an answer. "}{run && progress(run)}</p>
        : status === "Finished" ? entry.lost && !entry.active && <p>The connection to the helper was lost after the run finished.</p>
        : <p>{run ? progress(run) : "Starting"}</p>}
      {entry.change && !entry.active && !entry.refused && status !== "Finished" && (
        <p>{kept} Retry continues from it. So does another message with Change code on.</p>
      )}
      {entry.developer && !entry.change && !entry.analysisOnly && !entry.active && entry.lost && entry.recorded !== false && !entry.work && <p>{maybeSaved(entry)}</p>}
      {entry.continues && run?.resumed !== undefined && (
        <small>{run.resumed ? "Continued from " + entry.continues + "."
          : "This started without the session for " + entry.continues + ". It is not on this computer, or it used another objective's notes."}</small>
      )}
      {!entry.change && !entry.continues && run?.resumed === false && (
        <small>Earlier answers did not carry over. They used another objective's notes, or their session is gone.</small>
      )}
      {specialists.length > 0 && (
        <details className="chat-panel">
          <summary>{specialists.length} {specialists.length === 1 ? "specialist" : "specialists"} · Show activity</summary>
          <ul className="chat-subs" aria-label="Specialists">
          {specialists.map((s) => (
            <li key={s.id}>
              <div className="chat-row">
                <strong>{s.agent || "Unidentified specialist"}</strong>
                {s.agent && <small>Specialist</small>}
                <Badge status={s.status} />
              </div>
              <small>{progress(s)}</small>
            </li>
          ))}
          </ul>
        </details>
      )}
      {notes}
      {entry.stopError && <p className="work-warning"><CircleAlert />{entry.stopError}</p>}
      {entry.active && run && (
        <div className="chat-row chat-actions">
          {entry.saving ? <span>Saving…</span> : (
            <button aria-disabled={entry.stopping} onClick={() => stop(entry)}>
              <Square />{entry.stopping ? "Stopping…" : "Stop run"}
            </button>
          )}
        </div>
      )}
      {(entry.change ? status !== "Finished" : !entry.answer || (entry.lost && !entry.work)) && actions}
    </div>
  );
}

function CreatedCard({ items, error, unconfirmed, actions, entry }: {
  entry: Entry;
  items: Created[]; error: string; unconfirmed: boolean; actions: ReactNode;
}) {
  // An objective is saved after its tasks but reads first.
  const list = [...items].sort((a, b) => +(b.kind === "objective") - +(a.kind === "objective"));
  const heading = unconfirmed ? (list.length ? "Some work is not confirmed" : "Not confirmed")
    : !list.length ? "No work was saved" : error ? "Some work was not saved" : list.every((item) => !item.created)
    ? "Already created by this request" : list.length === 1 ? (list[0].kind === "objective" ? "Objective" : "Task") + " created" : "Work created";
  return (
    <div className="chat-card" role="group" aria-label={heading}>
      <strong>{heading}</strong>
      {list.length > 0 && (
        <ul className="chat-created">
          {list.map((item) => (
            <li key={item.id}>
              <div className="chat-row">
                <small>{item.id} · {item.kind === "objective" ? "Objective" : "Task"}</small>
                <span className="work-state" data-status={item.status}>{item.status}</span>
              </div>
              <a href={workPath(item.id)}>{item.title}</a>
              {item.start ? <p role="status">{item.start}</p> : canLaunch(entry, item) && (
                <div className="chat-actions">
                  <button disabled={helper.state !== "ready"} onClick={() => startCreated(entry, item)}>Start {item.id}</button>
                  <small>Start a separate code change for Development or analyze an Architecture task. Nothing is merged.</small>
                </div>
              )}
              {!item.created && (error || unconfirmed || list.some((other) => other.created)) && <small>Already created by this request</small>}
            </li>
          ))}
        </ul>
      )}
      {list.length > 0 && list.every((item) => item.status === "Backlog" && !item.start) &&
        <p>Not started. Creating work does not run it or approve a change.</p>}
      {error && <p className="work-warning"><CircleAlert />{error}</p>}
      {unconfirmed && <p>Check <a href="#tasks/backlog">the backlog</a>, or Retry. It won't create a second one.</p>}
      {(error || unconfirmed) && actions}
    </div>
  );
}

function EvidenceSave({ entry, item, chat, work }: { entry: Entry; item: Work; chat: string; work?: Workspace }) {
  const added = evidenceOf(entry);
  const { state, text, version } = entry.evidence || {};
  const under = objectiveOf(chat);
  const objectives = work?.objectives.filter((o) =>
    (!under || o.id === under) && o.links.some((link) => link.taskId === item.id)) || [];
  if (!added || entry.active || !entry.recorded) return null;
  return (
    <div className="chat-evidence">
      {state === "saved" ? <p><Check /> {text}</p> : (
        <button aria-disabled={state === "saving"} onClick={() => saveEvidence(chat, entry, item)}>
          {state === "saving" ? "Saving…" : "Save to evidence"}
        </button>
      )}
      {(state === "changed" || state === "failed") && <p className="work-warning"><CircleAlert />{text}</p>}
      <small>{state === "saved" ? "Added" : "Adds this"} to the evidence on {item.id}. {state !== "saved" && "The status does not change."}</small>
      <Panel name={state === "saved" ? "Text added" : "Text to add"}><blockquote>{added}</blockquote></Panel>
      {state === "saved" && objectives.map((o) => (
        <UseVersion key={o.id} chat={chat} objective={o} task={item} needed={version!} label={"Share with " + o.id}>
          {o.id}'s other chats don't see this yet.
        </UseVersion>
      ))}
    </div>
  );
}

/** One closed line with a count. A warning stays on that line, so closing the panel never hides it. */
function Panel({ name, count, warning, open, children }: {
  name: string; count?: string; warning?: string; open?: boolean; children: ReactNode;
}) {
  return (
    <details className="chat-panel" open={open}>
      <summary><strong>{name}</strong>{count && <span>{count}</span>}
        {warning && <span className="chat-unsupported">{warning}</span>}</summary>
      <div>{children}</div>
    </details>
  );
}

// A part reads as "Orders · Order Ledger", because several applications have a part with the same name.
const partOf = (key: string) => (key.includes("#") && known(key.split("#")[0]) ? nameOf(key.split("#")[0]) + " · " : "") + nameOf(key);
const Ref = ({ of }: { of: string }) => (known(of) ? <a href={path(of)}>{partOf(of)}</a> : <>{of}</>);
const Through = ({ keys }: { keys: string[] }) => <>{keys.map((key, i) => <span key={key}>{i > 0 && " → "}<Ref of={key} /></span>)}</>;
const outcomes = [["lost", "Lost"], ["changed", "Changed"], ["added", "Added"], ["kept", "Retained"], ["", "Recorded today"]];

/** The paths behind an answer, exactly as Atlas returned them. The model does not write this. */
function TracePanel({ trace }: { trace: Trace }) {
  const { subject, contract, status, sequence, without, connections, uses, gaps, proposals, truncated } = trace;
  const released = status === "Released";
  const rows = [...connections, ...uses];
  const groups = outcomes.map(([change, label]) => ({
    change, label: released ? { lost: "In the release, not today", added: "Today, not in the release", changed: "Different today", kept: "Same today" }[change] || label : label,
    of: rows.filter((row) => row.change === change),
  })).filter((group) => group.of.length);
  return (
    <Panel name={"Paths for " + partOf(subject)} warning={truncated ? "Shortened" : ""}
      count={groups.map((group) => group.of.length + " " + group.label.toLowerCase()).join(", ") || "None recorded"}>
      {contract && <p>{released ? "Today compared with the release " : "If this proposal were released: "}<Ref of={contract} />.{" "}
        {status}{sequence > 0 && (released ? " at sequence " : ", from sequence ") + sequence}.</p>}
      {without && <p>If {without} access were removed. This is an assumption, not a recorded proposal.</p>}
      {groups.map((group) => (
        <div key={group.change}>
          <h3>{group.label}</h3>
          <ul>{group.of.map((row, i) => (
            <li key={i}>
              <Ref of={row.from} /> → {"to" in row ? <><Ref of={row.to} />{row.access && " (" + row.access + ")"}</> : <Through keys={row.path} />}
              {"before" in row && row.before.length > 0 && <small>{released ? "In the release" : "Today"}: <Through keys={row.before} /></small>}
              {row.selectedBy && <small>Selected by <Ref of={row.selectedBy} /></small>}
            </li>
          ))}</ul>
        </div>
      ))}
      {proposals.length > 0 && <><h3>Related proposals</h3><ul>{proposals.map(({ key, status }) =>
        <li key={key}><Ref of={key} /> · {status}</li>)}</ul></>}
      {gaps.length > 0 && <><h3>Gaps</h3><ul>{gaps.map((gap) => <li key={gap}>{gap}</li>)}</ul></>}
      <small>{truncated && "Some paths are not shown. "}{contract || without ? "Inferred from the catalog, not observed. " : ""}Users that
        are not in the catalog do not appear.</small>
    </Panel>
  );
}

function AnswerCard({ entry, item, chat, work }: { entry: Entry; item?: Work; chat: string; work?: Workspace }) {
  const answer = entry.answer!;
  const read = item && rootRun(entry)?.workedOn.find((w) => w.id === item.id)?.version;
  const unsupported = answer.known.filter((fact) => fact.basis !== "work" && !(fact.supported && fact.refs.length)).length;
  // Said once when it holds for every fact.
  const allSaved = answer.known.length > 1 && answer.known.every((fact) => fact.basis === "work");
  const saved = <small>From saved work, not checked in the catalog.</small>;
  return (
    <div className="chat-card" role="group" aria-label="Answer">
      {answer.summary && <p className="chat-summary">{answer.summary}</p>}
      {answer.traces.map((trace, i) => <TracePanel key={i} trace={trace} />)}
      <Panel name="Known" count={answer.known.length ? counted(answer.known.length, "fact") : "None returned"}
        warning={unsupported ? unsupported + " unsupported" : ""} open={!answer.summary}>
        {allSaved && saved}
        {answer.known.length ? (
          <ul>
            {answer.known.map((fact, i) => (
              <li key={i}>
                {fact.text}
                {fact.supported && fact.refs.length ? (
                  <small>{fact.refs.map((ref, j) => (
                    <span key={ref}>{j > 0 && ", "}{(entry.developer ? workId.test(ref) : known(ref)) ? <a href={path(ref)}>{nameOf(ref)}</a> : ref}</span>
                  ))}</small>
                ) : fact.basis !== "work" && <small className="chat-unsupported">Unsupported. No {entry.developer ? "work item" : "catalog record"} backs this.</small>}
                {fact.basis === "work" && !allSaved && saved}
              </li>
            ))}
          </ul>
        ) : <p>No facts were returned.</p>}
      </Panel>
      <Panel name="Unknown" count={answer.unknown.length ? counted(answer.unknown.length, "gap") : "None listed"} open={!answer.summary}>
        {answer.unknown.length ? <ul>{answer.unknown.map((gap, i) => <li key={i}>{gap}</li>)}</ul>
          : <p>No unknowns were listed.</p>}
      </Panel>
      <small className="chat-read">
        {item && read && "Read " + item.id + " at v" + read + (read !== item.version ? ". It is now v" + item.version : "")}
        {!entry.developer && <>Catalog sequence {answer.sequence}
          {answer.sequence !== decisionData.sequence && ". This page shows sequence " + decisionData.sequence}</>}
      </small>
      {item && <EvidenceSave entry={entry} item={item} chat={chat} work={work} />}
    </div>
  );
}

/** The previous answer's catalog sequence, when this answer used another one. */
function moved(entries: Entry[], entry: Entry) {
  const before = entries.slice(0, entries.indexOf(entry)).reverse().find((e) => e.answer)?.answer;
  return entry.answer && before && before.sequence !== entry.answer.sequence ? before.sequence : 0;
}

const listed = (names: string[]) => names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names.at(-1);
/** Failed and unrun checks in words, or nothing when every check passed. */
function doubts({ checks, unchecked, commit, ended, files, hidden, ignored }: Change) {
  const cut = files.filter((file) => file.cut).length;
  const named = (status: string) => checks.filter((check) => check.status === status).map((check) => check.name);
  const failed = named("Failed");
  const unrun = checks.filter((check) => !["Passed", "Failed"].includes(check.status)).map((check) => check.name);
  return [
    commit && ended !== "Finished" && "The last run ended early, so this may be incomplete.",
    hidden && "The changes in " + counted(hidden, "file") + " are not shown.",
    cut && counted(cut, "file") + (cut === 1 ? " is" : " are") + " only partly shown.",
    ignored.length && counted(ignored.length, "file") + (ignored.length === 1 ? " is" : " are") + " ignored by Git and not included.",
    failed.length && "Failed: " + listed(failed) + ".",
    unrun.length && "Not run: " + listed(unrun) + ".",
    !checks.length && "No checks were run.",
    unchecked.length && counted(unchecked.length, "file") + (unchecked.length === 1 ? " has" : " have") + " no check.",
  ].filter(Boolean).join(" ");
}

function Diff({ file }: { file: Change["files"][number] }) {
  let inside = false;
  return (
    <details>
      <summary>
        <span>{file.path}</span> <small>{file.status} <ins>+{file.added}</ins> <del>−{file.removed}</del></small>
      </summary>
      {file.diff ? (
        <pre tabIndex={0} role="group" aria-label={"Changes in " + file.path}>
          {file.diff.replace(/\n$/, "").split("\n").map((line, i) => {
            inside ||= line.startsWith("@@");
            return <span key={i} data-line={inside ? line[0] : undefined}>{line + "\n"}</span>;
          })}
        </pre>
      ) : <p>There is no text to show.</p>}
      {file.cut && <p>The rest of this file's changes are not shown.</p>}
    </details>
  );
}

function ChangeActions({ change, chat, off, resume }: { change: Change; chat: string; off: string; resume: () => void }) {
  // "back" returns focus to Reject when the user keeps the change.
  const [asking, setAsking] = useState<"" | "yes" | "back">("");
  const { behind, conflicts, unsaved, preview } = change;
  const doubt = doubts(change);
  // Without newer work on main, Update only runs the checks.
  const unrun = !behind && change.checks.some((check) => check.status === "Not run");
  const checkFirst = unrun && !change.canApprove;
  const stuck = conflicts.length > 0 || unsaved;
  const empty = !change.commit && "Nothing has been saved in the separate copy yet.";
  const noApprove = off || (!change.canApprove && (change.why || "This can't be approved yet."));
  const noUpdate = off || empty || (stuck && "Continue the change before updating.") || (!behind && !unrun && "This already has the latest main.");
  const noPreview = off || empty;
  // One sentence can explain several buttons.
  const why = [...new Set([noApprove, noUpdate, noPreview].filter(Boolean) as string[])].map(sentence).join(" ");
  const does = (action: Action) => act(chat, action, change.commit);
  const button = (label: string, no: string | false, run: () => void, primary = false, focus = false) => (
    <button className={primary ? "primary" : undefined} aria-disabled={!!no} aria-describedby="change-why" autoFocus={focus}
      onClick={() => !no && run()}>{label}</button>
  );
  if (asking === "yes") {
    return (
      <div className="chat-newer" role="group" aria-label="Confirm reject">
        <p>Reject this change? Main stays as it is and the separate copy is removed. The branch {change.branch} is kept, so the
          work can be recovered.{unsaved && " Edits that are not saved yet are added to it first."}
          {change.ignored.length > 0 && " Files Git ignores are deleted: " + listed(change.ignored) + "."}</p>
        {off && <p id="change-why">{sentence(off)}</p>}
        <div className="chat-row">
          {button("Reject change", off, () => { setAsking(""); does("reject"); })}
          {button("Keep change", "", () => setAsking("back"), false, true)}
        </div>
      </div>
    );
  }
  return (
    <>
      {change.canApprove && (doubt
        ? <p className="work-warning"><CircleAlert /><span>{doubt} Approve still puts this change on local main. It is not pushed.</span></p>
        : <p>Approve puts this change on local main. It is not pushed.</p>)}
      <div className="chat-row chat-actions">
        {stuck && button("Continue change", off, resume, true)}
        {button("Approve", noApprove, () => does("approve"), !stuck && !behind && !checkFirst)}
        {button(unrun ? "Run checks" : "Update", noUpdate, () => does("update"), !stuck && (behind > 0 || checkFirst))}
        {!preview && button("Preview", noPreview, () => does("preview"))}
        {button("Reject", off, () => setAsking("yes"), false, asking === "back")}
      </div>
      <p className="chat-why" id="change-why">{why}</p>
      {!preview && !noPreview && <small>Preview starts a throwaway Atlas with sample data. It takes 1 to 3 minutes.</small>}
    </>
  );
}

function ChangeCard({ task, chat, resume }: { task: string; chat: string; resume: () => void }) {
  const { change, outcome, problem, sending, stopping } = changes.get(task)!;
  if (!change) return null;
  const { state, busy, running, checks, files, conflicts, behind, preview } = change;
  const open = state === "open";
  const failed = checks.some((check) => check.status === "Failed");
  const [status, color] = state === "merged" ? ["On local main", "Done"] : state === "rejected" ? ["Rejected", ""]
    : busy ? ["Working", "In progress"] : running ? ["Agent working", "In progress"]
    : conflicts.length ? ["Conflicts with main", "Blocked"] : change.unsaved || !change.commit ? ["Not finished", ""]
    : failed ? ["Checks failed", "Blocked"] : behind ? ["Needs an update", ""] : change.canApprove && change.ended !== "Finished" ? ["Ended early", ""] : change.canApprove ? ["Ready to review", "Ready"] : ["Can't be approved yet", ""];
  const off = !helper.changesCode ? "The local helper is not available." : sending ? "Sending." : busy ? busy
    : running ? "Available when the agent stops." : "";
  const total = (key: "added" | "removed") => files.reduce((n, file) => n + file[key], 0);
  const local = /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}\/?$/.test(preview);
  return (
    <div className="chat-card chat-change" role="group" aria-label="Code change">
      <div className="chat-row">
        <strong>Code change for {task}</strong>
        <span className="work-state" data-status={color} data-run={open && (busy || running) ? "Running" : undefined}>
          {open && (busy || running) && <LoaderCircle />}{status}
        </span>
      </div>
      <small>Live branch · {change.branch}{change.commit && " · " + change.commit.slice(0, 7)}</small>
      {state === "merged" && <p>Approved and put on local main{change.mergedAs && " as " + change.mergedAs.slice(0, 7)}. It was not pushed.</p>}
      {state === "rejected" && <p>Main did not change. The branch {change.branch} was kept, so the work can be recovered.</p>}
      {open && busy && <p>{sentence(busy)}</p>}
      {open && running && !changingHere(task) && (
        <>
          <p>An agent is working on this. It was started before this page loaded or in another tab. This card updates by itself.</p>
          {change.runId && helper.changesCode && (
            <div className="chat-row chat-actions">
              <button aria-disabled={stopping === change.runId} onClick={() => stopChange(chat, change.runId)}>
                <Square />{stopping === change.runId ? "Stopping…" : "Stop run"}
              </button>
            </div>
          )}
        </>
      )}
      {problem && <p className="work-warning"><CircleAlert /><span>{problem}</span></p>}
      {change.error && <p className="work-warning"><CircleAlert /><span>{sentence(change.error)}</span></p>}
      {outcome?.summary && <p className="chat-summary">{outcome.summary}</p>}
      {!!outcome?.done.length && <><h3>Done</h3><ul>{outcome.done.map((line, i) => <li key={i}>{line}</li>)}</ul></>}
      {!!outcome?.unfinished.length && <><h3>Not finished</h3><ul>{outcome.unfinished.map((line, i) => <li key={i}>{line}</li>)}</ul></>}
      {open && conflicts.length > 0 && (
        <div className="work-warning"><CircleAlert /><span>Main changed the same files: {conflicts.join(", ")}. Continue the change to
          have the agent resolve this.</span></div>
      )}
      {open && change.unsaved && !running && <p>Some edits are not saved yet. Continue the change to save them.</p>}
      {open && behind > 0 && !conflicts.length && <p>Main has {counted(behind, "newer commit")}. Update the change before approving it.</p>}
      {files.length > 0 && (
        <details className="chat-files" open={open && files.length < 7}>
          <summary>{counted(files.length + change.hidden, "file")} changed{!change.hidden && <small> <ins>+{total("added")}</ins> <del>−{total("removed")}</del></small>}</summary>
          <ul>{files.map((file) => <li key={file.path}><Diff file={file} /></li>)}</ul>
          {change.hidden > 0 && (
            <details>
              <summary>{counted(change.hidden, "more file")} without their changes</summary>
              <p>{listed(change.more)}</p>
            </details>
          )}
        </details>
      )}
      {checks.length > 0 && (
        <>
          <h3>Checks</h3>
          <ul className="chat-checks" aria-label="Checks">
            {checks.map((check) => (
              <li key={check.name}>
                <div className="chat-row">
                  <span>{check.name}</span>
                  <span className="work-state" data-status={{ Passed: "Done", Failed: "Blocked" }[check.status]}>
                    {check.status === "Passed" ? <Check /> : check.status === "Failed" && <CircleAlert />}{check.status}
                  </span>
                </div>
                {check.detail && (check.status === "Failed" ? <p className="chat-lines">{check.detail}</p> : <small>{check.detail}</small>)}
              </li>
            ))}
          </ul>
        </>
      )}
      {change.ignored.length > 0 && <p>Git ignores {listed(change.ignored)}, so approving leaves {change.ignored.length === 1 ? "it" : "them"} out.</p>}
      {change.unchecked.length > 0 && <p>No check covers {listed(change.unchecked)}.</p>}
      {preview && (
        <div className="chat-row chat-actions">
          {local ? <a href={preview} target="_blank" rel="noreferrer">Open preview</a> : <span>The preview address is not on this computer, so it is not linked.</span>}
          <button aria-disabled={!!off} onClick={() => !off && act(chat, "preview-stop", change.commit)}>Stop preview</button>
        </div>
      )}
      {open && <ChangeActions key={change.commit} change={change} chat={chat} off={off} resume={resume} />}
    </div>
  );
}

function Unavailable() {
  const { state, claude } = helper;
  const port = location.port;
  const command = (port === "18081" ? "" : "ATLAS_URL=" + location.origin + " ") + "just chat";
  return (
    <>
      <div className="chat-row">
        <Unplug />
        <strong>{state === "none" ? "Chat is not connected" : state === "off" ? "The local helper is not responding"
          : "Claude Code is unavailable"}</strong>
      </div>
      {state === "ready" && <p>{claude?.reason || "The helper gave no reason"}</p>}
      <p>
        {state === "none" ? "To start it, run this in the Atlas folder:" : state === "off"
          ? "If it stopped, start it again in the Atlas folder:" : "Fix this, then restart the helper in the Atlas folder:"}
      </p>
      <code>{command}</code>
      <p>It opens a connected Atlas page. Earlier chats stay in their original tab.</p>
      {state === "off" && <button onClick={checkHelper}>Check again</button>}
    </>
  );
}

export function ChatToggle({ open, local }: { open: () => void; local: boolean }) {
  useChat();
  const entries = [...chats.values()].flatMap((chat) => chat.entries.slice(-1));
  const latest = entries.sort((a, b) => b.id - a.id)[0];
  const status = entries.some((entry) => entry.active) ? "Running"
    : latest && (latest.refused ? "Not started" : rootRun(latest)?.status || "Unknown");
  return (
    <button className="chat-toggle" aria-label="Open chat" aria-describedby="chat-state" onClick={open}>
      <MessageSquare />Chat<small id="chat-state" role="status">{status ||
        (!local && (helper.state === "none" || helper.state === "off") && "Off")}</small>
    </button>
  );
}

export function ChatPanel({ scope: pageScope, item: pageItem, work, hint, close, filterPanel, developer, setDeveloper }: {
  developer: boolean; setDeveloper: (developer: boolean) => void;
  filterPanel?: (element: HTMLDivElement | null) => void;
  scope?: string; item?: Work; work?: Workspace; hint: string; close: () => void;
}) {
  useChat();
  const panel = useRef<HTMLElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const focused = useRef<Element | null>(null);
  // Keep the catalog thread available when a task link opens in the same panel.
  const [lastRecord, setLastRecord] = useState<string>();
  useEffect(() => {
    if (!pageItem && pageScope) setLastRecord(pageScope);
  }, [pageItem, pageScope]);
  const item = developer ? pageItem : undefined;
  const catalog = pageItem ? lastRecord : pageScope;
  const scope = filterPanel ? undefined : developer ? (item ? pageScope : "developer")
    : catalog && known(catalog) ? catalog : undefined;
  const chat = scope ? chatFor(scope) : undefined;
  // Only a saved Development task can have its code changed.
  const task = item && item.id.startsWith("T-") && item.team === "Development" ? item.id : "";
  const coding = !!task && helper.state === "ready" && !!helper.changesCode;
  const code = task ? changes.get(task) : undefined;
  const changing = !!chat?.changing;
  const active = !!chat?.entries.some((e) => e.active);
  const why = chat ? blocked(chat) || (changing && !(coding && code?.canStart) ? "This can't change code now. Turn off Change code to ask a question." : "") || (tooLong(chat.draft) ? "Shorten the message to 4 KiB." : "") : "";
  const ready = helper.state === "checking" || (helper.state === "ready" && helper.claude?.available);
  const others = [...chats].filter(([key, other]) => key !== scope && key !== "developer" && (developer ? workChat.test(key) : known(key)) && other.entries.length);
  const count = chat?.entries.length;
  const pending = developer && scope && !count && pendingSave(scope);
  const heading = filterPanel ? "Backlog filters" : scope && title(scope, work);
  const name = item ? item.id : developer ? "development work" : scope && items[scope].name;

  useEffect(() => { checkHelper(); }, []);
  // What a task allows can change with the task and with each run.
  useEffect(() => { if (coding && !active) loadChange(scope!); }, [scope, coding, active, item?.version]);
  const watching = coding && !changingHere(task) && !!(code?.change?.busy || code?.change?.running);
  useEffect(() => {
    if (!watching) return;
    const timer = setInterval(() => loadChange(scope!), 2000);
    return () => clearInterval(timer);
  }, [scope, watching]);
  // Show the newest question at the top, so its run and answer read downwards.
  useLayoutEffect(() => {
    const el = thread.current!;
    const question = [...el.querySelectorAll(".chat-said")].pop();
    el.scrollTop = question ? question.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 8 : 0;
  }, [scope, count]);
  // A finished run or another page can remove the control that had focus.
  useLayoutEffect(() => {
    if (focused.current && !focused.current.isConnected && document.activeElement === document.body) {
      (field.current || panel.current)?.focus();
    }
  });
  // The panel holds focus while a followed link loads its page.
  useLayoutEffect(() => {
    if (document.activeElement === panel.current) field.current?.focus();
  }, [scope]);
  function send(question: string, retry?: Entry, change = false, start = false) {
    if (!scope || blocked(chatFor(scope)) || !question.trim() || tooLong(question)) return;
    if (change && !(coding && code?.canStart)) return;
    ask(scope, question.trim(), { retry, change, start });
    field.current?.focus();
  }
  // Nothing starts here. The user still reads what will happen and presses Start.
  function resume() {
    setChanging(scope!, true);
    if (!chat!.draft.trim()) setDraft(scope!, code?.change?.conflicts.length ? "Resolve the conflicts with main." : "Continue the change.");
    field.current?.focus();
  }
  const actions = (entry: Entry) => (
    <Retry entry={entry} chat={chat!} retry={() => send(entry.question, entry, entry.change)}
      edit={() => { setDraft(scope!, entry.question); setChanging(scope!, entry.change); field.current?.focus(); }} />
  );
  const card = code?.change && <ChangeCard task={task} chat={scope!} resume={resume} />;
  const start = chat?.startAfterCreation ?? /^\s*create and start a task:\s*\S/i.test(chat?.draft || "");
  const latest = chat?.entries.at(-1);
  const review = latest?.answer?.closeReview;
  const statusActions = latest && review && item?.team === "Development" && work && chat && scope &&
    !active && !changing && code?.change?.state !== "open" && !latest.change && !latest.analysisOnly &&
    !latest.lost && !latest.refused && latest.recorded && rootRun(latest)?.status === "Finished" &&
    review.id === item.id && review.version === item.version && !item.blocker.trim() &&
    !["Done", "Cancelled", "Blocked"].includes(item.status) && (
    <ChatStatus key={scope} item={item} work={work} answer={evidenceOf(latest)}
      onSaved={(message) => reportStatus(scope, latest, message)}
      followUp={helper.canCreateWork && !chat.draft ? () => {
        setDraft(scope, "Create a follow-up task for " + item.id + " to ");
        field.current?.focus();
      } : undefined} />
  );
  return (
    <aside className="chat" data-mode={developer ? "developer" : "atlas"} aria-label="Chat" tabIndex={-1} ref={panel}
      onFocus={(e) => (focused.current = e.target)} onBlur={() => (focused.current = null)}>
      <div className="task-heading">
        <MessageSquare />
        <h2 title={heading}>{heading || "Chat"}</h2>
        <button aria-label="Close chat" title="Close chat" onClick={close}><X /></button>
      </div>
      {!filterPanel && <div className="chat-switch" role="group" aria-label="Chat mode">
        <button aria-pressed={!developer} onClick={() => setDeveloper(false)}><Network aria-hidden />Atlas</button>
        <button aria-pressed={developer} onClick={() => setDeveloper(true)}><CodeXml aria-hidden />Developer</button>
      </div>}
      <div className="chat-scope" key={developer ? "developer-details" : "atlas-details"}>
        {!filterPanel && <small>{developer ? item ? "Version " + item.version : "No task selected" : "Catalog sequence " + decisionData.sequence}</small>}
        {item && (
          <details className="chat-workspace">
            <summary>Workspace</summary>
            <WorkspaceSummary refs={item.refs} />
            <RecordedWorkspace id={item.id} refs={item.refs} />
            {code?.change?.branch && (
              <p>Live branch for the open code change on this run: <code>{code.change.branch}</code>. This is the
                worktree Git is actually using now, and can differ from the recorded names above.</p>
            )}
          </details>
        )}
        {!filterPanel && helper.state === "ready" && (
          <details>
            <summary>Client: Claude Code</summary>
            <p>Uses your Claude subscription. The question and the {developer ? "task facts" : "catalog facts"} it reads go to Anthropic.{coding && " For a code change, so does the code it reads."}</p>
            <p>Codex is unavailable. {helper.codex?.reason}</p>
          </details>
        )}
        {!filterPanel && others.length > 0 && (
          <details>
            <summary>Other chats ({others.length})</summary>
            <ul>{others.map(([key, other]) => (
              <li key={key}><a href={path(key)}>{title(key, work)}</a>{other.entries.at(-1)!.active && " · Running"}</li>
            ))}</ul>
          </details>
        )}
      </div>
      <div className="chat-thread" ref={thread}>
        {filterPanel ? <div ref={filterPanel} /> : !scope ? (
          <div className="chat-card"><p>{pageItem ? "Open a catalog record to ask about its architecture." : hint} Switch to Developer to request a change.</p></div>
        ) : !count && ready && !card && (
          <div className="chat-card">
            {developer ? <>
              <p>{item ? "Ask about " + name + "." : "Describe a change or open a saved task."} A question creates nothing.
                {helper.canCreateWork && " A request for work creates a task in the backlog. You choose whether to start it."}</p>
              {helper.canCreateWork === false && <p>Chat can't create tasks here. {helper.workReason}</p>}
            </> : <p>Ask about {name}. Chat reads the catalog and changes nothing. Switch to Developer to request a change.</p>}
            <small>Chat stays in this tab until you close or reload it.</small>
          </div>
        )}
        {pending && scope && chat && <div className="chat-card">
          <p>A previous save was interrupted. Retry asks the helper to check it and finish saving any missing work.</p>
          <button disabled={!!blocked(chat)} onClick={() => ask(scope, "Report the previous task save. Do not create new work.",
            { retry: { requestId: pending, continues: "" } })}>Retry</button>
        </div>}
        {!count && card}
        {chat?.entries.map((entry) => (
          <div className="chat-entry" key={entry.id}>
            <div className="chat-said"><span className="chat-hidden">You asked{entry.change && " for a code change"}: </span>{entry.question}</div>
            {!item && scope && !active && rootRun(entry)?.status === "Finished" && entry.recorded &&
              <button onClick={() => { continueChat(scope, rootRun(entry)); field.current?.focus(); }}>
                Continue chat from {rootRun(entry)?.id}
              </button>}
            <RunCard entry={entry} actions={actions(entry)}
              notes={entry.notes && <NotesLine notes={entry.notes} chat={scope!} work={work} />} />
            {entry.work && <CreatedCard entry={entry} {...entry.work} actions={actions(entry)} />}
            {moved(chat.entries, entry) > 0 && <small>The catalog changed since the previous answer, from
              sequence {moved(chat.entries, entry)} to {entry.answer!.sequence}. The earlier answer may be out of date.</small>}
            {entry.answer && <AnswerCard entry={entry} item={item} chat={scope!} work={work} />}
            {chat.notice && entry === chat.entries.at(-1) && <small>{chat.notice}</small>}
            {entry === chat.entries.at(-1) && card}
            {entry.statusNotice && <small>{entry.statusNotice}</small>}
            {entry === latest && statusActions}
          </div>
        ))}
      </div>
      {filterPanel ? null : !ready ? <div className="chat-foot"><Unavailable /></div> : chat && scope && (
        <div className="chat-foot">
          {chat.continues && !chat.entries.some((e) => e.active) && (
            <div className="chat-continues" role="group" aria-label="Continue chat">
              <div className="chat-row">
                <strong>Continuing {chat.continues.id}</strong>
                <button onClick={() => { continueChat(scope); field.current?.focus(); }}>Start new chat</button>
              </div>
              {chat.continues.result && <small>{chat.continues.result}</small>}
            </div>
          )}
          <p className="chat-why" id="chat-why">{why}</p>
          {!changing && scope !== "developer" && <div className="chat-chips" role="group" aria-label="Quick actions">
            {(item ? workActions(item) : [...common, extra[items[scope].kind] || "What does this depend on?"]).map((question) => (
              <button key={question} aria-disabled={!!blocked(chat)} aria-describedby="chat-why"
                onClick={() => send(question)}>{question}</button>
            ))}
          </div>}
          {task && (coding || changing) && (changing || code?.canStart ? (
            <div className="chat-mode">
              <label><input type="checkbox" checked={changing} aria-describedby="chat-mode"
                onChange={(e) => setChanging(scope, e.target.checked)} />Change code</label>
              <small id="chat-mode">{changing && "An agent will work in a separate copy. Nothing reaches main until you approve it."}</small>
            </div>
          ) : code?.reason && !active && <p className="chat-why">Can't change code now. {sentence(code.reason)}</p>)}
          {task && helper.changesCode === false && !changing && helper.changesReason &&
            <p className="chat-why">Can't change code here. {sentence(helper.changesReason)}</p>}
          {developer && helper.canCreateWork && !changing && chat.draft.trim() && <div className="chat-mode">
            <label><input type="checkbox" checked={start} onChange={(e) => setStartAfterCreation(scope, e.target.checked)} />
              Start after creation</label>
            {start && <small>Only one new task. Development starts a separate code change. Architecture starts analysis.</small>}
          </div>}
          <form onSubmit={(e) => {
            e.preventDefault();
            if (why || !chat.draft.trim()) return;
            send(chat.draft, undefined, changing, developer && !!helper.canCreateWork && !changing && start);
            setDraft(scope, "");
            setChanging(scope, false);
          }}>
            <textarea ref={field} rows={2} aria-label={(changing ? "Code change for " : "Question about ") + name} aria-describedby="chat-why"
              placeholder={changing ? "Say what to change" : developer ? helper.canCreateWork ? "Ask or request work" : "Ask about work" : "Ask about the catalog"} value={chat.draft} onChange={(e) => setDraft(scope, e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                e.currentTarget.form!.requestSubmit();
              }} />
            {changing ? <button className="primary" aria-disabled={!!why}>Start change</button>
              : <button className="primary" aria-label="Send" aria-disabled={!!why}><ArrowUp /></button>}
          </form>
        </div>
      )}
      <div className="chat-hidden" aria-live="polite" key={scope}>{said.key === scope ? said.text : ""}</div>
    </aside>
  );
}
