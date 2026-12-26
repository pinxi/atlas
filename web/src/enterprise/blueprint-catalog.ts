import { workspace } from "./start";
import { blueprintKey } from "./blueprint-workspace";
import type { Choice } from "./orders-model";

const parent = (bp: Choice) =>
  workspace.catalog[blueprintKey(String(bp.definition.specializes))];

export const byPreference = (a: Choice, b: Choice) =>
  Number(!!b.metadata?.current) - Number(!!a.metadata?.current) ||
  b.version.localeCompare(a.version, undefined, { numeric: true });

export const parentId = (bp: Choice) => parent(bp)?.id;

export function rootId(bp: Choice): string {
  const base = parent(bp);
  return base ? rootId(base) : bp.id;
}

export function classification(bp: Choice) {
  const m = bp.metadata;
  return {
    stream: m?.stream?.split(" · ")[0] || "Other",
    bucket: m?.bucket || "Other",
    capability: m?.capability || bp.family,
    provider: m?.provider || "—",
    hosting: m?.hosting || "—",
  };
}

export const includedProducts = (pin: string) =>
  workspace.catalog[blueprintKey(pin)]?.effective.includes ?? [];
