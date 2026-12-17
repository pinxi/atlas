import { useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  Box,
  CheckCircle2,
  Diamond,
  GitFork,
  Layers,
  Users,
  Workflow as WorkflowIcon,
  X,
  XCircle,
} from "lucide-react";
import { Icon, yaml } from "./Orders";
import { workspace } from "./start";
import type { read } from "./explorer-model";
import type { Step } from "./workspace";
import { objectUrl } from "./navigation";
import "./workflow.css";

type Props = {
  context: ReturnType<typeof read>;
  workflowId: string;
  selected: string;
  open: boolean;
  onOpen: (b: boolean) => void;
};

type Item = {
  type: string;
  label: string;
  definition: object;
  links: [string, string][];
  effective: object;
  actions?: [string, string][];
};

// The catalog contains ordered, branching paths. Place each generation
// below its predecessors and preserve the order of transition branches.
function rows(steps: Step[]) {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const pending = new Set(steps);
  const result: Step[][] = [];
  let next = steps.filter(
    (s) => !steps.some((p) => p.transitions.some((t) => t.to === s.id)),
  );
  while (pending.size) {
    const level = next.length ? next : [[...pending][0]];
    result.push(level);
    level.forEach((s) => pending.delete(s));
    next = [
      ...new Set(
        level
          .flatMap((s) => s.transitions.map((t) => byId.get(t.to)!))
          .filter((s) => pending.has(s)),
      ),
    ];
  }
  return result;
}

export function Workflow({
  context,
  workflowId,
  selected,
  open,
  onOpen,
}: Props) {
  const { app, appId, route, pin, part } = context;
  const { workflows, information, exchanges } =
    workspace.activities[appId + "/" + app.snapshot];
  const flow = workflows.find((w) => w.id === workflowId) ?? workflows[0];
  const [group, groupBy] = useState("Component");
  const [tab, setTab] = useState("YAML");
  const [layers, setLayers] = useState({
    Information: true,
    Decisions: true,
    Bindings: false,
    Technology: false,
  });
  if (!flow)
    return (
      <div className="wf-empty">
        No workflows defined for {app.name} · {app.snapshot}.
      </div>
    );
  const { steps } = flow;
  const path = (key = "", id = flow.id) => {
    const match = workflows.find((w) => w.id === id);
    const performer = match?.steps.find(
      (s) => s.id === key || "component:" + s.performer === key,
    )?.performer;
    return route(
      1,
      appId,
      performer ?? (id === flow.id ? part.key : match?.steps[0]?.performer),
      pin,
      "workflows",
      id + (key ? "/" + key : ""),
    );
  };
  const pick = (key: string) => {
    if (key.startsWith("info:")) setLayers({ ...layers, Information: true });
    if (key.startsWith("component:")) groupBy("Component");
    onOpen(true);
    setTab("YAML");
    location.hash = path(open && key === focus ? "" : key);
  };
  const component = (key: string) => app.parts.find((p) => p.key === key)!;
  const object = (id: string) => information.find((o) => o.id === id)!;
  const name = (key: string) => component(key).name;
  const partLink = (key: string) =>
    route(1, appId, key, pin, "architecture", "component:" + key);
  const stepName = (id: string) => steps.find((s) => s.id === id)!.name;
  const items: Record<string, Item> = {};
  const performers = [...new Set(steps.map((s) => s.performer))];
  const ids = [
    ...new Set(steps.flatMap((s) => [...s.produces, ...s.consumes])),
  ];
  const incoming = (id: string) =>
    steps.filter((s) => s.transitions.some((t) => t.to === id));
  const infoLink = (id: string) =>
    route(1, appId, part.key, pin, "information", "info:" + id);
  const snapshot = app.name + " · " + app.snapshot;
  items[""] = {
    label: flow.name,
    type: "Workflow",
    definition: { name: flow.name, steps: steps.map((s) => s.id) },
    links: steps.map((s) => ["Comprises", s.id]),
    effective: {
      snapshot,
      performers: performers.map(name),
      outcomes: steps.flatMap((s) => (s.outcome ? [s.outcome] : [])),
      information: ids.map((id) => object(id).name),
    },
  };
  for (const s of steps) {
    const c = component(s.performer);
    const links: [string, string][] = [["Performed by", "component:" + c.key]];
    for (const id of s.consumes) links.push(["Consumes", "info:" + id]);
    for (const id of s.produces) links.push(["Produces", "info:" + id]);
    for (const t of s.transitions) {
      links.push([
        t.condition ? "When " + t.condition : "Transitions to",
        t.to,
      ]);
      items["edge:" + s.id + ":" + t.to] = {
        type: "Transition",
        label: s.name + " → " + stepName(t.to),
        definition: { source: s.id, relationship: "TRANSITIONS_TO", ...t },
        links: [
          ["From", s.id],
          ["To", t.to],
        ],
        effective: {
          snapshot,
          from: name(s.performer),
          to: name(steps.find((step) => step.id === t.to)!.performer),
          condition: t.condition ?? "Always",
        },
      };
    }
    for (const previous of incoming(s.id)) links.push(["Follows", previous.id]);
    items[s.id] = {
      type: "Workflow step",
      label: s.name,
      definition: { ...s, performer: c.name },
      links,
      effective: {
        snapshot,
        workflow: flow.name,
        performer: c.name,
        subsystem: c.group,
        blueprint: workspace.catalog[c.bp].name,
        requires: s.requires,
        consumes: s.consumes.map((k) => object(k).name),
        produces: s.produces.map((k) => object(k).name),
      },
      actions: [
        ["Inspect " + c.name, partLink(c.key)],
        ...[...s.consumes, ...s.produces].map(
          (k) => ["Trace " + object(k).name, infoLink(k)] as [string, string],
        ),
        ["Open specification", route(2, appId, c.key, pin)],
      ],
    };
  }
  for (const key of performers) {
    const c = component(key);
    const bp = workspace.catalog[c.bp];
    items["component:" + key] = {
      type: "Component",
      label: c.name,
      definition: { name: c.name, subsystem: c.group, responsibility: c.role },
      links: steps
        .filter((s) => s.performer === key)
        .map((s) => ["Performs", s.id]),
      effective: {
        snapshot,
        blueprint: bp.name + "@" + bp.version,
        exchanges: exchanges
          .filter((e) => e.component === key)
          .map((e) => ({
            [e.relationship]: object(e.object).name,
            direct: e.direct,
            evidence: e.evidence.map((p) => p.workflow + "/" + p.step),
          })),
      },
      actions: [
        ["Open component", partLink(key)],
        ["Open specification", route(2, appId, key, pin)],
      ],
    };
  }
  for (const id of ids) {
    const { binding, ...info } = object(id);
    const links: [string, string][] = [];
    steps.forEach((s) => {
      if (s.produces.includes(id)) links.push(["Produced by", s.id]);
      if (s.consumes.includes(id)) links.push(["Consumed by", s.id]);
    });
    const actions: [string, string][] = [
      ["Explore " + info.name, objectUrl(context.id, pin, id)],
      ["Trace information", infoLink(id)],
    ];
    if (binding)
      actions.push([
        "Binding · " + name(binding),
        route(2, appId, binding, pin),
      ]);
    items["info:" + id] = {
      type: "Information object",
      label: info.name,
      definition: info,
      links,
      effective: {
        snapshot,
        ...info,
        ...(binding ? { bindsTo: name(binding) } : {}),
        exchanges: exchanges
          .filter((e) => e.object === id)
          .map((e) => ({
            [e.relationship]: name(e.component),
            direct: e.direct,
            evidence: e.evidence.map((p) => p.workflow + "/" + p.step),
          })),
      },
      actions,
    };
  }
  const visible = !(
    (selected.startsWith("info:") && !layers.Information) ||
    (selected.startsWith("component:") && group !== "Component")
  );
  const focus = visible && Object.hasOwn(items, selected) ? selected : "";
  const item = items[focus];
  // Show only the unambiguous chain leading to this selection. At a join,
  // walk the incoming branch only if that transition was selected explicitly.
  const trace: Step[] = [];
  const [, from, to] = focus.split(":");
  let cursor = steps.find(
    (s) => s.id === (focus.startsWith("edge:") ? to : focus),
  );
  while (cursor && !trace.includes(cursor)) {
    trace.unshift(cursor);
    const previous = incoming(cursor.id);
    cursor =
      trace.length === 1 && from
        ? previous.find((s) => s.id === from)
        : previous.length === 1
          ? previous[0]
          : undefined;
  }
  const generations = rows(steps);
  const grouped = generations.reduce<{ label: string; levels: Step[][] }[]>(
    (lanes, level) => {
      const label =
        group === "Application"
          ? app.name
          : group === "Team"
            ? app.owner
            : group === "Subsystem"
              ? component(level[0].performer).group
              : name(level[0].performer);
      if (lanes.at(-1)?.label === label) lanes.at(-1)!.levels.push(level);
      else lanes.push({ label, levels: [level] });
      return lanes;
    },
    [],
  );
  const LaneIcon =
    group === "Team" ? Users : group === "Subsystem" ? Layers : Box;
  const displayInfo = (id: string, verb: string) => {
    const info = object(id);
    return (
      <div className="wf-exchange" key={id}>
        {layers.Information && (
          <button
            aria-pressed={focus === "info:" + id}
            title={verb + " " + info.name + " · " + info.classification}
            onClick={() => pick("info:" + id)}
          >
            <Diamond />
            {info.name}
          </button>
        )}
        {layers.Bindings && info.binding && (
          <a href={route(2, appId, info.binding, pin)}>
            {!layers.Information && info.name + " · "}Binds to{" "}
            {name(info.binding)}
            <ArrowRight />
          </a>
        )}
      </div>
    );
  };
  function stepCard(s: Step) {
    const index = generations.findIndex((row) => row.includes(s));
    const row = generations[index];
    const c = component(s.performer),
      bp = workspace.catalog[c.bp];
    const before = incoming(s.id)[0];
    const transition = before?.transitions.find((t) => t.to === s.id);
    const edge = before ? "edge:" + before.id + ":" + s.id : "";
    const isRejected =
      transition?.condition === "invalid" ||
      s.outcome?.toLowerCase().includes("reject");
    return (
      <div key={s.id} className="wf-column" data-traced={trace.includes(s)}>
        {before && (
          <button
            className="wf-transition"
            aria-label={before.name + " to " + s.name}
            aria-pressed={focus === edge}
            onClick={() => pick(edge)}
          >
            {transition?.condition && layers.Decisions && (
              <span className={isRejected ? "wf-negative" : "wf-positive"}>
                <GitFork />
                {transition.condition}
              </span>
            )}
            <ArrowDown />
          </button>
        )}
        {s.consumes
          .filter((id) => !before?.produces.includes(id))
          .map((id) => displayInfo(id, "Consumes"))}
        <button
          className="wf-step"
          aria-pressed={focus === s.id}
          onClick={() => pick(s.id)}
        >
          <span className="wf-number">
            {String(index + 1).padStart(2, "0")}
            {row.length > 1 ? String.fromCharCode(65 + row.indexOf(s)) : ""}
          </span>
          <span>
            {s.name}
            {group !== "Component" && <small>{c.name}</small>}
            {layers.Technology && (
              <small>
                <Icon name={bp.icon} />
                {bp.name} · {bp.version}
              </small>
            )}
          </span>
        </button>
        {s.produces.map((id) => displayInfo(id, "Produces"))}
        {s.outcome && (
          <div
            className={
              "wf-outcome " + (isRejected ? "wf-negative" : "wf-positive")
            }
          >
            {isRejected ? <XCircle /> : <CheckCircle2 />}
            {s.outcome}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="wf-view">
      <div className="wf-main">
        <div className="wf-toolbar">
          <label>
            <WorkflowIcon />
            <select
              aria-label="Workflow"
              value={flow.id}
              onChange={(e) => {
                location.hash = path("", e.target.value);
                setTab("YAML");
              }}
            >
              {workflows.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Group by
            <select
              aria-label="Group by"
              value={group}
              onChange={(e) => groupBy(e.target.value)}
            >
              {["Component", "Subsystem", "Application", "Team"].map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="wf-options">
          {(Object.keys(layers) as (keyof typeof layers)[]).map((l) => (
            <label key={l}>
              <input
                type="checkbox"
                checked={layers[l]}
                onChange={() => setLayers({ ...layers, [l]: !layers[l] })}
              />
              {l}
            </label>
          ))}
        </div>
        {trace.length > 0 && (
          <div
            className="wf-trace"
            role="navigation"
            aria-label="Path to selection"
          >
            {trace.map((s, i) => {
              const condition = trace[i - 1]?.transitions.find(
                (t) => t.to === s.id,
              )?.condition;
              return (
                <div key={s.id}>
                  {i > 0 && <ArrowRight />}
                  {layers.Decisions && condition && <span>{condition}</span>}
                  <button
                    aria-pressed={focus === s.id}
                    onClick={() => pick(s.id)}
                  >
                    {s.name}
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <div
          className="wf-board"
          onClick={(e) => {
            if (!(e.target as Element).closest("button,a")) pick("");
          }}
        >
          {grouped.map(({ label, levels }, i) => (
            <div className="wf-lane" key={i}>
              <div className="wf-label">
                {group === "Component" ? (
                  <button
                    aria-pressed={
                      focus === "component:" + levels[0][0].performer
                    }
                    onClick={() => pick("component:" + levels[0][0].performer)}
                  >
                    <Box />
                    {label}
                  </button>
                ) : (
                  <span>
                    <LaneIcon />
                    {label}
                  </span>
                )}
              </div>
              <div className="wf-track">
                {levels.map((level) => (
                  <div
                    className={
                      "wf-row" +
                      (level.some((s) =>
                        incoming(s.id).some(
                          (prev) => prev.transitions.length > 1,
                        ),
                      )
                        ? " wf-split"
                        : "")
                    }
                    key={level[0].id}
                  >
                    {level.map(stepCard)}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      {open && (
        <div className="wf-inspector" key={focus + flow.id}>
          <div className="wf-kicker">
            {item.type}
            <button aria-label="Close inspector" onClick={() => onOpen(false)}>
              <X />
            </button>
          </div>
          <h2>{item.label}</h2>
          <div className="wf-tabs">
            {["YAML", "Relationships", "Effective"].map((t) => (
              <button
                key={t}
                aria-pressed={t === tab}
                onClick={() => setTab(t)}
              >
                {t}
              </button>
            ))}
          </div>
          {tab === "Relationships" ? (
            <div className="wf-links">
              {item.links.map(([verb, key]) => (
                <button key={verb + key} onClick={() => pick(key)}>
                  <span>
                    <small>{verb}</small>
                    {items[key].label}
                  </span>
                  <ArrowRight />
                </button>
              ))}
            </div>
          ) : (
            <pre>{yaml(tab === "YAML" ? item.definition : item.effective)}</pre>
          )}
          <div className="wf-links">
            {item.actions?.map(([text, url]) => (
              <a href={url} key={url}>
                {text}
                <ArrowRight />
              </a>
            ))}
            {focus && (
              <button onClick={() => pick("")}>
                Inspect {flow.name}
                <WorkflowIcon />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
