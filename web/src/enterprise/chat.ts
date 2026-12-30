// The local chat helper and the chats kept while this tab is open. Contract: design/CHAT_HELPER.md.
import { useSyncExternalStore } from "react";
import { announceWork, itemOf, objectiveOf, readWork, workChat, type Work, type Workspace } from "./work";

export type Status = "Running" | "Finished" | "Failed" | "Stopped" | "Unknown";
export type Run = {
  id: string;
  parentRunId: string;
  agent: string;
  status: Status;
  startedAt: string;
  model: string;
  result: string;
  activity: string;
  workedOn: { id: string; version: number }[];
  resumed?: boolean;
};
type Step = { from: string; selectedBy: string; change: string };
/** What Atlas returned for one record: today's paths, or what a proposal, release or lost access changes. */
export type Trace = {
  subject: string;
  contract: string;
  status: string;
  /** The release's own sequence, or the one a proposal starts from. */
  sequence: number;
  without: string;
  connections: (Step & { to: string; access: string })[];
  uses: (Step & { path: string[]; before: string[] })[];
  gaps: string[];
  proposals: { key: string; status: string }[];
  truncated: boolean;
};
export type Answer = {
  traces: Trace[];
  closeReview?: { id: string; version: number };
  sequence: number;
  summary: string;
  known: { text: string; refs: string[]; supported: boolean; basis: string }[];
  unknown: string[];
};
export type Created = { id: string; version: number; start?: string; kind: string; title: string; status: string; created: boolean };
type Noted = {
  id: string;
  version: number;
  title: string;
  status: string;
  decisions: string[];
  results: string;
  questions: string[];
};
/** The saved records of an objective that a run started with. */
export type Notes = {
  objective?: Noted & { description: string; criteria: string };
  tasks: (Noted & { latest?: number })[];
  /** The item the chat is on. The run reads it live, so the objective can pin an older version. */
  open?: { id: string; version: number; pinned?: number; cut: boolean };
  truncated: boolean;
  reason: string;
};
/** What one agent did to the code for a task, in a separate copy. A task has at most one that is open. */
export type Change = {
  state: "open" | "merged" | "rejected";
  branch: string;
  /** The version on screen. An action names it, so nothing newer is approved unseen. */
  commit: string;
  running: boolean;
  /** The last run on it. The helper keeps a run going when its page closes. */
  runId: string;
  busy: string;
  error: string;
  files: { path: string; status: string; added: number; removed: number; diff: string; cut: boolean }[];
  hidden: number;
  /** The files behind that number. */
  more: string[];
  /** Files Git ignores. They are only in the separate copy. */
  ignored: string[];
  /** How the last run ended. Empty while one runs, or when the helper was cut off. */
  ended: string;
  checks: { name: string; status: string; detail: string }[];
  unchecked: string[];
  behind: number;
  conflicts: string[];
  unsaved: boolean;
  preview: string;
  canApprove: boolean;
  why: string;
  mergedAs: string;
};
export type Outcome = { summary: string; done: string[]; unfinished: string[] };
export type Action = "approve" | "reject" | "update" | "preview" | "preview-stop";
type Changing = {
  change?: Change;
  canStart: boolean;
  reason: string;
  /** From the last run that finished. */
  outcome?: Outcome;
  sending: boolean;
  /** The run that was asked to stop. */
  stopping?: string;
  problem: string;
  /** Counts what this tab heard, so an older reply cannot replace a newer one. */
  turn: number;
  /** The turn a request in progress was made in, or -1. */
  loading: number;
};
const developerChat = (key: string) => key === "developer" || workChat.test(key);
export type Entry = {
  developer: boolean;
  id: number;
  /** The user asked for a code change, not an answer. */
  change: boolean;
  /** Retry sends the same one, so the helper can find work it already saved. */
  requestId: string;
  continues: string;
  question: string;
  active: boolean;
  stopping: boolean;
  runs: Run[];
  notes?: Notes;
  answer?: Answer;
  statusNotice?: string;
  work?: { items: Created[]; retryable: boolean; error: string; unconfirmed: boolean };
  /** The helper is saving work, so Stop no longer has an effect. */
  saving: boolean;
  /** The helper has not reported the end. Work may have been saved without the page hearing of it. */
  lost: boolean;
  /** Atlas holds this run, so evidence can name it and work can be saved. Empty until the run says so. */
  recorded?: boolean;
  analysisOnly?: boolean;
  evidence?: { state: "saving" | "saved" | "changed" | "failed"; text: string; version?: number };
  refused?: string;
  stopError?: string;
};
export type Chat = {
  changeId?: string;
  id: string;
  /** A saved run the next question resumes. */
  continues?: { id: string; result: string };
  draft: string;
  startAfterCreation?: boolean;
  /** The next message changes code. Only the user turns it on, and sending turns it off. */
  changing: boolean;
  notice: string;
  entries: Entry[];
};
type Client = { available: boolean; reason: string };

export const chats = new Map<string, Chat>();
export let helper: { state: "none" | "checking" | "ready" | "off"; claude?: Client; codex?: Client; canCreateWork?: boolean; workReason?: string; sharesNotes?: boolean; changesCode?: boolean; changesReason?: string } = { state: "none" };
export let said = { key: "", text: "" };
export let linked = false;

const notCarried = "Earlier answers do not carry over to the next question.";
let version = 0;
const listeners = new Set<() => void>();
function changed() {
  version++;
  listeners.forEach((listener) => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const useChat = () => useSyncExternalStore(subscribe, () => version);

/* ---------- connection ---------- */

const saved = "atlas-chat";
const pendingPrefix = saved + "-pending-";
// Only an opaque request ID per scope. Do not save a question, answer or permission to launch.
export function pendingSave(key: string) {
  try {
    const id = sessionStorage.getItem(pendingPrefix + key);
    return id && /^[a-f0-9]{32}$/.test(id) ? id : undefined;
  } catch { return; }
}
function trackSave(key: string, entry: Entry) {
  try {
    const work = entry.work;
    if (work && (!work.retryable || (!work.error && !work.unconfirmed))) {
      if (pendingSave(key) === entry.requestId) sessionStorage.removeItem(pendingPrefix + key);
    } else if (entry.saving || work?.unconfirmed || work?.items.length) {
      sessionStorage.setItem(pendingPrefix + key, entry.requestId);
    }
  } catch { /* With storage off, Retry is available only on this page. */ }
}
let connection: { port: number; token: string } | undefined;
// The connection on which a run reported that it can create work. Its /status can lag behind.
let creates: typeof connection;

function parse(link: string | null) {
  const [, port, token] = /^(\d{1,5})\.([A-Za-z0-9_-]{16,200})$/.exec(link || "") || [];
  return +port > 0 && +port < 65536 ? { port: +port, token } : undefined;
}
// The link is removed from the address, so a reload needs this tab's session storage.
function remember(link?: string) {
  try {
    if (link !== sessionStorage.getItem(saved)) {
      for (const key of Object.keys(sessionStorage)) if (key.startsWith(pendingPrefix)) sessionStorage.removeItem(key);
    }
    if (link) sessionStorage.setItem(saved, link);
    else sessionStorage.removeItem(saved);
  } catch { /* Storage can be blocked. The connection then lasts until a reload. */ }
}

/** Take the helper's link out of the address. Returns true when it named a usable helper. */
export function takeLink(back = "#entities/Platforms") {
  if (!/^#chat(=|$)/.test(location.hash)) return false;
  const link = location.hash.slice(6);
  history.replaceState(null, "", location.pathname + location.search + back);
  const next = parse(link);
  if (!next) return false;
  // A new helper has none of the earlier sessions.
  if (connection?.token !== next.token) {
    for (const chat of chats.values()) if (chat.entries.some((e) => e.answer)) chat.notice = notCarried;
  }
  connection = next;
  linked = true;
  remember(link);
  checkHelper();
  return true;
}

try {
  connection = parse(sessionStorage.getItem(saved));
} catch { /* Blocked storage reads as not connected. */ }

async function call(path: string, body?: object, signal?: AbortSignal) {
  const used = connection!;
  const response = await fetch("http://127.0.0.1:" + used.port + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + used.token,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body && JSON.stringify(body),
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal,
  });
  // The helper makes a new token each time it starts, so this one will never work again.
  if (response.status === 401 && connection === used) {
    connection = undefined;
    remember();
    helper = { state: "none" };
    changed();
  }
  return response;
}

const text = (value: unknown) => (typeof value === "string" ? value : "");
const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);
const client = (value: any): Client => ({ available: value?.available === true, reason: text(value?.reason) });
async function refusal(response: Response) {
  const body = await response.json().catch(() => undefined);
  return text(body?.error) || "The helper answered " + response.status;
}

export async function checkHelper() {
  const used = connection;
  if (!used) return;
  helper = { ...helper, state: helper.state === "ready" ? "ready" : "checking" };
  changed();
  let next: typeof helper = { state: "off" };
  try {
    const response = await call("/status", undefined, AbortSignal.timeout(10000));
    if (response.ok) {
      const { clients, canCreateWork, workReason, sharesNotes, changesCode, changesReason } = await response.json();
      next = {
        state: "ready", claude: client(clients?.claude), codex: client(clients?.codex),
        canCreateWork: canCreateWork === true || creates === used, workReason: text(workReason),
        sharesNotes: sharesNotes === true, changesCode: changesCode === true, changesReason: text(changesReason),
      };
    }
  } catch { /* Not reachable. */ }
  if (connection !== used) return;
  helper = next;
  changed();
}

/* ---------- chats ---------- */

const newId = () =>
  [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");

export function chatFor(key: string) {
  let chat = chats.get(key);
  if (!chat) {
    chats.set(key, (chat = { id: newId(), draft: "", changing: false, notice: "", entries: [] }));
  }
  return chat;
}
export function setDraft(key: string, draft: string) {
  const chat = chatFor(key);
  chat.draft = draft;
  if (!draft) chat.startAfterCreation = undefined;
  changed();
}
export function setStartAfterCreation(key: string, start?: boolean) {
  chatFor(key).startAfterCreation = start;
  changed();
}
export function setChanging(key: string, changing: boolean) {
  chatFor(key).changing = changing;
  changed();
}
/** Resume a saved run with the next question, or start over without one. */
export function continueChat(key: string, run?: { id: string; result: string }) {
  const chat = chatFor(key);
  // The helper keeps one session for each chat, so another session needs another chat.
  chat.id = newId();
  chat.continues = run;
  chat.notice = chat.entries.some((e) => e.answer) ? notCarried : "";
  changed();
}
export function reportStatus(key: string, entry: Entry, message: string) {
  entry.statusNotice = message;
  said = { key, text: message };
  changed();
}

export const rootRun = (entry: Entry) => entry.runs.find((run) => !run.parentRunId);

/** Why this chat cannot take a question now. Empty when it can. */
export function blocked(chat: Chat) {
  if (helper.state === "checking") return "Connecting to the local helper.";
  if (helper.state !== "ready" || !helper.claude?.available) return "Chat is unavailable.";
  const entry = chat.entries.find((entry) => entry.active);
  return entry?.saving ? "New requests are unavailable until the work is saved." : entry
    ? "New requests are unavailable while a run is in progress. Stop it or wait." : "";
}

export const kept = "Any work so far was kept.";
let entries = 0;
export async function ask(key: string, question: string, { retry, change = false, start = false, createdTeam }: {
  retry?: Pick<Entry, "requestId" | "continues">; change?: boolean; start?: boolean; createdTeam?: string;
} = {}) {
  const chat = chatFor(key);
  const developer = developerChat(key);
  if (blocked(chat) || !question || (change && !workChat.test(key))) return;
  const entry: Entry = {
    id: ++entries, developer, change, requestId: retry?.requestId || newId(), continues: change ? "" : retry ? retry.continues : chat.continues?.id || "",
    question, active: true, stopping: false, runs: [],
    lost: true, saving: false, analysisOnly: createdTeam === "Architecture",
  };
  chat.entries.push(entry);
  chat.notice = "";
  if (change) Object.assign(changeFor(itemOf(key)), { outcome: undefined, problem: "" });
  said = { key, text: "Run started." };
  changed();
  const controller = new AbortController();
  // A page kept for the Back button would otherwise hold the run open.
  addEventListener("pagehide", () => controller.abort(), { signal: controller.signal });
  const used = connection;
  try {
    const response = await call("/runs", {
      chatId: change ? (chat.changeId ??= newId()) : chat.id, requestId: entry.requestId, scope: workChat.test(key) ? itemOf(key) : key, question, client: "claude",
      // An older helper refuses a field it does not know.
      ...(helper.sharesNotes && workChat.test(key) && objectiveOf(key) ? { objective: objectiveOf(key) } : {}),
      mode: change ? "change" : developer ? "developer" : "atlas",
      ...(createdTeam ? { createdTeam } : {}),
      ...(entry.continues ? { continuesRunId: entry.continues } : {}),
    }, controller.signal);
    if (response.ok) await read(response, entry, controller, key, used);
    else {
      entry.refused = await refusal(response);
      entry.lost = false;
    }
  } catch { /* Whatever was not reported stays unknown. */ }
  controller.abort();
  // Keep saving set when the connection is lost: the save may have gone through.
  entry.active = entry.stopping = false;
  for (const run of entry.runs) if (run.status === "Running") run.status = "Unknown";
  const status = entry.refused ? "Not started" : rootRun(entry)?.status || "Unknown";
  if (status === "Unknown" || entry.lost) checkHelper();
  // This chat now has its own session. Until then, each new question starts from the saved one.
  if (!change && status === "Finished" && chat.continues?.id === entry.continues) chat.continues = undefined;
  // The helper starts a new session after a failure.
  if (!change && status === "Failed" && chat.entries.some((e) => e.answer)) chat.notice = notCarried;
  said = { key, text: change ? {
    Running: "", Finished: "Run finished. The change is below.", Failed: "Run failed. " + kept, Stopped: "Run stopped. " + kept,
    Unknown: "Connection lost. Run status unknown. " + kept, "Not started": "The run did not start.",
  }[status] : {
    Running: "", Finished: entry.lost ? "Connection lost after the run finished." : "Run finished. The answer is ready." + savedWork(entry, start), Failed: "Run failed.", Stopped: "Run stopped.",
    Unknown: "Connection lost. Run status unknown.", "Not started": "The run did not start.",
  }[status] };
  changed();
  // Show the run on the open task, and any work saved before the connection was lost.
  if (workChat.test(key) || (developer && entry.lost && entry.recorded !== false)) announceWork();
  if (start && !retry && !change && entry.work) {
    const [task] = entry.work.items;
    if (used === connection && entry.work.items.length === 1 && canLaunch(entry, task)) await startCreated(entry, task);
    else {
      chat.notice = "Nothing started. Start after creation needs one confirmed new task.";
      changed();
    }
  }
}

export function canLaunch(entry: Entry, task: Created) {
  return !entry.active && !entry.lost && entry.recorded && rootRun(entry)?.status === "Finished" &&
    entry.work?.items.includes(task) && !entry.work.error && !entry.work.unconfirmed &&
    task.kind === "task" && /^T-[1-9]\d*$/.test(task.id) && task.status === "Backlog" && task.created && task.version === 1;
}

/** The creation run and task must still agree before starting a separate task chat. */
export async function startCreated(entry: Entry, task: Created) {
  if (task.start || !canLaunch(entry, task)) return;
  task.start = "Checking " + task.id + "…";
  changed();
  try {
    const used = connection;
    const board = await readWork();
    const current = board.tasks.find((t) => t.id === task.id);
    const created = board.activity.some((a) => a.item.id === task.id && a.item.version === 1 && a.runId === rootRun(entry)?.id);
    if (!created || !current || current.version !== 1 || current.status !== "Backlog" || current.blocker ||
        current.dependsOn.some((id) => board.tasks.find((t) => t.id === id)?.status !== "Done")) {
      task.start = "Not started. Check the latest task and its prerequisites.";
      return;
    }
    const code = current.team === "Development";
    // A model-authored team must never escalate an Architecture request to code execution.
    if (code && /\barchitecture\b/i.test(entry.question)) {
      task.start = "Not started. This request mentions Architecture, but the task is Development. Review the task before changing code.";
      return;
    }
    if (code ? !helper.changesCode || !await loadChange(task.id) : current.team !== "Architecture") {
      task.start = "Not started. Open the task to check which actions are available.";
      return;
    }
    const chat = chatFor(task.id);
    if (!used || used !== connection || blocked(chat) || chat.entries.length || chat.continues || changingHere(task.id)) {
      task.start = "Not started. Check the helper and the task’s existing chat.";
      return;
    }
    const question = code ? "Implement this task in a separate copy and check the acceptance criteria."
      : "What do the saved task and notes establish? Report findings and gaps without creating any work.";
    task.start = "Start requested. Open the task to follow the run.";
    await ask(task.id, question, { change: code, createdTeam: current.team });
    const launched = chat.entries[0];
    task.start = launched?.refused ? "Not started. " + launched.refused :
      "Task run · " + (rootRun(launched)?.status || "Unknown") + ". Open the task for details.";
  } catch {
    task.start = "Couldn’t confirm the start. Check the task before trying again.";
  } finally {
    changed();
  }
}

function savedWork({ work }: Entry, start: boolean) {
  if (!work) return "";
  const made = work.items.filter((item) => item.created).map((item) => item.id);
  return (made.length ? " Created " + made.join(", ") + (start ? "." : ", not started.") : "") +
    (work.unconfirmed ? " Saving was not confirmed." : work.error ? " Some work was not saved." : "");
}

async function read(response: Response, entry: Entry, controller: AbortController, key: string, used: typeof connection) {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  // The helper sends a heartbeat every second. Longer silence means the connection is gone.
  const silent = () => setTimeout(() => controller.abort(), 20000);
  let timer = silent();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      clearTimeout(timer);
      timer = silent();
      const lines = (buffer + value).split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event.type === "heartbeat") continue;
        apply(event, entry, itemOf(key));
        if (used === connection && entry.developer && !entry.change && (event.type === "work" || event.type === "activity" && entry.saving))
          trackSave(key, entry);
        changed();
        if (event.type === "end") return;
      }
    }
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

const reported = (value: unknown): Status =>
  (["Running", "Finished", "Failed", "Stopped"] as const).find((status) => status === value) || "Unknown";

const noted = (item: any): Noted => ({
  id: text(item?.id), version: Number(item?.version), title: text(item?.title), status: text(item?.status),
  decisions: list(item?.decisions).map(text).filter(Boolean), results: text(item?.results),
  questions: list(item?.questions).map(text).filter(Boolean),
});

function traceOf(value: any): Trace {
  const { contract, status, baseline, sequence, without } = value?.comparison || {};
  const step = (row: any): Step => ({ from: text(row?.from), selectedBy: text(row?.selectedBy), change: text(row?.change) });
  return {
    subject: text(value?.subject), contract: text(contract), status: text(status), sequence: Number(sequence ?? baseline) || 0,
    without: text(without),
    connections: list(value?.connections).map((row) => ({ ...step(row), to: text(row?.to), access: text(row?.access) })),
    uses: list(value?.uses).map((row) => ({
      ...step(row), path: [...list(row?.through).map(text), text(row?.product)], before: list(row?.before).map(text),
    })),
    gaps: [...list(value?.gaps), ...list(value?.issues)].map(text).filter(Boolean), proposals: list(value?.proposals).map((row) => ({ key: text(row?.key), status: text(row?.status) })),
    truncated: value?.truncated === true,
  };
}

function apply(event: any, entry: Entry, item: string) {
  const run = entry.runs.find((r) => r.id === (event.type === "run" ? event.id : event.runId));
  if (event.type === "run") {
    const next: Run = {
      id: text(event.id), parentRunId: text(event.parentRunId), agent: text(event.agent),
      status: reported(event.status), startedAt: text(event.startedAt), model: text(event.model),
      result: text(event.result), activity: run?.activity || "",
      workedOn: list(event.workedOn).map((item) => ({ id: text(item?.id), version: Number(item?.version) })),
      resumed: typeof event.resumed === "boolean" ? event.resumed : run?.resumed,
    };
    if (run) Object.assign(run, next);
    else entry.runs.push(next);
    if (!next.parentRunId) entry.recorded = event.recorded ?? event.canCreateWork;
    if (entry.developer && !entry.change && !entry.analysisOnly && !next.parentRunId && typeof event.canCreateWork === "boolean") {
      creates = event.canCreateWork ? connection : undefined;
      if (helper.canCreateWork !== event.canCreateWork) helper = { ...helper, canCreateWork: event.canCreateWork, workReason: "" };
    }
  } else if (event.type === "activity" && run) {
    run.activity = text(event.text);
    if (entry.developer && !entry.change && !run.parentRunId && run.activity === "Saving to the backlog") entry.saving = true;
  } else if (event.type === "outcome" && entry.change) {
    changeFor(item).outcome = {
      summary: text(event.summary), done: list(event.done).map(text).filter(Boolean),
      unfinished: list(event.unfinished).map(text).filter(Boolean),
    };
  } else if (event.type === "change" && entry.change) {
    const state = changeFor(item);
    state.turn++;
    state.change = changeOf(event.change);
  } else if (event.type === "answer") {
    const review = event.closeReview;
    entry.answer = {
      closeReview: run && run === rootRun(entry) && run.agent === "atlas_orchestrator" &&
        review?.id === item && Number.isSafeInteger(review.version) &&
        run.workedOn.some((w) => w.id === item && w.version === review.version)
        ? { id: item, version: review.version } : undefined,
      sequence: Number(event.sequence),
      summary: text(event.summary),
      known: list(event.known).map((fact) => ({
        text: text(fact?.text), refs: list(fact?.refs).map(text).filter(Boolean), supported: fact?.supported === true,
        basis: text(fact?.basis),
      })),
      unknown: list(event.unknown).map(text).filter(Boolean),
      traces: list(event.traces).map(traceOf),
    };
  } else if (event.type === "notes" && entry.developer && workChat.test(item)) {
    const { objective, open } = event;
    entry.notes = {
      objective: objective ? { ...noted(objective), description: text(objective.description), criteria: text(objective.criteria) } : undefined,
      tasks: list(event.tasks).map((task) => ({ ...noted(task), latest: Number(task?.latest?.version) || undefined })),
      open: open ? { id: text(open.id), version: Number(open.version), pinned: Number(open.pinned) || undefined, cut: open.cut === true } : undefined,
      truncated: event.truncated === true,
      reason: text(event.reason),
    };
  } else if (event.type === "work" && entry.developer && !entry.change) {
    entry.work = {
      retryable: event.retryable !== false,
      items: list(event.items).map((item) => ({
        id: text(item?.id), kind: text(item?.kind), title: text(item?.title), status: text(item?.status),
        created: item?.created === true, version: Number(item?.version),
      })),
      error: text(event.error),
      unconfirmed: event.unconfirmed === true,
    };
    announceWork();
  } else if (event.type === "end") {
    entry.lost = false;
    if (run) Object.assign(run, { status: reported(event.status), result: text(event.result) });
  }
}

export async function stop(entry: Entry) {
  const run = rootRun(entry);
  if (!run || !entry.active || entry.stopping || entry.saving) return;
  entry.stopping = true;
  entry.stopError = "";
  changed();
  let error = "";
  try {
    const response = await call("/runs/" + encodeURIComponent(run.id) + "/stop", {});
    // On success the run's own stream reports the end.
    if (!response.ok) error = await refusal(response);
  } catch {
    error = "The helper did not answer";
  }
  if (entry.saving) {
    entry.stopping = false;
    entry.stopError = "Stop came too late. The run was already saving work.";
    changed();
  } else if (error) {
    entry.stopping = false;
    entry.stopError = "Stop was not confirmed. " + error + ".";
    changed();
  }
}

/* ---------- evidence ---------- */

/** What "Save to evidence" adds. Fixed for each answer, so what is shown is what is saved. */
export function evidenceOf(entry: Entry) {
  const run = rootRun(entry);
  const at = new Date(run?.startedAt || "");
  if (!run || isNaN(+at) || !entry.answer?.summary) return "";
  // Quoted, so a line such as "Decision: ..." in an answer never becomes a decision other chats are given.
  const quoted = entry.answer.summary.split(/\r\n?|[\n\v\f\x1c-\x1e\x85\u2028\u2029]/).map((line) => "> " + line).join("\n");
  return at.toLocaleDateString("en-CA") + " · Chat answer from " + run.id + "\n" + quoted;
}

export async function saveEvidence(key: string, entry: Entry, item: Work) {
  const added = evidenceOf(entry);
  if (!added || entry.evidence?.state === "saving" || entry.evidence?.state === "saved") return;
  const run = rootRun(entry)!;
  // One ID for each answer, so Atlas itself refuses to add it twice.
  const requestId = "chat-evidence-" + run.id;
  entry.evidence = { state: "saving", text: "" };
  changed();
  let work: Workspace | undefined;
  try {
    const response = await fetch("/api/work", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requestId, actor: "Explorer", kind: item.id.startsWith("OBJ-") ? "objective" : "task", expected: item.version,
        summary: "Saved a chat answer as evidence", runId: run.id,
        item: { id: item.id, evidence: (item.evidence.trim() ? item.evidence + "\n\n" : "") + added },
      }),
    });
    const result = await response.json();
    if (response.ok) work = result;
    else if (response.status === 409) work = await readWork();
    if (work) {
      const event = work.activity.find((a) => a.requestId === requestId);
      const now = [...work.tasks, ...work.objectives].find((w) => w.id === item.id);
      if (!event && response.ok) throw Error();
      entry.evidence = event ? { state: "saved", text: "Saved to " + item.id + " as v" + event.item.version + ".", version: event.item.version }
        : { state: "changed", text: item.id + " changed to v" + now?.version + ", so nothing was saved. Review it, then save again." };
    } else entry.evidence = { state: "failed", text: "Not saved. " + (text(result?.error) || "Atlas answered " + response.status) + "." };
  } catch {
    entry.evidence = { state: "failed", text: "The save was not confirmed. Save again to check. It is added only once." };
  }
  said = { key, text: entry.evidence.text };
  changed();
  if (work) announceWork(work);
}

/* ---------- notes ---------- */

/** The last attempt to move an objective to a newer version of a task, by "OBJ-1/T-2". */
export const adoptions = new Map<string, { busy: boolean; done: boolean; text: string }>();

/** Point one link of an objective at the task's current version. The objective's other fields and links stay. */
export async function adopt(key: string, objective: Work, task: Work) {
  const id = objective.id + "/" + task.id;
  const before = objective.links.find((link) => link.taskId === task.id);
  if (!before || before.version >= task.version || adoptions.get(id)?.busy) return;
  // The same change to the same version always has the same ID, so Atlas applies it once.
  const requestId = ["chat-link", objective.id, "v" + objective.version, task.id, "v" + task.version].join("-");
  adoptions.set(id, { busy: true, done: false, text: "" });
  changed();
  let work: Workspace | undefined;
  let done = false;
  let result = "The change was not confirmed. Try again to check. It is made only once.";
  try {
    const response = await fetch("/api/work", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requestId, actor: "Explorer", kind: "objective", expected: objective.version,
        summary: "Use " + task.id + " at v" + task.version + " instead of v" + before.version,
        item: {
          id: objective.id,
          links: objective.links.map((link) => (link === before ? { ...link, version: task.version } : link)),
        },
      }),
    });
    const body = await response.json();
    if (response.ok) {
      if (!(body as Workspace).activity.some((a) => a.requestId === requestId)) throw Error();
      work = body;
      done = true;
      result = objective.id + " now uses " + task.id + " at v" + task.version + " instead of v" + before.version +
        ", including every change in between.";
    } else if (response.status === 409) {
      work = await readWork();
      const now = work.objectives.find((o) => o.id === objective.id);
      result = objective.id + " changed to v" + now?.version + ", so this was not applied. Review it, then try again.";
    } else result = "Not changed. " + (text(body?.error) || "Atlas answered " + response.status) + ".";
  } catch { /* The result already says it was not confirmed. */ }
  adoptions.set(id, { busy: false, done, text: result });
  said = { key, text: result };
  changed();
  if (work) announceWork(work);
}

/* ---------- code changes ---------- */

/** By task, because a task has one change whichever chat it was asked for in. */
export const changes = new Map<string, Changing>();
function changeFor(task: string) {
  let state = changes.get(task);
  if (!state) changes.set(task, (state = { canStart: false, reason: "", sending: false, problem: "", turn: 0, loading: -1 }));
  return state;
}
/** A run in this tab reports its own progress, so nothing needs to ask for it. */
export const changingHere = (task: string) =>
  [...chats].some(([key, chat]) => itemOf(key) === task && chat.entries.some((e) => e.active && e.change));

function changeOf(value: any): Change | undefined {
  if (!value || !["open", "merged", "rejected"].includes(value.state)) return undefined;
  return {
    state: value.state, branch: text(value.branch), commit: text(value.commit), running: value.running === true, runId: text(value.runId),
    busy: text(value.busy), error: text(value.error),
    files: list(value.files).map((file) => ({
      path: text(file?.path), status: text(file?.status), added: Number(file?.added) || 0, removed: Number(file?.removed) || 0,
      diff: text(file?.diff), cut: file?.cut === true,
    })),
    hidden: Number(value.hidden) || 0, more: list(value.more).map(text), ignored: list(value.ignored).map(text), ended: text(value.ended),
    checks: list(value.checks).map((check) => ({ name: text(check?.name), status: text(check?.status), detail: text(check?.detail) })),
    unchecked: list(value.unchecked).map(text).filter(Boolean),
    behind: Number(value.behind) || 0, conflicts: list(value.conflicts).map(text).filter(Boolean), unsaved: value.unsaved === true,
    preview: text(value.preview?.url), canApprove: value.canApprove === true, why: text(value.why), mergedAs: text(value.mergedAs),
  };
}

/** Store what the helper reports, and say what finished since the last report. */
function settle(key: string, next?: Change, acted = false) {
  const state = changeFor(itemOf(key));
  const before = state.change;
  state.change = next;
  if (!before || !next) return;
  const moved = before.state !== next.state;
  if (moved && next.state === "merged") announceWork();
  if (next.busy) {
    if (next.busy !== before.busy) said = { key, text: next.busy + "." };
  } else if (moved) {
    said = { key, text: next.state === "merged" ? "Approved. The change is on local main. It was not pushed."
      : next.state === "rejected" ? "Rejected. Main did not change. The branch was kept." : "A new change was started." };
  } else if (before.running && !next.running) {
    said = { key, text: "The agent is no longer working on the change. It is below." };
  } else if (acted || before.busy) {
    said = { key, text: next.error || (next.preview && !before.preview ? "The preview is ready."
      : before.preview && !next.preview ? "The preview was stopped." : "The change is up to date on this page.") };
  }
}

export async function loadChange(key: string) {
  const task = itemOf(key);
  const state = changeFor(task);
  if (!connection || state.loading === state.turn) return;
  const turn = state.turn;
  state.loading = turn;
  try {
    const response = await call("/changes/" + task, undefined, AbortSignal.timeout(10000));
    const body = response.ok ? await response.json() : undefined;
    if (state.turn !== turn) return;
    if (body) {
      state.canStart = body.canStart === true;
      state.reason = text(body.reason);
      const told = body.change?.outcome;
      if (told) state.outcome = { summary: text(told.summary), done: list(told.done).map(text), unfinished: list(told.unfinished).map(text) };
      settle(key, changeOf(body.change));
      return state.canStart && !body.change;
    } else if (response.status !== 401) {
      state.canStart = false;
      state.reason = "The change could not be read. " + await refusal(response) + ".";
    }
  } catch {
    checkHelper();
  } finally {
    if (state.loading === turn) state.loading = -1;
    changed();
  }
}

/** Ask the helper to act on the version of the change that is on screen. */
export async function act(key: string, action: Action, commit: string) {
  const state = changeFor(itemOf(key));
  if (state.sending) return;
  state.sending = true;
  state.problem = "";
  state.turn++;
  changed();
  try {
    const response = await call("/changes/" + itemOf(key) + "/" + action, { commit }, AbortSignal.timeout(20000));
    if (response.ok) settle(key, changeOf((await response.json()).change), true);
    else state.problem = (await refusal(response)).replace(/\.?$/, ".");
  } catch {
    state.problem = "The helper did not answer, so this may or may not have been done.";
  }
  state.sending = false;
  state.turn++;
  if (state.problem) said = { key, text: state.problem };
  changed();
  loadChange(key);
}

/** Stop a run that this tab does not follow, such as one started before a reload. */
export async function stopChange(key: string, runId: string) {
  const state = changeFor(itemOf(key));
  if (state.stopping === runId) return;
  state.stopping = runId;
  state.problem = "";
  changed();
  let error = "";
  try {
    const response = await call("/runs/" + encodeURIComponent(runId) + "/stop", {});
    if (!response.ok) error = await refusal(response);
  } catch {
    error = "The helper did not answer";
  }
  if (error) {
    state.stopping = undefined;
    state.problem = "Stop was not confirmed. " + error + ".";
    said = { key, text: state.problem };
  }
  state.turn++;
  changed();
  loadChange(key);
}
