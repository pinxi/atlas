import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { ArrowUp, Check, CircleAlert, LoaderCircle, MessageSquare, Square, Unplug, X } from "lucide-react";
import { decisionData, items } from "./start";
import { entityPath, nameOf } from "./entity-path";
import {
  adopt, adoptions, ask, blocked, chatFor, chats, checkHelper, continueChat, evidenceOf, helper, rootRun, said, saveEvidence, setDraft,
  stop, useChat, type Chat, type Created, type Entry, type Notes, type Run,
} from "./chat";
import { itemOf, objectiveOf, workChat, workId, workPath, type Work, type Workspace } from "./work";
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
      <button aria-disabled={!!why} onClick={() => !why && retry()}>Retry</button>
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
        <strong>{run?.agent || "atlas_orchestrator"}</strong>
        {entry.refused ? <span className="work-state" data-status="Blocked">Not started</span> : <Badge status={status} />}
      </div>
      <small>Orchestrator · Claude Code{run && started(run)}</small>
      {entry.refused ? <p className="work-warning"><CircleAlert />{entry.refused}</p>
        : status === "Failed" ? <p className="work-warning"><CircleAlert />{run?.result || "No reason was reported"}. No answer was produced.</p>
        : status === "Unknown" ? <p>The connection to the helper was lost{run ? "" : " before a run was reported"}. The run may have
          ended without an answer. {run && progress(run)}</p>
        : status === "Finished" ? entry.lost && !entry.active && <p>The connection to the helper was lost after the run finished.</p>
        : <p>{run ? progress(run) : "Starting"}</p>}
      {!entry.active && entry.lost && entry.recorded !== false && !entry.work && <p>{maybeSaved(entry)}</p>}
      {entry.continues && run?.resumed !== undefined && (
        <small>{run.resumed ? "Continued from " + entry.continues + "."
          : "This started without the session for " + entry.continues + ". It is not on this computer, or it used another objective's notes."}</small>
      )}
      {!entry.continues && run?.resumed === false && (
        <small>Earlier answers did not carry over. They used another objective's notes, or their session is gone.</small>
      )}
      {specialists.length > 0 && (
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
      {(!entry.answer || (entry.lost && !entry.work)) && actions}
    </div>
  );
}

function CreatedCard({ items, error, unconfirmed, actions }: {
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
              {!item.created && (error || unconfirmed || list.some((other) => other.created)) && <small>Already created by this request</small>}
            </li>
          ))}
        </ul>
      )}
      {list.length > 0 && list.every((item) => item.status === "Backlog") &&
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
                    <span key={ref}>{j > 0 && ", "}{known(ref) || workId.test(ref) ? <a href={path(ref)}>{nameOf(ref)}</a> : ref}</span>
                  ))}</small>
                ) : fact.basis !== "work" && <small className="chat-unsupported">Unsupported. No {item ? "work item or " : ""}catalog record backs this.</small>}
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
        {item && read && "Read " + item.id + " at v" + read + (read !== item.version ? ". It is now v" + item.version : "") + " · "}
        Catalog sequence {answer.sequence}
        {answer.sequence !== decisionData.sequence && ". This page shows sequence " + decisionData.sequence}
      </small>
      {item && <EvidenceSave entry={entry} item={item} chat={chat} work={work} />}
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
      <p>It opens a connected Atlas page. Everything else in Atlas works without it.</p>
      {state === "off" && <button onClick={checkHelper}>Check again</button>}
    </>
  );
}

export function ChatToggle({ open }: { open: () => void }) {
  useChat();
  return (
    <button className="chat-toggle" aria-label="Open chat" onClick={open}>
      <MessageSquare />Chat{(helper.state === "none" || helper.state === "off") && <small>Off</small>}
    </button>
  );
}

export function ChatPanel({ scope, item, work, hint, close }: {
  scope?: string; item?: Work; work?: Workspace; hint: string; close: () => void;
}) {
  useChat();
  const panel = useRef<HTMLElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const focused = useRef<Element | null>(null);
  const chat = scope ? chatFor(scope) : undefined;
  const why = chat ? blocked(chat) || (tooLong(chat.draft) ? "Shorten the question to 4 KiB." : "") : "";
  const ready = helper.state === "checking" || (helper.state === "ready" && helper.claude?.available);
  const others = [...chats].filter(([key, other]) => key !== scope && other.entries.length);
  const count = chat?.entries.length;
  const heading = scope && title(scope, work);
  const name = item ? item.id : scope && items[scope].name;

  useEffect(() => { checkHelper(); }, []);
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
  function send(question: string, retry?: Entry) {
    if (!scope || blocked(chatFor(scope)) || !question.trim() || tooLong(question)) return;
    ask(scope, question.trim(), retry);
    field.current?.focus();
  }
  const actions = (entry: Entry) => (
    <Retry entry={entry} chat={chat!} retry={() => send(entry.question, entry)}
      edit={() => { setDraft(scope!, entry.question); field.current?.focus(); }} />
  );
  return (
    <aside className="chat" aria-label="Chat" tabIndex={-1} ref={panel}
      onFocus={(e) => (focused.current = e.target)} onBlur={() => (focused.current = null)}>
      <div className="task-heading">
        <MessageSquare />
        <h2 title={heading}>{heading || "Chat"}</h2>
        <button aria-label="Close chat" title="Close chat" onClick={close}><X /></button>
      </div>
      <div className="chat-scope">
        <small>{item && "Version " + item.version + " · "}Catalog sequence {decisionData.sequence}</small>
        {helper.state === "ready" && (
          <details>
            <summary>Client: Claude Code</summary>
            <p>Uses your Claude subscription. The question and the {helper.canCreateWork || item ? "catalog and task facts" : "catalog facts"} it reads go to Anthropic.</p>
            <p>Codex is unavailable. {helper.codex?.reason}</p>
          </details>
        )}
        {others.length > 0 && (
          <details>
            <summary>Other chats ({others.length})</summary>
            <ul>{others.map(([key, other]) => (
              <li key={key}><a href={path(key)}>{title(key, work)}</a>{other.entries.at(-1)!.active && " · Running"}</li>
            ))}</ul>
          </details>
        )}
      </div>
      <div className="chat-thread" ref={thread}>
        {!scope ? (
          <div className="chat-card"><p>{hint}</p></div>
        ) : !count && ready && (
          <div className="chat-card">
            {helper.canCreateWork ? (
              <p>Ask about {name}, or ask for work. A question creates nothing. A request for work creates a task in the
                backlog that isn't started. This chat is kept until you close or reload this tab.</p>
            ) : <p>Ask about {name}. Chat reads the catalog and changes nothing. It is kept until you close or reload this tab.</p>}
            {helper.canCreateWork === false && <p>Chat can't create tasks here. {helper.workReason}</p>}
          </div>
        )}
        {chat?.entries.map((entry) => (
          <div className="chat-entry" key={entry.id}>
            <div className="chat-said"><span className="chat-hidden">You asked: </span>{entry.question}</div>
            <RunCard entry={entry} actions={actions(entry)}
              notes={entry.notes && <NotesLine notes={entry.notes} chat={scope!} work={work} />} />
            {entry.work && <CreatedCard {...entry.work} actions={actions(entry)} />}
            {entry.answer && <AnswerCard entry={entry} item={item} chat={scope!} work={work} />}
            {chat.notice && entry === chat.entries.at(-1) && <small>{chat.notice}</small>}
          </div>
        ))}
      </div>
      {!ready ? <div className="chat-foot"><Unavailable /></div> : chat && scope && (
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
          <div className="chat-chips" role="group" aria-label="Quick actions">
            {(item ? workActions(item) : [...common, extra[items[scope].kind] || "What does this depend on?"]).map((question) => (
              <button key={question} aria-disabled={!!blocked(chat)} aria-describedby="chat-why"
                onClick={() => send(question)}>{question}</button>
            ))}
          </div>
          <form onSubmit={(e) => {
            e.preventDefault();
            if (why || !chat.draft.trim()) return;
            send(chat.draft);
            setDraft(scope, "");
          }}>
            <textarea ref={field} rows={2} aria-label={"Question about " + name} aria-describedby="chat-why"
              placeholder={helper.canCreateWork ? "Ask or request work" : "Ask a question"} value={chat.draft} onChange={(e) => setDraft(scope, e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                e.currentTarget.form!.requestSubmit();
              }} />
            <button className="primary" aria-label="Send" aria-disabled={!!why}><ArrowUp /></button>
          </form>
        </div>
      )}
      <div className="chat-hidden" aria-live="polite" key={scope}>{said.key === scope ? said.text : ""}</div>
    </aside>
  );
}
