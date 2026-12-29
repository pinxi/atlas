import "../style.css";
import { blueprintWorkspace } from "./blueprint-workspace";
import type { Workspace } from "./workspace";
import { checkHelper, takeLink } from "./chat";

// Before anything else, so the helper's token does not stay in the address.
if (!takeLink()) checkHelper();

export type Item = {
  key: string;
  kind: string;
  id: string;
  name: string;
  version?: string;
  metadata?: Record<string, any>;
  specification: Record<string, any>;
  lifecycle?: Record<string, any>;
  effective?: Record<string, any>;
  origin?: string;
  parent?: string;
  status?: string;
};
export type Link = {
  from: string;
  type: string;
  to: string;
  properties?: Record<string, any>;
};
export let decisionData: {
  records: Item[];
  edges: Link[];
  sequence: number;
  schema: {
    from: string;
    to: string;
    type: string;
    field: string;
    derived: boolean;
  }[];
  current: any;
  conditions: {
    subject: string;
    policy?: string;
    path: string[];
    status: string;
  }[];
  coverage: {
    subject: string;
    capability: string;
    path: string[];
    status: string;
  }[];
  streams: Workspace["streams"];
  examples: any[];
  history: any[];
};
export let workspace: Workspace;
export let items: Record<string, Item>;
async function start() {
  const root = document.getElementById("root")!;
  root.textContent = "Loading Enterprise Explorer…";
  try {
    const response = await fetch("/api/explorer", { cache: "no-store" });
    if (!response.ok) throw Error("Explorer unavailable");
    decisionData = await response.json();
    items = Object.fromEntries(decisionData.records.map((r) => [r.key, r]));
    workspace = {
      streams: decisionData.streams,
      ...blueprintWorkspace(decisionData),
    };
    await import("./Explorer");
  } catch (error) {
    console.error(error);
    root.innerHTML =
      "<p>Could not load Enterprise Explorer. <button>Retry</button></p>";
    root.querySelector("button")!.onclick = () => location.reload();
  }
}
start();
