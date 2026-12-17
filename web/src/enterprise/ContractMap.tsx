import { ArrowRight, ArrowDown, Box } from "lucide-react";
import type { AgreementSpec, ArchitecturalState } from "./Agreement";
import type { Entity } from "./Entity";
import { Icon, yaml } from "./Orders";
import "./contract-map.css";

function stateFor(spec: AgreementSpec, hash: string) {
  return (
    spec.states.find((s) => s.id === hash.split("/")[6]) ||
    spec.states.find((s) => s.role === "target") ||
    spec.states[0]
  );
}
function adjacent(state: ArchitecturalState, id: string) {
  const related = (b: { from: string; to: string }) =>
    b.from === id || b.to === id;
  return {
    bindings: state.bindings?.filter(related) || [],
    connectivity: state.connectivity?.filter(related) || [],
    representations:
      state.representations?.filter(
        (r) => (r.implementation || r.realization) === id,
      ) || [],
  };
}
export function selection(spec: AgreementSpec, hash: string) {
  const state = stateFor(spec, hash);
  const id = hash.split("/")[7];
  const r = state?.realizations?.find((r) => r.id === id);
  if (!r) return;
  return {
    state,
    name: r.name || id,
    definition: yaml({
      state: state.id,
      implementation: r,
      ...adjacent(state, id),
    }),
  };
}
export function ContractMap({
  spec,
  route,
  hash,
  all,
}: {
  spec: AgreementSpec;
  route: string;
  hash: string;
  all: Entity[];
}) {
  const state = stateFor(spec, hash);
  if (!state) return <section>No architecture states defined.</section>;
  const [, , , , , tab, , chosen, layer] = hash.split("/");
  const url = (s = state.id, id = "", view = layer || "bindings") =>
    route +
    "Architecture/" +
    (tab || "Definition") +
    "/" +
    s +
    "/" +
    id +
    "/" +
    view;
  const catalog = new Map(
    all.map((e) => [[e.kind, e.id, e.version].join("/"), e]),
  );
  const names = new Map<string, string>();
  for (const app of [
    ...(state.applications || []),
    ...(state.externalReferences || []),
  ]) {
    for (const c of catalog.get(app)?.specification.components || [])
      names.set(
        app.split("/").slice(0, 2).join("/") + "#" + c.id,
        c.name || c.id,
      );
  }
  const items = state.realizations || [];
  const byId = new Map(items.map((r) => [r.id, r]));
  const network = layer === "network";
  const links = network
    ? (state.connectivity || []).map((c) => ({
        ...c,
        label: [c.protocol?.toUpperCase(), c.port, c.encryption]
          .filter(Boolean)
          .join(" · "),
      }))
    : (state.bindings || []).map((b) => ({
        ...b,
        label:
          [b.input || b.properties?.input, b.output || b.properties?.output]
            .filter(Boolean)
            .join(" → ") || "Bound",
      }));
  const selected = byId.get(chosen);
  const visible = links.filter(
    (b) => !selected || [b.from, b.to].includes(selected.id),
  );
  const unused = items.filter(
    (r) => !links.some((b) => b.from === r.id || b.to === r.id),
  );
  const node = (id: string) => {
    const r = byId.get(id);
    if (!r)
      return (
        <div className="cw-node cw-ext">
          <Box size={18} />
          <span>
            {names.get(id) || id}
            <small>External</small>
          </span>
        </div>
      );
    const bp = catalog.get(r.blueprint);
    return (
      <button
        className="cw-node"
        aria-pressed={id === chosen}
        onClick={() => (location.hash = url(state.id, chosen === id ? "" : id))}
      >
        <Icon name={bp?.metadata.icon || "component"} />
        <span>
          {r.name || id}
          <small>{bp ? bp.name + " · " + bp.version : r.blueprint}</small>
        </span>
      </button>
    );
  };
  return (
    <section className="cw-panel">
      <header>
        <h2>Architecture</h2>
        <a href={route + "Changes/Definition/" + state.id}>
          Review changes <ArrowRight size={14} />
        </a>
      </header>
      <div className="cw-controls">
        <label>
          State
          <select
            value={state.id}
            onChange={(e) => (location.hash = url(e.target.value))}
          >
            {spec.states.map((s) => (
              <option key={s.id} value={s.id}>
                {s.role} · {s.name || s.id}
              </option>
            ))}
          </select>
        </label>
        <div className="tg-filter">
          <button
            aria-pressed={!network}
            onClick={() => (location.hash = url(state.id, chosen, "bindings"))}
          >
            Bindings
          </button>
          <button
            aria-pressed={network}
            onClick={() => (location.hash = url(state.id, chosen, "network"))}
          >
            Connectivity
          </button>
        </div>
      </div>
      <p>
        State boundary · {state.boundary?.coverage || "complete"} ·{" "}
        {items.length} implementations
      </p>
      <div className="cw-map">
        {visible.map((edge, i) => (
          <div className="cw-edge" key={i}>
            {node(edge.from)}
            <span>
              {edge.label}
              <ArrowRight size={18} />
              <ArrowDown size={18} />
            </span>
            {node(edge.to)}
          </div>
        ))}
        {selected && !visible.length && (
          <p>No {network ? "connections" : "bindings"} in this state.</p>
        )}
        {!!unused.length && (
          <div className="cw-unused">
            {unused.map((r) => (
              <div key={r.id}>{node(r.id)}</div>
            ))}
          </div>
        )}
      </div>
      {selected && (
        <article>
          <header>
            <h2>{selected.name || selected.id}</h2>
            <button onClick={() => (location.hash = url())}>
              Clear selection
            </button>
          </header>
          <a href={"#records/" + selected.blueprint}>
            {catalog.get(selected.blueprint)?.name} ·{" "}
            {selected.blueprint.split("/")[2]}
          </a>
          {!!Object.keys(selected.configuration || {}).length && (
            <pre>{yaml(selected.configuration)}</pre>
          )}
          {adjacent(state, selected.id).representations.map((v, i) => (
            <div key={i}>
              <a href={"#records/" + v.object}>{catalog.get(v.object)?.name}</a>
            </div>
          ))}
        </article>
      )}
      {!!state.workflows?.length && (
        <article>
          <h2>Workflows</h2>
          {state.workflows.map((w) => (
            <a key={w} href={"#records/" + w}>
              {catalog.get(w)?.name || w}
            </a>
          ))}
        </article>
      )}
    </section>
  );
}
