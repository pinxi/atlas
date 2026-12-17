import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Users,
  Network,
} from "lucide-react";
import { api } from "./data";
import AwsIcon from "./AwsIcon";
import "./contract-plan.css";

type Entity = {
  id: string;
  type: string;
  label: string;
  version?: string;
  order?: number;
  icon?: string;
};
type Link = {
  id: string;
  type: string;
  source: string;
  target: string;
  label: string;
};
type Plan = {
  contract: {
    id: string;
    label: string;
    version: string;
    states: Record<string, string>;
    application: string;
  };
  nodes: Entity[];
  edges: Link[];
};
type Props = {
  id: string;
  go: (id: string) => void;
  inspect: (id: string) => void;
};

const states = ["current", "hybrid", "target", "alternative"];
function stateName(role: string) {
  return role === "hybrid"
    ? "Intermediate · Hybrid"
    : role[0].toUpperCase() + role.slice(1);
}

function unique(nodes: Entity[]) {
  return Array.from(new Map(nodes.map((n) => [n.id, n])).values());
}

export default function ContractPlan({ id, go, inspect }: Props) {
  const [key, setKey] = useState("");
  const [serviceID, setServiceID] = useState("");
  const { data, error, refetch } = useQuery<Plan>({
    queryKey: ["plan", id],
    queryFn: () => api("plan?id=" + encodeURIComponent(id)),
  });
  const expandPath = "expand?id=" + encodeURIComponent(id);
  const { data: expanded } = useQuery({
    queryKey: [expandPath],
    queryFn: () => api(expandPath),
    staleTime: Infinity,
  });
  if (error)
    return (
      <div className="contract-plan" role="alert">
        {error.message} <button onClick={() => refetch()}>Retry</button>
      </div>
    );
  if (!data)
    return (
      <div className="contract-plan" role="status">
        Loading plan…
      </div>
    );

  const { contract, nodes, edges } = data;
  const byID = new Map(nodes.map((n) => [n.id, n]));
  function links(node: string, kind: string, reverse = false) {
    return edges.filter(
      (e) => e.type === kind && (reverse ? e.target : e.source) === node,
    );
  }
  function adjacent(
    node: string,
    kind: string,
    type: string,
    reverse = false,
  ): Entity[] {
    const items = links(node, kind, reverse).map((e) =>
      byID.get(reverse ? e.source : e.target),
    );
    return unique(items.filter((n): n is Entity => n?.type === type));
  }

  const application = byID.get(contract.application);
  const teams = adjacent(contract.application, "OWNS", "Team", true);
  const capabilities = adjacent(
    contract.application,
    "PROVIDES",
    "BusinessCapability",
  );
  const subsystems = adjacent(id, "INCLUDES", "Subsystem").sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  const groups = subsystems.map((sub) => ({
    sub,
    parts: adjacent(sub.id, "COMPRISES", "Component").sort((a, b) =>
      a.label.localeCompare(b.label),
    ),
  }));
  const parts = groups.flatMap((group) => group.parts);
  // A revision changes the ID of a component, but not its subsystem and instance keys.
  const logical = (part: Entity) => part.id.replace(/@[^#]+#/, "#");
  const part =
    parts.find((p) => logical(p) === key) ??
    parts.find((p) => p.id.endsWith("#api")) ??
    parts[0];
  const [revision, instanceKey] = part?.id.split("#") ?? [];
  const subsystemKey = Object.keys(expanded?.subsystems ?? {}).find(
    (k) => expanded.subsystems[k] === revision,
  );
  const max =
    subsystemKey &&
    expanded?.instances?.[subsystemKey + "." + instanceKey]?.inputs?.max;
  const steps = part
    ? adjacent(part.id, "PERFORMS", "WorkflowStep").sort(
        (a, b) => (a.order ?? 0) - (b.order ?? 0),
      )
    : [];
  const definitions = part ? adjacent(part.id, "REQUIRES", "Variant") : [];
  const variant = definitions[0];
  const blueprint = variant
    ? adjacent(variant.id, "SPECIALIZES", "Blueprint")[0]
    : undefined;
  const selected = new Set(
    Object.values(
      expanded?.instances?.[subsystemKey + "." + instanceKey]?.components ?? {},
    ),
  );
  const services = unique(
    [variant, blueprint].flatMap((n) =>
      n ? adjacent(n.id, "INCLUDES", "Service") : [],
    ),
  )
    .filter((n) => !selected.size || selected.has(n.id))
    .sort((a, b) => a.label.localeCompare(b.label));
  const service =
    services.find((s) => s.id === serviceID) ??
    services.find((s) => s.id.startsWith("internal/asg@")) ??
    services[0];
  const core = service && adjacent(service.id, "INCLUDES", "Core")[0];
  const product = core && adjacent(core.id, "IMPLEMENTS", "Product")[0];
  const provides = blueprint
    ? adjacent(blueprint.id, "PROVIDES", "TechnicalCapability")
    : [];
  const implementsCaps = service
    ? adjacent(service.id, "IMPLEMENTS", "TechnicalCapability")
    : [];
  const bindings = part ? links(part.id, "BINDS_TO") : [];
  const connections = part ? links(part.id, "CONNECTS_TO") : [];
  const shared = part ? adjacent(part.id, "REQUIRES", "Dependency") : [];
  const exchanges = unique(
    parts.flatMap((p) =>
      ["PRODUCES", "CONSUMES"].flatMap((k) =>
        adjacent(p.id, k, "InformationObject"),
      ),
    ),
  ).map((info) => ({
    info,
    producers: adjacent(info.id, "PRODUCES", "Component", true),
    consumers: adjacent(info.id, "CONSUMES", "Component", true),
    stores: links(info.id, "BINDS_TO"),
  }));
  // Read from the producers of initial requests toward terminal reports.
  const informationGroups = unique(
    exchanges.flatMap((x) =>
      adjacent(x.info.id, "INCLUDES", "InformationObject", true),
    ),
  );
  const pending = [...exchanges].sort(
      (a, b) => b.consumers.length - a.consumers.length,
    ),
    ordered: typeof exchanges = [];
  while (pending.length) {
    const start = pending.findIndex(
      (x) =>
        !pending.some(
          (y) => y !== x && y.consumers.some((p) => x.producers.includes(p)),
        ),
    );
    ordered.push(...pending.splice(Math.max(0, start), 1));
  }

  function entity(n: Entity, version = false) {
    return (
      <button
        key={n.id}
        className="cp-link"
        title={n.id}
        onClick={() => inspect(n.id)}
      >
        {n.label}
        {version && n.version && <small>v{n.version}</small>}
      </button>
    );
  }
  function targets(records: Link[]) {
    return records.map((e) => {
      const to = byID.get(e.target);
      return (
        <div className="cp-target" key={e.id}>
          {to ? entity(to) : e.target}
          {e.label && <small>{e.label}</small>}
        </div>
      );
    });
  }
  const options = Object.entries(contract.states).sort(
    ([a], [b]) => states.indexOf(a) - states.indexOf(b),
  );
  return (
    <div className="contract-plan" data-testid="contract-plan">
      <div className="cp-head">
        <div>
          <button className="cp-title" onClick={() => inspect(contract.id)}>
            {contract.label} <ArrowUpRight />
          </button>
          <small>{contract.id}</small>
        </div>
        <div
          className="cp-options"
          role="group"
          aria-label="Architecture states"
        >
          {options.map(([role, snap]) => (
            <button
              key={role}
              aria-pressed={snap === id}
              title={snap}
              onClick={() => go(snap)}
            >
              {stateName(role)}
            </button>
          ))}
        </div>
      </div>
      <div className="cp-grid">
        <section className="cp-rail">
          <h3>Application</h3>
          {application && entity(application)}
          <div className="cp-team">
            {teams.length > 0 && <Users />}
            {teams.map((n) => entity(n))}
          </div>
          {capabilities.map((n) => entity(n))}
          <h3>Subsystems</h3>
          <button className="cp-id" onClick={() => inspect(id)}>
            {id} <ArrowUpRight />
          </button>
          {groups.map(({ sub, parts }) => (
            <div key={sub.id} className="cp-group">
              <button
                className="cp-id"
                title={sub.label}
                onClick={() => inspect(sub.id)}
              >
                {sub.id} <ArrowUpRight />
              </button>
              {parts.map((p) => (
                <button
                  key={p.id}
                  className="cp-part"
                  aria-pressed={p.id === part?.id}
                  onClick={() => {
                    setKey(logical(p));
                    setServiceID("");
                  }}
                >
                  {p.label} <ChevronRight />
                </button>
              ))}
            </div>
          ))}
        </section>
        <div className="cp-detail">
          {!part ? (
            <p>No components in this state.</p>
          ) : (
            <>
              <div className="cp-part-title">
                <button className="cp-title" onClick={() => inspect(part.id)}>
                  {part.label} <ArrowUpRight />
                </button>
                <small>{part.id}</small>
                {max && (
                  <span className="cp-max">
                    Maximum capacity <b>{max.value}</b>{" "}
                    <small>{max.source}</small>
                  </span>
                )}
              </div>
              {steps.length > 0 && (
                <section>
                  <h3>Business workflow</h3>
                  {steps.map((step) => {
                    const workflows = adjacent(
                      step.id,
                      "COMPRISES",
                      "Workflow",
                      true,
                    );
                    const required = adjacent(
                      step.id,
                      "REQUIRES",
                      "BusinessCapability",
                    );
                    return (
                      <div className="cp-steps" key={step.id}>
                        {(required.length ? required : capabilities).map((n) =>
                          entity(n),
                        )}
                        {workflows.length > 0 && (
                          <>
                            <ChevronRight />
                            {workflows.map((n) => entity(n))}
                          </>
                        )}
                        <ChevronRight />
                        {entity(step)}
                        <span>performed by</span>
                        {entity(part)}
                      </div>
                    );
                  })}
                </section>
              )}
              {ordered.length > 0 && (
                <section>
                  <div className="cp-section-heading">
                    <h3>Information flow</h3>
                    {informationGroups.map((n) => entity(n, true))}
                  </div>
                  <table>
                    <thead>
                      <tr>
                        <th>Producer</th>
                        <th>Information object</th>
                        <th>Consumer</th>
                        <th>Bound to</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ordered.map(({ info, producers, consumers, stores }) => (
                        <tr
                          key={info.id}
                          data-selected={[...producers, ...consumers].includes(
                            part,
                          )}
                        >
                          <td>
                            {producers.length
                              ? producers.map((n) => entity(n))
                              : "—"}
                          </td>
                          <td>{entity(info, true)}</td>
                          <td>
                            {consumers.length
                              ? consumers.map((n) => entity(n))
                              : "—"}
                          </td>
                          <td>{stores.length ? targets(stores) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}

              {variant && (
                <section>
                  <div className="cp-section-heading">
                    <h3>Implementation</h3>
                    {services.length > 1 && (
                      <label>
                        Service
                        <select
                          aria-label="Service"
                          value={service.id}
                          onChange={(e) => setServiceID(e.target.value)}
                        >
                          {services.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.label} · {s.version}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                  <div className="cp-path">
                    {[variant, blueprint, service, core, product]
                      .filter((n): n is Entity => !!n)
                      .map((n, i) => (
                        <div key={n.id}>
                          {i > 0 && <ArrowRight />}
                          <button onClick={() => inspect(n.id)} title={n.id}>
                            <small>
                              {n.type}
                              {n.version && " · " + n.version}
                            </small>
                            <strong>
                              {n.type === "Service" && (
                                <AwsIcon
                                  name={
                                    n.icon ||
                                    n.id.split("@")[0].split("/").at(-1)!
                                  }
                                  size={20}
                                />
                              )}
                              {n.label}
                            </strong>
                          </button>
                        </div>
                      ))}
                  </div>
                  {[
                    { node: blueprint, verb: "provides", caps: provides },
                    { node: service, verb: "implements", caps: implementsCaps },
                  ].map(
                    ({ node, verb, caps }) =>
                      node &&
                      caps.length > 0 && (
                        <div key={node.id} className="cp-caps">
                          {node.label} {verb} {caps.map((n) => entity(n))}
                        </div>
                      ),
                  )}
                </section>
              )}
              {shared.length > 0 && (
                <section>
                  <h3>Shared resources</h3>
                  <div className="cp-caps">
                    {shared.map((n) => entity(n, true))}
                  </div>
                </section>
              )}
              {(bindings.length > 0 || connections.length > 0) && (
                <section className="cp-associations">
                  <div>
                    <h3>Component bindings</h3>
                    {bindings.length ? targets(bindings) : "None declared"}
                  </div>
                  <div>
                    <h3>
                      <Network /> Connectivity
                    </h3>
                    {connections.length
                      ? targets(connections)
                      : "None declared"}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
