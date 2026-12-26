import type { Choice } from "./orders-model";
export type Workspace = {
  streams: { name: string; buckets: { name: string; includes: string }[] }[];

  catalog: Record<string, Choice>;
};
