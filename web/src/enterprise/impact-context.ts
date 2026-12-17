import type {
  AgreementSpec,
  ArchitecturalState,
  Realization,
} from "./Agreement";
import type { Entity } from "./Entity";
import type { Production } from "./contract-pair";

export const identity = (r: Realization) =>
  r.responsibility || r.subjects?.slice().sort().join(" + ") || r.id;
export type Context = {
  contract: Entity;
  state: ArchitecturalState;
  source: "Comparison" | "Production" | "Baseline";
};
const ref = (e: Entity) => [e.kind, e.id, e.version].join("/");
export function impactContexts(
  all: Entity[],
  entity: Entity,
  left: ArchitecturalState,
  right: ArchitecturalState,
  production?: Production,
) {
  const contexts: Context[] = [
    { contract: entity, state: right, source: "Comparison" },
    {
      contract: entity,
      state: left,
      source: left.role === "production" ? "Production" : "Comparison",
    },
  ];
  const contracts = all.filter((e) => e.kind === "Contract");
  const pins = production?.active || [];
  const pinned = new Set(pins.map((p) => p.responsibility));
  const alias = new Map(pins.map((p) => [p.pin, p.responsibility]));
  const selected = new Set(
    contexts.flatMap((c) => c.state.realizations?.map(identity) || []),
  );
  for (const contract of contracts) {
    if (contract.id === entity.id) continue;
    const states =
      (contract.specification as unknown as AgreementSpec).states || [];
    for (const state of states) {
      const active = pins.filter(
        (p) => p.contract === ref(contract) && p.state === state.id,
      );
      if (active.length) {
        // Only use the active subset of a promoted revision and the resolved production links.
        const ids = new Set(active.map((p) => p.realization));
        const realizations = (state.realizations || []).filter((r) =>
          ids.has(r.id),
        );
        const local = new Map(realizations.map((r) => [identity(r), r.id]));
        const endpoint = (pin: string) =>
          local.get(alias.get(pin)!) || alias.get(pin) || pin;
        const links = production!.links
          .filter((l) => active.some((p) => l.to === p.pin || l.from === p.pin))
          .map((l) => ({ ...l, from: endpoint(l.from), to: endpoint(l.to) }));
        contexts.push({
          contract,
          source: "Production",
          state: {
            ...state,
            realizations,
            bindings: links.filter((l) => l.type === "bindings"),
            connectivity: links.filter((l) => l.type === "connectivity"),
            representations: state.representations?.filter((x) =>
              ids.has(x.implementation || x.realization!),
            ),
          },
        });
      }
      if (!contract.lifecycle.current || state.role !== "baseline") continue;
      const hidden = new Set(
        state.realizations
          ?.filter((r) => pinned.has(identity(r)) && !selected.has(identity(r)))
          .map((r) => r.id),
      );
      const retained = (state.realizations || []).filter(
        (r) => !hidden.has(r.id),
      );
      if (!retained.length) continue;
      const available = (l: { from: string; to: string }) =>
        !hidden.has(l.from) && !hidden.has(l.to);
      contexts.push({
        contract,
        source: "Baseline",
        state: {
          ...state,
          realizations: retained,
          bindings: state.bindings?.filter(available),
          connectivity: state.connectivity?.filter(available),
          representations: state.representations?.filter(
            (x) => !hidden.has(x.implementation || x.realization!),
          ),
        },
      });
    }
  }
  return contexts;
}
