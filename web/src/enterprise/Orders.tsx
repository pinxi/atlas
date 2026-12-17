import { useEffect, useState, type ReactNode } from "react";

import {
  Boxes,
  PanelsTopLeft,
  FileCode2,
  Layers,
  ChevronRight,
  ArrowRight,
  ArrowDown,
  PanelRight,
  Box,
  Database,
  Server,
  FileText,
  Workflow,
  GitBranch,
  Users,
  ShieldCheck,
  Network,
  ExternalLink,
  Package,
  StretchHorizontal,
  Code2,
} from "lucide-react";
import {
  states,
  stages,
  orderContractKey,
  components,
  groups,
  membership,
  logicalIds,
  names,
  tabs,
  first,
  blueprints,
  defaults,
  service,
  resolve,
  ref,
  type State,
  type Space,
} from "./orders-model";
import "../style.css";
import "./orders.css";

type Item = {
  name: string;
  note: string;
  icon: string;
  yaml: Record<string, unknown>;
  actions?: [string, string][];
  effective?: Record<string, unknown>;
};
const icons: Record<string, typeof Box> = {
  server: Server,
  database: Database,
  file: FileText,
  component: Box,
  workflow: Workflow,
  team: Users,
  shield: ShieldCheck,
  network: Network,
  core: Code2,
  group: Layers,
  box: Package,
};
export function Icon({ name }: { name: string }) {
  const src = icons[name] ? null : "/icons/" + name + ".svg";
  const I = icons[name] || Box;
  return src ? <img alt="" src={src} /> : <I />;
}
export function yaml(value: unknown, indent = ""): string {
  if (typeof value !== "object" || value === null)
    return typeof value === "string" &&
      /^[\d.]+$|^[@#]|: |[\r\n]|\s#|^(true|false|null)$|^\s|\s$/.test(value)
      ? JSON.stringify(value)
      : String(value);
  if (!Object.keys(value).length) return Array.isArray(value) ? "[]" : "{}";
  return Object.entries(value)
    .map(([key, v]) => {
      const line = indent + (Array.isArray(value) ? "-" : key + ":");
      return (
        line +
        (v && typeof v === "object" && Object.keys(v).length ? "\n" : " ") +
        yaml(v, indent + "  ")
      );
    })
    .join("\n");
}
import { orderUrl, type Context, blueprintId } from "./navigation";
import { workspace } from "./start";
import { applications, type Platform } from "./workspace";
export function Orders({
  context,
  scopePin,
  open,
  show,
}: {
  context: Context;
  scopePin: (platform: Platform) => string;
  open: boolean;
  show: (o: boolean) => void;
}) {
  const { index, selection: focus, v: view, part } = context;
  const space = index === 2 ? "contract" : "blueprint";
  const [selected = "", mode = ""] = focus
    .split("/")
    .slice(index === 2 ? 0 : 1);
  const [effective, setEffective] = useState(false);
  useEffect(() => setEffective(false), [focus, context.pin]);
  const state = workspace.orderStages[scopePin("ecommerce")] || "target";
  const { snap, pins, active, bindings, aws, aurora, hasStorage, version } =
    resolve(state);
  const bp = blueprintId(context);
  const activity = workspace.activities["orders/" + snap.id];
  const choice = blueprints[bp],
    compute = choice.family === "Compute";
  const pos = (id: string) => components.indexOf(id);
  const label = (id: string) => names[pos(id)];
  const spec = (id: string) =>
    groups[membership[pos(id)]] + " r" + snap.pins[membership[pos(id)]];
  const refId = (id: string) => logicalIds[pos(id)];
  const address = (id: string) =>
    groups[membership[pos(id)]].toLowerCase() + "." + refId(id);
  const nav = (
    s: Space,
    t = first[s],
    key = "",
    stage = state,
    tech = bp,
    m = "",
  ) =>
    orderUrl(
      s,
      t,
      stage,
      tech,
      key,
      m,
      context.appId === "orders" ? part.key : "api",
    );
  const local = (key: string) =>
    space === "blueprint"
      ? context.route(
          3,
          context.appId,
          part.key,
          context.pin,
          view,
          bp + "/" + key,
        )
      : nav(space, view, key, state, bp, mode);
  const app = (id = "api", t = "structure") => nav("application", t, id);
  const contract = (id = "api", t = "realization") => nav("contract", t, id);
  const blueprint = (tech: string, t = "architecture", key = "blueprint") =>
    context.route(3, context.appId, part.key, context.pin, t, tech + "/" + key);
  const toState = (s: State) => nav(space, view, selected || "", s, bp, mode);
  const selectedComponent = active.includes(selected)
    ? selected
    : activity.information.find((o) => o.id === selected)?.binding ||
      bindings.find(
        ([c, k]) =>
          selected === c + "-" + k || selected === "net-" + c + "-" + k,
      )?.[0] ||
      "api";
  const intended = active.includes(selectedComponent)
    ? selectedComponent
    : "api";
  const items: Record<string, Item> = {};
  const add = (
    id: string,
    name: string,
    note: string,
    icon: string,
    data: Item["yaml"],
    actions: Item["actions"] = [],
    effective?: Item["effective"],
  ) => {
    items[id] = { name, note, icon, yaml: data, actions, effective };
  };
  const groupNames = groups.filter((_, i) => snap.pins[i]);
  const root = space === "contract" ? "snapshot" : "blueprint";
  const isProposal = state === "proposal";
  const baseline =
    space === "contract" && state === "current" && mode === "baseline";
  const plan = workspace.orderContracts[orderContractKey(state, baseline)];
  const revision = plan.revision;
  const definitions = workspace.orderDefinitions[snap.id];
  const consumers = (s: State) => {
    const { active, pins } = resolve(s);
    return active.filter(
      (c) =>
        pins[c] === bp ||
        (bp === "compute" && blueprints[pins[c]].family === "Compute"),
    );
  };
  const info = activity.information.filter(
    (o) => o.binding && active.includes(o.binding),
  );
  add(
    "snapshot",
    "Orders · " + snap.id,
    snap.label + " · " + snap.stage,
    "group",
    {
      type: "ArchitectureState",
      id: "orders",
      contract: "Contract/orders/" + plan.version,
      label: snap.id,
      application: "orders@" + version,
      realizations: active.map((k) => "orders-" + k),
    },
    [
      ["Inspect realization", contract()],
      ["Open logical application", app("orders")],
    ],
  );
  add(
    "plan",
    "Orders Architecture",
    "Contract · r" + revision,
    "file",
    {
      type: "Contract",
      ...plan,
    },
    [["Open selected snapshot", contract("snapshot", "roadmap")]],
  );
  for (const id of active) {
    const c = blueprints[pins[id]];
    const technical = {
      type: "Realization",
      ...definitions[groups[membership[pos(id)]]].components.find(
        (x) => x.id === id,
      ),
      blueprint: ref(pins[id]),
    };
    const resolved = {
      ...technical,
      inputs: {
        ...c.effective.configuration,
        ...c.inputs,
        ...Object.fromEntries(
          bindings
            .filter((b) => b[0] === id)
            .map((b) => [b[1], address(b[2]) + "." + b[3]]),
        ),
      },
      outputs: c.effective.interfaces.outputs,
    };
    // A declared endpoint type isn't a resolved address.
    for (const [key, value] of Object.entries(c.inputs)) {
      if (
        typeof value === "string" &&
        !bindings.some(([from, input]) => from === id && input === key)
      )
        delete (resolved.inputs as Record<string, unknown>)[key];
    }
    add(
      id,
      label(id),
      spec(id) + " · " + c.name,
      c.icon,
      technical,
      [
        ["Open " + c.name, blueprint(pins[id])],
        [
          "Inspect bindings",
          contract(
            bindings
              .find(([source, , target]) => source === id || target === id)
              ?.slice(0, 2)
              .join("-") || id,
            "bindings",
          ),
        ],
        ["Logical component", app(id)],
      ],
      resolved,
    );
  }
  groupNames.forEach((g, i) => {
    const cs = active.filter((id) => membership[pos(id)] === i);
    add(
      "g" + i,
      g,
      "Subsystem specification · r" + snap.pins[i],
      "group",
      {
        ...definitions[g],
        specifies: "orders/" + g.toLowerCase(),
        reference: definitions[g].specifies,
        revision: snap.pins[i],
      },
      cs.map((c) => [label(c), contract(c)]),
    );
  });
  for (const { id, name, classification, version, binding } of info) {
    const dest = binding!;
    const links = activity.exchanges
      .filter((x) => x.object === id)
      .map(
        (x) =>
          [
            (x.relationship === "PRODUCES" ? "Produced by " : "Consumed by ") +
              label(x.component),
            app(x.component),
          ] as [string, string],
      );
    add(
      id,
      name,
      classification + " · v" + version,
      "file",
      { name, type: "InformationObject", version, classification },
      [
        ...links,
        ["Trace information", app(id, "flows")],
        ["Open " + blueprints[pins[dest]].name, blueprint(pins[dest])],
      ],
      {
        snapshot: snap.id,
        information: name + "@" + version,
        bindsTo: address(dest),
        blueprint: ref(pins[dest]),
      },
    );
  }
  bindings.forEach(([from, input, to, output, protocol]) => {
    const key = from + "-" + input,
      source = address(from),
      target = address(to);
    add(
      key,
      label(from) + " → " + label(to),
      "Interface binding · " + snap.id,
      "network",
      { source, relationship: "BINDS_TO", input, target, output },
      [
        ["Open " + label(from), contract(from)],
        ["Open " + label(to), contract(to)],
        [
          "Trace connection",
          nav("contract", "architecture", "net-" + key, state, bp, "network"),
        ],
      ],
    );
    add(
      "net-" + key,
      label(from) + " → " + label(to),
      "Intended connection · " + snap.id,
      "shield",
      {
        source,
        relationship: "CONNECTS_TO",
        target,
        endpoint: output,
        protocol,
        encryption: "TLS",
        verification:
          to === "db"
            ? aurora
              ? "sslmode=verify-full"
              : "Oracle server DN"
            : "Server certificate",
      },
      [["Inspect interface binding", contract(key, "bindings")]],
    );
  });
  const bpData = choice.display;
  const config = { ...choice.effective.configuration, ...choice.inputs };
  const targetMax = blueprints.private.effective.configuration?.max;
  const proposalMax = blueprints.next.effective.configuration?.max;
  add(
    "blueprint",
    choice.name,
    (bp === "compute" ? "Abstract" : "Consumable") + " · v" + choice.version,
    choice.icon,
    bpData,
    [
      ["Explore composition", blueprint(bp, "composition")],
      ["Trace consumers", blueprint(bp, "consumers")],
      ...(bp === "private"
        ? [
            ["Preview capacity change", blueprint("next", "history")] as [
              string,
              string,
            ],
          ]
        : []),
    ],
    {
      ...bpData,
      interfaces: {
        inputs: config,
        outputs: choice.effective.interfaces.outputs,
      },
      implementations: choice.services.map((k) => service[k][0]),
    },
  );
  for (const id of choice.services) {
    const [name, icon, product, tf] = service[id];
    add(
      "svc-" + id,
      name,
      "Product resource" + " · v" + workspace.serviceDefinitions[id].version,
      icon,
      {
        ...workspace.serviceDefinitions[id].service,
        name,
        product,
        resourceType: tf || undefined,
      },
      [["Inspect implementation", blueprint(bp, "composition", "svc-" + id)]],
    );
    // Compatibility alias for saved pre-consolidation selections.
    items["core-" + id] = items["svc-" + id];
    add(
      "product-" + id,
      product,
      "Technology product",
      icon,
      { name: product, type: "Product" },
      [["Trace implementation", blueprint(bp, "composition", "svc-" + id)]],
    );
  }
  // An explicit overview keeps the inspector on the parent even in views
  // that otherwise default to a component or a binding on first entry.
  items.overview = items[root];
  const fallback: Record<string, string> = {
    structure: "api",
    workflow: "validate",
    flows: "record",
    dependencies: "cap",
    roadmap: "snapshot",
    realization: root,
    architecture:
      space === "contract" && ["security", "network"].includes(mode)
        ? "net-batch-database"
        : root,
    bindings: mode === "information" ? "record" : "batch-database",
    history: space === "contract" ? "plan" : root,
  };
  const selection = Object.hasOwn(items, selected)
    ? selected
    : space === "contract" &&
        view === "configuration" &&
        active.includes(part.key)
      ? part.key
      : fallback[view] || root;
  const item = items[selection];
  const pick = (id: string) => {
    location.hash = local(open && selection === id ? "overview" : id);
    show(true);
    setEffective(false);
  };
  const card = (id: string, note?: string, icon?: string) => (
    <button
      key={id}
      className={"oc-card " + (items[id].icon === "file" ? "info" : "")}
      aria-pressed={id === selection}
      onClick={() => pick(id)}
    >
      <Icon name={icon || items[id].icon} />
      <span>
        {items[id].name}
        <small>{note || items[id].note}</small>
      </span>
    </button>
  );
  const edge = (text: string) => (
    <span className="oc-edge">
      {text}
      <ArrowRight />
    </span>
  );
  const row = (...children: ReactNode[]) => (
    <div className="oc-path">
      {children.map((child, i) => (
        <div key={i}>{child}</div>
      ))}
    </div>
  );
  const jump = (text: string, to: string) => (
    <a className="oc-link" href={to}>
      {text}
      <ChevronRight />
    </a>
  );
  const toggle = (opts: string[]) => (
    <div className="oc-switch">
      {opts.map((o, i) => (
        <a
          key={o}
          href={nav(
            space,
            view,
            view === "bindings"
              ? i
                ? "record"
                : "batch-database"
              : view === "architecture"
                ? i
                  ? selection.startsWith("net-")
                    ? selection
                    : "net-batch-database"
                  : "api"
                : i
                  ? "api"
                  : "record",
            state,
            bp,
            i ? o.toLowerCase() : "",
          )}
          aria-current={mode === o.toLowerCase() || (!mode && !i)}
        >
          {o}
        </a>
      ))}
    </div>
  );
  const board = (heading: string, content: ReactNode) => (
    <section className="oc-board">
      <div className="oc-caption">{heading}</div>
      {content}
    </section>
  );
  function roadmap() {
    if (baseline)
      return (
        <>
          {board("Current state", card("snapshot"))}
          {board(
            "Existing technology",
            <div className="oc-cards">{active.map((c) => card(c))}</div>,
          )}
          {jump(
            "Follow the migration in revision 2",
            nav("contract", "roadmap", "plan", "current"),
          )}
        </>
      );
    return (
      <>
        <div className="oc-road">
          <div className="oc-gridline">
            <button
              aria-pressed={selection === "plan"}
              onClick={() => pick("plan")}
            >
              Contract r{revision}
            </button>
            {stages.slice(0, 3).map((s) => (
              <a key={s} href={toState(s)} aria-current={s === state}>
                <small>
                  {states[s].label} · {states[s].id}
                </small>
                {states[s].stage}
              </a>
            ))}
          </div>
          {groups.map((g, i) => (
            <div key={g} className="oc-gridline">
              <b>{g}</b>
              {stages.slice(0, 3).map((s, j) => {
                const r = states[s].pins[i];
                const prev = j ? states[stages[j - 1]].pins[i] : r;
                const text = [
                  ["Existing web + API", "Public Web + API"],
                  ["Oracle", "Aurora"],
                  ["Existing worker", "Private Worker"],
                  ["Standard Storage"],
                ][i][r - 1];
                return r ? (
                  <a
                    key={s}
                    href={nav("contract", "realization", "g" + i, s)}
                    aria-current={s === state}
                  >
                    {text}
                    <small>
                      Specification r{r}
                      {prev !== r && (
                        <strong className="oc-delta">
                          {prev ? "Changed from r" + prev : "Added"}
                        </strong>
                      )}
                    </small>
                  </a>
                ) : (
                  <span key={s}>—</span>
                );
              })}
            </div>
          ))}
        </div>
        {board(
          "Separate scenarios",
          <div className="oc-list">
            {stages.slice(3).map((s) => (
              <a key={s} href={toState(s)} aria-current={state === s}>
                <b>
                  {states[s].id} · {states[s].label}
                </b>
                <span>
                  {s === "alternative"
                    ? "Second Aurora reader · Data r3"
                    : "Revision 3 · Private API " +
                      blueprints.next.version +
                      " · Maximum " +
                      proposalMax}
                </span>
                <ChevronRight />
              </a>
            ))}
          </div>,
        )}
        {jump("Explore " + snap.id + " realization", contract("api"))}
      </>
    );
  }
  function bindingRows(network = false) {
    return (
      <div className="oc-list">
        {bindings.map(([from, input, to, output, protocol]) => {
          const id = (network ? "net-" : "") + from + "-" + input;
          return (
            <button
              key={id}
              aria-pressed={selection === id}
              onClick={() => pick(id)}
            >
              <span>
                <b>{label(from)}</b>
                <small>{network ? "Initiator" : input}</small>
              </span>
              <span className="oc-mid">
                {network ? protocol : "Binds to"}
                <ArrowRight />
              </span>
              <span>
                <b>{label(to)}</b>
                <small>{output}</small>
              </span>
            </button>
          );
        })}
      </div>
    );
  }
  function contractPage() {
    if (view === "roadmap") return roadmap();
    if (view === "history")
      return (
        <>
          {board(
            "Revision history",
            <div className="oc-list">
              {(["proposal", "target", "current"] as State[]).map((s, i) => (
                <a
                  key={s}
                  aria-current={revision === 3 - i ? "true" : undefined}
                  href={nav(
                    "contract",
                    "roadmap",
                    "plan",
                    s,
                    bp,
                    s === "current" ? "baseline" : "",
                  )}
                >
                  <b>Revision {3 - i}</b>
                  <span>
                    {
                      [
                        "Proposed · Adds S5",
                        "Published · Plans S2, S3 and S4",
                        "Baseline · On-premises S1",
                      ][i]
                    }
                  </span>
                  <ChevronRight />
                </a>
              ))}
            </div>,
          )}
          {jump("Inspect the proposed Blueprint", blueprint("next", "history"))}
        </>
      );
    if (view === "realization")
      return (
        <>
          <div className="oc-column-head oc-caption">
            <span>Subsystem</span>
            <span>Logical component</span>
            <span>Pinned Blueprint</span>
          </div>
          {groupNames.map((g, i) => (
            <section className="oc-spec" key={g}>
              <button
                aria-pressed={selection === "g" + i}
                onClick={() => pick("g" + i)}
              >
                <Layers />
                {g} <small>r{snap.pins[i]}</small>
              </button>
              <div>
                {active
                  .filter((c) => membership[pos(c)] === i)
                  .map((c) => (
                    <div key={c} className="oc-map">
                      {card(
                        c,
                        "Spec r" + snap.pins[i] + " · " + address(c),
                        "component",
                      )}
                      {edge("Requires")}
                      <a
                        href={context.route(
                          3,
                          context.appId,
                          c,
                          context.pin,
                          "architecture",
                          pins[c] + "/blueprint",
                        )}
                      >
                        <Icon name={blueprints[pins[c]].icon} />
                        <span>
                          {blueprints[pins[c]].name}
                          <small>
                            Blueprint v{blueprints[pins[c]].version}
                          </small>
                        </span>
                        <ChevronRight />
                      </a>
                    </div>
                  ))}
              </div>
            </section>
          ))}
          {jump(
            "View assembled architecture",
            contract(intended, "architecture"),
          )}
        </>
      );
    if (view === "architecture")
      return (
        <>
          {toggle(["Infrastructure", "Network", "Security"])}
          {mode === "network" ? (
            board("Intended connections", bindingRows(true))
          ) : mode === "security" ? (
            <>
              {board(
                "Intended security · Trust and verification",
                <div className="oc-list">
                  {bindings.map(([from, input, to, output, protocol]) => {
                    const id = "net-" + from + "-" + input;
                    return (
                      <button
                        key={id}
                        onClick={() => pick(id)}
                        aria-pressed={selection === id}
                      >
                        <span>
                          <ShieldCheck /> {label(from)}
                          <small>
                            to {label(to)} · {output}
                          </small>
                        </span>
                        <b>
                          {protocol}
                          {!protocol.includes("TLS") && <small>TLS</small>}
                        </b>
                        <span>{String(items[id].yaml.verification)}</span>
                      </button>
                    );
                  })}
                </div>,
              )}
              {aws &&
                board(
                  "Inherited controls",
                  <div className="oc-cards">
                    {card("web", "WAF · public ingress")}
                    {card("api", "Approved callers · internal ALB")}
                    {aurora && card("batch", "Inbound traffic disabled")}
                  </div>,
                )}
            </>
          ) : (
            <>
              {board(
                aws
                  ? "AWS · Application tier"
                  : "Data center · Application tier",
                row(card("web"), edge("HTTPS"), card("api")),
              )}
              {board(
                aurora
                  ? "AWS · Data and reporting"
                  : "Data center · Retained workloads",
                row(
                  card("batch"),
                  edge(aurora ? "Reader" : "Writer"),
                  card(
                    "db",
                    aurora
                      ? state === "alternative"
                        ? "Aurora · 2 readers"
                        : "Aurora · 1 reader"
                      : "Oracle",
                  ),
                ),
              )}
              {board(
                "Database connection" +
                  (state === "hybrid" ? " · Private hybrid route" : ""),
                row(
                  card("api"),
                  edge(aurora ? "Writer · 5432" : "Oracle TCPS"),
                  card("db"),
                ),
              )}
              {hasStorage &&
                board(
                  "Amazon S3 · Output storage",
                  <>
                    {row(card("api"), edge("Exports"), card("bucket"))}
                    {aurora &&
                      row(card("batch"), edge("Reports"), card("bucket"))}
                  </>,
                )}
            </>
          )}
          {jump(
            "Inspect bindings",
            contract(
              selection.startsWith("net-")
                ? selection.slice(4)
                : "batch-database",
              "bindings",
            ),
          )}
        </>
      );
    if (view === "bindings")
      return (
        <>
          {toggle(["Interfaces", "Information"])}
          {mode === "information"
            ? board(
                "Information objects → technical destinations",
                <div className="oc-list">
                  {info.map(
                    ({
                      id: k,
                      name,
                      classification: type,
                      version: v,
                      binding,
                    }) => {
                      const dest = binding!;
                      return (
                        <button
                          key={k}
                          aria-pressed={k === selection}
                          onClick={() => pick(k)}
                        >
                          <span>
                            <b>{name}</b>
                            <small>
                              {type} · {v}
                            </small>
                          </span>
                          <span className="oc-mid">
                            Binds to <ArrowRight />
                          </span>
                          <span>
                            <b>{label(dest)}</b>
                            <small>{blueprints[pins[dest]].name}</small>
                          </span>
                        </button>
                      );
                    },
                  )}
                </div>,
              )
            : board("Component inputs → outputs", bindingRows())}
          {jump(
            "Trace network paths",
            nav(
              "contract",
              "architecture",
              bindings.some(([from, input]) => selection === from + "-" + input)
                ? "net-" + selection
                : "net-batch-database",
              state,
              bp,
              "network",
            ),
          )}
        </>
      );
    return (
      <>
        {board(
          "Component specifications",
          <div className="oc-cards">{active.map((id) => card(id))}</div>,
        )}
        {active.includes(selection) &&
          board(
            label(selection) + " · Effective inputs",
            <pre>{yaml(items[selection].effective?.inputs)}</pre>,
          )}
        {aws &&
          selection === "api" &&
          board(
            "Orders API · Maximum capacity",
            <div className="oc-steps">
              <span>
                Compute<b>{defaults.max}</b>
              </span>
              <ArrowRight />
              <span>
                Private API<b>{isProposal ? proposalMax : targetMax}</b>
              </span>
              <ArrowRight />
              <span>
                Effective max<b>{isProposal ? proposalMax : targetMax}</b>
              </span>
            </div>,
          )}
        {aws &&
          selection === "api" &&
          jump(
            isProposal
              ? "Return to target · max " + targetMax
              : "Preview API " +
                  blueprints.next.version +
                  " · max " +
                  proposalMax,
            nav(
              "contract",
              "configuration",
              "api",
              isProposal ? "target" : "proposal",
            ),
          )}
      </>
    );
  }
  function blueprintPage() {
    const svc =
      choice.services.find((k) => selection.endsWith("-" + k)) ||
      choice.services[0];

    if (view === "composition")
      return (
        <>
          {compute && bp !== "compute" && (
            <div className="oc-parent">
              <span>
                {choice.name} v{choice.version}
              </span>
              {edge("Specializes")}
              <a href={blueprint("compute", "composition", "blueprint")}>
                Compute v{blueprints.compute.version}
              </a>
            </div>
          )}
          {board(
            "Product resources",
            <div className="oc-cards">
              {choice.services.map((k) =>
                card("svc-" + k, "v" + workspace.serviceDefinitions[k].version),
              )}
            </div>,
          )}
          {board(
            "Implementation",
            row(card("blueprint"), edge("Includes"), card("product-" + svc)),
          )}
          {jump(
            "Trace impact to Orders",
            blueprint(bp, "consumers", "svc-" + svc),
          )}
        </>
      );
    if (view === "consumers") {
      const fromResource =
        selection === "core-" + svc || selection === "svc-" + svc;
      const enterprise = Object.entries(workspace.consumers)
        .filter(([k]) =>
          fromResource
            ? blueprints[k].services.includes(svc)
            : bp === "compute"
              ? blueprints[k].family === "Compute"
              : k === bp,
        )
        .flatMap(([k, rows]) =>
          rows
            .filter((r) => scopePin(r.platform) === r.pin)
            .map((r) => ({ ...r, bp: k })),
        );
      const matches = (s: State) =>
        fromResource
          ? resolve(s).active.filter((c) =>
              blueprints[resolve(s).pins[c]].services.includes(svc),
            )
          : consumers(s);
      return (
        <>
          {fromResource && (
            <div className="oc-caption">Impact of {items[selection].name}</div>
          )}
          {board(
            (bp === "compute" && !fromResource
              ? "All Compute variants"
              : "Enterprise") +
              " · Ecommerce " +
              scopePin("ecommerce").toUpperCase() +
              " / Commercial Banking " +
              scopePin("banking").toUpperCase(),
            <div className="oc-list oc-enterprise">
              {!enterprise.length && (
                <p>No matching components in these two platform snapshots.</p>
              )}
              {enterprise.map(
                ({ platform, pin, app: a, component: k, bp: b }) => {
                  const entity = applications(pin)[a],
                    p = entity.parts.find((part) => part.key === k)!;
                  return (
                    <a
                      key={platform + "/" + a + "/" + k}
                      href={context.route(2, a, k, pin, "", "", platform)}
                    >
                      <span>
                        {workspace.platforms[platform].title} ·{" "}
                        {pin.toUpperCase()}
                        <small>
                          {entity.name} · {entity.snapshot}
                        </small>
                      </span>
                      <span>
                        {p.name}
                        <small>
                          {blueprints[b].name} v{blueprints[b].version}
                        </small>
                      </span>
                      <ChevronRight />
                    </a>
                  );
                },
              )}
            </div>,
          )}
          {board(
            "Orders · All scenarios",
            <div className="oc-list">
              {stages.map((s) => (
                <div
                  className="oc-consumers"
                  key={s}
                  aria-current={s === state ? "true" : undefined}
                >
                  <b>
                    {states[s].id} · {states[s].label}
                  </b>
                  <div>
                    {matches(s).map((c) => (
                      <a
                        key={c}
                        href={nav(
                          "contract",
                          "realization",
                          c,
                          s,
                          resolve(s).pins[c],
                        )}
                      >
                        {label(c)}
                        <ExternalLink />
                      </a>
                    ))}
                    {!matches(s).length && (
                      <small>No use in this snapshot</small>
                    )}
                  </div>
                </div>
              ))}
            </div>,
          )}
          {bp === "next" &&
            !fromResource &&
            jump(
              "Inspect Orders proposal",
              nav("contract", "configuration", "api", "proposal", "next"),
            )}
          {jump("Explore Order Processing", app("cap", "dependencies"))}
        </>
      );
    }
    if (view === "configuration")
      return (
        <>
          {board(
            "Effective inputs",
            <div className="oc-list">
              {!Object.keys(config).length && (
                <small>No configurable inputs</small>
              )}
              {Object.entries(config).map(([key, val]) => (
                <div key={key}>
                  <b>{key}</b>
                  <span>{String(val)}</span>
                  <small>
                    {choice.origins["configuration." + key]?.startsWith(
                      "Blueprint/compute/",
                    )
                      ? "Compute"
                      : choice.name}
                  </small>
                </div>
              ))}
            </div>,
          )}
          {board(
            "Outputs",
            <div className="oc-switch">
              {choice.effective.interfaces.outputs.map((o) => (
                <code key={o}>{o}</code>
              ))}
              {!compute && !choice.outputs.length && (
                <small>No exposed outputs</small>
              )}
            </div>,
          )}
          {compute &&
            board(
              "Terraform mapping",
              row(
                card("blueprint", "max = " + config.max),
                edge("Maps to"),
                card("svc-asg", "max_size"),
              ),
            )}
          {bp === "private" &&
            jump(
              "Preview v" + blueprints.next.version,
              blueprint("next", "history"),
            )}
        </>
      );
    const revisions = Object.entries(blueprints)
      .filter(([, item]) => item.id === choice.id)
      .sort(([, a], [, b]) =>
        a.version.localeCompare(b.version, undefined, { numeric: true }),
      );
    if (view === "history")
      return (
        <>
          {board(
            "Revision history",
            <div className="oc-list">
              {revisions.map(([k, item]) => (
                <a
                  key={k}
                  href={blueprint(k, "history")}
                  aria-current={bp === k}
                >
                  <b>v{item.version}</b>
                  <span>
                    {item.metadata?.lifecycle}
                    {item.effective.configuration?.max != null &&
                      " · max " + item.effective.configuration.max}
                  </span>
                  <ChevronRight />
                </a>
              ))}
            </div>,
          )}
        </>
      );
    return (
      <>
        {compute ? (
          <section className="oc-infra">
            <div className="oc-caption">AWS Cloud · Workload VPC</div>
            {choice.services.includes("alb") ? (
              <>
                {row(
                  card(
                    bp === "public" ? "svc-waf" : "svc-sg",
                    bp === "public" ? "Public ingress" : "Approved callers",
                  ),
                  edge("HTTPS · 443"),
                  card("svc-alb", choice.ingress + " ALB"),
                )}
                <ArrowDown />
              </>
            ) : (
              <p>
                {bp === "compute"
                  ? "Optional ingress defined by specialization"
                  : "No inbound application traffic"}
              </p>
            )}
            <div className="oc-fleet">
              <div className="oc-caption">
                Private workload subnets · Auto Scaling group
              </div>
              {card(
                "svc-asg",
                "Capacity " +
                  config.min +
                  " – " +
                  config.max +
                  " · Desired " +
                  config.desired,
              )}
              <div className="oc-cards">
                {["A", "B"].map((zone) => (
                  <button
                    className="oc-zone"
                    key={zone}
                    aria-pressed={selection === "svc-launch"}
                    onClick={() => pick("svc-launch")}
                  >
                    <Icon name="ec2" />
                    <span>
                      Availability zone {zone}
                      <small>EC2 capacity · Launch template</small>
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <div className="oc-cards">
              {card("svc-profile", "Workload identity")}
              {card("svc-ssm", "Management")}
              {card("svc-logs", "Encrypted logs")}
            </div>
          </section>
        ) : (
          board(
            "Product resources",
            <div className="oc-cards">
              {choice.services.map((k) => card("svc-" + k, service[k][2]))}
            </div>,
          )
        )}
      </>
    );
  }
  return (
    <div className="orders">
      <div className="oc-body">
        <div className="oc-main" key={space + view + mode}>
          {selected && !Object.hasOwn(items, selected) && (
            <p role="status">
              Previous selection unavailable in this view. Showing {item.name}.
            </p>
          )}
          {space === "contract" ? contractPage() : blueprintPage()}
        </div>
        {open && (
          <div className="oc-inspector" key={selection + state}>
            <div className="oc-caption">
              Inspector{" "}
              <button aria-label="Close inspector" onClick={() => show(false)}>
                ×
              </button>
            </div>
            <div className="oc-identity">
              <Icon name={item.icon} />
              <span>
                {item.name}
                <small>{item.note}</small>
              </span>
            </div>
            {item.yaml.relationship === "CONNECTS_TO" && (
              <dl className="oc-connection">
                <dt>Endpoint</dt>
                <dd>{String(item.yaml.endpoint)}</dd>
                <dt>Protocol</dt>
                <dd>{String(item.yaml.protocol)}</dd>
                <dt>Encryption</dt>
                <dd>{String(item.yaml.encryption)}</dd>
                <dt>Verification</dt>
                <dd>{String(item.yaml.verification)}</dd>
              </dl>
            )}
            <div className="oc-tabs">
              <button
                aria-current={!effective || !item.effective}
                onClick={() => setEffective(false)}
              >
                YAML
              </button>
              {item.effective && (
                <button
                  aria-current={effective}
                  onClick={() => setEffective(true)}
                >
                  Effective
                </button>
              )}
            </div>
            <pre>
              {yaml(effective && item.effective ? item.effective : item.yaml)
                .split("\n")
                .map((line, i) => {
                  const k = line.indexOf(":") + 1;
                  return (
                    <div key={i}>
                      <b>{line.slice(0, k)}</b>
                      {line.slice(k)}
                    </div>
                  );
                })}
            </pre>
            {info.some((o) => o.id === selection) && (
              <div className="oc-binding">
                <small>Binding · {snap.id}</small>
                <b>{label(info.find((o) => o.id === selection)!.binding!)}</b>
                {
                  blueprints[
                    pins[info.find((o) => o.id === selection)!.binding!]
                  ].name
                }
              </div>
            )}
            {item.actions?.length ? (
              <>
                <div className="oc-caption">Explore</div>
                {item.actions.map(([text, to]) => (
                  <a
                    key={text}
                    className="oc-next"
                    href={to}
                    onClick={() => {
                      if (innerWidth <= 930) show(false);
                    }}
                  >
                    {text}
                    <ChevronRight />
                  </a>
                ))}
              </>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
