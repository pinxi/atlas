import { workspace } from "./start";
import { applications } from "./workspace";
export type State =
  | "current"
  | "hybrid"
  | "target"
  | "alternative"
  | "proposal";
export const {
  states,
  components,
  groups,
  membership,
  logicalIds,
  names,
  defaults,
  services: service,
  catalog: blueprints,
} = workspace;
export function orderContractKey(state: State, baseline: boolean) {
  if (state === "current" && baseline) return "orders-baseline";
  return state === "proposal" ? "orders-proposal" : "orders";
}

export const stages = Object.keys(workspace.orderStages)
  .sort()
  .map((pin) => workspace.orderStages[pin]);
export const tabs = {
  application: ["Structure", "Workflow", "Flows", "Dependencies", "History"],
  contract: [
    "Roadmap",
    "Realization",
    "Architecture",
    "Bindings",
    "Configuration",
    "History",
  ],
  blueprint: [
    "Architecture",
    "Composition",
    "Configuration",
    "Consumers",
    "History",
  ],
};
export type Space = keyof typeof tabs;
export const first = {
  application: "structure",
  contract: "roadmap",
  blueprint: "architecture",
};
export type BlueprintReview = {
  status: "Approved" | "In review" | "Rejected" | "Withdrawn";
  actor: string;
  effectiveOn: string;
  recordedAt: string;
  reference: string;
  notes: string;
  reviewBy?: string;
  example?: boolean;
  domain?: string;
  specificationDigest?: string;
};
export type Choice = {
  record: string;
  id: string;
  display: Record<string, unknown>;
  definition: Record<string, unknown>;
  origins: Record<string, string>;
  effective: {
    configuration?: Record<string, string | number | boolean>;
    interfaces: { outputs: string[] };
  };
  metadata?: {
    owner: string;
    lifecycle: string;
    purpose: string;
    guidance: string;
    reviews: BlueprintReview[];
    digest?: string;
  };
  name: string;
  version: string;
  family: string;
  icon: string;
  inputs: Record<string, string | boolean | number>;
  outputs: string[];
  services: string[];
  ingress?: string;
};
export function resolve(state: State) {
  const snap = states[state];
  const pin = Object.keys(workspace.orderStages).find(
    (k) => workspace.orderStages[k] === state,
  )!;
  const { parts, links: bindings } = applications(pin).orders;
  const pins = Object.fromEntries(parts.map((p) => [p.key, p.bp]));
  const active = parts.map((p) => p.key);
  const hasStorage = !!pins.bucket;
  return {
    snap,
    pins,
    active,
    bindings,
    aws: pins.web === "public",
    aurora: pins.db !== "oracle",
    hasStorage,
    version: snap.version,
  };
}
export function ref(bp: string) {
  const item = blueprints[bp];
  return (
    (item.icon === "database" || item.icon === "server" ? "onprem/" : "aws/") +
    item.name.toLowerCase().replaceAll(" ", "-") +
    "@" +
    item.version
  );
}
