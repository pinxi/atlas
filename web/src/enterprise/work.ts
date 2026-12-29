export const statuses = [
  "Backlog", "Ready", "In progress", "Blocked", "Verification", "Done", "Cancelled",
];

export type Work = {
  id: string;
  title: string;
  version: number;
  team: string;
  owner: string;
  priority: string;
  status: string;
  description: string;
  criteria: string;
  evidence: string;
  nextAction: string;
  blocker: string;
  refs: string[];
  dependsOn: string[];
  links: { taskId: string; version: number }[];
};

export type Kind = "task" | "objective";
export type Workspace = {
  objectives: Work[];
  tasks: Work[];
  activity: {
    requestId: string;
    actor: string;
    summary: string;
    at: string;
    item: Work;
    provider?: string;
    model?: string;
    effort?: string;
    requestedProvider?: string;
    requestedModel?: string;
    requestedEffort?: string;
    runId?: string;
  }[];
};

export const workId = /^(T|OBJ)-\d+$/;
export const workPath = (id: string) => (id.startsWith("OBJ-") ? "#tasks/" : "#tasks/backlog/") + id;

/** A chat on a work item. A task opened under an objective has its own, such as OBJ-1/T-2. */
export const workChat = /^(OBJ-\d+\/)?(T|OBJ)-\d+$/;
export const itemOf = (key: string) => key.slice(key.indexOf("/") + 1);
export const objectiveOf = (key: string) => (key.includes("/") ? key.slice(0, key.indexOf("/")) : "");

/** The task or objective a Tasks address opens. #tasks alone opens the overview. */
export function openWork(hash: string, data?: Workspace) {
  const [, scope, taskId] = hash.split("/");
  const backlog = scope === "backlog";
  const list = backlog || scope === "objectives";
  const objective = data?.objectives.find((o) => o.id === scope);
  const task = data?.tasks.find((t) => t.id === taskId);
  const missing = !!((scope && !list && !objective) ||
    (taskId && (!task || (objective && !objective.links.some((link) => link.taskId === taskId)))));
  return { overview: !scope, backlog, objective, task, missing };
}

/** Tell open task views that work was saved elsewhere on the page. Without a workspace they read it again. */
export const workSaved = "atlas-work";
export function announceWork(work?: Workspace) {
  dispatchEvent(new CustomEvent(workSaved, { detail: work }));
}

export async function readWork(signal?: AbortSignal): Promise<Workspace> {
  const response = await fetch("/api/work", { cache: "no-store", signal });
  if (!response.ok) throw Error("Unable to load tasks. Try refreshing.");
  return response.json();
}
