import type { ArchitecturalState } from "./Agreement";
import type { DeltaRow } from "./contract-delta";

// Match roles by logical subject, never by Blueprint pin or display name.
export function rolePairs(rows: DeltaRow[], current: boolean) {
  const value = (r: DeltaRow) => (current ? r.before : r.after);
  const pairs = new Map<string, DeltaRow>();
  for (const recovery of rows) {
    const r = value(recovery);
    const subjects = r?.subjects;
    if (r?.role !== "recovery" || !subjects?.length) continue;
    const primary = rows.find((row) => {
      const p = value(row);
      return (
        p &&
        (!p.role || p.role === "primary") &&
        p.subjects?.length === subjects.length &&
        p.subjects.every((s) => subjects.includes(s))
      );
    });
    if (primary) {
      pairs.set(primary.id, recovery);
      pairs.set(recovery.id, primary);
    }
  }
  return pairs;
}

export function recoveryReview(
  state: ArchitecturalState,
  id: string,
  primary: string,
) {
  const links = state.connectivity || [];
  const replication = state.bindings?.find(
    (b) => b.from === id && b.to === primary && b.input === "replicationSource",
  );
  const findings: string[] = [];
  if (replication) {
    if (
      replication.management !== "product" &&
      !links.some(
        (l) =>
          [id, primary].includes(l.from) &&
          [id, primary].includes(l.to) &&
          l.from !== l.to,
      )
    )
      findings.push("Replication connectivity undeclared");
    if (
      state.bindings?.some(
        (b) =>
          b.to === primary &&
          b.output === "reader" &&
          !state.bindings?.some(
            (c) => c.from === b.from && c.to === id && c.output === "reader",
          ),
      )
    )
      findings.push("No alternate reader binding declared");
  } else if (
    links.some((l) => l.to === primary) &&
    !links.some((l) => l.to === id)
  ) {
    findings.push("Recovery ingress undeclared");
  }
  return { replication, findings };
}
