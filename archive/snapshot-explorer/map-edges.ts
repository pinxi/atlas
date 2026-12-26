import { mapFlows, type Flow } from "./map-flows";
import type { ArchitecturalState, AgreementSpec } from "./Agreement";
import type { DeltaRow, DeltaLink } from "./contract-delta";
import type { Entity } from "./Entity";
import type { impactGroups } from "./impact-groups";

export type MapEdge = {
  id: string;
  kind: "flow" | DeltaLink["kind"];
  from: string;
  to: string;
  before: string;
  after: string;
  flow?: Flow;
  host?: string;
  topic?: string;
  partitions?: number;
  priorPartitions?: number;
  consumerGroup?: string;
  priorGroup?: string;
  origin?: string;
  group?: string;
};
export function mapEdges(
  left: ArchitecturalState,
  right: ArchitecturalState,
  rows: DeltaRow[],
  links: DeltaLink[],
  all: Entity[],
  spec: AgreementSpec,
  model: ReturnType<typeof impactGroups>,
) {
  const edges = new Map<string, MapEdge>();
  for (const state of [left, right]) {
    const side = state === left ? "before" : "after";
    const origins = spec.origins?.[state.id];
    const resolve = (id?: string) =>
      rows.find((r) => r[side] && r[side]?.id === id)?.id;
    for (const flow of mapFlows(state, rows, all)) {
      const { object, from, to } = flow;
      const id = ["flow", from, object, to].join("|");
      const rep = state.representations?.find(
        (r) => r.object === object && r.role === "transport",
      );
      const host = rep && resolve(rep.implementation);
      const consumer = rep?.id
        ? state.bindings?.find(
            (b) => b.representation === rep.id && resolve(b.from) === to,
          )
        : undefined;
      const previous = edges.get(id);
      const group = model.groups.find(
        (g) =>
          g.node.exchanges?.some(
            (x) => x.from === from && x.to === to && x.name === flow.name,
          ) ||
          (rep &&
            (g.node.id === "exchange:" + rep.id ||
              [...g.fields].some(
                (c) =>
                  c.representationId === rep.id ||
                  (c.consumerOnly &&
                    c.rowIds[0] === to &&
                    c.rowIds[1] === host),
              ))),
      );
      const workflowIndex = state.workflows?.findIndex((pin) =>
        all
          .find((e) => [e.kind, e.id, e.version].join("/") === pin)
          ?.specification.steps?.some((step) =>
            (step as { produces?: string[] }).produces?.includes(object),
          ),
      );
      const origin = rep?.id
        ? origins?.representations?.[rep.id]
        : origins?.workflows?.[String(workflowIndex)];
      edges.set(id, {
        id,
        from,
        to,
        kind: "flow",
        flow,
        host,
        topic: rep?.configuration?.topic,
        partitions: rep?.configuration?.partitions,
        priorPartitions: previous?.partitions,
        consumerGroup: consumer?.properties?.consumerGroup,
        priorGroup: previous?.consumerGroup,
        origin:
          previous?.consumerGroup !== consumer?.properties?.consumerGroup &&
          consumer
            ? origins?.bindings?.[String(state.bindings?.indexOf(consumer))]
            : origin,
        group: group?.key,
        before: edges.get(id)?.before || "",
        after: "",
        [side]: flow.name,
      });
    }
  }
  for (const l of links) {
    const side = l.after ? "after" : "before",
      state = l.after ? right : left;
    const collection = l.kind === "binding" ? "bindings" : "connectivity";
    const index = state[collection]?.findIndex(
      (x) =>
        rows.find((r) => r.id === l.from)?.[side]?.id === x.from &&
        (rows.find((r) => r.id === l.to)?.[side]?.id || l.to) === x.to,
    );
    const origin = spec.origins?.[state.id]?.[collection]?.[String(index)];
    const group = model.groups.find((g) =>
      [...g.fields].some(
        (c) =>
          c.category.toLowerCase() === collection &&
          c.rowIds[0] === l.from &&
          c.rowIds[1] === l.to,
      ),
    );
    const id = [l.kind, l.from, l.to].join("|");
    edges.set(id, { ...l, id, origin, group: group?.key });
  }
  return [...edges.values()];
}
