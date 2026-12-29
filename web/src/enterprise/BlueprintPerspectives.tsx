import { useEffect, useState } from "react";
import {
  ArrowRight,
  ChevronRight,
  GitBranch,
  PanelLeft,
  PanelRight,
  X,
} from "lucide-react";
import { stringify } from "yaml";
import { workspace, decisionData } from "./start";
import { Icon } from "./Orders";
import { RelationGraph, type Wire } from "./RelationGraph";
import { definitionOf } from "./architecture";
import { entityPath } from "./entity-path";
import { BlueprintTopology } from "./BlueprintTopology";
import { Perspectives } from "./Perspectives";
import { RecordEditor } from "./BlueprintRecord";
import { BlueprintDirectory } from "./BlueprintDirectory";
import { byPreference, rootId } from "./blueprint-catalog";
import {
  blueprintKey,
  blueprintURL,
  type BlueprintChoice,
} from "./blueprint-workspace";
import "./blueprint-perspectives.css";

const tabs = [
  "Overview",
  "Requirements",
  "Specification",
  "Architecture",
  "Composition",
  "Configuration",
  "Consumers",
  "History",
];
const directory = "#entities/Blueprints";
const contractURL = (key: string) =>
  "#entities/Contracts/" + key.slice("Contract/".length) + "/Architecture";
const recordURL = entityPath;
const unique = (values: string[] = []) => [...new Set(values)];

function Inspector({
  bp,
  focus,
  close,
}: {
  bp: BlueprintChoice;
  focus: string;
  close: () => void;
}) {
  const [tab, select] = useState("Definition");
  const record = bp.records[focus] || bp.source;
  const { effective, key, ...authored } = record;
  const value =
    tab === "Record"
      ? authored
      : tab === "Effective" && key === bp.record
        ? { ...effective, origins: bp.origins }
        : definitionOf(record);
  const relations =
    key === bp.record
      ? bp.relations
      : decisionData.edges.filter(
          (e: { from: string; to: string }) => e.from === key || e.to === key,
        );
  return (
    <aside className="ex-side">
      <div className="ex-sub">
        <div className="ex-label">Inspector</div>
        <button aria-label="Close inspector" onClick={close}>
          <X />
        </button>
      </div>
      <h2>{record.name}</h2>
      <div className="ins-kind">
        {record.kind}
        {record.version && " · v" + record.version}
      </div>
      <div className="ex-ins-tabs">
        {["Definition", "Effective", "Record", "Relationships"].map((name) => (
          <button
            key={name}
            aria-pressed={tab === name}
            onClick={() => select(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {tab === "Relationships" ? (
        <div className="ins-rel">
          {relations.map(
            (e: BlueprintChoice["relations"][number], i: number) => {
              const incoming = e.to === key;
              const other = incoming ? e.from : e.to;
              const ref = bp.records[other];
              const label =
                e.type[0] + e.type.slice(1).toLowerCase().replaceAll("_", " ");
              const href = recordURL(other);
              return (
                <a key={i} href={href} title={other}>
                  {incoming ? "← " : ""}
                  {label} · {ref?.name || other}
                  <ChevronRight />
                </a>
              );
            },
          )}
          {!relations.length && <p>No direct relationships.</p>}
        </div>
      ) : (
        <pre>{stringify(value, { lineWidth: 0 })}</pre>
      )}
      {key !== bp.record && (
        <div className="ins-actions">
          <a href={recordURL(key)}>
            Open {record.name}
            <ChevronRight />
          </a>
        </div>
      )}
    </aside>
  );
}

function Consumers({
  bp,
  focus,
  choose,
}: {
  bp: BlueprintChoice;
  focus: string;
  choose: (key: string) => void;
}) {
  const [graph, set] = useState(true);
  const connections = new Map<string, Wire>();
  for (const usage of bp.usages) {
    const key = usage.contract + "|" + usage.implementation;
    const name =
      bp.records[usage.implementation]?.name ||
      usage.implementation.replaceAll("-", " ");
    connections.set(key, {
      key,
      from: usage.contract,
      to: usage.pattern,
      type: "BINDS_TO",
      caption: name,
      status: usage.current ? "Current" : usage.status,
    });
    for (const edge of usage.paths.flat()) {
      const key = [edge.from, edge.type, edge.to].join("|");
      connections.set(key, {
        key,
        from: edge.from,
        to: edge.to,
        type: edge.type,
        caption: edge.type === "INCLUDES" ? "Includes" : "Specializes",
      });
    }
  }
  return (
    <>
      <div className="bp-controls">
        <h2>Consuming Contracts</h2>
        <button aria-pressed={graph} onClick={() => set(true)}>
          Graph
        </button>
        <button aria-pressed={!graph} onClick={() => set(false)}>
          List
        </button>
      </div>
      {!bp.usages.length && (
        <p>
          No Contracts select this revision directly or through another
          Blueprint.
        </p>
      )}
      {graph && !!connections.size && (
        <div className="cg-board mx bp-graph">
          <RelationGraph
            label="Consuming Contracts"
            selected={focus}
            edges={[...connections.values()]}
            onEdge={(id) => choose(connections.get(id)!.from)}
            renderNode={(key, related) => {
              const r = bp.records[key];
              return (
                <button
                  className="mx-card"
                  data-related={related}
                  aria-pressed={focus === key}
                  title={r.name}
                  onClick={() => choose(key)}
                >
                  <Icon
                    name={
                      r.metadata?.icon ||
                      (r.kind === "Contract" ? "file" : "box")
                    }
                  />
                  <span className="mx-text">
                    <strong>{r.name}</strong>
                    <small>
                      {r.kind} · v{r.version}
                    </small>
                  </span>
                </button>
              );
            }}
          />
          {focus && bp.records[focus] && (
            <a className="bp-open" href={entityPath(focus)}>
              Open {bp.records[focus].name}
              <ArrowRight />
            </a>
          )}
        </div>
      )}
      {!graph &&
        bp.usages.map((usage) => {
          const impl = bp.records[usage.implementation];
          const pattern = bp.records[usage.pattern];
          const [owner] = usage.implementation.split("#");
          return (
            <section
              className="bp-usage"
              key={usage.contract + "|" + usage.implementation}
            >
              <a href={contractURL(usage.contract)}>
                {usage.name}
                <small>
                  {usage.current ? "Current" : usage.status} · v
                  {usage.contract.split("/")[2]}
                </small>
              </a>
              <span>
                {impl?.name || usage.implementation}
                <small>
                  {bp.records[owner]?.name || "Named implementation"}
                </small>
              </span>
              <a href={recordURL(usage.pattern)}>
                {pattern.name} · v{pattern.version}
                <small>
                  {usage.pattern === bp.record
                    ? "Direct selection"
                    : usage.paths
                        .map((path) =>
                          path
                            .map(
                              (edge) =>
                                (edge.type === "INCLUDES"
                                  ? "Includes "
                                  : "Specializes ") + bp.records[edge.to]?.name,
                            )
                            .join(" → "),
                        )
                        .join(" · ")}
                </small>
              </a>
            </section>
          );
        })}
    </>
  );
}

type Props = {
  hash: string;
  taskToggle: React.ReactNode;
  expand: () => void;
  open: boolean;
  show: (open: boolean) => void;
};
export function BlueprintPerspectives({ hash, expand, open, show, taskToggle }: Props) {
  const [route, query] = hash.split("?");
  const [, , id, version, rawView] = route.split("/");
  const catalog = workspace.catalog as Record<string, BlueprintChoice>;
  const choices = Object.values(catalog).sort(byPreference);
  const bp = version
    ? catalog[id + "@" + version]
    : choices.find((c) => c.id === id);
  const view =
    tabs
      .find((t) => t.toLowerCase() === rawView?.toLowerCase())
      ?.toLowerCase() || "architecture";
  useEffect(() => {
    document.title = (bp?.name || "Blueprints") + " · Atlas";
  }, [bp, view]);
  const crumbs = (
    <div className="crumbs">
      <button aria-label="Toggle navigation" onClick={expand}>
        <PanelLeft />
      </button>
      <div className="trail">
        {bp ? (
          <>
            <a href={directory}>Blueprints</a>
            <ChevronRight />
            <b>{bp.name}</b>
          </>
        ) : (
          <>
            <span>Enterprise Explorer</span>
            <ChevronRight />
            <b>Blueprints</b>
          </>
        )}
      </div>
      {bp && (
        <button
          style={{ marginLeft: "auto" }}
          aria-label="Toggle inspector"
          aria-expanded={open}
          onClick={() => show(!open)}
        >
          <PanelRight />
        </button>
      )}
      {taskToggle}
    </div>
  );
  if (!bp)
    return (
      <>
        {crumbs}
        <div className="page-title">
          <h1>Blueprints</h1>
        </div>
        {id ? (
          <p role="alert">
            Blueprint revision unavailable.{" "}
            <a href={directory}>Browse Blueprints</a>
          </p>
        ) : (
          <BlueprintDirectory />
        )}
      </>
    );

  const root = rootId(bp);
  const variants = choices.filter(
    (c) => rootId(c) === root && c.metadata?.lifecycle !== "Archived",
  );
  const family = unique(variants.map((c) => c.id)).sort((a, b) =>
    a === root ? -1 : b === root ? 1 : a.localeCompare(b),
  );
  const revisions = choices.filter((c) => c.id === bp.id);
  const parent = catalog[blueprintKey(String(bp.definition.specializes))];
  const spec = bp.resolved;
  const products = unique(spec.includes).filter((key) =>
    key.startsWith("Product/"),
  );
  const included = unique(spec.includes).filter((key) =>
    key.startsWith("Blueprint/"),
  );
  const features = unique(spec.provides);
  const focus = new URLSearchParams(query).get("focus") || "";
  const choose = (ref: string) => {
    location.hash =
      blueprintURL(bp, view) +
      (focus === ref && open ? "" : "?focus=" + encodeURIComponent(ref));
    show(true);
  };
  const card = (ref: string, note?: string) => {
    const item = bp.records[ref];
    if (!item) return null;
    return (
      <button
        className="oc-card"
        key={ref}
        aria-pressed={focus === ref}
        onClick={() => choose(ref)}
      >
        <Icon
          name={
            item.metadata?.icon ||
            (item.metadata?.bucket && "component") ||
            "box"
          }
        />
        <span>
          {item.name}
          <small>{note || item.kind}</small>
        </span>
      </button>
    );
  };
  const cards = (title: string, refs: string[], field: string) =>
    refs.length > 0 && (
      <div className="oc-role">
        <div className="oc-caption">{title}</div>
        <div className="oc-cards">
          {refs.map((ref) => {
            const origin = bp.origins[field + "." + ref];
            return card(
              ref,
              origin && origin !== bp.record
                ? "From " + bp.records[origin]?.name
                : undefined,
            );
          })}
        </div>
      </div>
    );
  const terms = (side: "inputs" | "outputs") => {
    const requirements: (string | Record<string, any>)[] =
      spec[side]?.requirements || [];
    return (
      <section className="oc-board">
        <div className="oc-caption">
          {side === "inputs"
            ? "Implementation requirements"
            : "Consumer requirements"}
        </div>
        {requirements.length === 0 && <p>No requirements declared.</p>}
        {requirements.map((entry, i) => {
          const term = typeof entry === "string" ? { policy: entry } : entry;
          const policy = bp.records[term.policy];
          return (
            <div className="oc-role" key={i}>
              {policy && card(policy.key, "Policy · v" + policy.version)}
              {term.capability && (
                <strong>
                  {bp.records[term.capability]?.name || term.capability}
                </strong>
              )}
              {term.description && <p>{term.description}</p>}
              {term.criteria?.map(
                (criterion: Record<string, any>, j: number) => (
                  <p key={j}>
                    {criterion.description}
                    {criterion.evidence?.length && (
                      <small>
                        Required evidence · {criterion.evidence.join(", ")}
                      </small>
                    )}
                  </p>
                ),
              )}
              {term.evidence?.length && (
                <p>Required evidence · {term.evidence.join(", ")}</p>
              )}
              {term.approvals?.length && (
                <p>Required approval · {term.approvals.join(", ")}</p>
              )}
            </div>
          );
        })}
      </section>
    );
  };
  function body(choice: BlueprintChoice) {
    switch (view) {
      case "overview":
        return (
          <>
            <RecordEditor record={choice.source} view={view} />
            <section className="oc-board">
              {cards("Provided capabilities", features, "provides")}
            </section>
            {!!choice.metadata?.requirements.length && (
              <a
                className="oc-link"
                href={blueprintURL(choice, "requirements")}
              >
                Requirements · {choice.metadata.requirements.length}{" "}
                <ArrowRight />
              </a>
            )}
            <a className="oc-link" href={blueprintURL(choice, "consumers")}>
              Consuming Contracts <ArrowRight />
            </a>
          </>
        );
      case "requirements":
        return (
          <>
            {terms("inputs")}
            {terms("outputs")}
          </>
        );
      case "specification":
        return <RecordEditor record={choice.source} view={view} />;
      case "composition":
        return (
          <>
            {parent && (
              <div className="oc-parent">
                {choice.name} · v{choice.version}
                <span>Specializes →</span>
                <a href={blueprintURL(parent, view)}>
                  {parent.name} · v{parent.version}
                </a>
              </div>
            )}
            <section className="oc-board">
              {cards("Included blueprints", included, "includes")}
              {cards("Included products", products, "includes")}
              {cards("Provided capabilities", features, "provides")}
              {cards(
                "Required capabilities",
                unique(
                  Object.values<Record<string, string[]>>(
                    spec.requires || {},
                  ).flatMap((r) => r.capabilities || []),
                ),
                "requires",
              )}
            </section>
          </>
        );
      case "configuration":
        return (
          <>
            <section className="oc-board">
              <div className="oc-caption">Effective configuration</div>
              <div className="oc-list">
                {Object.entries<Record<string, unknown>>(
                  spec.configuration || {},
                ).map(([key, opt]) => (
                  <div key={key}>
                    <b>{key}</b>
                    <span>{stringify(opt).trim()}</span>
                    <small>
                      {
                        choice.records[choice.origins["configuration." + key]]
                          ?.name
                      }
                    </small>
                  </div>
                ))}
              </div>
              {!Object.keys(spec.configuration || {}).length && (
                <p>No configurable values.</p>
              )}
            </section>
            {["interfaces", "constraints", "requires"].map(
              (field) =>
                spec[field] && (
                  <section className="oc-board" key={field}>
                    <div className="oc-caption">{field}</div>
                    <pre>{stringify(spec[field])}</pre>
                  </section>
                ),
            )}
          </>
        );
      case "consumers":
        return (
          <Consumers
            key={choice.record}
            bp={choice}
            focus={focus}
            choose={choose}
          />
        );
      case "history":
        return (
          <section className="oc-board">
            <div className="oc-caption">Revision history</div>
            <div className="oc-list">
              {revisions.map((c) => (
                <a
                  key={c.version}
                  href={blueprintURL(c, view)}
                  aria-current={c === choice}
                >
                  <strong>v{c.version}</strong>
                  <span>
                    {[c.metadata?.lifecycle, c.source.lifecycle?.support]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <ChevronRight />
                </a>
              ))}
            </div>
          </section>
        );
      default:
        return (
          <BlueprintTopology
            bp={choice}
            products={products}
            features={features}
            card={card}
          />
        );
    }
  }

  return (
    <>
      {crumbs}
      <div className="page-title">
        <span className="title-mark">
          <Icon name={bp.icon} />
        </span>
        <div className="ex-title">
          <h1>{bp.name}</h1>
          <p>
            {bp.definition.abstract
              ? "Abstract · "
              : parent
                ? bp.family + " · "
                : ""}
            {bp.metadata?.lifecycle}
          </p>
        </div>
        <label className="pin-picker">
          <GitBranch />
          <select
            aria-label="Blueprint version"
            value={bp.version}
            onChange={(e) =>
              (location.hash = blueprintURL(
                catalog[bp.id + "@" + e.target.value],
                view,
              ))
            }
          >
            {revisions.map((c) => (
              <option key={c.version} value={c.version}>
                v{c.version}
              </option>
            ))}
          </select>
        </label>
        {family.length > 1 && (
          <div className="page-actions">
            <label className="variant-picker">
              Variant:
              <select
                aria-label="Variant"
                value={bp.id}
                onChange={(e) =>
                  (location.hash = blueprintURL(
                    variants.find((c) => c.id === e.target.value)!,
                    view,
                  ))
                }
              >
                {family.map((key) => (
                  <option key={key} value={key}>
                    {variants.find((c) => c.id === key)!.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>
      <Perspectives>
        {tabs.map((t) => (
          <a
            key={t}
            href={blueprintURL(bp, t.toLowerCase())}
            aria-current={view === t.toLowerCase() ? "page" : undefined}
          >
            {t}
          </a>
        ))}
      </Perspectives>
      <div className="orders bp-detail">
        <div className="oc-body">
          <div className="oc-main" key={bp.record + view}>
            {body(bp)}
          </div>
          {open && (
            <Inspector bp={bp} focus={focus} close={() => show(false)} />
          )}
        </div>
      </div>
    </>
  );
}
