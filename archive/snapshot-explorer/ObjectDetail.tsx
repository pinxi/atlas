import {
  ArrowRight,
  Box,
  Diamond,
  GitBranch,
  ChevronRight,
} from "lucide-react";
import { activity, objectUrl, type Context } from "./navigation";
import { workspace } from "./start";
import { eventPort, type Information, type Step } from "./workspace";
import { Icon } from "./Orders";
import "./object.css";

// Stop at the first output on each branch. A workflow path is evidence
// of ordering only. Never infer transformations from a shared component.
function paths(steps: Step[], object: string) {
  const found: {
    input: string;
    output: string;
    steps: Step[];
    conditions: string[];
  }[] = [];
  function walk(input: string, path: Step[], conditions: string[]) {
    const last = path[path.length - 1];
    if (last.produces.length) {
      for (const output of last.produces)
        if (input !== output && (input === object || output === object))
          found.push({ input, output, steps: path, conditions });
      return;
    }
    for (const t of last.transitions) {
      const next = steps.find((s) => s.id === t.to);
      if (next && !path.includes(next))
        walk(input, [...path, next], [...conditions, t.condition || ""]);
    }
  }
  for (const s of steps) for (const input of s.consumes) walk(input, [s], []);
  return found;
}

export function ObjectDetail({
  c,
  object,
  view,
}: {
  c: Context;
  object?: Information;
  view: string;
}) {
  const { id, pin, platformData, apps, route } = c;
  if (!object)
    return (
      <div className="io-view">
        <section>
          This object is absent from {platformData.title} {pin.toUpperCase()}.
          Choose another snapshot or open the Information objects list.
        </section>
      </div>
    );
  const key = object.id;
  const scope = workspace.exchangeRollups[id + "/" + pin] || [];
  const origins = scope
    .filter((x) => x.object === key)
    .flatMap((x) => x.origins);
  const members = platformData.apps.filter((a) =>
    activity(c, a).information.some((o) => o.id === key),
  );
  const component = (a: string, k: string) =>
    apps[a].parts.find((p) => p.key === k)!;
  const stepUrl = (a: string, f: string, s: Step) =>
    route(1, a, s.performer, pin, "workflows", f + "/" + s.id);
  const groups = (producer: boolean) => {
    const rows = origins.filter(
      (x) => x.relationship === (producer ? "PRODUCES" : "CONSUMES"),
    );
    return (
      <section className="io-group">
        <h3>
          {producer ? "Produced by" : "Consumed by"} <span>{rows.length}</span>
        </h3>
        {!rows.length && (
          <p>
            No {producer ? "producer" : "consumer"} declared in this snapshot.
          </p>
        )}
        {rows.map((x) => {
          const a = x.app,
            p = component(a, x.component);
          const evidence = x.evidence.map((e) => {
            const f = activity(c, a).workflows.find(
              (w) => w.id === e.workflow,
            )!;
            const s = f.steps.find((s) => s.id === e.step)!;
            return (
              <a
                className="io-step"
                key={f.id + "/" + s.id}
                href={stepUrl(a, f.id, s)}
              >
                <GitBranch />
                <span>
                  {s.name}
                  <small>{f.name}</small>
                </span>
              </a>
            );
          });
          return (
            <div key={a + "/" + p.key} className="io-person">
              <a
                href={route(
                  1,
                  a,
                  p.key,
                  pin,
                  "architecture",
                  "component:" + p.key,
                )}
              >
                <Box />
                <span>
                  {p.name}
                  <small>
                    {apps[a].name} · {apps[a].snapshot} · {p.group}
                  </small>
                </span>
              </a>
              {x.direct && <small>Direct declaration</small>}
              {evidence.length > 0 &&
                (view === "overview" ? (
                  <details>
                    <summary>
                      {evidence.length === 1
                        ? "View workflow step"
                        : evidence.length + " workflow steps"}
                    </summary>
                    {evidence}
                  </details>
                ) : (
                  evidence
                ))}
            </div>
          );
        })}
      </section>
    );
  };
  const represented =
    workspace.informationRepresentations[id + "/" + pin]?.[key] || [];
  const binding = object.binding;
  const topic = apps.transaction?.links.find(
    ([, input, target]) => eventPort(input) && target === binding,
  )?.[3];
  const group = apps.settlement?.links.find(
    ([, input, target]) => eventPort(input) && target === binding,
  )?.[3];
  const destination = represented.some((r) => r.id || (r.role === "authoritative" && id === "banking")) ? (
    represented.map((r) => (
      <a
        key={r.id || r.implementation}
        href={
          id === "banking" && r.implementation === "msk"
            ? route(
                0,
                members[0],
                workspace.preferred[members[0]],
                pin,
                "resources",
                "msk",
              )
            : "#records/" + r.blueprint
        }
      >
        {r.implementation === "msk" ? (
          <Icon name={workspace.items.msk.icon} />
        ) : (
          <Box size={18} />
        )}
        <span>
          {r.name} · {r.role}
          <small>
            {Object.values(workspace.catalog).find(
              (bp) => bp.record === r.blueprint,
            )?.name || r.blueprint}
          </small>
          {r.configuration?.topic && (
            <small>
              Topic · {r.configuration?.topic}
              {r.configuration?.partitions &&
                " · " + r.configuration?.partitions + " partitions"}
            </small>
          )}
          {group && r.role === "transport" && <small>Group · {group}</small>}
          {r.replication && (
            <small>
              Replication · {r.replication.mode} from {r.replication.source}
            </small>
          )}
        </span>
        <ChevronRight />
      </a>
    ))
  ) : binding === "Shared MSK" || binding === "Transactions Topic" ? (
    <a
      href={route(
        0,
        members[0],
        workspace.preferred[members[0]],
        pin,
        "resources",
        "msk",
      )}
    >
      <Icon name={workspace.items.msk.icon} />
      <span>
        {binding}{topic && <small>Topic · {topic}</small>}
        {group && <small>Group · {group}</small>}
      </span>
    </a>
  ) : binding ? (
    members.map((a) => {
      const p = component(a, binding);
      const bp = workspace.catalog[p.bp];
      const service = workspace.services[bp.services[0]];
      return (
        <a key={a} href={route(2, a, p.key)}>
          <Icon name={bp.icon} />
          <span>
            {p.name}
            <small>
              {bp.name} · {apps[a].snapshot}
              {service && ["Data", "Storage"].includes(p.group) && (
                <small>{service[2]}</small>
              )}
            </small>
          </span>
          <ChevronRight />
        </a>
      );
    })
  ) : (
    <p>No binding declared.</p>
  );
  const traces =
    view !== "lineage"
      ? []
      : members.flatMap((a) =>
          activity(c, a).workflows.flatMap((f) =>
            paths(f.steps, key).map((path) => ({ ...path, a, f })),
          ),
        );
  const label = (a: string, k: string) =>
    activity(c, a).information.find((o) => o.id === k)!.name;
  const objectNode = (a: string, k: string) =>
    k === key ? (
      <strong className="io-object">
        <Diamond />
        {object.name}
      </strong>
    ) : (
      <a className="io-object" href={objectUrl(id, pin, k, "lineage")}>
        <Diamond />
        {label(a, k)}
      </a>
    );
  return (
    <div className="io-view">
      {view === "overview" ? (
        <>
          <h2>Participants</h2>
          <div className="io-columns">
            {groups(true)}
            {groups(false)}
          </div>
          <h2>Snapshot details</h2>
          <section className="io-facts">
            <h3>Technical binding</h3>
            <div>{destination}</div>
            <h3>Application context</h3>
            <div>
              {members.map((a) => (
                <a
                  key={a}
                  href={route(
                    1,
                    a,
                    workspace.preferred[a],
                    pin,
                    "information",
                    "info:" + key,
                  )}
                >
                  <Box />
                  {apps[a].name} · {apps[a].snapshot}
                  <ChevronRight />
                </a>
              ))}
            </div>
          </section>
        </>
      ) : view === "flow" ? (
        <>
          <h2>Information flow</h2>
          <div className="io-flow">
            {groups(true)}
            {origins.some((x) => x.relationship === "PRODUCES") ? (
              <ArrowRight />
            ) : (
              <span />
            )}
            {objectNode(members[0], key)}
            {origins.some((x) => x.relationship === "CONSUMES") ? (
              <ArrowRight />
            ) : (
              <span />
            )}
            {groups(false)}
          </div>
          <h2>Technical binding</h2>
          <section className="io-bound">{destination}</section>
        </>
      ) : (
        <>
          <h2>Workflow lineage</h2>
          <p>
            Paths follow workflow transitions between inputs and outputs. The
            catalog does not verify data transformations.
          </p>
          {[true, false].map((up) => {
            const list = traces.filter((t) =>
              up ? t.output === key : t.input === key,
            );
            return (
              <div key={String(up)}>
                <h3>
                  {up ? "Upstream" : "Downstream"} · {list.length}
                </h3>
                {!list.length && (
                  <section>
                    No {up ? "upstream" : "downstream"} workflow path recorded.
                  </section>
                )}
                {list.map(({ a, f, input, output, steps, conditions }, i) => (
                  <section key={i} className="io-path">
                    <small>
                      {apps[a].name} · {f.name}
                    </small>
                    <div>
                      {objectNode(a, input)}
                      {steps.map((s, j) => (
                        <div className="io-hop" key={s.id}>
                          <span>
                            {conditions[j - 1]}
                            <ArrowRight />
                          </span>
                          <a href={stepUrl(a, f.id, s)}>
                            <span>
                              {s.name}
                              <small>{component(a, s.performer).name}</small>
                            </span>
                          </a>
                        </div>
                      ))}
                      <ArrowRight />
                      {objectNode(a, output)}
                    </div>
                  </section>
                ))}
              </div>
            );
          })}
          {origins
            .filter((x) => x.direct)
            .map((x) => (
              <p key={x.app + x.component + x.relationship}>
                {component(x.app, x.component).name} directly{" "}
                {x.relationship.toLowerCase()} {object.name}. This declaration
                supplies no workflow path.
              </p>
            ))}
        </>
      )}
    </div>
  );
}
