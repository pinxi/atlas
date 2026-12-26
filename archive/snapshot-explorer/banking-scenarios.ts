import type { Entity } from "./Entity";
import type { AgreementSpec } from "./Agreement";
import { contractDelta } from "./contract-delta";
import { planImpact, type Exposure } from "./plan-impact";
import { changeText } from "./ImpactMap";

import { createContext, useEffect, useState } from "react";
import { defaultPin } from "./explorer-model";
import { workspace } from "./start";
import { platformIDs, platformPath } from "./navigation";
import type { DeltaRow, DeltaChange } from "./contract-delta";

type Pair = { contract: string; from: string; to: string };
export type Constituent = Pair & {
  id: string;
  title: string;
  origin: "local" | "incorporated";
  implementations: string[];
  fields: string[];
};
export type Scenario = Pair & {
  id: string;
  title: string;
  group: string;
  changes: Constituent[];
  differences?: Record<string, { before: unknown; after: unknown }>;
  overlaps?: Array<Pair & { classification: string; title: string }>;
  revisions?: string[];
};
export const RoadContext = createContext<Scenario[]>([]);
export async function loadScenarios(
  pin: string,
  signal: AbortSignal,
): Promise<Scenario[]> {
  const r = await fetch("/api/entities/" + pin + "/roadmap", { signal });
  if (!r.ok) throw Error("Unable to load roadmap");
  return (await r.json()) || [];
}

const links = new Map<string, string>();
export function rememberRoadmap(pin: string, url: string) {
  links.set(pin, url);
}
export function useRoadmap(entity: Entity | undefined, all: Entity[], hash: string) {
  const spec = entity?.specification as unknown as AgreementSpec | undefined;
  const states = entity?.kind === "Contract" ? spec?.states || [] : [];
  const selected = states.find((s) => s.id === hash.split("/")[6]);
  const pins = selected?.platforms?.length
    ? selected.platforms
    : states.flatMap((s) => s.platforms || []);
  const apps = states.flatMap((s) => s.applications || []);
  const platform =
    platformIDs.find((id) => pins.some((p) => p.split("/")[1] === id)) ||
    platformIDs.find((id) =>
      workspace.platforms[id].apps.some((a) =>
        apps.some((k) => k.split("/")[1] === a),
      ),
    );
  const current = all.find(
    (e) => e.kind === "Platform" && e.id === platform && e.lifecycle.current,
  );
  const key =
    platform &&
    (pins.find((k) => k.split("/")[1] === platform) ||
      (current
        ? "Platform/" + platform + "/" + current.version
        : workspace.platforms[platform].record));
  const [data, set] = useState<{ key: string; rows: Scenario[] }>();
  useEffect(() => {
    if (!key) return;
    const ctrl = new AbortController();
    loadScenarios(key, ctrl.signal)
      .then((rows) => set({ key, rows }))
      .catch(() => {
        if (!ctrl.signal.aborted) set({ key, rows: [] });
      });
    return () => ctrl.abort();
  }, [key, all]);
  const roadmapPin = platform && selected && Object.hasOwn(workspace.platforms[platform].states, selected.id)
    ? selected.id : platform && defaultPin(platform);
  return {
    scenarios: data && data.key === key ? data.rows : [],
    link:
      platform && roadmapPin &&
      (links.get(platform) ||
        platformPath(platform, roadmapPin) + "/roadmap"),
    name: platform && workspace.platforms[platform].title,
  };
}
export const partKey = (c: Constituent) => "part:" + encodeURIComponent(c.id);
export function constituentChanges(
  part: Constituent,
  changes: DeltaChange[],
  rows: DeltaRow[],
) {
  return changes.filter((change) => {
    if (change.field) return part.fields.includes(change.field);
    const [from, to] = change.rowIds;
    const fields = part.fields;
    if (change.directKey) return fields.includes(change.directKey);
    if (change.category === "Bindings" || change.category === "Connectivity") {
      const prefix = change.category.toLowerCase() + "[" + from + " → " + to;
      return fields.some(
        (f) => f.startsWith(prefix + " ") || f.startsWith(prefix + "]"),
      );
    }
    if (
      change.category === "Implementation" ||
      change.category === "Configuration"
    ) {
      return fields.some((f) => f.startsWith("implementations[" + from + "]"));
    }
    if (change.category === "Representations") {
      const name = change.representationId || change.representation;
      if (name)
        return fields.some((f) =>
          f.startsWith("representations[" + name + "]"),
        );
      const r = rows.find((r) => r.id === from);
      return (
        fields.some((f) => f.startsWith("representations[")) &&
        [r?.after?.id, r?.before?.id].some(
          (id) => id && part.implementations.includes(id),
        )
      );
    }
    return (
      !!change.pin &&
      fields.some((f) =>
        f.includes("[" + change.pin!.split("/").slice(0, 2).join("/") + "]"),
      )
    );
  });
}
export function impactURL(s: Pair) {
  return (
    "#entities/Contracts/" +
    s.contract +
    "/Impact/Definition/" +
    s.to +
    "/from:" +
    s.from
  );
}
export function roadmapRoots<T extends Pair & Pick<Scenario, "overlaps">>(visible: T[]) {
  // Only nest a comparison when its parent is also in the filtered result.
  const nested = new Set(
    visible.flatMap((i) =>
      (i.overlaps || [])
        .filter((o) => o.classification === "incorporates")
        .map(impactURL),
    ),
  );
  return visible.filter((i) => !nested.has(impactURL(i)));
}
export function partURL(s: Pair, part: Constituent) {
  return impactURL(s) + "/Graph////more//" + partKey(part);
}
export function comparisonLabel(s: Scenario, entity?: Entity) {
  const labels = (entity?.specification as unknown as AgreementSpec | undefined)
    ?.comparisons;
  const custom = Array.isArray(labels)
    ? labels.find((l) => l?.from === s.from && l.to === s.to)
    : undefined;
  return {
    title: (typeof custom?.name === "string" && custom.name.trim()) || s.title,
    description:
      typeof custom?.description === "string" ? custom.description : "",
  };
}
export function scenarioFor(hash: string, scenarios: Scenario[]) {
  return scenarios.find((s) => (hash + "/").startsWith(impactURL(s) + "/"));
}
export function applicationExposure(impactHits: Exposure[], catalog: Map<string,Entity>) {
    const hits = impactHits.filter(
      (h) =>
        h.kind === "Component" &&
        h.application &&
        h.classification !== "Supporting",
    );
    const apps = [...new Set(hits.map((h) => h.application!))];
    return apps.map((pin) => ({
      pin,
      name: catalog.get(pin)?.name || pin,
      components: hits.filter((h) => h.application === pin),
    }));
}
export function comparisons(all: Entity[], scenarios: Scenario[]) {
  const catalog = new Map(
    all.map((e) => [[e.kind, e.id, e.version].join("/"), e]),
  );
  return scenarios.flatMap((s) => {
    const e = catalog.get("Contract/" + s.contract);
    if (!e) return [];
    const spec = e.specification as unknown as AgreementSpec;
    const left = spec.states.find((x) => x.id === s.from),
      right = spec.states.find((x) => x.id === s.to);
    if (!left || !right) return [];
    const { rows, changes, links } = contractDelta(left, right, spec, all, s);
    const primary =
      changes.find((c) => c.consumerOnly || c.representation) ||
      changes.find(
        (c) => c.category === "Implementation" && c.before && c.after,
      ) ||
      changes[0];
    const parts = s.changes || [];
    const incorporated = parts.filter(
      (p) => p.origin === "incorporated",
    ).length;
    const summary = [
      parts.length === incorporated ? "" :
        (parts.length - incorporated) + (parts.length - incorporated === 1 ? " local change" : " local changes"),
      incorporated ? incorporated + " incorporated" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const impactHits = planImpact(all, left, right, rows, changes, e);
    const exposure = applicationExposure(impactHits,catalog);
    const root = "#entities/Contracts/" + s.contract;
    const resource = rows.find((r) => r.id === primary?.rowIds[0]);
    const preserved: [string, string][] = [];
    if (primary?.representation)
      for (const [field, label] of [
        ["replicationFactor", "Replication factor"],
        ["authentication", "Authentication"],
        ["encryption", "Encryption"],
      ]) {
        const v = resource?.before?.configuration?.[field];
        if (v != null && v === resource?.after?.configuration?.[field])
          preserved.push([label, String(v)]);
      }
    return [
      {
        ...s,
        ...comparisonLabel(s, e),
        preserved,
        rows, changes, links, impactHits,
        e,
        root,
        exposure,
        alternative: right.role === "alternative",
        value:
          parts.length > 1
            ? summary
            : primary
              ? changeText(primary)
              : s.from + " → " + s.to,
        parts,
        review: root + "/Changes/Definition/" + s.to + "/" + s.from,
        impact: impactURL(s),
        status: e.lifecycle.status,
      },
    ];
  });
}
export type Comparison = ReturnType<typeof comparisons>[number];
