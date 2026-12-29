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
  }[];
};

export async function readWork(signal?: AbortSignal): Promise<Workspace> {
  const response = await fetch("/api/work", { cache: "no-store", signal });
  if (!response.ok) throw Error("Unable to load tasks. Try refreshing.");
  return response.json();
}
