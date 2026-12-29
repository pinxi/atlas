// The local chat helper and the chats kept while this tab is open. Contract: design/CHAT_HELPER.md.
import { useSyncExternalStore } from "react";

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
};
export type Answer = {
  sequence: number;
  summary: string;
  known: { text: string; refs: string[]; supported: boolean }[];
  unknown: string[];
};
export type Entry = {
  id: number;
  question: string;
  active: boolean;
  stopping: boolean;
  runs: Run[];
  answer?: Answer;
  refused?: string;
  stopError?: string;
};
export type Chat = { id: string; draft: string; notice: string; entries: Entry[] };
type Client = { available: boolean; reason: string };

export const chats = new Map<string, Chat>();
export let helper: { state: "none" | "checking" | "ready" | "off"; claude?: Client; codex?: Client } = { state: "none" };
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
      const { clients } = await response.json();
      next = { state: "ready", claude: client(clients?.claude), codex: client(clients?.codex) };
    }
  } catch { /* Not reachable. */ }
  if (connection !== used) return;
  helper = next;
  changed();
}

/* ---------- chats ---------- */

export function chatFor(key: string) {
  let chat = chats.get(key);
  if (!chat) {
    const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    chats.set(key, (chat = { id, draft: "", notice: "", entries: [] }));
  }
  return chat;
}
export function setDraft(key: string, draft: string) {
  chatFor(key).draft = draft;
  changed();
}
export const rootRun = (entry: Entry) => entry.runs.find((run) => !run.parentRunId);

/** Why this chat cannot take a question now. Empty when it can. */
export function blocked(chat: Chat) {
  if (helper.state === "checking") return "Connecting to the local helper.";
  if (helper.state !== "ready" || !helper.claude?.available) return "Chat is unavailable.";
  return chat.entries.some((entry) => entry.active)
    ? "New requests are unavailable while a run is in progress. Stop it or wait." : "";
}

let entries = 0;
export async function ask(key: string, question: string) {
  const chat = chatFor(key);
  if (blocked(chat) || !question) return;
  const entry: Entry = { id: ++entries, question, active: true, stopping: false, runs: [] };
  chat.entries.push(entry);
  chat.notice = "";
  said = { key, text: "Run started." };
  changed();
  const controller = new AbortController();
  // A page kept for the Back button would otherwise hold the run open.
  addEventListener("pagehide", () => controller.abort(), { signal: controller.signal });
  try {
    const response = await call("/runs", { chatId: chat.id, scope: key, question, client: "claude" }, controller.signal);
    if (response.ok) await read(response, entry, controller);
    else entry.refused = await refusal(response);
  } catch { /* Whatever was not reported stays unknown. */ }
  controller.abort();
  entry.active = entry.stopping = false;
  for (const run of entry.runs) if (run.status === "Running") run.status = "Unknown";
  const status = entry.refused ? "Not started" : rootRun(entry)?.status || "Unknown";
  if (status === "Unknown") checkHelper();
  // The helper starts a new session after a failure.
  if (status === "Failed" && chat.entries.some((e) => e.answer)) chat.notice = notCarried;
  said = { key, text: {
    Running: "", Finished: "Run finished. The answer is ready.", Failed: "Run failed.", Stopped: "Run stopped.",
    Unknown: "Connection lost. Run status unknown.", "Not started": "The run did not start.",
  }[status] };
  changed();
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

function apply(event: any, entry: Entry) {
  const run = entry.runs.find((r) => r.id === (event.type === "run" ? event.id : event.runId));
  if (event.type === "run") {
    const next: Run = {
      id: text(event.id), parentRunId: text(event.parentRunId), agent: text(event.agent),
      status: reported(event.status), startedAt: text(event.startedAt), model: text(event.model),
      result: text(event.result), activity: run?.activity || "",
    };
    if (run) Object.assign(run, next);
    else entry.runs.push(next);
  } else if (event.type === "activity" && run) {
    run.activity = text(event.text);
  } else if (event.type === "answer") {
    entry.answer = {
      sequence: Number(event.sequence),
      summary: text(event.summary),
      known: list(event.known).map((fact) => ({
        text: text(fact?.text), refs: list(fact?.refs).map(text).filter(Boolean), supported: fact?.supported === true,
      })),
      unknown: list(event.unknown).map(text).filter(Boolean),
    };
  } else if (event.type === "end" && run) {
    Object.assign(run, { status: reported(event.status), result: text(event.result) });
  }
}

export async function stop(entry: Entry) {
  const run = rootRun(entry);
  if (!run || !entry.active || entry.stopping) return;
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
  if (error) {
    entry.stopping = false;
    entry.stopError = "Stop was not confirmed. " + error + ".";
    changed();
  }
}
