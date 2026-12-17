import { workspace } from "./start";
import { useEffect, useState, type FormEvent } from "react";
import {
  ChevronRight,
  PanelLeft,
  PanelRight,
  FileCode2,
  X,
} from "lucide-react";
import { Icon } from "./Orders";
import { Target, focusedDefinition } from "./Target";
import { Agreement, ExternalDecisions, type AgreementSpec } from "./Agreement";
import { ContractImpact } from "./ContractImpact";
import { ContractRelations } from "./ContractRelations";
import { ContractArchitecture } from "./ContractArchitecture";
import "./contract-map.css";
import { States } from "./States";
import "./entity.css";
import { ContractLinks, hasContractLinks } from "./ContractLinks";

function CapabilityFields({ metadata }: { metadata: Entity["metadata"] }) {
  const [stream, setStream] = useState(metadata.stream);
  const buckets =
    workspace.streams.find((s) => s.name === stream)?.buckets ?? [];
  return (
    <>
      <label>
        Stream
        <select
          name="stream"
          value={stream}
          onChange={(ev) => setStream(ev.target.value)}
          required
        >
          {workspace.streams.map((s) => (
            <option key={s.name}>{s.name}</option>
          ))}
        </select>
      </label>
      <label>
        Bucket
        <select
          name="bucket"
          key={stream}
          defaultValue={stream === metadata.stream ? metadata.bucket : ""}
          required
        >
          <option value="" disabled>
            Select a bucket
          </option>
          {buckets.map((b) => (
            <option key={b.name} title={b.includes}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

type Evidence = {
  domain: string;
  status: string;
  actor: string;
  reference: string;
  notes: string;
  effectiveOn: string;
  recordedAt: string;
  reviewBy?: string;
  specificationDigest?: string;
};
type Specification = {
  provides?: string[];
  implements?: string[];
  architecture?: Record<string, unknown>;
  interfaces?: Record<string, unknown>;
  configuration?: Record<string, unknown>;
  constraints?: Record<string, unknown>;
  includes?: (string | { product?: string; blueprint?: string; id: string })[];
  comprises?: string[];
  specializes?: string;
  specifies?: string | string[];
  boundary?: string[];
  bindings?: {
    from: string;
    to: string;
    properties?: { input?: string; output?: string };
  }[];
  components?: {
    id: string;
    name?: string;
    specifies?: string;
    requires?: string[];
    produces?: string[];
    consumes?: string[];
  }[];
  steps?: { id: string; performer: string }[];
  [key: string]: unknown;
};
export type Entity = {
  kind: string;
  id: string;
  version: string;
  name: string;
  metadata: {
    stream?: string;
    classification?: string;
    bucket?: string;
    owner?: string;
    key?: string;
    label?: string;
    revision?: number;
    description?: string;
    purpose?: string;
    guidance?: string;
    icon?: string;
  };
  lifecycle: {
    status: string;
    implementationStatus?: string;
    current?: boolean;
    support?: string;
  };
  governance: {
    requiredDomains: string[];
    reviews: Evidence[];
    certifications: Evidence[];
    exceptions: Evidence[];
    approvals?: Record<string, unknown>[];
    evidence?: Record<string, unknown>[];
  };
  audit: { sequence: number; updatedAt: string };
  provenance: { derivedFrom?: string };
  specification: Specification;
};
type Edge = {
  from: string;
  to: string;
  relationship: string;
  properties: Record<string, unknown>;
};
type Effective = {
  classifications?: {
    ref: string;
    name: string;
    stream: string;
    bucket: string;
    sources?: { implementation: string; blueprint?: string }[];
  }[];
  yaml: string;
  specification: Specification;
  origins: Record<string, string>;
};
type Eligibility = {
  approvalStatus: string;
  eligible: boolean;
  domains: { domain: string; status: string }[];
  findings: {
    message: string;
    path: string[];
    exception?: Evidence;
    evidence?: Evidence;
  }[];
};
const ref = (e: Entity) => [e.kind, e.id, e.version].join("/");
const label = (s: string) =>
  s
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .toLowerCase();
async function request<T>(
  path: string,
  method = "GET",
  body?: object,
): Promise<T> {
  const r = await fetch("/api/entities" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw Error((await r.json()).error || "Cannot load record");
  return path.endsWith("format=yaml") ? (r.text() as Promise<T>) : r.json();
}
type State = {
  hash: string;
  expand: () => void;
  sidebar: boolean;
  open: boolean;
  show: (v: boolean) => void;
};
export function EntityDesk(s: State) {
  const [all, setAll] = useState<Entity[]>([]);
  const [error, fail] = useState("");
  useEffect(() => {
    request<Entity[]>("")
      .then(setAll)
      .catch((e) => fail(e.message));
  }, []);
  const [, rawKind, id, v, page, tab] = s.hash.split("/");
  const kind = rawKind;
  const previous = [
    "PlatformSnapshot",
    "ApplicationSnapshot",
    "ArchitectureSnapshot",
    "Subsystem",
    "SubsystemSpecification",
    "ComponentSpecification",
    "Core",
    "Service",
    "SharedResource",
    "Team",
    "BusinessUnit",
  ].includes(kind);
  const contracts = all.filter(
    (e) =>
      e.kind === "Contract" &&
      (e.id === id ||
        (e.specification as unknown as AgreementSpec).states?.some((state) =>
          state.applications?.some((key) => key.split("/")[1] === id),
        )),
  );
  const candidates = all.filter(
    (e) =>
      e.kind === kind &&
      (v ? e.id === id : e.metadata.key === id || e.id === id),
  );
  const entity = v
    ? candidates.find((e) => e.version === v)
    : (candidates.find((e) => e.lifecycle.current) ?? candidates[0]);
  const key = entity ? ref(entity) : "";
  useEffect(() => {
    document.title = (entity?.name || "Records") + " · Atlas";
    if (entity && (rawKind !== kind || entity.version !== v))
      history.replaceState(
        null,
        "",
        "#records/" + [key, page, tab].filter(Boolean).join("/"),
      );
  }, [key, s.hash]);
  return (
    <>
      <div className="crumbs" role="navigation" aria-label="Breadcrumbs">
        <button
          aria-label="Toggle navigation"
          aria-expanded={s.sidebar}
          onClick={s.expand}
        >
          <PanelLeft />
        </button>
        <div className="trail">
          <a href="#records">Records</a>
          {entity && (
            <>
              <ChevronRight />
              {kind === "Contract" ? (
                <a href="#records/Contract/">Contracts</a>
              ) : (
                <span>{kind}</span>
              )}
              <ChevronRight />
              <b>{entity.name}</b>
            </>
          )}
        </div>
        {entity && (
          <button
            aria-label="Toggle inspector"
            style={{ marginLeft: "auto" }}
            aria-expanded={s.open}
            onClick={() => s.show(!s.open)}
          >
            <PanelRight />
          </button>
        )}
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !all.length ? (
        <p>Loading records…</p>
      ) : !kind ? (
        <Index all={all} />
      ) : previous ? (
        <section className="bp-record">
          <h2>{kind} records have moved</h2>
          <p>
            Architecture states and configured realizations now belong to
            contracts. Products and Blueprints describe technology. Ownership is
            recorded in metadata.
          </p>
          {contracts.map((e) => (
            <p key={ref(e)}>
              <a href={"#records/" + ref(e) + "/Realizations"}>
                {e.name} · {e.version}
              </a>
            </p>
          ))}
          <p>
            <a href="#records/Contract/">Browse all contracts</a>
          </p>
          <p>
            <a href="#entities/Products">Browse Products</a>
          </p>
          <p>
            <a href="#entities/Blueprints">Browse Blueprints</a>
          </p>
        </section>
      ) : entity ? (
        <Detail
          key={key}
          {...s}
          all={all}
          entity={entity}
          page={page || (kind === "Contract" ? "Architecture" : "Overview")}
          tab={tab || "Definition"}
        />
      ) : (
        <p>Record unavailable</p>
      )}
    </>
  );
}
function Index({ all }: { all: Entity[] }) {
  const [q, search] = useState("");
  const [type, choose] = useState("");
  const results = all.filter(
    (e) =>
      (!type || e.kind === type) &&
      (ref(e) + " " + e.name + " " + e.lifecycle.status)
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  return (
    <>
      <div className="page-title">
        <h1>Records</h1>
      </div>
      <div className="ex-canvas">
        <div className="bp-record entity">
          <section>
            <header>
              <input
                aria-label="Search records"
                placeholder="Find by name, version or status"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
              <select
                aria-label="Record type"
                value={type}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">All types</option>
                {Array.from(new Set(all.map((e) => e.kind)))
                  .sort()
                  .map((k) => (
                    <option key={k}>{k}</option>
                  ))}
              </select>
              <span>{results.length} records</span>
            </header>
            {results.map((e) => (
              <a
                className="entity-line"
                key={ref(e)}
                href={"#records/" + ref(e)}
              >
                <b>{e.name}</b>
                <small>
                  {e.kind} · {e.version} · {e.lifecycle.status}
                </small>
                <ChevronRight />
              </a>
            ))}
          </section>
        </div>
      </div>
    </>
  );
}
function Fields({ data }: { data: Record<string, unknown> }) {
  return (
    <dl>
      {Object.entries(data || {}).map(([k, v]) => (
        <div key={k} style={{ display: "contents" }}>
          <dt>{label(k)}</dt>
          <dd>
            {typeof v === "object" ? JSON.stringify(v, null, 2) : String(v)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
function Entry({ e }: { e: Evidence }) {
  return (
    <article>
      <b>
        {e.domain} · {e.status}
      </b>
      <p>
        {e.actor} · {e.reference}
      </p>
      {e.notes}
      <p>
        Effective {e.effectiveOn}
        {e.reviewBy && " · Review by " + e.reviewBy}
      </p>
      <details>
        <summary>Evidence details</summary>
        <Fields data={e} />
      </details>
    </article>
  );
}
function EvidenceForm() {
  const [type, set] = useState("review");
  return (
    <>
      <label>
        Evidence type
        <select name="type" value={type} onChange={(e) => set(e.target.value)}>
          <option value="review">Approval review</option>
          <option value="certification">Certification</option>
          <option value="exception">Exception</option>
        </select>
      </label>
      <label>
        Domain
        <select name="domain">
          {[
            "Architecture",
            "Security",
            "Operations",
            "Engineering",
            "Business",
          ].map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </label>
      <label>
        Decision
        <select name="status">
          {["Approved", "In review", "Rejected", "Withdrawn"].map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </label>
      <label>
        Reviewer
        <input name="actor" required />
      </label>
      <label>
        Effective date
        <input
          type="date"
          required
          name="effectiveOn"
          defaultValue={new Date().toISOString().slice(0, 10)}
        />
      </label>
      <label>
        Next review
        <input type="date" required={type !== "review"} name="reviewBy" />
      </label>
      <label className="wide">
        Evidence reference
        <input name="reference" required />
      </label>
      <label className="wide">
        Decision notes
        <textarea name="notes" required rows={3} />
      </label>
    </>
  );
}
function Detail({
  hash,
  entity: e,
  all,
  open,
  show,
  page,
  tab,
}: State & { entity: Entity; all: Entity[]; page: string; tab: string }) {
  const key = ref(e),
    base = "/" + key,
    route = "#records/" + key + "/";
  const [data, set] = useState<{
    record: string;
    definition: string;
    effective: Effective;
    relationships: Edge[];
    impact: { key: string; path: string[] }[];
    approval: Eligibility;
  }>();
  const [error, fail] = useState("");
  const [message, warn] = useState("");
  const [editing, edit] = useState("");
  const [busy, wait] = useState(false);
  const [draft, update] = useState("");
  const [preview, validate] = useState<Effective>();
  useEffect(() => {
    Promise.all([
      request<string>(base + "?format=yaml"),
      request<string>(base + "/specification?format=yaml"),
      request<Effective>(base + "/effective"),
      request<Edge[]>(base + "/relationships"),
      e.kind === "Contract"
        ? []
        : request<{ key: string; path: string[] }[]>(base + "/impact"),
      request<Eligibility>(base + "/eligibility"),
    ])
      .then(
        ([record, definition, effective, relationships, impact, approval]) => {
          set({
            record,
            definition,
            effective,
            relationships: relationships || [],
            impact: impact || [],
            approval,
          });
          update(definition);
        },
      )
      .catch((e) => fail(e.message));
  }, []);
  if (!data) return <p>{error || "Loading record…"}</p>;
  const { effective, relationships, approval, impact } = data;
  const spec = effective.specification;
  const g = e.governance;
  const contractSpec =
    e.kind === "Contract"
      ? (e.specification as unknown as AgreementSpec)
      : undefined;
  const previewPage = page === "Traceability" ? "Acceptance" : page;
  if (
    contractSpec &&
    [
      "Agreement",
      "Acceptance",
      "Governance",
      "History",
      "Traceability",
    ].includes(page)
  )
    page = "Overview";
  if (contractSpec && page === "Consumers") page = "Impact";
  if (contractSpec && tab === "Difference" && page !== "Architecture")
    tab = "Definition";
  if (contractSpec && page === "Changes") page = "Architecture";

  const focusYaml =
    contractSpec && page === "Target" && tab === "Definition"
      ? focusedDefinition(contractSpec, hash)
      : undefined;
  const agreement = contractSpec?.requirements?.length
    ? contractSpec
    : undefined;
  const trail = (id: string) => {
    const [root, child] = id.split("#");
    const item = all.find(
      (a) =>
        ref(a) === root ||
        (a.lifecycle.current && a.kind + "/" + a.id === root),
    );
    return item ? (
      <a className="entity-ref" href={"#records/" + ref(item)}>
        {item.name}
        {child ? " / " + child : ""} · {item.version}
      </a>
    ) : (
      <span>{id}</span>
    );
  };
  const path = (ids: string[]) => (
    <div className="entity-path">
      {ids.map((id, i) => (
        <span key={i}>
          {i > 0 && <ChevronRight />}
          {trail(id)}
        </span>
      ))}
    </div>
  );
  const edges = (rows: Edge[]) =>
    rows.length ? (
      rows.map((r, i) => (
        <div className="edge" key={i}>
          {trail(r.from)} <small> → {r.relationship} → </small>
          {trail(r.to)}
          {Object.keys(r.properties || {}).length > 0 && (
            <details>
              <summary>Details</summary>
              <Fields data={r.properties} />
            </details>
          )}
        </div>
      ))
    ) : (
      <p>No relationships recorded.</p>
    );
  const links = relationships.filter((r) => r.relationship !== "REVISION_OF");
  const structure = links.filter(
    (r) =>
      ["INCLUDES", "COMPRISES"].includes(r.relationship) &&
      r.from.split("#")[0] === key,
  );
  const versions = all
    .filter((a) => a.kind === e.kind && a.id === e.id)
    .sort((a, b) =>
      b.version.localeCompare(a.version, undefined, { numeric: true }),
    );
  const current = versions.find((v) => v.lifecycle.current);
  async function setCurrent() {
    wait(true);
    try {
      await request(base + "/current", "PUT", {
        expected: e.audit.sequence,
        previous: current?.version ?? "",
      });
      location.reload();
    } catch (err) {
      warn((err as Error).message);
      wait(false);
    }
  }
  const pages = [
    "Overview",
    ...(contractSpec
      ? [
          ...(contractSpec.states?.some((s) => s.role === "target")
            ? ["Target"]
            : []),
          "Realizations",
          ...(contractSpec.states?.length > 1 ? ["Compare"] : []),
          "Blueprints",
          "Production",
        ]
      : hasContractLinks(e.kind)
        ? ["Contracts"]
        : []),
    ...(agreement ? ["Traceability"] : []),
    ...(contractSpec ? ["YAML"] : []),
    "Specification",
    "Architecture",
    ...(structure.length || spec.includes?.length ? ["Composition"] : []),
    ...(spec.interfaces ? ["Interfaces"] : []),
    ...(spec.configuration || (!agreement && spec.constraints)
      ? ["Configuration"]
      : []),
    "Dependencies",
    "Governance",
    "Consumers",
    "History",
  ];
  const groups: Record<string, string[]> = contractSpec
    ? {
        Architecture: [
          "Architecture",
          "Realizations",
          "Blueprints",
          "Composition",
          "Target",
          "Compare",
          "Production",
        ],
        Agreement: ["Overview", "Specification", "Dependencies"],
        Impact: ["Impact"],
      }
    : {};
  const section =
    Object.keys(groups).find((k) =>
      groups[k].includes(page === "YAML" ? "Specification" : page),
    ) || page;
  const primary = contractSpec ? Object.keys(groups) : pages;
  const secondary = (groups[section] || []).filter((k) => pages.includes(k));
  const labels: Record<string, string> = {
    Architecture: "Diagram",
    Realizations: "Implementations",
    Target: "Responsibilities",
    Compare: "Field comparison",
    Specification: "Specification",
    Consumers: "Impact",
    History: "Revisions",
    Overview: "Summary",
  };
  if (
    !pages.includes(page) &&
    !(contractSpec && ["Target", "Traceability", "Impact"].includes(page))
  )
    page = "Overview";
  const selectedState = [
    "Architecture",
    "Target",
    "Realizations",
    "Production",
    "Compare",
  ].includes(page)
    ? hash.split("/")[6]
    : undefined;
  const pageLink = (p: string) => {
    if (
      contractSpec &&
      [
        "Agreement",
        "Overview",
        "Specification",
        "Dependencies",
        "Impact",
        "Architecture",
      ].includes(p)
    ) {
      if (p === page) return "#" + hash;
      const [target, from] = hash
        .split("/")
        .slice(previewPage === "Acceptance" ? 7 : 6);
      const pair = from?.startsWith("from:")
        ? "/" + target + "/" + from
        : selectedState
          ? "/" + selectedState
          : "";
      return route + p + "/Definition" + pair;
    }
    const view = contractSpec
      ? (
          { Target: "Changes", Traceability: "Acceptance" } as Record<
            string,
            string
          >
        )[p] || p
      : p;
    const state =
      contractSpec &&
      selectedState &&
      [
        "Architecture",
        "Changes",
        "Realizations",
        "Production",
        "Compare",
      ].includes(view)
        ? "/" + selectedState
        : "";
    return (
      route +
      view +
      "/" +
      tab +
      state +
      (state &&
      ["Changes", "Compare"].includes(view) &&
      ["Target", "Compare"].includes(page) &&
      hash.split("/")[7]
        ? "/" + hash.split("/")[7]
        : "")
    );
  };
  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const fields = Object.fromEntries(new FormData(ev.currentTarget));
    const metadata = page === "Overview",
      yaml = page === "Specification";
    const check = yaml && !preview;
    wait(true);
    warn("");
    try {
      const result = await request<Effective>(
        base +
          (metadata
            ? "/metadata"
            : yaml
              ? check
                ? "/validate"
                : "/specification"
              : "/reviews"),
        metadata ? "PATCH" : yaml && !check ? "PUT" : "POST",
        {
          expected: e.audit.sequence,
          ...(metadata
            ? { metadata: fields }
            : yaml
              ? { yaml: draft }
              : fields),
        },
      );
      if (check) validate(result);
      else location.reload();
    } catch (err) {
      warn((err as Error).message);
    } finally {
      wait(false);
    }
  }
  const form = (action: string) => (
    <form onSubmit={submit}>
      {page === "Overview" ? (
        <>
          {e.kind === "Capability" &&
            e.metadata.classification === "Technical" && (
              <CapabilityFields metadata={e.metadata} />
            )}
          <label className="wide">
            Description
            <textarea
              rows={2}
              name="description"
              defaultValue={e.metadata.description}
            />
          </label>
          <label className="wide">
            Purpose
            <textarea
              rows={3}
              name="purpose"
              defaultValue={e.metadata.purpose}
            />
          </label>
          <label className="wide">
            Guidance
            <textarea
              rows={4}
              name="guidance"
              defaultValue={e.metadata.guidance}
            />
          </label>
        </>
      ) : page === "Specification" ? (
        <>
          <label className="wide">
            Draft YAML
            <textarea
              className="source"
              rows={18}
              spellCheck={false}
              value={draft}
              disabled={busy}
              onChange={(ev) => {
                validate(undefined);
                update(ev.target.value);
              }}
            />
          </label>
          {preview && (
            <div className="wide">
              <b>Validated · Effective preview</b>
              <pre>{preview.yaml}</pre>
            </div>
          )}
        </>
      ) : (
        <EvidenceForm />
      )}
      {message && (
        <p role="alert" className="wide">
          {message}
        </p>
      )}
      <footer className="wide">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            edit("");
            warn("");
            validate(undefined);
            update(data.definition);
          }}
        >
          Cancel
        </button>
        <button type="submit" disabled={busy}>
          {action}
        </button>
      </footer>
    </form>
  );
  const history = (["reviews", "certifications", "exceptions"] as const).map(
    (k) => (
      <section key={k}>
        <h2>{k[0].toUpperCase() + k.slice(1)}</h2>
        {g[k]?.length ? (
          [...g[k]].reverse().map((entry, i) => <Entry e={entry} key={i} />)
        ) : (
          <p>None recorded.</p>
        )}
      </section>
    ),
  );
  const origins = (
    <details>
      <summary>Value origins</summary>
      <Fields data={effective.origins} />
    </details>
  );
  const download = (
    <a
      className="entity-ref"
      href={
        "data:application/yaml;charset=utf-8," + encodeURIComponent(data.record)
      }
      download={e.id + "-" + e.version + ".yaml"}
    >
      Download record YAML
    </a>
  );
  const editButton = (name: string) =>
    editing !== page && (
      <button
        onClick={() => {
          edit(page);
          warn("");
        }}
      >
        {name}
      </button>
    );
  return (
    <>
      <div className="page-title">
        <div className="title-mark">
          {e.metadata.icon ? <Icon name={e.metadata.icon} /> : <FileCode2 />}
        </div>
        <div className="ex-title">
          <h1>{e.name}</h1>
          <p>
            {e.kind} ·{" "}
            {versions.length > 1
              ? e.id
              : e.version + " · " + e.lifecycle.status}
          </p>
        </div>
        {versions.length > 1 && (
          <div className="page-actions">
            <select
              aria-label="Record version"
              value={key}
              onChange={(ev) =>
                (location.hash =
                  "#records/" + ev.target.value + "/" + page + "/" + tab)
              }
            >
              {versions.map((v) => (
                <option key={ref(v)} value={ref(v)}>
                  {v.version} · {v.lifecycle.status}
                  {v.lifecycle.current && " · Current"}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <div role="navigation" className="perspectives" aria-label="Perspectives">
        {primary.map((p) => (
          <a
            key={p}
            href={pageLink(p)}
            aria-current={section === p ? "page" : undefined}
            ref={(node) => {
              if (section === p)
                node?.scrollIntoView({ block: "nearest", inline: "nearest" });
            }}
          >
            {p}
          </a>
        ))}
      </div>
      {contractSpec && ["Architecture", "Impact"].includes(page) ? (
        <ContractArchitecture
          entity={e}
          all={all}
          hash={hash}
          route={route}
          open={open}
          show={show}
          record={data.record}
          definition={data.definition}
          relationships={edges(links)}
        />
      ) : (
        <div className="ex-body">
          <div
            className="ex-canvas"
            key={contractSpec ? hash.split("/")[4] + hash.split("/")[6] : page}
          >
            <div className="bp-record entity">
              {secondary.length > 1 && (
                <div
                  role="group"
                  aria-label="Contract views"
                  className="cw-views"
                >
                  {secondary.map((k) => (
                    <a
                      key={k}
                      href={pageLink(k)}
                      aria-current={
                        (page === "YAML" ? "Specification" : page) === k
                          ? "page"
                          : undefined
                      }
                    >
                      {labels[k] || k}
                    </a>
                  ))}
                </div>
              )}
              {contractSpec && page === "Target" && (
                <Target
                  spec={contractSpec}
                  all={all}
                  route={route}
                  hash={hash}
                />
              )}
              {contractSpec &&
                (page === "Overview" || page === "Traceability") && (
                  <Agreement
                    spec={contractSpec}
                    contractKey={key}
                    trace={page === "Traceability"}
                    all={all}
                    route={route}
                    trail={trail}
                  />
                )}
              {(page === "Contracts" || page === "Blueprints") && (
                <ContractLinks entity={e} all={all} />
              )}
              {contractSpec &&
                ["Compare", "Realizations", "Production"].includes(page) && (
                  <States
                    hash={hash}
                    entity={e}
                    page={page}
                    states={
                      (spec as unknown as AgreementSpec).states ||
                      contractSpec.states ||
                      []
                    }
                    trail={trail}
                  />
                )}
              {contractSpec && page === "Overview" && (
                <section className="agreement-preview">
                  <h2>Future features</h2>
                  <p>
                    Preview only. Reviews, decisions and audit history are
                    managed externally.
                  </p>
                  {["Acceptance", "Governance", "History"].map((title) => (
                    <details
                      key={title}
                      open={previewPage === title}
                      ref={(node) => {
                        if (node && previewPage === title)
                          node.scrollIntoView({ block: "start" });
                      }}
                    >
                      <summary>{title}</summary>
                      {title === "Acceptance" ? (
                        <Agreement
                          spec={contractSpec}
                          contractKey={key}
                          trace
                          all={all}
                          route={route}
                          trail={trail}
                        />
                      ) : title === "Governance" ? (
                        <ExternalDecisions
                          governance={g}
                          obligations={contractSpec.approvalRequirements || []}
                        />
                      ) : (
                        <>
                          <p>
                            Revision history · {versions.length} saved versions
                          </p>
                          {versions.map((v) => (
                            <div key={ref(v)}>
                              {trail(ref(v))} · {v.lifecycle.status}
                            </div>
                          ))}
                          <a href={route + "Production"}>Production history</a>
                        </>
                      )}
                    </details>
                  ))}
                </section>
              )}
              {contractSpec && page === "YAML" && (
                <section>
                  <header>
                    <h2>Complete record</h2>
                    {download}
                  </header>
                  <pre>{data.record}</pre>
                </section>
              )}
              {page === "Overview" && (
                <>
                  <section>
                    <header>
                      <h2>Overview</h2>
                      {editButton("Edit metadata")}
                    </header>
                    {editing === page ? (
                      form("Save metadata")
                    ) : (
                      <>
                        <p>{e.metadata.purpose}</p>
                        <p>{e.metadata.description}</p>
                        <dl>
                          {e.kind === "Capability" &&
                            e.metadata.classification === "Technical" && (
                              <>
                                <dt>Stream</dt>
                                <dd>{e.metadata.stream}</dd>
                                <dt>Bucket</dt>
                                <dd>{e.metadata.bucket}</dd>
                              </>
                            )}
                          {["Product", "Blueprint"].includes(e.kind) && (
                            <>
                              <dt>Supported capabilities</dt>
                              <dd>
                                {!effective.classifications?.length &&
                                  "Unknown"}
                                {effective.classifications?.map((c) => (
                                  <div key={c.ref}>
                                    {trail(c.ref)}
                                    <p>
                                      {c.stream} · {c.bucket}
                                    </p>
                                    {e.kind === "Blueprint" &&
                                      c.sources?.map((source) => (
                                        <p
                                          key={
                                            source.implementation +
                                            "/" +
                                            source.blueprint
                                          }
                                        >
                                          {trail(source.implementation)}{" "}
                                          {source.blueprint && (
                                            <>via {trail(source.blueprint)}</>
                                          )}
                                        </p>
                                      ))}
                                  </div>
                                ))}
                              </dd>
                            </>
                          )}
                          {e.kind === "Capability" && (
                            <>
                              <dt>Providers</dt>
                              <dd>
                                {links
                                  .filter(
                                    (l) =>
                                      l.relationship === "PROVIDES" &&
                                      l.to === key,
                                  )
                                  .map((l) => (
                                    <div key={l.from}>{trail(l.from)}</div>
                                  ))}
                              </dd>
                            </>
                          )}
                          {e.metadata.owner && (
                            <>
                              <dt>Owner</dt>
                              <dd>{trail(e.metadata.owner)}</dd>
                            </>
                          )}
                          {e.metadata.guidance && (
                            <>
                              <dt>Guidance</dt>
                              <dd>{e.metadata.guidance}</dd>
                            </>
                          )}
                          {spec.specializes && (
                            <>
                              <dt>Specializes</dt>
                              <dd>{trail(spec.specializes)}</dd>
                            </>
                          )}
                          <dt>Support</dt>
                          <dd>{e.lifecycle.support || "Unspecified"}</dd>
                          <dt>Current revision</dt>
                          <dd>
                            {current ? trail(ref(current)) : "None selected"}
                          </dd>
                          <dt>Last updated</dt>
                          <dd>{e.audit.updatedAt}</dd>
                        </dl>
                      </>
                    )}
                  </section>

                  {!contractSpec && (
                    <section>
                      <header>
                        <h2>Governance</h2>
                        <a href={route + "Governance"}>
                          View evidence <ChevronRight />
                        </a>
                      </header>
                      <p>
                        {approval.approvalStatus} ·{" "}
                        {approval.eligible ? "Eligible" : "Advisory findings"}
                      </p>
                      {approval.findings?.slice(0, 1).map((f) => (
                        <article key={f.message}>
                          <b>{f.message}</b>
                          {path(f.path)}
                        </article>
                      ))}
                    </section>
                  )}
                  {!contractSpec && (
                    <section>
                      <header>
                        <h2>Relationships</h2>
                        <a href={route + "Architecture"}>
                          View all <ChevronRight />
                        </a>
                      </header>
                      {edges(links.slice(0, 4))}
                    </section>
                  )}
                </>
              )}
              {page === "Specification" && (
                <section>
                  <header>
                    <h2>Authored specification</h2>
                    {contractSpec && download}
                    {e.lifecycle.status === "Draft" && editButton("Edit draft")}
                  </header>
                  {editing === page ? (
                    form(preview ? "Save draft" : "Validate and preview")
                  ) : (
                    <pre>{data.definition}</pre>
                  )}
                </section>
              )}
              {page === "Governance" && (
                <>
                  {agreement ? (
                    <ExternalDecisions
                      governance={g}
                      obligations={agreement.approvalRequirements}
                    />
                  ) : (
                    <section>
                      <header>
                        <h2>Approval · {approval.approvalStatus}</h2>
                        {editButton("Add evidence")}
                      </header>
                      {!g.requiredDomains.length && <p>No required domains.</p>}
                      {approval.domains?.map((d) => (
                        <header key={d.domain}>
                          <span>{d.domain}</span>
                          <b>{d.status}</b>
                        </header>
                      ))}
                      {editing === page && form("Append evidence")}
                    </section>
                  )}
                  <section>
                    <h2>
                      {approval.eligible ? "Eligible" : "Advisory findings"}
                    </h2>
                    {approval.findings?.map((f, i) => (
                      <article key={i}>
                        <b>{f.message}</b>
                        {path(f.path)}
                        {f.evidence && <Entry e={f.evidence} />}
                        {f.exception && (
                          <>
                            <h3>Documented exception</h3>
                            <Entry e={f.exception} />
                          </>
                        )}
                      </article>
                    ))}
                  </section>
                  {!agreement && history}
                </>
              )}
              {page === "History" && (
                <>
                  <section>
                    <header>
                      <h2>Revisions</h2>
                      {e.lifecycle.status === "Published" &&
                        !e.lifecycle.current && (
                          <button disabled={busy} onClick={setCurrent}>
                            Make v{e.version} current
                          </button>
                        )}
                    </header>
                    <p>
                      {current
                        ? "Current revision · " + current.version
                        : "No current revision"}
                      . Existing architecture pins stay unchanged.
                    </p>
                    {message && <p role="alert">{message}</p>}
                    {versions.map((v) => (
                      <article key={ref(v)}>
                        {trail(ref(v))}{" "}
                        {v.provenance.derivedFrom && (
                          <> derived from {trail(v.provenance.derivedFrom)}</>
                        )}
                      </article>
                    ))}
                    <Fields data={e.audit} />
                  </section>
                  {agreement ? (
                    <ExternalDecisions
                      governance={g}
                      obligations={agreement.approvalRequirements}
                    />
                  ) : (
                    history
                  )}
                </>
              )}
              {!contractSpec && page === "Architecture" && (
                <section>
                  <h2>Architecture</h2>
                  {spec.architecture && <Fields data={spec.architecture} />}
                  <div className="entity-map">{edges(links)}</div>
                </section>
              )}
              {page === "Composition" && (
                <section>
                  <h2>Composition</h2>
                  {edges(structure)}
                  {!contractSpec &&
                    spec.includes
                      ?.map((k) =>
                        typeof k === "string"
                          ? k
                          : k.product || k.blueprint || k.id,
                      )
                      .filter((k) => !structure.some((s) => s.to === k))
                      .map((k) => (
                        <article key={k}>Inherited · {trail(k)}</article>
                      ))}
                </section>
              )}
              {page === "Interfaces" && (
                <section>
                  <h2>Interfaces</h2>
                  <Fields data={spec.interfaces || {}} />
                  {origins}
                </section>
              )}
              {page === "Configuration" && (
                <section>
                  <h2>Effective configuration</h2>
                  <Fields data={spec.configuration || {}} />
                  {spec.constraints && (
                    <>
                      <h2>Constraints</h2>
                      <Fields data={spec.constraints} />
                    </>
                  )}
                  {origins}
                </section>
              )}
              {contractSpec && page === "Dependencies" && (
                <ContractRelations
                  key={page}
                  root={key}
                  all={all}
                  states={contractSpec.states}
                  initialState={hash.split("/")[6]}
                  dependencies={links.filter(
                    (r) => r.from.split("#")[0] === key,
                  )}
                  edges={edges}
                />
              )}
              {!contractSpec && page === "Dependencies" && (
                <section>
                  <h2>Dependencies</h2>
                  {edges(links.filter((r) => r.from.split("#")[0] === key))}
                </section>
              )}
              {page === "Consumers" &&
                ["Product", "Blueprint", "Capability"].includes(e.kind) && (
                  <ContractImpact entity={e} all={all} />
                )}
              {!contractSpec && page === "Consumers" && (
                <section>
                  <h2>Consumer paths · {impact.length}</h2>
                  {!impact.length && <p>No consumers.</p>}
                  {impact.map((r, i) => (
                    <article key={i}>{path(r.path)}</article>
                  ))}
                </section>
              )}
            </div>
          </div>
          {open && (
            <aside className="ex-side entity">
              <div className="ex-sub">
                <span className="ex-label">Inspector</span>
                <button
                  aria-label="Close inspector"
                  onClick={() => show(false)}
                >
                  <X />
                </button>
              </div>
              <h2>{e.name}</h2>
              <span className="ins-kind">
                {e.kind} · {e.version}
              </span>
              <div className="ex-ins-tabs">
                {["Definition", "Effective", "Record", "Relationships"].map(
                  (t) => (
                    <button
                      key={t}
                      aria-pressed={t === tab}
                      onClick={() =>
                        (location.hash = [
                          route + page,
                          t,
                          ...hash.split("/").slice(6),
                        ].join("/"))
                      }
                    >
                      {t}
                    </button>
                  ),
                )}
              </div>
              {contractSpec && tab === "Record" && download}
              {contractSpec && tab === "Definition" && (
                <p>Authored specification · YAML</p>
              )}
              {tab === "Relationships" ? (
                edges(relationships)
              ) : (
                <pre>
                  {tab === "Effective"
                    ? effective.yaml
                    : tab === "Record"
                      ? data.record
                      : (focusYaml ?? data.definition)}
                </pre>
              )}
              {tab === "Effective" && origins}
            </aside>
          )}
        </div>
      )}
    </>
  );
}
