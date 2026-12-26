import { entityPath } from "./entity-path";
import type { Entity } from "./Entity";
import type { AgreementSpec, ArchitecturalState } from "./Agreement";
import "./contract-links.css";

const ref = (e: Entity) => [e.kind, e.id, e.version].join("/");
export const hasContractLinks = (kind: string) =>
  [
    "Application",
    "Platform",
    "Blueprint",
    "Product",
    "InformationObject",
    "Workflow",
  ].includes(kind);
export function ContractLinks({
  entity,
  all,
}: {
  entity: Entity;
  all: Entity[];
}) {
  const forward = entity.kind === "Contract",
    key = ref(entity);
  const catalog = new Map(all.map((e) => [ref(e), e]));
  function paths(id: string, seen: string[] = []): string[] {
    const s = catalog.get(id)?.specification;
    if (!s || seen.includes(id) || !id.startsWith("Blueprint/")) return [id];
    const next = [...seen, id];
    return [
      id,
      ...(s.specializes ? paths(s.specializes, next) : []),
      ...(s.includes || []).flatMap((k) =>
        paths(typeof k === "string" ? k : k.product || k.blueprint || "", next),
      ),
    ];
  }
  function subject(state: ArchitecturalState) {
    if (
      state.platforms?.includes(key) ||
      state.applications?.includes(key) ||
      state.workflows?.includes(key)
    )
      return true;
    return state.platforms?.some((p) =>
      catalog.get(p)?.specification.includes?.includes(key),
    );
  }
  const groups = (
    forward ? [entity] : all.filter((e) => e.kind === "Contract" && !e.lifecycle.supersededBy)
  ).flatMap((contract) => {
    const spec = contract.specification as unknown as AgreementSpec;
    const states = (spec.states || []).flatMap((state) => {
      const member = subject(state);
      const imports = entity.kind === "Platform" && state.externalReferences?.includes(key)
        ? state.bindings?.filter(b => b.to.startsWith("Platform/" + entity.id + "#")) : [];
      const rows = (state.implementations || []).flatMap((r) => {
        const chain = [...new Set(paths(r.blueprint))];
        const matches =
          entity.kind === "Application"
            ? member &&
              r.subjects?.some((id) =>
                id.startsWith("Application/" + entity.id + "#"),
              )
            : member ||
              imports?.some(b=>b.from===r.id) ||
              chain.includes(key) ||
              state.representations?.some(
                (rep) => rep.object === key && rep.implementation === r.id,
              );
        if (!forward && !matches) return [];
        const providers = (state.externalReferences || []).filter(pin =>
          pin.startsWith("Platform/") && state.bindings?.some(b =>
            b.from===r.id && b.to.startsWith(pin.split("/").slice(0,2).join("/")+"#")));
        return [{ r, chain, providers }];
      });
      return forward || rows.length || member ? [{ state, rows }] : [];
    });
    const defines = states.some(({state})=>state.platforms?.includes(key));
    return states.length ? [{ contract, states, defines }] : [];
  });
  const link = (id: string) => {
    const e = catalog.get(id);
    return e ? (
      <a className="entity-ref" href={entityPath(id)}>
        {e.name} · {e.version}
      </a>
    ) : (
      id
    );
  };
  return (
    <section className="contract-links">
      <h2>{forward ? "Blueprint pins" : "Contracts"}</h2>
      <p>
        {groups.length
          ? "Expand a state to trace each implementation through its selected Blueprint, inherited patterns and Products."
          : "No contracts reference this revision."}
      </p>
      {groups.sort((a,b)=>Number(b.defines)-Number(a.defines)).map(({ contract, states, defines }) => (
        <article key={ref(contract)}>
          {entity.kind==="Platform" && <div className="ex-label">{defines?"Defining Contract":"Consuming Contract"}</div>}
          {!forward && <b>{link(ref(contract))}</b>}
          {states.map(({ state, rows }) => (
            <details key={state.id} open={forward && states.length <= 2}>
              <summary>
                {state.id} · {state.role} · {rows.length}{" "}
                {rows.length === 1 ? "pin" : "pins"}
              </summary>
              <a
                href={
                  entityPath(ref(contract)) +
                  "/Implementations/Definition/" +
                  state.id
                }
              >
                Inspect {state.name || state.id}
              </a>
              {rows.map(({ r, chain, providers }) => (
                <div className="contract-pin" key={r.id}>
                  <div>
                    <b>{r.name || r.id}</b>
                    <small>
                      {r.subjects?.join(", ") ||
                        r.externalRef?.id ||
                        "Supporting implementation"}
                    </small>
                  </div>
                  <div>
                    {link(r.blueprint)}
                    {providers.map(pin=><small key={pin}>Provider {link(pin)}</small>)}
                    {chain
                      .filter(
                        (k) => k !== r.blueprint && k.startsWith("Blueprint/"),
                      )
                      .map((k) => (
                        <small key={k}>Via {link(k)}</small>
                      ))}
                    <small>
                      {chain
                        .filter((k) => k.startsWith("Product/"))
                        .map((k) => (
                          <span key={k}>{link(k)} </span>
                        ))}
                    </small>
                  </div>
                </div>
              ))}
            </details>
          ))}
        </article>
      ))}
    </section>
  );
}
