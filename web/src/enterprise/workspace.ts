import type { Choice, State } from "./orders-model";
export type Platform = "ecommerce" | "banking";
export type Component = {
  key: string;
  name: string;
  group: string;
  rev: number;
  bp: string;
  role: string;
};
export type App = {
  record: string;
  name: string;
  owner: string;
  cap: string;
  snapshot: string;
  parts: Component[];
  flow: string[];
  links: string[][];
};
export type Step = {
  id: string;
  name: string;
  performer: string;
  requires: string[];
  produces: string[];
  consumes: string[];
  transitions: { to: string; condition?: string }[];
  outcome?: string;
};
export type Workflow = { id: string; name: string; steps: Step[] };
export type Information = {
  id: string;
  name: string;
  classification: string;
  version: string;
  binding?: string;
};
export type Exchange = {
  component: string;
  relationship: "PRODUCES" | "CONSUMES";
  object: string;
  direct: boolean;
  evidence: { workflow: string; step: string }[];
};
export type Activities = {
  workflows: Workflow[];
  information: Information[];
  exchanges: Exchange[];
};
export type Workspace = {
  agreements: Record<
    string,
    { name: string; subjects: string; version: string; status: string }
  >;
  streams: { name: string; buckets: { name: string; includes: string }[] }[];
  activities: Record<string, Activities>;
  exchangeRollups: Record<
    string,
    {
      relationship: Exchange["relationship"];
      object: string;
      origins: (Exchange & { app: string; subsystem: string })[];
    }[]
  >;
  contractStates: Record<
    string,
    { contract: string; state: string; components: Record<string, string> }
  >;
  platformRecords: Record<string, string>;
  platforms: Record<
    Platform,
    {
      record: string;
      title: string;
      owner: string;
      apps: string[];
      states: Record<string, string>;
    }
  >;
  snapshots: Record<string, App>;
  scopes: {
    Platform: Platform;
    Pin: string;
    Members: Record<string, string>;
    Bindings: string[][];
  }[];
  consumers: Record<
    string,
    { platform: Platform; pin: string; app: string; component: string }[]
  >;
  preferred: Record<string, string>;
  catalog: Record<string, Choice>;
  serviceDefinitions: Record<
    string,
    {
      ref: string;
      productRef: string;
      name: string;
      version: string;
      metadata: { stream: string; capability: string };
      service: Record<string, unknown>;
    }
  >;
  services: Record<string, string[]>;
  orderContracts: Record<
    string,
    {
      revision: number;
      version: string;
      specifies: string;
      states: Record<string, string>;
    }
  >;
  orderDefinitions: Record<
    string,
    Record<
      string,
      {
        specifies: string;
        components: {
          id: string;
          name: string;
          specifies: string;
          requires: string[];
          configuration: Record<string, unknown>;
        }[];
      }
    >
  >;
  orderStages: Record<string, State>;
  items: Record<
    string,
    {
      name: string;
      icon: string;
      detail: string;
      yaml?: string;
      technology?: string;
      effectiveYaml?: string;
      parent?: string;
    }
  >;
  states: Record<
    State,
    {
      label: string;
      stage: string;
      id: string;
      pins: number[];
      snapshotVersion: string;
      version: string;
    }
  >;
  components: string[];
  groups: string[];
  membership: number[];
  logicalIds: string[];
  names: string[];
  defaults: {
    min: number;
    desired: number;
    max: number;
    instanceType: string;
    encrypted: boolean;
  };
};
import { workspace } from "./start";
export function applications(pin: string): Record<string, App> {
  const apps: Record<string, App> = {};
  for (const scope of workspace.scopes.filter((s) => s.Pin === pin)) {
    for (const [id, ref] of Object.entries(scope.Members)) {
      const app = workspace.snapshots[ref];
      apps[id] = {
        ...app,
        links: [
          ...app.links,
          ...scope.Bindings.filter(([a]) => a === id).map((row) =>
            row.slice(1),
          ),
        ],
      };
    }
  }
  return apps;
}
export function settlementGroup(pin: string) {
  return applications(pin).settlement.links.find(
    ([, input]) => input === "broker",
  )![3];
}
