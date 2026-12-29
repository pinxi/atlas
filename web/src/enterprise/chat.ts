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
export type Answer = {
  sequence: number;
  summary: string;
  known: { text: string; refs: string[]; supported: boolean; basis: string }[];
  unknown: string[];
};
export type Created = { id: string; kind: string; title: string; status: string; created: boolean };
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
export type Entry = {
  id: number;
  /** Retry sends the same one, so the helper can find work it already saved. */
  requestId: string;
  continues: string;
  question: string;
  active: boolean;
  stopping: boolean;
  runs: Run[];
  notes?: Notes;
  answer?: Answer;
  work?: { items: Created[]; error: string; unconfirmed: boolean };
  /** The helper is saving work, so Stop no longer has an effect. */
  saving: boolean;
  /** The helper has not reported the end. Work may have been saved without the page hearing of it. */
  lost: boolean;
  /** Atlas holds this run, so evidence can name it and work can be saved. Empty until the run says so. */
  recorded?: boolean;
  evidence?: { state: "saving" | "saved" | "changed" | "failed"; text: string; version?: number };
  refused?: string;
  stopError?: string;
};
export type Chat = {
  id: string;
  /** A saved run the next question resumes. */
  continues?: { id: string; result: string };
  draft: string;
  notice: string;
  entries: Entry[];
};
type Client = { available: boolean; reason: string };

export const chats = new Map<string, Chat>();
export let helper: { state: "none" | "checking" | "ready" | "off"; claude?: Client; codex?: Client; canCreateWork?: boolean; workReason?: string; sharesNotes?: boolean } = { state: "none" };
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
      const { clients, canCreateWork, workReason, sharesNotes } = await response.json();
      next = {
        state: "ready", claude: client(clients?.claude), codex: client(clients?.codex),
        canCreateWork: canCreateWork === true || creates === used, workReason: text(workReason),
        sharesNotes: sharesNotes === true,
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
    chats.set(key, (chat = { id: newId(), draft: "", notice: "", entries: [] }));
  }
  return chat;
}
export function setDraft(key: string, draft: string) {
  chatFor(key).draft = draft;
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
export const rootRun = (entry: Entry) => entry.runs.find((run) => !run.parentRunId);

/** Why this chat cannot take a question now. Empty when it can. */
export function blocked(chat: Chat) {
  if (helper.state === "checking") return "Connecting to the local helper.";
  if (helper.state !== "ready" || !helper.claude?.available) return "Chat is unavailable.";
  const entry = chat.entries.find((entry) => entry.active);
  return entry?.saving ? "New requests are unavailable until the work is saved." : entry
    ? "New requests are unavailable while a run is in progress. Stop it or wait." : "";
}

let entries = 0;
export async function ask(key: string, question: string, retry?: Entry) {
  const chat = chatFor(key);
  if (blocked(chat) || !question) return;
  const entry: Entry = {
    id: ++entries, requestId: retry?.requestId || newId(), continues: retry ? retry.continues : chat.continues?.id || "",
    question, active: true, stopping: false, runs: [],
    lost: true, saving: false,
  };
  chat.entries.push(entry);
  chat.notice = "";
  said = { key, text: "Run started." };
  changed();
  const controller = new AbortController();
  // A page kept for the Back button would otherwise hold the run open.
  addEventListener("pagehide", () => controller.abort(), { signal: controller.signal });
  try {
    const response = await call("/runs", {
      chatId: chat.id, requestId: entry.requestId, scope: workChat.test(key) ? itemOf(key) : key, question, client: "claude",
      // An older helper refuses a field it does not know.
      ...(helper.sharesNotes && workChat.test(key) && objectiveOf(key) ? { objective: objectiveOf(key) } : {}),
      ...(entry.continues ? { continuesRunId: entry.continues } : {}),
    }, controller.signal);
    if (response.ok) await read(response, entry, controller);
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
  if (status === "Finished" && chat.continues?.id === entry.continues) chat.continues = undefined;
  // The helper starts a new session after a failure.
  if (status === "Failed" && chat.entries.some((e) => e.answer)) chat.notice = notCarried;
  said = { key, text: {
    Running: "", Finished: entry.lost ? "Connection lost after the run finished." : "Run finished. The answer is ready." + savedWork(entry), Failed: "Run failed.", Stopped: "Run stopped.",
    Unknown: "Connection lost. Run status unknown.", "Not started": "The run did not start.",
  }[status] };
  changed();
  // Show the run on the open task, and any work saved before the connection was lost.
  if (workChat.test(key) || (entry.lost && entry.recorded !== false)) announceWork();
}

function savedWork({ work }: Entry) {
  if (!work) return "";
  const made = work.items.filter((item) => item.created).map((item) => item.id);
  return (made.length ? " Created " + made.join(", ") + ", not started." : "") +
    (work.unconfirmed ? " Saving was not confirmed." : work.error ? " Some work was not saved." : "");
}

async function read(response: Response, entry: Entry, controller: AbortController) {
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
        apply(event, entry);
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

function apply(event: any, entry: Entry) {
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
    if (!next.parentRunId && typeof event.canCreateWork === "boolean") {
      entry.recorded = event.canCreateWork;
      creates = event.canCreateWork ? connection : undefined;
      if (helper.canCreateWork !== event.canCreateWork) helper = { ...helper, canCreateWork: event.canCreateWork, workReason: "" };
    }
  } else if (event.type === "activity" && run) {
    run.activity = text(event.text);
    if (!run.parentRunId && run.activity === "Saving to the backlog") entry.saving = true;
  } else if (event.type === "answer") {
    entry.answer = {
      sequence: Number(event.sequence),
      summary: text(event.summary),
      known: list(event.known).map((fact) => ({
        text: text(fact?.text), refs: list(fact?.refs).map(text).filter(Boolean), supported: fact?.supported === true,
        basis: text(fact?.basis),
      })),
      unknown: list(event.unknown).map(text).filter(Boolean),
    };
  } else if (event.type === "notes") {
    const { objective, open } = event;
    entry.notes = {
      objective: objective ? { ...noted(objective), description: text(objective.description), criteria: text(objective.criteria) } : undefined,
      tasks: list(event.tasks).map((task) => ({ ...noted(task), latest: Number(task?.latest?.version) || undefined })),
      open: open ? { id: text(open.id), version: Number(open.version), pinned: Number(open.pinned) || undefined, cut: open.cut === true } : undefined,
      truncated: event.truncated === true,
      reason: text(event.reason),
    };
  } else if (event.type === "work") {
    entry.work = {
      items: list(event.items).map((item) => ({
        id: text(item?.id), kind: text(item?.kind), title: text(item?.title), status: text(item?.status),
        created: item?.created === true,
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
