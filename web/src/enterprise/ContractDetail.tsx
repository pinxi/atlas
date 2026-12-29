import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  FileCode2,
  PanelLeft,
  PanelRight,
  X,
} from "lucide-react";
import { isNode, parse, parseDocument, stringify } from "yaml";
import { definitionOf } from "./architecture";
import { decisionData } from "./start";
import { Perspectives } from "./Perspectives";
import "./contract-detail.css";
import {
  ContractGraph,
  FindingGraph,
  DisplayToggle,
  recordURL,
  roadmapURL,
} from "./ContractGraph";

type Doc = Record<string, any>;
type Contract = {
  id: string;
  version: string;
  name: string;
  specification: Doc;
  lifecycle?: { status: string };
  baselineSequence?: number;
  comparisonDate?: string;
};
export type Architecture = {
  records: Record<string, Doc>;
  implementations: Record<string, Doc>;
  bindings: Record<string, Doc>;
  origins: Record<string, string>;
};
type Revision = { sequence: number; contract: Contract };
export type Finding = {
  decision?: string;
  subject: string;
  path: string[];
  information?: string;
  reason: string;
  status:
    | "Conflict"
    | "Unknown"
    | "Blocked"
    | "Reassess"
    | "Changed"
    | "Exposed"
    | "Context"
    | "Dependency";
  origin?: string;
  before?: Doc;
  after?: Doc;
};
type Check = {
  review: string;
  description: string;
  subjects: string[];
  status: "Reassess";
  criteria?: Doc[];
  agreed: Doc;
  current: Doc;
  proposed: Doc;
};
type Coverage = {
  subject: string;
  capability: string;
  path: string[];
  status: string;
};
type Control = {
  before?: Control;
  reason?: string;
  id: string;
  description: string;
  appliesTo: string;
  capability?: string;
  evidence: string[];
  subject: string;
  blueprint?: string;
  policy?: string;
  status: string;
  path: string[];
  approvals?: string[];
  criteria?: Doc[];
  provider: string;
};
type Index = {
  sequence: number;
  examples: Contract[];
  history: Revision[];
  current: Architecture;
};
export type Change = {
  section: string;
  key: string;
  before?: Doc;
  after?: Doc;
  effectiveBefore?: Doc;
  effectiveAfter?: Doc;
};
export type Edge = { from: string; to: string; type: string; properties?: Doc };
export type Review = Revision & {
  baseline: number;
  agreed?: Architecture;
  beforeRelease?: Architecture;
  target: Architecture;
  current: Architecture;
  changes: Change[];
  issues: string[];
  impact?: Finding[];
  exposure?: Finding[];
  dependencies?: Finding[];
  reviews?: Check[];
  advisories?: {
    blueprint: string;
    message: string;
    subject: string;
    severity: string;
    action: string;
    paths: string[][];
  }[];
  coverage?: Coverage[];
  beforeCoverage?: Coverage[];
  conditions?: Control[];
  beforeConditions?: Control[];
  controls?: Control[];
  edges: Edge[];
  beforeEdges?: Edge[];
};
type Props = {
  hash: string;
  taskToggle: React.ReactNode;
  open: boolean;
  expand: () => void;
  show: (value: boolean) => void;
};

const decisionRoot = "#entities/Contracts";
const token = (c: Contract) => c.id + "/" + c.version;
const yaml = (value: unknown) => stringify(value, { lineWidth: 0 });
const label = (a: Architecture, key: string) => {
  if (typeof key !== "string") return "";
  const [id, part] = key.split("#");
  const record = a.records[id];
  if (part && a.implementations[key]?.from) {
    return (
      record.name +
      " · " +
      part.replaceAll("-", " ").replace(/^./, (c) => c.toUpperCase())
    );
  }
  return (
    (part ? record?.specification?.components?.[part]?.name : record?.name) ||
    key
  );
};

const subject = (change: Change) =>
  change.section === "bindings" ? change.key.split("|")[0] : change.key;
function describe(target: Architecture, message: string) {
  const issue = message.match(/^(\S+)\|\S+ unsupported access (\S+) on (\S+)$/);
  if (issue)
    return (
      label(target, issue[1]) +
      " requires " +
      issue[2] +
      " access, which " +
      label(target, issue[3]) +
      " no longer offers."
    );
  return message
    .replace(/^(\S+)\|\S+ /, (_, key) => label(target, key) + " · ")
    .replace(
      /(?:Application|Platform|Information|Capability|Blueprint|Product)\/[\w#./-]+/g,
      (k) => label(target, k),
    );
}
const list = (value: unknown) => (Array.isArray(value) ? value : []);
function bindingIndex(c: Contract, change: Change) {
  return list(c.specification.target?.bindings).findIndex((b) => {
    if (change.section === "bindings")
      return (
        b.from === subject(change) &&
        b.to === (change.after || change.before)?.to
      );
    return (
      (b.id ? b.from.split("#")[0] + "#" + b.id : b.from) === change.key &&
      (b.to === (change.after || change.before)?.blueprint ||
        b.to === (change.after || change.before)?.provider)
    );
  });
}
const sectionName = (change: Change) =>
  ({
    logical: change.key.includes("#") ? "Component" : "Membership",
    implementations: "Implementation",
    bindings: "Binding",
  })[change.section] || change.section;

function Selection({
  value,
  architecture,
  change,
}: {
  value?: Doc;
  architecture: Architecture;
  change: Change;
}) {
  if (!value) return <>No selection</>;
  if (change.section === "logical") {
    const fields = Object.keys({ ...change.before, ...change.after }).filter(
      (field) =>
        JSON.stringify(change.before?.[field]) !==
        JSON.stringify(change.after?.[field]),
    );
    return (
      <>
        {fields.map((field) => {
          const entry = value[field];
          return (
            <span key={field}>
              <b>{field}</b>
              {Array.isArray(entry) ? (
                entry.map((row, i) => {
                  const target =
                    typeof row === "string"
                      ? row
                      : row.target || row.capability || row.information;
                  const key = target?.startsWith("#")
                    ? change.key.split("#")[0] + target
                    : target;
                  return (
                    <span key={i}>
                      {key ? label(architecture, key) : yaml(row)}
                      {row.access && " · " + row.access}
                      {row.via && " · via " + label(architecture, row.via)}
                      {row.role && " · " + row.role}
                      {list(row.operations).length > 0 &&
                        " · " + row.operations.join(", ")}
                      {list(row.capabilities).map(
                        (cap) => " · " + label(architecture, cap),
                      )}
                    </span>
                  );
                })
              ) : typeof entry === "object" ? (
                <code>{yaml(entry)}</code>
              ) : (
                (entry ?? "—")
              )}
            </span>
          );
        })}
      </>
    );
  }
  if (change.section === "implementations") {
    const { blueprint, provider, ...properties } = value;
    return (
      <>
        {blueprint && (
          <strong>
            {label(architecture, blueprint)} · v{blueprint.split("/").at(-1)}
          </strong>
        )}
        {provider && <strong>{label(architecture, provider)}</strong>}
        {Object.keys(properties).length > 0 && <code>{yaml(properties)}</code>}
      </>
    );
  }
  return (
    <>
      <span>
        {value.derived ? "Application requirement" : "Contract binding"}
      </span>
      <strong>{label(architecture, value.to || "")}</strong>
      {value.access && <span>Access · {value.access}</span>}
      {list(value.capabilities).map((key: string) => (
        <span key={key}>{label(architecture, key)}</span>
      ))}
    </>
  );
}

function Context({
  review,
  picked,
  inspect,
  finding,
  edge,
  node,
}: {
  node?: string;
  edge?: Edge;
  review: Review;
  picked?: Change;
  inspect: string;
  finding?: Finding;
}) {
  const { contract, target } = review;
  const key =
    node || edge?.from || finding?.subject || (picked && subject(picked));
  const subjectKeys = new Set(key ? [key] : review.changes.map(subject));
  const [root, part] = (key || "").split("#");
  const definition = target.records[root] && definitionOf(target.records[root]);
  const blueprint = key && target.implementations[key]?.blueprint;
  function rememberSelection() {
    history.replaceState(
      {
        ...history.state,
        selectedDecision: picked && picked.section + ":" + picked.key,
        decisionInspector: inspect,
      },
      "",
    );
  }
  const related = review.edges.filter((e) =>
    [e.from, e.to].some((k) => subjectKeys.has(k)),
  );
  const inspectingBefore = review.edges === review.beforeEdges;
  const conditions = (
    inspectingBefore ? review.beforeConditions : review.conditions
  )?.filter((row) => row.subject === key || row.path.includes(key || ""));
  const coverage = (
    inspectingBefore ? review.beforeCoverage : review.coverage
  )?.filter((row) => row.subject === key || row.capability === key);
  const value = {
    Definition:
      (node && !part && definition) ||
      finding ||
      (picked
        ? (picked.section === "logical"
            ? contract.specification.target?.logical?.[picked.key]
            : contract.specification.target?.bindings?.[
                bindingIndex(contract, picked)
              ]) ||
          picked.after || { removed: picked.key }
        : node
          ? (part ? definition?.components?.[part] : definition) ||
            target.implementations[node]
          : contract.specification),
    Effective: key
      ? {
          logical: part ? definition?.components?.[part] : definition,
          implementation: target.implementations[key],
          ...(conditions?.length ? { conditions } : {}),
          ...(coverage?.length ? { coverage } : {}),
          bindings: related.filter(
            (e) => e.from === key && e.type === "BINDS_TO",
          ),
        }
      : {
          changes: review.changes,
          requirements: review.controls,
          gaps: contract.specification.gaps,
        },
    Record: contract,
    Relationships: edge || related,
  }[inspect];
  return (
    <>
      {edge &&
        edge.to !== blueprint &&
        review.target.records[edge.to.split("#")[0]] && (
          <a className="dc-link" href={recordURL(edge.to)}>
            {label(review.target, edge.to)} <ArrowRight />
          </a>
        )}
      {blueprint && review.current.records[blueprint] && (
        <a
          className="dc-link"
          onClick={rememberSelection}
          href={recordURL(blueprint)}
        >
          {label(review.current, blueprint)} · v{blueprint.split("/").at(-1)}{" "}
          <ArrowRight />
        </a>
      )}
      {root && review.current.records[root] && (
        <a
          className="dc-link"
          onClick={rememberSelection}
          href={recordURL(root)}
        >
          Current {label(review.current, root)} <ArrowRight />
        </a>
      )}
      {key &&
        part &&
        review.current.records[root]?.specification?.components?.[part] && (
          <a
            className="dc-link"
            onClick={rememberSelection}
            href={recordURL(key)}
          >
            Current {label(review.current, key)} <ArrowRight />
          </a>
        )}
      <pre>{yaml(value)}</pre>
    </>
  );
}

function Findings({
  review,
  mode,
  selected,
  choose,
}: {
  review: Review;
  mode: "impact" | "exposure" | "dependencies";
  selected?: Finding;
  choose: (f: Finding, key?: string, off?: boolean) => void;
}) {
  const items = review[mode] || [];
  const [graph, setGraph] = useState(false);
  return (
    <>
      <p>
        {
          {
            impact:
              "Responsibilities and agreements affected by this proposal.",
            exposure:
              "Consumers of changed technology, including compatible consumers.",
            dependencies:
              "Providers and supporting infrastructure needed for the target architecture.",
          }[mode]
        }
      </p>
      {!items.length && (
        <p>
          No{" "}
          {mode === "dependencies"
            ? "supporting dependencies"
            : mode === "exposure"
              ? "exposed consumers"
              : "architectural changes"}{" "}
          identified.
        </p>
      )}
      <DisplayToggle graph={graph} setGraph={setGraph} />
      {!!items.length && graph && (
        <FindingGraph
          state={review.target}
          items={items}
          choose={choose}
          selected={selected}
        />
      )}
      {!!items.length && !graph && (
        <div className="dc-list">
          {items.map((item, i) => (
            <button
              key={i}
              className="dc-finding"
              aria-pressed={item === selected}
              onClick={() => choose(item)}
            >
              <span className="dc-row">
                <strong>{label(review.target, item.subject)}</strong>
                <b data-status={item.status}>{item.status}</b>
              </span>
              <span>{describe(review.target, item.reason)}</span>
              {item.information ? (
                <>
                  {!!item.before?.publishers?.length && (
                    <span className="dc-path">
                      Previous publisher ·{" "}
                      {item.before.publishers
                        .map((key: string) =>
                          label(review.beforeRelease || review.current, key),
                        )
                        .join(", ")}
                    </span>
                  )}
                  {!!item.after?.publishers?.length && (
                    <span className="dc-path">
                      Proposed publisher ·{" "}
                      {item.after.publishers
                        .map((key: string) => label(review.target, key))
                        .join(", ")}
                    </span>
                  )}
                </>
              ) : (
                item.path?.length > 1 && (
                  <span className="dc-path">
                    {item.path.map((key, n) => (
                      <span key={n} title={key}>
                        {n > 0 && <ArrowRight />}
                        {label(review.target, key)}
                      </span>
                    ))}
                  </span>
                )
              )}
              {item.origin && <small>{item.origin}</small>}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function Reassessments({ review }: { review: Review }) {
  if (!review.reviews?.length) return null;
  return (
    <>
      <h2>Targeted reassessment</h2>
      {review.reviews.map((check) => (
        <section key={check.review} className="ex-panel">
          <div className="dc-row">
            <strong>{check.description}</strong>
            <b data-status={check.status}>{check.status}</b>
          </div>
          <p>
            {check.subjects?.map((k) => label(review.target, k)).join(" · ")}
          </p>
          <p>{check.review}</p>
          {check.criteria?.map((c, i) => (
            <p key={i}>{c.description}</p>
          ))}
          <details>
            <summary>Compare agreed, current and proposed paths</summary>
            <pre>
              {yaml({
                agreed: check.agreed,
                current: check.current,
                proposed: check.proposed,
              })}
            </pre>
          </details>
        </section>
      ))}
    </>
  );
}

function RequirementDetails({ term }: { term: Doc }) {
  return (
    <>
      {list(term.criteria).map((criterion, i) => (
        <p key={i}>
          {criterion.description}
          {list(criterion.evidence).length > 0 && (
            <> · Evidence required · {criterion.evidence.join(", ")}</>
          )}
        </p>
      ))}
      {list(term.evidence).length > 0 && (
        <p>Evidence required · {term.evidence.join(", ")}</p>
      )}
      {list(term.approvals).length > 0 && (
        <p>Approvals required · {term.approvals.join(", ")}</p>
      )}
    </>
  );
}

function AgreementTerms({ review }: { review: Review }) {
  const { specification: spec, comparisonDate } = review.contract;
  return (
    <>
      {comparisonDate && (
        <p>
          Agreement frozen on {comparisonDate} · Baseline #{review.baseline}
        </p>
      )}
      {list(spec.gaps).map((gap, i) => (
        <section className="ex-panel" key={i}>
          <div className="ex-label">
            Known gap · {label(review.target, gap.subject)}
          </div>
          <strong>{gap.description}</strong>
        </section>
      ))}
      {["inputs", "outputs"].map((side) =>
        list(spec[side]?.requirements).map((value, i) => {
          const term = typeof value === "string" ? { policy: value } : value;
          const subjects = list(term?.appliesTo).map((key) =>
            label(review.target, key),
          );
          return (
            <section className="ex-panel" key={side + i}>
              <div className="ex-label">
                {side === "inputs"
                  ? "Required by this agreement"
                  : "Required of consumers"}
                {subjects.length > 0 && " · " + subjects.join(", ")}
              </div>
              {term?.policy ? (
                <a href={recordURL(term.policy)}>
                  {label(review.target, term.policy)} · v
                  {term.policy.split("/").at(-1)}
                </a>
              ) : (
                <strong>{term?.description || term?.id}</strong>
              )}
              <RequirementDetails term={term || {}} />
            </section>
          );
        }),
      )}
    </>
  );
}

function Controls({ review }: { review: Review }) {
  return (
    <>
      <h2>Applicable requirements</h2>
      {!review.controls?.length && (
        <p>No additional requirements for this change.</p>
      )}
      {review.controls?.map((control, i) => (
        <section key={i} className="ex-panel">
          <div className="dc-row">
            <strong>{label(review.target, control.subject)}</strong>
            <b data-status={control.status}>{control.status}</b>
          </div>
          {control.before && <p>Previous · {control.before.description}</p>}
          <p>
            <strong>{control.description}</strong>
          </p>
          {control.reason && <p>{control.reason}</p>}
          <p className="dc-path">
            {control.appliesTo === "consumer" ? "Consumer" : "Provider"}{" "}
            requirement
            {control.capability &&
              " · " + label(review.target, control.capability)}
          </p>
          <RequirementDetails term={control} />
          <p className="dc-path">
            {control.path.map((ref, index) => {
              const versioned = /^(Blueprint|Policy)\//.test(ref);
              const name = label(review.target, ref);
              return (
                <span key={index}>
                  {index > 0 && <ArrowRight aria-hidden="true" size={13} />}
                  {versioned ? (
                    <a href={recordURL(ref)}>
                      {name} · v{ref.split("/").at(-1)}
                    </a>
                  ) : (
                    name
                  )}
                </span>
              );
            })}
          </p>
        </section>
      ))}
    </>
  );
}

function Editor({
  text,
  update,
  locked,
  review,
  pick,
}: {
  text: string;
  update: (text: string) => void;
  locked: boolean;
  review: Review;
  pick: (change: Change) => void;
}) {
  const editor = useRef<HTMLTextAreaElement>(null);
  const [hint, setHint] = useState("");
  function jump(change: Change) {
    const el = editor.current;
    if (!el) return;
    const doc = parseDocument(text);
    const path =
      change.section === "logical"
        ? ["target", "logical", change.key]
        : ["target", "bindings", bindingIndex(review.contract, change)];
    const selected = doc.getIn(path, true);
    const range = isNode(selected) && selected.range;
    if (!range || doc.errors.length) {
      setHint("Preview your edits to refresh the selection.");
      return;
    }
    pick(change);
    const n = text.lastIndexOf(change.key, range[0]);
    const start = change.section === "logical" && n >= 0 ? n : range[0];
    el.focus();
    el.setSelectionRange(start, range[1]);
    el.scrollTop = Math.max(
      0,
      (text.slice(0, start).split("\n").length - 3) *
        parseFloat(getComputedStyle(el).lineHeight),
    );
  }
  return (
    <>
      <h2>Contract specification</h2>
      <div className="dc-jump">
        {review.changes
          .filter(
            (ch) =>
              ch.section === "logical" ||
              bindingIndex(review.contract, ch) >= 0,
          )
          .map((ch) => (
            <button key={ch.section + ch.key} onClick={() => jump(ch)}>
              {sectionName(ch)} · {label(review.target, ch.key)}
            </button>
          ))}
      </div>
      {hint && <p>{hint}</p>}
      <textarea
        ref={editor}
        aria-label="Contract specification"
        spellCheck={false}
        readOnly={locked}
        value={text}
        onChange={(e) => {
          update(e.target.value);
          setHint("");
        }}
      />
    </>
  );
}

async function request<T>(path = "", body?: object): Promise<T> {
  const response = await fetch(
    "/api/decisions" + path,
    body && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  const result = await response.json();
  if (!response.ok) throw Error(result.error || response.statusText);
  return result;
}

export function ContractDetail(props: Props) {
  const [path, query] = props.hash.split("?");
  const [id, version, tab] = path.slice(decisionRoot.length + 1).split("/");
  const at = new URLSearchParams(query).get("at") || "";
  const key = id ? id + "/" + version : "";
  return (
    <Workspace
      key={key + "@" + at}
      {...props}
      at={at}
      selected={key}
      tab={
        ["Architecture", "Agreement", "History", "Impact", "Dependencies"].find(
          (name) => name.toLowerCase() === tab?.toLowerCase(),
        ) || "Architecture"
      }
    />
  );
}

function CreateDraft({
  contract,
  nextVersion,
  busy,
  create,
  cancel,
}: {
  contract: Contract;
  nextVersion: string;
  busy: boolean;
  create: (form: HTMLFormElement) => void;
  cancel: () => void;
}) {
  const [revision, revise] = useState(false);
  return (
    <form
      className="ex-panel dc-draft"
      onSubmit={(e) => {
        e.preventDefault();
        create(e.currentTarget);
      }}
    >
      <h2>Start a draft from this Contract</h2>
      <p>The draft starts from the current production architecture.</p>
      {nextVersion && (
        <label>
          Draft type
          <select
            name="mode"
            onChange={(e) => revise(e.target.value === "revision")}
          >
            <option value="copy">New Contract · v1</option>
            <option value="revision">
              {contract.name} · v{nextVersion}
            </option>
          </select>
        </label>
      )}
      {!revision && (
        <label>
          Contract ID
          <input
            autoFocus
            name="id"
            required
            maxLength={64}
            pattern="[A-Za-z0-9][A-Za-z0-9._\-]*"
          />
        </label>
      )}
      <label>
        Name
        <input name="name" defaultValue={contract.name} required />
      </label>
      <div className="page-actions dc-actions">
        <button type="button" onClick={cancel}>
          Cancel
        </button>
        <button className="dc-primary" disabled={busy}>
          Create draft
        </button>
      </div>
    </form>
  );
}

export async function loadContract(selected: string, at = "") {
  const data: Index = decisionData;
  const saved = data.history
    .filter((r) => token(r.contract) === selected)
    .at(-1);
  const contract =
    saved?.contract ?? data.examples.find((c) => token(c) === selected);
  if (!contract) throw Error("Unknown Contract revision");
  const snapshot =
    at || (saved?.contract.lifecycle?.status === "Released" && saved.sequence);
  const r = snapshot
    ? await request<Review>("/" + snapshot)
    : await request<Review>("/preview", {
        contract,
        sequence: data.sequence,
        baseline: contract.baselineSequence ?? data.sequence,
      });
  if (token(r.contract) !== selected)
    throw Error("History entry belongs to another Contract");
  return { data, review: { ...r, contract: snapshot ? r.contract : contract } };
}

function Workspace({
  open,
  show,
  expand,
  taskToggle,
  selected,
  at,
  tab,
}: Props & { selected: string; at: string; tab: string }) {
  const [index, setIndex] = useState<Index>();
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);
  const [creating, setCreating] = useState(false);
  const [definition, setDefinition] = useState("");
  const [picked, pick] = useState<Change>();
  const [graph, setGraph] = useState(false);
  const [edge, pickEdge] = useState<Edge>();
  const [graphState, inspectGraph] = useState<{
    target: Architecture;
    edges: Edge[];
    nodeSelection?: boolean;
  }>();
  const [node, pickNode] = useState<string>();
  const [finding, selectFinding] = useState<Finding>();
  const [lens, setLens] = useState<"impact" | "exposure">("impact");
  const [inspect, setInspect] = useState("Definition");
  const prefix = decisionRoot + "/" + selected + "/";
  const suffix = at ? "?at=" + at : "";

  function load(r: Review) {
    setReview(r);
    setDefinition(yaml(r.contract.specification));
    pick(undefined);
    pickEdge(undefined);
    pickNode(undefined);
    selectFinding(undefined);
  }

  useEffect(() => {
    let active = true;
    async function read() {
      const { data, review: r } = await loadContract(selected, at);
      if (active) {
        setIndex(data);
        if (history.state?.contractNotice) {
          setMessage(history.state.contractNotice);
          history.replaceState({ ...history.state, contractNotice: null }, "");
        }
        load(r);
        const prior = r.changes.find(
          (item) =>
            item.section + ":" + item.key === history.state?.selectedDecision,
        );
        if (prior) {
          pick(prior);
          setInspect(history.state.decisionInspector || "Definition");
          show(true);
        }
      }
    }
    read()
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [selected, at]);

  const c = review?.contract;
  const latest = index?.history
    .filter((r) => r.contract.id === c?.id)
    .at(-1)?.contract;
  const superseded = latest && c?.version !== latest.version;
  const nextVersion =
    latest && latest.lifecycle?.status !== "Assess"
      ? String(Number(latest.version) + 1)
      : "";
  const status = c?.lifecycle?.status || "Assess";
  const editable = !at && status === "Assess";
  const dirty = c && definition !== yaml(c.specification);
  const entries = new Map<string, Contract>();
  for (const item of index?.examples || []) entries.set(token(item), item);
  for (const { contract } of index?.history || [])
    entries.set(token(contract), contract);

  const versions = [...entries.values()].filter((item) => item.id === c?.id);
  async function createCopy(form: HTMLFormElement) {
    if (!c || !index) return;
    const fields = new FormData(form);
    const revise = fields.get("mode") === "revision";
    const id = revise ? c.id : String(fields.get("id") || "").trim();
    const name = String(fields.get("name") || "").trim();
    const version = revise ? nextVersion : "1";
    if (!name || !id) return setError("Enter a Contract ID and a name.");
    if (!revise && entries.has(id + "/1"))
      return setError("This Contract ID already exists.");
    const spec = c.specification;
    const contract = {
      kind: "Contract",
      id,
      name,
      version,
      specification: { ...spec, baseline: { source: "current" } },
    };
    setBusy(true);
    setError("");
    const originalHash = location.hash;
    try {
      const saved = await request<Review>("/save", {
        contract,
        sequence: index.sequence,
        baseline: index.sequence,
      });
      if (originalHash === location.hash) {
        history.pushState(
          null,
          "",
          decisionRoot + "/" + token(saved.contract) + "/Agreement",
        );
        location.reload();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(
    action: "preview" | "save" | "build" | "validate" | "release",
  ) {
    if (!review || !c || !index) return;
    const originalHash = location.hash;
    // Atlas leaves the decision with the team. Releasing a known conflict must
    // be deliberate.
    const conflicts = (review.impact || [])
      .filter((row) => row.status === "Conflict")
      .map((row) => "\n• " + label(review.target, row.subject) + ": " + row.reason);
    if (
      action === "release" &&
      !window.confirm(
        "Apply " +
          c.name +
          " to the production selection? Future changes require a new Contract." +
          (conflicts.length
            ? "\n\nThis release conflicts with policy:" + conflicts.join("")
            : ""),
      )
    )
      return;
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const contract = dirty ? { ...c, specification: parse(definition) } : c;
      const result = await request<Review>("/" + action, {
        contract,
        sequence: index.sequence,
        baseline: review.baseline,
      });
      if (action !== "preview") {
        if (location.hash === originalHash) {
          const notice = {
            save: "Draft saved",
            build: "Agreement frozen. Production is unchanged.",
            validate: "Validation phase started. Production is unchanged.",
            release: "Production selection updated",
          }[action];
          history.replaceState(
            { ...history.state, contractNotice: notice },
            "",
            action === "save" ? originalHash : prefix + "Architecture",
          );
        }
        location.reload();
        return;
      }
      load(result);
      setMessage("Preview updated");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const activeFinding =
    tab === "Impact" || tab === "Dependencies" ? finding : undefined;
  const activeChange =
    tab === "Architecture" || tab === "Agreement" ? picked : undefined;
  function choose(item: Finding, key?: string, off?: boolean) {
    const deselect = off ?? (open && item === finding);
    pickNode(deselect ? undefined : key);
    selectFinding(deselect ? undefined : item);
    setInspect("Definition");
    show(true);
  }
  return (
    <>
      <div className="crumbs" role="navigation" aria-label="Breadcrumbs">
        <button aria-label="Toggle navigation" onClick={expand}>
          <PanelLeft />
        </button>
        <div className="trail">
          <a href={decisionRoot}>Contracts</a>
          {c && (
            <>
              <ChevronRight />
              <strong>{c.name}</strong>
            </>
          )}
        </div>
        {c && (
          <button
            aria-label="Toggle inspector"
            aria-expanded={open}
            onClick={() => show(!open)}
          >
            <PanelRight />
          </button>
        )}
        {taskToggle}
      </div>
      <div className="page-title">
        <div className="title-mark">
          <FileCode2 />
        </div>
        <div className="ex-title">
          <h1>{c?.name || "Contract"}</h1>
          <p>
            {c
              ? "Contract v" +
                c.version +
                " · " +
                status +
                (at ? " · History #" + at : "")
              : ""}
          </p>
        </div>
        {c && versions.length > 1 && (
          <select
            className="dc-versions"
            aria-label="Contract version"
            value={token(c)}
            onChange={(e) =>
              (location.hash = decisionRoot + "/" + e.target.value + "/" + tab)
            }
          >
            {versions.map((item) => (
              <option key={token(item)} value={token(item)}>
                v{item.version} · {item.lifecycle?.status || "Assess"}
              </option>
            ))}
          </select>
        )}
        <div className="page-actions dc-actions">
          {at ? (
            <a href={prefix + "Architecture"}>
              Latest review <ArrowRight />
            </a>
          ) : (
            c &&
            review && (
              <>
                <button
                  onClick={() => setCreating(!creating)}
                  disabled={busy || dirty}
                  aria-expanded={creating}
                >
                  New from this
                </button>
                {editable && (
                  <>
                    {dirty && (
                      <button onClick={() => submit("preview")} disabled={busy}>
                        Preview
                      </button>
                    )}
                    <button
                      onClick={() => submit("save")}
                      disabled={busy || dirty}
                    >
                      Save draft
                    </button>
                    <button
                      className="dc-primary"
                      onClick={() => submit("build")}
                      disabled={busy || dirty || !!review.issues.length}
                    >
                      Build
                    </button>
                  </>
                )}
                {status === "Build" && !superseded && (
                  <button
                    className="dc-primary"
                    disabled={busy || !!review.issues.length}
                    onClick={() => submit("validate")}
                  >
                    Validate
                  </button>
                )}
                {status === "Validate" && !superseded && (
                  <button
                    className="dc-primary"
                    disabled={busy || !!review.issues.length}
                    onClick={() => submit("release")}
                  >
                    Release
                  </button>
                )}
              </>
            )
          )}
        </div>
      </div>
      {c && (
        <Perspectives>
          {[
            "Architecture",
            "Impact",
            "Dependencies",
            "Agreement",
            "History",
          ].map((view) => (
            <a
              key={view}
              href={prefix + view + suffix}
              onClick={() => {
                pickNode(undefined);
                pickEdge(undefined);
                if (view === "Impact" || view === "Dependencies") {
                  const source = finding?.decision || picked?.key;
                  const rows =
                    review?.[view === "Impact" ? lens : "dependencies"];
                  selectFinding(
                    source
                      ? rows?.find((row) => row.decision === source)
                      : undefined,
                  );
                } else {
                  if (finding?.decision)
                    pick(
                      review?.changes.find(
                        (change) => change.key === finding.decision,
                      ),
                    );
                  selectFinding(undefined);
                }
              }}
              aria-current={tab === view ? "page" : undefined}
            >
              {view}
            </a>
          ))}
        </Perspectives>
      )}
      <div className="ex-body">
        <div key={tab} className="ex-canvas dc-main" role="main">
          {error && <p role="alert">{error}</p>}
          {message && (
            <p role="status">
              <CheckCircle2 />
              {message}
            </p>
          )}
          {busy && <p>Loading…</p>}
          {c && review && index && (
            <>
              {creating && (
                <CreateDraft
                  contract={c}
                  nextVersion={!superseded ? nextVersion : ""}
                  busy={busy}
                  create={createCopy}
                  cancel={() => {
                    setCreating(false);
                    setError("");
                  }}
                />
              )}
              {dirty && (
                <p>
                  Preview your edits to update the comparison before saving or
                  starting Build.
                </p>
              )}
              {review.issues.length > 0 &&
                (tab !== "Impact" || lens === "exposure") && (
                  <div role="alert">
                    <strong>Resolve before advancing the Contract</strong>
                    {review.issues.map((issue) => (
                      <p key={issue}>{describe(review.target, issue)}</p>
                    ))}
                  </div>
                )}
              {tab === "Impact" ? (
                <>
                  <div className="dc-jump">
                    {(["impact", "exposure"] as const).map((mode) => (
                      <button
                        key={mode}
                        aria-pressed={lens === mode}
                        onClick={() => {
                          pickNode(undefined);
                          setLens(mode);
                          selectFinding(
                            finding &&
                              review[mode]?.find(
                                (row) =>
                                  row.subject === finding.subject &&
                                  row.decision === finding.decision,
                              ),
                          );
                        }}
                      >
                        {mode === "impact"
                          ? "Architectural impact"
                          : "Technical exposure"}{" "}
                        · {review[mode]?.length || 0}
                      </button>
                    ))}
                  </div>
                  <Findings
                    review={review}
                    mode={lens}
                    selected={open ? finding : undefined}
                    choose={choose}
                  />
                  {lens === "impact" && <Reassessments review={review} />}
                </>
              ) : tab === "Dependencies" ? (
                <>
                  <Controls review={review} />
                  <h2>Supporting dependencies</h2>
                  <Findings
                    review={review}
                    mode="dependencies"
                    selected={open ? finding : undefined}
                    choose={choose}
                  />
                  {!!review.advisories?.length && (
                    <section className="ex-panel">
                      <h2>Blueprint eligibility · advisory</h2>
                      {review.advisories.map(
                        (
                          {
                            blueprint,
                            message,
                            subject,
                            paths,
                            severity,
                            action,
                          },
                          i,
                        ) => (
                          <div key={i}>
                            <p>
                              <a href={recordURL(blueprint)}>
                                {label(review.target, blueprint)} · v
                                {blueprint.split("/").at(-1)}
                              </a>{" "}
                              {message} ·{" "}
                              {label(review.target, subject.split("|")[0])}
                            </p>
                            <p>
                              {severity === "hard"
                                ? "Hard deprecation"
                                : "Advisory"}{" "}
                              · {action}
                            </p>
                            {paths.map((path, j) => (
                              <p className="dc-path" key={j}>
                                {path
                                  .map((ref) => label(review.target, ref))
                                  .join(" → ")}
                              </p>
                            ))}
                          </div>
                        ),
                      )}
                    </section>
                  )}
                </>
              ) : tab === "History" ? (
                <div className="dc-list">
                  {index.history
                    .filter((r) => r.contract.id === c.id)
                    .reverse()
                    .map((r) => (
                      <a
                        key={r.sequence}
                        href={
                          decisionRoot +
                          "/" +
                          token(r.contract) +
                          "/Architecture?at=" +
                          r.sequence
                        }
                      >
                        <strong>
                          #{r.sequence} · {r.contract.lifecycle?.status}
                        </strong>
                        <span>
                          v{r.contract.version} · Baseline #
                          {r.contract.baselineSequence}
                        </span>
                        <ChevronRight />
                      </a>
                    ))}
                  {!index.history.some((r) => r.contract.id === c.id) && (
                    <p>No saved revisions yet.</p>
                  )}
                </div>
              ) : tab === "Agreement" ? (
                <>
                  <AgreementTerms review={review} />
                  <Editor
                    text={definition}
                    locked={!editable || busy}
                    review={review}
                    update={(value) => {
                      setDefinition(value);
                      setMessage("");
                      setError("");
                    }}
                    pick={(change) => {
                      pick(change);
                      setInspect("Effective");
                    }}
                  />
                  {!!review.controls?.length && <Controls review={review} />}
                </>
              ) : (
                <>
                  <h2>
                    {c.specification.scope?.objective ||
                      (review.baseline
                        ? "Architecture changes"
                        : "Initial production baseline")}
                  </h2>
                  {review.baseline ? (
                    <p>
                      Baseline #{review.baseline} · {review.changes.length}{" "}
                      {review.changes.length === 1 ? "change" : "changes"}
                    </p>
                  ) : (
                    <p>
                      {list(c.specification.scopes).length} subjects ·{" "}
                      {list(c.specification.target?.bindings).length} bindings
                    </p>
                  )}
                  <div className="dc-actions page-actions">
                    {typeof c.specification.scopes?.[0] === "string" && (
                      <a href={roadmapURL(c.specification.scopes[0])}>
                        Roadmap <ArrowRight />
                      </a>
                    )}
                    {!!review.reviews?.length && (
                      <a href={prefix + "Impact" + suffix}>
                        {
                          review.reviews.filter((r) => r.status === "Reassess")
                            .length
                        }{" "}
                        pending reassessments <ArrowRight />
                      </a>
                    )}
                    {!!review.controls?.length && (
                      <a href={prefix + "Dependencies" + suffix}>
                        Applicable requirements · {review.controls.length}{" "}
                        <ArrowRight />
                      </a>
                    )}
                  </div>
                  <DisplayToggle
                    graph={graph}
                    setGraph={(value) => {
                      setGraph(value);
                      pickNode(undefined);
                      pickEdge(undefined);
                      pick(undefined);
                    }}
                  />
                  {graph && (
                    <ContractGraph
                      review={review}
                      selected={open ? edge : undefined}
                      select={(next, key, target, edges, nodeSelection) => {
                        inspectGraph(
                          target && edges
                            ? { target, edges, nodeSelection }
                            : undefined,
                        );
                        pickEdge(next);
                        pickNode(key);
                        pick(undefined);
                        setInspect("Relationships");
                        if (next) show(true);
                      }}
                    />
                  )}
                  {!graph &&
                    review.changes.map((change) => {
                      const item = change.after || change.before || {};
                      const key = subject(change);
                      return (
                        <button
                          className="dc-change"
                          key={change.section + change.key}
                          aria-pressed={open && picked === change}
                          onClick={() => {
                            pick(
                              open && picked === change ? undefined : change,
                            );
                            show(true);
                          }}
                        >
                          <span className="ex-label">
                            {sectionName(change)} ·{" "}
                            {item.requirement || change.key}
                          </span>
                          <strong>
                            {label(review.target, key)}
                            {item.to && (
                              <>
                                {" "}
                                <ArrowRight /> {label(review.target, item.to)}
                              </>
                            )}
                          </strong>
                          <span className="dc-compare">
                            {[
                              change.effectiveBefore ?? change.before,
                              change.effectiveAfter ?? change.after,
                            ].map((value, i) => (
                              <span key={i}>
                                <b>
                                  {i
                                    ? c.name
                                    : status === "Released"
                                      ? "Before release"
                                      : at
                                        ? "At review"
                                        : "Current"}
                                </b>
                                <Selection
                                  value={value}
                                  architecture={
                                    i
                                      ? review.target
                                      : status === "Released"
                                        ? review.beforeRelease || review.current
                                        : review.current
                                  }
                                  change={change}
                                />
                              </span>
                            ))}
                          </span>
                        </button>
                      );
                    })}
                  {!review.baseline && <AgreementTerms review={review} />}
                  {!!review.baseline &&
                    list(c.specification.inputs?.requirements).length > 0 && (
                      <a
                        className="dc-link"
                        href={prefix + "Agreement" + suffix}
                      >
                        Review acceptance criteria <ArrowRight />
                      </a>
                    )}
                </>
              )}
            </>
          )}
        </div>
        {open && c && review && (
          <aside className="ex-side">
            <div className="ex-sub">
              <div className="ex-label">Inspector</div>
              <button aria-label="Close inspector" onClick={() => show(false)}>
                <X />
              </button>
            </div>
            <h2>
              {node
                ? label(
                    edge && graphState ? graphState.target : review.target,
                    node,
                  )
                : activeFinding
                  ? label(review.target, activeFinding.subject)
                  : activeChange
                    ? label(review.target, subject(activeChange))
                    : c.name}
            </h2>
            <div className="ex-ins-tabs">
              {["Definition", "Effective", "Record", "Relationships"].map(
                (v) => (
                  <button
                    key={v}
                    aria-pressed={inspect === v}
                    onClick={() => setInspect(v)}
                  >
                    {v}
                  </button>
                ),
              )}
            </div>
            <Context
              review={
                graph && tab === "Architecture" && edge && graphState
                  ? { ...review, ...graphState }
                  : review
              }
              node={node}
              edge={
                graph && tab === "Architecture" && !graphState?.nodeSelection
                  ? edge
                  : undefined
              }
              picked={activeChange}
              finding={activeFinding}
              inspect={inspect}
            />
          </aside>
        )}
      </div>
    </>
  );
}
