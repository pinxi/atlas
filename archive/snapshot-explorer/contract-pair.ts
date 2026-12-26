import { useEffect, useState } from "react";
import type {
  AgreementSpec,
  ArchitecturalState as State,
  Implementation,
} from "./Agreement";
import type { Entity } from "./Entity";
import { workspace } from "./start";

type Pin = {
  pin: string;
  responsibility: string;
  contract: string;
  state: string;
  implementation: string;
};
export type Production = {
  providerComparisons?: import('./ProviderComparison').ProviderCheck[];
  active: Pin[];
  links: {
    type: "bindings" | "connectivity";
    origin: string;
    effectiveAt: string;
    connectivityOrigin?: string;
    from: string;
    to: string;
  }[];
};
type Option = { id: string; label: string; state: State };
const key = (r: Implementation) =>
  r.responsibility || r.subjects?.slice().sort().join(" + ") || r.id;
const spec = (e: Entity) => e.specification as unknown as AgreementSpec;

function label(e: Entity, s: State) {
  const stage =
    e.id === "orders"
      ? Object.values(workspace.states).find((x) => x.id === s.id)?.stage
      : undefined;
  const name =
    stage ||
    (s.name && !s.name.endsWith(" · " + s.id.toUpperCase())
      ? s.name
      : s.role[0].toUpperCase() + s.role.slice(1));
  return name + (s.id === s.role ? "" : " · " + s.id.toUpperCase());
}

// Production can include a partial promotion layered over another contract.
// Resolve each exact pin and use the merged links, including external endpoints.
function current(
  data: Production,
  all: Entity[],
  baseline: State,
  states: State[],
): Option | undefined {
  const scope = new Set(states.flatMap((s) => s.implementations?.map(key) || []));
  const active = data.active.filter((p) => scope.has(p.responsibility));
  if (!active.length) return;
  // A platform with just one promoted application has no complete production view.
  const available = new Set(active.map((p) => p.responsibility));
  if (
    !states.some(
      (s) =>
        s.implementations?.length &&
        s.implementations.every((r) => available.has(key(r))),
    )
  )
    return;
  const records = new Map(
    all
      .filter((e) => e.kind === "Contract")
      .map((e) => ["Contract/" + e.id + "/" + e.version, e]),
  );
  const ids = new Map(data.active.map((p) => [p.pin, p.responsibility]));
  const origins = new Set<string>();
  const implementations: Implementation[] = [];
  const direct: NonNullable<State["direct"]> = [];
  const representations: NonNullable<State["representations"]> = [];
  const workflows = new Set<string>();
  const applications = new Set<string>();
  const platforms = new Set<string>();
  for (const p of active) {
    const e = records.get(p.contract);
    const s = e && spec(e).states.find((s) => s.id === p.state);
    const r = s?.implementations?.find((r) => r.id === p.implementation);
    if (!s || !r || !e) return;
    origins.add(
      label(e, s) +
        " · " +
        e.name.replace(/ Architecture$/, "") +
        " v" +
        e.version,
    );
    const id = implementations.some((x) => x.id === r.id) ? p.pin : r.id;
    ids.set(p.pin, id);
    implementations.push({ ...r, id });
    s.applications?.forEach((x) => applications.add(x));
    s.platforms?.forEach((x) => platforms.add(x));
    for (const exchange of s.direct || []) {
      if (r.subjects?.includes(exchange.from) && !direct.includes(exchange))
        direct.push(exchange);
    }
    for (const x of s.representations || []) {
      if ((x.implementation) === r.id)
        representations.push({ ...x, implementation: id });
    }
    for (const w of s.workflows || []) {
      if (
        baseline.boundary?.coverage === "partial" &&
        !all
          .find((x) => x.kind + "/" + x.id + "/" + x.version === w)
          ?.specification.steps?.some((step) => scope.has(step.performer))
      )
        continue;
      workflows.add(w);
    }
  }
  const selected = new Set(active.map((p) => p.pin));
  const state: State = {
    id: "production",
    name: "Desired production",
    role: "production",
    boundary: baseline.boundary,
    applications: [...applications],
    platforms: [...platforms],
    workflows: [...workflows],
    implementations,
    representations,
    direct,
    bindings: [],
    connectivity: [],
  };
  for (const { type, origin, effectiveAt, connectivityOrigin, from, to, ...props } of data.links) {
    if (!selected.has(from) && !selected.has(to)) continue;
    state[type]!.push({
      ...props,
      ...(type === "bindings" && {origin}),
      ...(connectivityOrigin && { origin: connectivityOrigin }),
      from: ids.get(from) || from,
      to: ids.get(to) || to,
    });
  }
  return {
    id: state.id,
    label: "Desired production · " + [...origins].join(" + "),
    state,
  };
}

export function agreementPath(root: string, state: State, agreement: AgreementSpec) {
  const target = state.role === "baseline"
    ? agreement.states.find(s => s.role === "target")
    : state;
  const from = state.role === "baseline"
    ? state.id
    : agreement.declarations?.find(d => d.id === state.id)?.basedOn;
  return root + "/Agreement" + (target && from && !from.includes("#")
    ? "/Definition/" + target.id + "/from:" + from : "");
}

export type ContractPair = ReturnType<typeof useContractPair>;
export function useContractPair(e: Entity, all: Entity[], hash: string) {
  const states = e.kind === "Contract" ? spec(e).states || [] : [];
  const baseline = states.find((s) => s.role === "baseline") || states[0];
  const [, , , , page, , requested, from] = hash.split("/");
  const options = states.map((state) => ({
    id: state.id,
    state,
    label: label(e, state),
  }));
  const plans = options.filter((o) => o.state !== baseline);
  const plan =
    plans.find((o) => o.id === requested)?.state ||
    plans.find((o) => o.state.role === "target")?.state ||
    plans[0]?.state;
  const url = plan
    ? "/api/entities/Contract/" +
      e.id +
      "/" +
      e.version +
      "/production?state=" +
      encodeURIComponent(plan.id)
    : "";
  const [result, set] = useState<{ url: string; data?: Production }>();
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => set({ url, data }))
      .catch(() => {
        if (!controller.signal.aborted) set({ url });
      });
    return () => controller.abort();
  }, [url]);
  const loading = !!url && result?.url !== url;
  const data = result?.url === url ? result.data : undefined;
  const live = data && current(data, all, baseline, states);
  const sources: Option[] = options
    .filter((o) => o.state !== plan)
    .map((o) => {
      if (o.state !== baseline) return o;
      const suffix = o.label.replace(/^(Frozen baseline|Baseline)( · )?/, "");
      return {
        ...o,
        label: "Agreed baseline" + (suffix ? " · " + suffix : ""),
      };
    });
  if (live) sources.unshift(live);
  // Baselines belong on the left even when a link names only one state.
  const requestedSource = requested === baseline?.id
    ? requested
    : from?.startsWith("from:")
    ? from.slice(5)
    : page === "Changes"
      ? from
      : "";
  // Opening a composed platform plan follows its declared transition.
  const predecessor = spec(e).options
    ? baseline?.id
    : plan?.platforms?.length
    ? spec(e).declarations?.find((s) => s.id === plan.id)?.basedOn
    : undefined;
  const selected =
    sources.find((o) => o.id === (requestedSource || predecessor)) ||
    sources[0];
  const baselineId = baseline?.id || "";
  let notice = "";
  if (plan && !loading) {
    if (!live)
      notice = data
        ? "No complete production selection for this scope."
        : "Production selection unavailable.";
    else if (
      selected === live &&
      !(
        spec(e).baseline?.contract &&
        data?.active
          .filter((p) =>
            baseline.implementations?.some((r) => key(r) === p.responsibility),
          )
          .every(
            (p) =>
              p.contract === spec(e).baseline?.contract &&
              p.state === spec(e).baseline?.state,
          )
      )
    )
      notice =
        "The agreed baseline is " +
        options.find((o) => o.state === baseline)?.label +
        ".";
  }
  return {
    production: data,
    productionUrl: url,
    source: selected?.state,
    plan,
    sources,
    plans,
    sourceId: selected?.id || "",
    planId: plan?.id || "",
    notice,
    loading,
    baselineId,
  };
}
