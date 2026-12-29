import { useEffect, useLayoutEffect, useRef } from "react";
import { ArrowUp, Check, CircleAlert, LoaderCircle, MessageSquare, Square, Unplug, X } from "lucide-react";
import { decisionData, items } from "./start";
import { entityPath, nameOf } from "./entity-path";
import {
  ask, blocked, chatFor, chats, checkHelper, helper, rootRun, said, setDraft, stop, useChat,
  type Answer, type Chat, type Entry, type Run,
} from "./chat";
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
const known = (key: string) => Object.hasOwn(items, key);
const title = (key: string) => {
  const { kind, name, version } = items[key];
  return kind + " · " + name + (version ? " · v" + version : "");
};
const tooLong = (question: string) => new TextEncoder().encode(question).length > 4096;

const icons = { Running: LoaderCircle, Finished: Check, Failed: CircleAlert, Stopped: Square, Unknown: Unplug };
const colors: Record<string, string> = { Running: "In progress", Finished: "Done", Failed: "Blocked" };
function Badge({ status }: { status: Run["status"] }) {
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

function RunCard({ entry, chat, retry, edit }: { entry: Entry; chat: Chat; retry: () => void; edit: () => void }) {
  const run = rootRun(entry);
  const specialists = entry.runs.filter((r) => r.parentRunId);
  const last = chat.entries.at(-1) === entry;
  const status = run?.status || (entry.active ? "Running" : "Unknown");
  const why = blocked(chat);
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
        : status !== "Finished" && <p>{run ? progress(run) : "Starting"}</p>}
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
      {entry.stopError && <p className="work-warning"><CircleAlert />{entry.stopError}</p>}
      {entry.active && run && (
        <div className="chat-row chat-actions">
          <button aria-disabled={entry.stopping} onClick={() => stop(entry)}>
            <Square />{entry.stopping ? "Stopping…" : "Stop run"}
          </button>
        </div>
      )}
      {!entry.active && last && !entry.answer && (
        <div className="chat-row chat-actions">
          <button aria-disabled={!!why} onClick={() => !why && retry()}>Retry</button>
          <button onClick={edit}>Edit request</button>
        </div>
      )}
    </div>
  );
}

function AnswerCard({ answer }: { answer: Answer }) {
  return (
    <div className="chat-card" role="group" aria-label="Answer">
      {answer.summary && <p className="chat-summary">{answer.summary}</p>}
      <h3>Known</h3>
      {answer.known.length ? (
        <ul>
          {answer.known.map((fact, i) => (
            <li key={i}>
              {fact.text}
              {fact.supported && fact.refs.length ? (
                <small>{fact.refs.map((ref, j) => (
                  <span key={ref}>{j > 0 && ", "}{known(ref) ? <a href={entityPath(ref)}>{nameOf(ref)}</a> : ref}</span>
                ))}</small>
              ) : <small className="chat-unsupported">Unsupported. No catalog record backs this.</small>}
            </li>
          ))}
        </ul>
      ) : <p>No facts were returned.</p>}
      <h3>Unknown</h3>
      {answer.unknown.length ? <ul>{answer.unknown.map((gap, i) => <li key={i}>{gap}</li>)}</ul>
        : <p>No unknowns were listed.</p>}
      <small>
        Catalog sequence {answer.sequence}
        {answer.sequence !== decisionData.sequence && ". This page shows sequence " + decisionData.sequence}
      </small>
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

export function ChatPanel({ scope, close }: { scope?: string; close: () => void }) {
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
  function send(question: string) {
    if (!scope || blocked(chatFor(scope)) || !question.trim() || tooLong(question)) return;
    ask(scope, question.trim());
    field.current?.focus();
  }
  return (
    <aside className="chat" aria-label="Chat" tabIndex={-1} ref={panel}
      onFocus={(e) => (focused.current = e.target)} onBlur={() => (focused.current = null)}>
      <div className="task-heading">
        <MessageSquare />
        <h2 title={scope && title(scope)}>{scope ? title(scope) : "Chat"}</h2>
        <button aria-label="Close chat" title="Close chat" onClick={close}><X /></button>
      </div>
      <div className="chat-scope">
        <small>Catalog sequence {decisionData.sequence}</small>
        {helper.state === "ready" && (
          <details>
            <summary>Client: Claude Code</summary>
            <p>Uses your Claude subscription. The question and the catalog facts it reads go to Anthropic.</p>
            <p>Codex is unavailable. {helper.codex?.reason}</p>
          </details>
        )}
        {others.length > 0 && (
          <details>
            <summary>Other chats ({others.length})</summary>
            <ul>{others.map(([key, other]) => (
              <li key={key}><a href={entityPath(key)}>{title(key)}</a>{other.entries.at(-1)!.active && " · Running"}</li>
            ))}</ul>
          </details>
        )}
      </div>
      <div className="chat-thread" ref={thread}>
        {!scope ? (
          <div className="chat-card"><p>Open a record, such as a platform or application, to ask about it.</p></div>
        ) : !count && ready && (
          <div className="chat-card">
            <p>Ask about {items[scope].name}. Chat reads the catalog and changes nothing. It is kept until you close or reload this tab.</p>
          </div>
        )}
        {chat?.entries.map((entry) => (
          <div className="chat-entry" key={entry.id}>
            <div className="chat-said"><span className="chat-hidden">You asked: </span>{entry.question}</div>
            <RunCard entry={entry} chat={chat} retry={() => send(entry.question)}
              edit={() => { setDraft(scope!, entry.question); field.current?.focus(); }} />
            {entry.answer && <AnswerCard answer={entry.answer} />}
            {chat.notice && entry === chat.entries.at(-1) && <small>{chat.notice}</small>}
          </div>
        ))}
      </div>
      {!ready ? <div className="chat-foot"><Unavailable /></div> : chat && scope && (
        <div className="chat-foot">
          <p className="chat-why" id="chat-why">{why}</p>
          <div className="chat-chips" role="group" aria-label="Quick actions">
            {[...common, extra[items[scope].kind] || "What does this depend on?"].map((question) => (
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
            <textarea ref={field} rows={2} aria-label={"Question about " + items[scope].name} aria-describedby="chat-why"
              placeholder="Ask a question" value={chat.draft} onChange={(e) => setDraft(scope, e.target.value)}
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
