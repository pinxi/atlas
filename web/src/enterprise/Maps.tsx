import { useState, type ReactNode } from "react";
import {
  Box,
  Layers,
  Database,
  FileText,
  ArrowRight,
  Server,
  Globe,
  SquareTerminal,
  HardDrive,
  Store,
  ReceiptText,
  Building2,
  Radio,
  FileBarChart,
  Monitor,
  Files,
  Check,
  ShieldCheck,
  ScanSearch,
  ClipboardCheck,
  ChevronRight,
} from "lucide-react";
import { stringify } from "yaml";
import { items, type Link } from "./start";
import { children, entityPath, nameOf } from "./entity-path";
import {
  selectionOf,
  isAccess,
  isReceived,
  definitionOf,
  related,
  scopeOf,
  links,
  edgeKey,
  edgeByKey,
} from "./architecture";
import { RecordEditor } from "./BlueprintRecord";
import { Icon as AwsIcon } from "./Orders";
import { DisplayToggle } from "./ContractGraph";
import { RelationGraph } from "./RelationGraph";
import "./maps.css";
type Props = {
  subject: string;
  view: string;
  selected: string;
  onSelect: (key: string) => void;
};
const symbols: Record<string, typeof Box> = {
  stream: Radio,
  gateway: Globe,
  ledger: Database,
  reporting: FileBarChart,
  simulation: Server,
  intake: Files,
  snapshot: FileBarChart,
  engine: Server,
  store: HardDrive,
  profiles: Database,
  staging: HardDrive,
  validate: Check,
  identity: Building2,
  orders: Store,
  billing: ReceiptText,
  transaction: Building2,
  fraud: ShieldCheck,
  monitor: ScanSearch,
  review: ClipboardCheck,
  triage: ClipboardCheck,
  settlement: Layers,
  operations: Monitor,
  regulatory: FileBarChart,
  web: Monitor,
  api: SquareTerminal,
  batch: FileBarChart,
  db: Database,
  bucket: HardDrive,
  publisher: Radio,
  worker: Server,
  reports: Files,
  msk: Radio,
  apigee: Globe,
  cache: Database,
};

const labels: Record<string, string> = {
  INCLUDES: "Includes",
  DEFINES: "Defines",
  REQUIRES: "Requires",
  BINDS_TO: "Binds to",
  PROVIDES: "Provides",
  SPECIALIZES: "Specializes",
  SCOPES: "Scopes",
};
export function Maps({ subject, view, selected, onSelect }: Props) {
  const {
    platform,
    apps,
    parts,
    technical,
    exchanges,
    participants,
    flows,
    endpoints,
  } = scopeOf(subject);
  const architecture = view === "architecture";
  const [layers, set] = useState<string[]>([
    "Information flows",
    "Shared resources",
  ]);
  const visible = (k: string) => layers.includes(k);
  const technology = architecture
    ? visible("Technology")
    : view !== "information";
  const [graph, setGraph] = useState(true);
  const information = view === "information";
  const binding = view === "bindings";
  const resolved = information
    ? participants
    : binding
      ? technical
      : technical.filter(isAccess);
  const unspecified =
    view === "connectivity"
      ? technical.filter(
          (e) =>
            e.type === "BINDS_TO" &&
            !e.properties?.access &&
            items[e.to]?.kind === "Component" &&
            links.some(
              (n) =>
                n.type === "REQUIRES" && n.from === e.from && n.to === e.to,
            ),
        )
      : [];
  const edges = [...resolved, ...unspecified];
  const shared = visible("Shared resources");
  const banking = subject === "Platform/banking";
  const focus = edgeByKey(selected);
  const touched = (key: string) =>
    focus?.from === key ||
    focus?.to === key ||
    related(selected).some((e) => e.from === key || e.to === key);
  function card(id: string, expanded = false, adjacent?: boolean) {
    const item = items[id];
    if (!item) return null;
    const key = item.id.split("#").at(-1)!;
    const kind =
      item.kind === "Information"
        ? "info"
        : item.kind === "Application"
          ? "app"
          : item.parent?.startsWith("Platform/") || item.kind === "Binding"
            ? "resource"
            : "component";
    const implementation = selectionOf(id);
    const bp =
      item.kind === "Blueprint" ? item : items[implementation?.blueprint];
    const icon =
      bp?.metadata?.icon || items[bp?.effective?.includes?.[0]]?.metadata?.icon;
    const Icon =
      symbols[key] ||
      (kind === "info" ? FileText : kind === "resource" ? Layers : Box);
    const title =
      item.kind === "Binding" && item.name === item.id
        ? item.name
            .replaceAll("-", " ")
            .replace(/(^| )\w/g, (c) => c.toUpperCase())
        : item.name;
    const owner = item.parent;
    const outside =
      owner &&
      (!architecture || items[owner]?.kind === "Application") &&
      owner !== subject &&
      !apps.includes(owner) &&
      items[subject].kind !== "Information";
    const subtitle =
      item.kind === "Blueprint"
        ? "Blueprint · v" + item.version
        : kind === "app"
          ? children(id).length +
            (children(id).length === 1 ? " component" : " components")
          : kind === "info"
            ? item.metadata?.classification
            : outside
              ? nameOf(owner) + " · External"
              : technology && bp && bp.name !== title
                ? bp.name + (architecture ? " · v" + bp.version : "")
                : kind === "resource"
                  ? bp?.name ||
                    implementation?.allocation ||
                    (item.parent ? nameOf(item.parent) : item.kind)
                  : owner
                    ? nameOf(owner)
                    : item.kind;
    return (
      <button
        className={"mx-card mx-" + kind}
        aria-pressed={selected === id}
        data-related={adjacent ?? touched(id)}
        onClick={() => onSelect(id)}
        title={[title, subtitle].filter(Boolean).join(" · ")}
      >
        <span className="mx-symbol">
          {technology && icon ? <AwsIcon name={icon} /> : <Icon />}
        </span>
        <span className="mx-text">
          <strong>{title}</strong>
          <small>{subtitle}</small>
        </span>
        {expanded && (
          <span className="mx-app-details">
            {children(id).map((k) => (
              <span key={k}>
                <Box />
                {nameOf(k)}
              </span>
            ))}
          </span>
        )}
      </button>
    );
  }
  function relationButton(e: Link, text = labels[e.type] || e.type) {
    return (
      <button
        className={"mx-rel" + (e.type === "BINDS_TO" ? " mx-dashed" : "")}
        aria-label={
          nameOf(e.from) +
          " " +
          (labels[e.type] || e.type).toLowerCase() +
          " " +
          nameOf(e.to)
        }
        aria-pressed={selected === edgeKey(e)}
        onClick={() => onSelect(edgeKey(e))}
      >
        {text}
      </button>
    );
  }
  function caption(e: Link) {
    const p = e.properties;
    if (!binding && isAccess(e) && p?.access === "ingress") return "Routes to";
    if (unspecified.includes(e)) return "Access unspecified";
    const verb = isReceived(e) ? "Required by" : labels[e.type];
    if (p?.field === "manages")
      return p.role ? "Manages · " + p.role : "Manages";
    if (p?.via) return verb + " via " + nameOf(p.via);
    if (p?.requirement === "hosting" && p.capabilities?.length)
      return p.capabilities.map(nameOf).join(" · ");
    const action =
      p?.allocation ||
      p?.access ||
      (p?.requirement && !p.requirement.includes("/") ? p.requirement : "");
    return [
      action ? action[0].toUpperCase() + action.slice(1) : verb,
      ...(p?.capabilities || []).map(nameOf),
    ].join(" · ");
  }
  // Flow views orient the diagram; selection retains the authored edge.
  const reverse = (e: Link) =>
    isReceived(e) ||
    (!binding && isAccess(e) && e.properties?.access === "ingress");
  function network(data: Link[], label: string) {
    return (
      <RelationGraph
        label={label}
        selected={selected}
        onEdge={onSelect}
        edges={data.map((e) => ({
          key: edgeKey(e),
          from: reverse(e) ? e.to : e.from,
          to: reverse(e) ? e.from : e.to,
          type: e.type,
          caption: caption(e),
        }))}
        renderNode={(id, adjacent) => card(id, false, adjacent)}
      />
    );
  }
  function row(e: Link) {
    const details = [
      unspecified.includes(e) ? "Access unspecified" : e.properties?.access,
      e.properties?.allocation,
      e.properties?.via && "Via " + nameOf(e.properties.via),
      e.properties?.role,
      e.properties?.requirement &&
        !e.properties.requirement.includes("/") &&
        e.properties.requirement,
      ...(e.properties?.capabilities || []).map(nameOf),
    ].filter(Boolean);
    return (
      <div className="mx-row" key={edgeKey(e)}>
        {card(e.from)}
        <div className="mx-link">
          {relationButton(
            e,
            e.properties?.field === "manages" ? "Manages" : undefined,
          )}
          <ArrowRight />
          {details.length > 0 && <small>{details.join(" · ")}</small>}
        </div>
        {card(e.to)}
      </div>
    );
  }
  const selection = selected && (
    <div className="mx-tools mx-selection">
      <strong>
        {items[selected]?.name ||
          (focus &&
            nameOf(focus.from) +
              " · " +
              labels[focus.type] +
              " · " +
              nameOf(focus.to))}
      </strong>
      <button onClick={() => onSelect("")}>Clear selection</button>
    </div>
  );
  if (!architecture) {
    const heading = information
      ? "Information flow"
      : binding
        ? "Bindings"
        : "Connectivity";
    const hint = information
      ? "Information providers and consumers"
      : binding
        ? "Implementation and provider selections"
        : "Access between implementations";
    return (
      <div className="mx">
        <div className="mx-tools">
          <span className="mx-hint">
            {view === "connectivity"
              ? resolved.length +
                " access " +
                (resolved.length === 1 ? "path" : "paths") +
                (unspecified.length
                  ? " · " + unspecified.length + " unspecified"
                  : "")
              : hint +
                " · " +
                resolved.length +
                (resolved.length === 1 ? " relationship" : " relationships")}
          </span>
          {!!edges.length && (
            <DisplayToggle graph={graph} setGraph={setGraph} />
          )}
        </div>
        {selection}
        <div className="mx-stage">
          {graph && !!unspecified.length && (
            <div className="mx-unresolved">
              <span>
                Dashed lines show bindings with no declared access mode.{" "}
                <a href={entityPath(subject, "bindings")}>View bindings</a>
              </span>
            </div>
          )}
          {!edges.length ? (
            <div className="mx-empty">
              {information
                ? "No information exchanges declared."
                : binding
                  ? "No implementation bindings in this scope."
                  : "No access mode is specified for this scope. Hosting and other provider selections appear in Bindings."}
              {!information && !binding && technical.length > 0 && (
                <a href={entityPath(subject, "bindings")}>View bindings</a>
              )}
            </div>
          ) : graph ? (
            network(edges, heading)
          ) : (
            <div className="mx-rows">{edges.map(row)}</div>
          )}
        </div>
      </div>
    );
  }
  const controls = [
    "Information flows",
    ...(platform ? ["Shared resources"] : ["Bindings", "Connectivity"]),
    "Technology",
  ];
  const scene: ReactNode[] = [],
    lines: ReactNode[] = [];
  const positioned = new Set<string>(),
    used = new Set<Link>();
  const x = (v: number) => v / 8.6 + "%";
  function at(
    id: string,
    left: number,
    top: number,
    width = 222,
    height = 78,
    expanded = false,
  ) {
    if (!items[id]) return;
    positioned.add(id);
    scene.push(
      <div
        key={id}
        className="mx-at"
        style={{
          left: x(left - width / 2),
          top: top - height / 2,
          width: x(width),
          height,
        }}
      >
        {card(id, expanded)}
      </div>,
    );
  }
  function path(
    e: Link | undefined,
    d: string,
    left: number,
    top: number,
    label?: string,
  ) {
    if (!e) return;
    used.add(e);
    const hot = focus === e || e.from === selected || e.to === selected;
    const dashed = e.type === "BINDS_TO";
    lines.push(
      <path
        key={edgeKey(e)}
        d={d}
        strokeWidth={hot ? 2.5 : 1.4}
        strokeDasharray={dashed ? "5 4" : undefined}
        stroke={hot ? "#2063ce" : dashed ? "#8e80be" : "#7b92a7"}
        markerEnd={hot ? "url(#mx-hot)" : "url(#mx-end)"}
      />,
    );
    scene.push(
      <div className="mx-label" key={edgeKey(e)} style={{ left: x(left), top }}>
        {relationButton(e, label)}
      </div>,
    );
  }
  const exchange = visible("Information flows") ? flows : [];
  // Group a shared exchange once, including when another application joins.
  const crossApp = platform && apps.length > 1 && exchange.length > 0;
  const broadcast =
    crossApp &&
    exchange.every((e) => e.to === exchange[0].to) &&
    exchange.filter((e) => e.type === "PROVIDES").length === 1;
  let height = 0;
  if (banking) {
    const transaction = "Application/transaction",
      settlement = "Application/settlement",
      fraud = "Application/fraud",
      operations = "Application/operations",
      regulatory = "Application/regulatory",
      event = "Information/transaction-completed",
      alert = "Information/fraud-alert",
      proxy = "Platform/enterprise-integration#gateway",
      msk = "Platform/enterprise-messaging#stream",
      cache = subject + "#cache";
    const linked = (app: string, target: string, access?: string) =>
      technical.find(
        (e) =>
          e.from.startsWith(app + "#") &&
          e.to === target &&
          (!access || e.properties?.access === access),
      );
    const flow = (app: string, info: string, type: string) =>
      exchange.find((e) => e.from === app && e.to === info && e.type === type);
    const middle = shared ? 260 : 230;
    const review = middle + 156;
    const bottom = shared ? review + 144 : review;
    height = bottom + 82;
    function member(app: string, x: number, y: number) {
      if (apps.includes(app)) at(app, x, y, 226, 96);
    }
    member(transaction, 140, 83);
    member(settlement, 720, 83);
    member(fraud, 430, middle);
    member(operations, 720, review);
    member(regulatory, 140, bottom);
    const sent = flow(transaction, event, "PROVIDES");
    if (sent) {
      at(event, 430, 83, 194, 80);
      path(sent, "M253 83 H333", 293, 66);
      path(
        flow(settlement, event, "REQUIRES"),
        "M527 83 H607",
        567,
        66,
        "Required by",
      );
      path(
        flow(fraud, event, "REQUIRES"),
        `M430 123 V${middle - 48}`,
        430,
        150,
        "Required by",
      );
    }
    const flagged = flow(fraud, alert, "PROVIDES");
    if (flagged) {
      at(alert, 430, review, 194, 80);
      path(flagged, `M430 ${middle + 48} V${review - 40}`, 430, middle + 82);
      path(
        flow(operations, alert, "REQUIRES"),
        `M527 ${review} H607`,
        567,
        review - 17,
        "Required by",
      );
    }
    if (shared) {
      const gateway = linked(transaction, proxy);
      const ingress = gateway?.properties?.access === "ingress";
      if (gateway) at(proxy, 140, middle, 224, 80);
      if (technical.some((e) => e.to === msk)) at(msk, 720, middle, 210, 90);
      if (parts.includes(cache)) at(cache, 430, bottom, 188, 80);
      path(
        gateway,
        ingress ? "M140 220 V131" : "M140 131 V220",
        140,
        175,
        ingress ? "Routes to" : undefined,
      );
      path(
        linked(transaction, msk, "publish"),
        "M225 131 V184 H660 V215",
        307,
        184,
        "Publishes",
      );
      path(
        linked(settlement, msk, "subscribe"),
        "M720 131 V215",
        720,
        169,
        "Subscribes",
      );
      path(
        linked(fraud, msk, "subscribe"),
        "M543 239 H615",
        579,
        223,
        "Subscribes",
      );
      path(
        linked(fraud, msk, "publish"),
        "M543 281 H615",
        579,
        297,
        "Publishes",
      );
      path(
        linked(operations, msk, "subscribe"),
        "M720 368 V305",
        720,
        336,
        "Subscribes",
      );
      path(linked(operations, cache), "M720 464 V560 H524", 610, 543);
      path(linked(regulatory, cache), "M253 560 H336", 295, 543);
    }
  } else if (broadcast && apps.length > 2) {
    const producer = exchange.find((e) => e.type === "PROVIDES")!;
    const consumers = exchange.filter((e) => isReceived(e));
    height = Math.max(260, 120 * consumers.length);
    at(producer.from, 140, height / 2, 246, 102);
    at(producer.to, 430, height / 2, 194, 80);
    path(producer, "M263 " + height / 2 + " H333", 298, height / 2 - 17);
    consumers.forEach((e, i) => {
      const y = height / 2 + (i - (consumers.length - 1) / 2) * 120;
      at(e.from, 720, y, 246, 102);
      path(
        e,
        "M527 " + height / 2 + " H560 V" + y + " H597",
        560,
        y - 17,
        "Required by",
      );
    });
  } else if (platform && apps.length === 2) {
    const data = [...new Set(exchange.map((e) => e.to))];
    height = Math.max(320, data.length * 122 + 60);
    apps.forEach((app, i) =>
      at(app, i ? 720 : 140, height / 2, 248, height - 60, true),
    );
    data.forEach((id, i) => {
      const y = height / 2 + (i - (data.length - 1) / 2) * 122;
      at(id, 430, y, 190, 82);
      for (const e of exchange.filter((e) => e.to === id)) {
        const left = e.from === apps[0],
          send = e.type === "PROVIDES";
        const a = left ? 264 : 596,
          b = left ? 335 : 525;
        path(
          e,
          "M" + (send ? a : b) + " " + y + " H" + (send ? b : a),
          left ? 300 : 560,
          y - 19,
          send ? "Provides" : "Required by",
        );
      }
    });
  } else if (!platform) {
    const deps = links.filter(
      (e) =>
        e.type === "REQUIRES" && parts.includes(e.from) && parts.includes(e.to),
    );
    const hub = deps[0]?.to;
    const sources = deps.filter((e) => e.to === hub && e.from !== hub);
    if (
      hub &&
      sources.length &&
      new Set(sources.map((e) => e.from)).size === sources.length
    ) {
      height = Math.max(220, 130 * sources.length);
      at(hub, 645, height / 2, 270, 94);
      sources.forEach((e, i) => {
        const y = height / 2 + (i - (sources.length - 1) / 2) * 130;
        at(e.from, 195, y, 270, 94);
        path(e, "M330 " + y + " H430 V" + height / 2 + " H510", 385, y - 16);
      });
    }
  }
  const structural = endpoints.filter((id) => !positioned.has(id));
  const details = exchange.filter((e) => !used.has(e));
  const subjects =
    platform && apps.length === 1 && visible("Information flows")
      ? participants
      : details;
  // Show the actual cross-boundary participants, without counting a shared
  // store as another publisher or adding its clients to platform membership.
  const external = new Set<Link>();
  if (platform && apps.length > 1 && visible("Information flows")) {
    for (const provider of participants) {
      const p = provider.properties;
      if (
        p?.field !== "produces" ||
        !["enterprise", "external"].includes(p.visibility)
      )
        continue;
      for (const consumer of participants) {
        if (
          consumer.to !== provider.to ||
          !isReceived(consumer) ||
          parts.includes(consumer.from) === parts.includes(provider.from) ||
          (consumer.properties?.via && consumer.properties.via !== p.via)
        )
          continue;
        external.add(provider).add(consumer);
      }
    }
  }
  const dependencies = links.filter(
    (e) =>
      e.type === "REQUIRES" &&
      parts.includes(e.from) &&
      items[e.to]?.kind === "Component" &&
      !used.has(e) &&
      (!platform || !apps.length),
  );
  const tech = technical.filter(
    (e) =>
      !used.has(e) &&
      (platform
        ? shared &&
          !banking &&
          (!apps.length || [e.from, e.to].some((k) => k.includes("Platform/")))
        : visible(isAccess(e) ? "Connectivity" : "Bindings")),
  );
  const connections = tech.filter(isAccess);
  const bindings = tech.filter((e) => !isAccess(e));
  function group(label: string, edges: Link[]) {
    return (
      edges.length > 0 && (
        <section className="mx-connections">
          <h3>{label}</h3>
          {network(edges, label)}
        </section>
      )
    );
  }
  return (
    <div className="mx">
      {!!controls.length && (
        <div className="mx-tools">
          {controls.map((k) => (
            <button
              key={k}
              aria-pressed={visible(k)}
              onClick={() =>
                set(visible(k) ? layers.filter((x) => x !== k) : [...layers, k])
              }
            >
              <span>{visible(k) && <Check />}</span>
              {k}
            </button>
          ))}
        </div>
      )}
      {selection}
      <div className="mx-stage">
        {height > 0 && (
          <>
            <div className="mx-map" style={{ height }}>
              <svg viewBox={"0 0 860 " + height} preserveAspectRatio="none">
                <defs>
                  {["hot", "end"].map((id) => (
                    <marker
                      key={id}
                      id={"mx-" + id}
                      refX="8"
                      refY="4"
                      markerWidth="8"
                      markerHeight="8"
                      orient="auto"
                    >
                      <path
                        d="M0 0 L8 4 L0 8Z"
                        fill={id === "hot" ? "#2063ce" : "#7b92a7"}
                      />
                    </marker>
                  ))}
                </defs>
                <g fill="none">{lines}</g>
              </svg>
              {scene}
            </div>
            <div className="mx-small">
              <div className="mx-rows">
                {[...used].map(row)}
                {[...positioned]
                  .filter(
                    (k) => ![...used].some((e) => e.from === k || e.to === k),
                  )
                  .map((k) => (
                    <div key={k}>{card(k)}</div>
                  ))}
              </div>
            </div>
          </>
        )}
        {structural.length > 0 && (
          <div className="mx-groups">
            {structural.map((k) => (
              <div key={k}>{card(k, true)}</div>
            ))}
          </div>
        )}
        {group("Information flow", subjects)}
        {group("External exchanges", [...external])}
        {group("Logical requirements", dependencies)}
        {group("Connectivity", connections)}
        {group("Bindings", bindings)}
      </div>
    </div>
  );
}
export function Inventory({ subject, view, onSelect, selected }: Props) {
  const item = items[subject];
  const { apps, parts, technical, active } = scopeOf(subject);
  const rows = related(subject);
  const shared = technical
    .flatMap((e) => [e.from, e.to])
    .filter((k) => k.startsWith("Platform/"));
  const byType = (type: string) =>
    rows.filter((e) => e.type === type && e.from === subject).map((e) => e.to);
  function group(title: string, keys: string[]) {
    const ids = [...new Set(keys)].filter((k) => items[k]);
    return (
      !!ids.length && (
        <section className="ex-panel">
          <div className="ex-label">{title}</div>
          <div className="ex-rows">
            {ids.map((k) => (
              <button
                key={k}
                aria-pressed={selected === k}
                onClick={() => onSelect(k)}
              >
                <AwsIcon name={items[k].metadata?.icon || "box"} />
                <span>
                  <b>{nameOf(k)}</b>
                  <small>
                    {items[k].kind}
                    {items[k].version ? " · v" + items[k].version : ""}
                  </small>
                </span>
                <ChevronRight />
              </button>
            ))}
          </div>
        </section>
      )
    );
  }
  if (view === "specification" && item.kind === "Policy")
    return <RecordEditor record={item} view="specification" />;
  if (view === "specification")
    return (
      <section className="ex-panel">
        {!Object.keys(item.specification).length && (
          <div className="ex-label">Record definition</div>
        )}
        <pre>{stringify(definitionOf(item))}</pre>
      </section>
    );
  if (view === "inventory" || view === "shared")
    return (
      <>
        {view === "inventory" &&
          group(
            "Applications",
            apps.filter((k) => k !== subject),
          )}
        {view === "inventory" && group("Components", parts)}
        {group("Shared resources", [
          ...children(subject).filter((k) => k.startsWith("Platform/")),
          ...shared,
        ])}
        {view === "shared" && !shared.length && !children(subject).length && (
          <p>No shared resources declared.</p>
        )}
        {view === "inventory" &&
          group(
            "Named bindings",
            [...active].filter((k) => items[k]?.kind === "Binding"),
          )}
        {view === "inventory" &&
          group(
            "Blueprints",
            [...active].map((k) => selectionOf(k)?.blueprint),
          )}
      </>
    );
  if (view === "capabilities") {
    const offered = byType("PROVIDES");
    const needed = byType("REQUIRES");
    const isCap = (k: string) => items[k]?.kind === "Capability";
    const isInfo = (k: string) => items[k]?.kind === "Information";
    const componentCapabilities = (type: string, direct: string[]) =>
      links
        .filter(
          (e) =>
            e.type === type &&
            parts.includes(e.from) &&
            isCap(e.to) &&
            !direct.includes(e.to),
        )
        .map((e) => e.to);
    const providedByComponents = componentCapabilities("PROVIDES", offered);
    const requiredByComponents = componentCapabilities("REQUIRES", needed);
    return (
      <>
        {group("Provided capabilities", offered.filter(isCap))}
        {group("Required capabilities", needed.filter(isCap))}
        {group("Provided by components", providedByComponents)}
        {group("Required by components", requiredByComponents)}
        {![
          ...providedByComponents,
          ...requiredByComponents,
          ...offered,
          ...needed,
        ].some(isCap) && <p>No capabilities declared.</p>}
        {group("Provided information", offered.filter(isInfo))}
        {group("Required information", needed.filter(isInfo))}
      </>
    );
  }
  return (
    <>
      {view === "overview" && (
        <section className="ex-panel">
          <div className="ex-label">{item.kind}</div>
          <p>
            {item.metadata?.description ||
              (item.kind === "Policy" ? item.lifecycle?.status : item.name)}
          </p>
          {item.kind === "Policy" && (
            <>
              {item.specification.inputs?.requirements?.map(
                (condition: Record<string, any>) => (
                  <p key={condition.id}>{condition.description}</p>
                ),
              )}
              {item.specification.propagate && (
                <p>
                  Propagates along relevant paths
                  {item.specification.permits?.length
                    ? " · Permitted transformations · " +
                      item.specification.permits.join(", ")
                    : ""}
                </p>
              )}
            </>
          )}
          {[
            item.metadata?.owner,
            item.metadata?.sensitivity,
            item.metadata?.provider,
          ]
            .filter(Boolean)
            .join(" · ")}
        </section>
      )}
      {[...new Set(rows.map((e) => e.type))].map((type) => (
        <div key={type}>
          {group(labels[type] || type, byType(type))}
          {group(
            (labels[type] || type) + " · Incoming",
            rows
              .filter((e) => e.type === type && e.to === subject)
              .map((e) => e.from),
          )}
        </div>
      ))}
      {!rows.length && <p>No relationships declared.</p>}
    </>
  );
}
