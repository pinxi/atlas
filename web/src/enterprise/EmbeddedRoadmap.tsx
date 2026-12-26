import { useEffect, useState } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import { stringify } from "yaml";
import { loadContract, type Review } from "./ContractDetail";
import { ContractGraph, recordURL } from "./ContractGraph";
import { nameOf } from "./entity-path";
import "./embedded-roadmap.css";

type Value = Record<string, unknown>;
type Change = {
  section: string;
  key: string;
  before?: Value;
  after?: Value;
  effectiveBefore?: Value;
  effectiveAfter?: Value;
};
type Contract = {
  id: string;
  version: string;
  name: string;
  lifecycle: { status: "Assess" | "Build" | "Validate" | "Released" };
  specification: {
    scopes: string[];
    alternativeGroup?: string;
    scope?: { objective?: string };
  };
};
type Entry = {
  contract: Contract;
  category: string;
  path: string[];
  changes: Change[];
  issues: string[];
};
type Finding = { subject: string; reason: string; path: string[] };
type Result = {
  sequence: number;
  subjects: { key: string; name: string }[];
  entries: Entry[];
  combined?: {
    changes: Change[];
    issues: string[];
    impact: Finding[];
    exposure: Finding[];
  };
};

const contractKey = (c: Contract) => "Contract/" + c.id + "/" + c.version;
const currentURL = recordURL;
const released = (c: Contract) => c.lifecycle.status === "Released";
const views = ["Contracts", "Changes", "Map"];

function Changes({
  changes,
  historical = false,
}: {
  changes: Change[];
  historical?: boolean;
}) {
  return (
    <>
      {changes.map((change) => {
        const before = change.effectiveBefore || change.before;
        const after = change.effectiveAfter || change.after;
        const fields = Object.keys({ ...before, ...after }).filter(
          (name) =>
            name !== "origin" &&
            JSON.stringify(before?.[name]) !== JSON.stringify(after?.[name]),
        );
        const show = (v?: Value) =>
          v
            ? stringify(
                Object.fromEntries(
                  fields.filter((k) => k in v).map((k) => [k, v[k]]),
                ),
                { lineWidth: 0 },
              ).trim()
            : "—";
        return (
          <div className="dr-change" key={change.section + change.key}>
            <strong>
              {nameOf(change.key.split("|")[0])}
              <small>
                {change.section} ·{" "}
                {change.key.split("|")[1] || change.key.split("#")[0]}
              </small>
            </strong>
            <div>
              <small>{historical ? "Before release" : "Current"}</small>
              <pre>{show(before)}</pre>
            </div>
            <div>
              <small>{historical ? "Released" : "Proposed"}</small>
              <pre>{show(after)}</pre>
            </div>
          </div>
        );
      })}
    </>
  );
}

function ScenarioMap({ id, initial }: { id: string; initial: boolean }) {
  const [open, setOpen] = useState(initial);
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let active = true;
    loadContract(id)
      .then(({ review }) => {
        if (active) setReview(review);
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [id, open]);
  return (
    <details
      className="dr-scenario"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>Architecture map</summary>
      {open &&
        (error ? (
          <p role="alert">{error}</p>
        ) : review ? (
          <ContractGraph review={review} />
        ) : (
          <p>Loading architecture…</p>
        ))}
    </details>
  );
}

export function EmbeddedRoadmap({
  subject,
  hash,
}: {
  subject: string;
  hash: string;
}) {
  const [route, queryString] = hash.split("?");
  const params = new URLSearchParams(queryString);
  const view = views.find((v) => v === params.get("view")) || views[0];
  const selected = params.getAll("include");
  const api = new URLSearchParams({ subject });
  selected.forEach((key) => api.append("include", key));
  const query = api.toString();
  const [response, setResponse] = useState<{ query: string; data: Result }>();
  const [error, setError] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    setError("");
    fetch("/api/decisions/roadmap?" + query, { signal: abort.signal })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw Error(data.error || "Roadmap unavailable.");
        if (!abort.signal.aborted) setResponse({ query, data });
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [query]);
  const pending = !error && response?.query !== query;
  const data = response?.data;
  const entries = data?.entries || [];
  const subjects = data?.subjects || [];
  const names = new Map(subjects.map((s) => [s.key, s.name]));
  const preview = !pending && !error && data?.combined;
  const url = (tab = view, keys = selected) => {
    const next = new URLSearchParams({ view: tab });
    keys.forEach((k) => next.append("include", k));
    return route + "?" + next;
  };
  function toggle(c: Contract) {
    const key = contractKey(c);
    const group = c.specification.alternativeGroup;
    const others = entries
      .filter(
        (e) => group && e.contract.specification.alternativeGroup === group,
      )
      .map((e) => contractKey(e.contract));
    const keys = selected.filter((k) => k !== key && !others.includes(k));
    if (!selected.includes(key)) keys.push(key);
    location.hash = url(view, keys);
  }
  function path(keys: string[], connected = true) {
    return (
      <div className="dr-path">
        {keys.map((key, i) => (
          <span key={i}>
            {connected && i > 0 && <ArrowRight />}
            {names.has(key) ? (
              <a href={currentURL(key)} title={key}>
                <small>
                  {key.includes("#")
                    ? names.get(key.split("#")[0])
                    : key.split("/")[0]}
                </small>
                {names.get(key)?.split(" · ").at(-1)}
              </a>
            ) : (
              <b>{key}</b>
            )}
          </span>
        ))}
      </div>
    );
  }
  const groups = new Map<string, Entry[]>([
    ["Proposals", []],
    ["Released", []],
  ]);
  for (const e of entries) {
    const group = released(e.contract)
      ? "Released"
      : e.contract.specification.alternativeGroup || "Proposals";
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(e);
  }
  const first = [...groups.values()].flat()[0];
  const focus = selected[0] || (first && contractKey(first.contract));
  return (
    <>
      <div className="dr-body" aria-busy={pending}>
        <div className="dr-toolbar">
          <nav className="dr-tabs" aria-label="Roadmap views">
            {views.map((tab) => (
              <a
                key={tab}
                href={url(tab)}
                aria-current={tab === view ? "page" : undefined}
              >
                {tab}
              </a>
            ))}
          </nav>
          {selected.length ? (
            <>
              <strong>{selected.length} selected</strong>
              {preview && (
                <span role="status" data-blocked={!!preview.issues?.length}>
                  {preview.issues?.length ? "Conflicts found" : "Compatible"} ·{" "}
                  {preview.changes?.length || 0} changes
                </span>
              )}
              <a href={url(view, [])}>Clear selection</a>
            </>
          ) : (
            <span>
              Select proposals to preview their combined changes. Production
              stays unchanged.
            </span>
          )}
          {pending && <span role="status">Loading…</span>}
        </div>
        {error && (
          <p role="alert">
            {error} <a href={url(view, [])}>Reset filters</a>
          </p>
        )}
        {preview && (
          <section className="dr-preview">
            <h2>Combined preview</h2>
            <p>
              {entries
                .filter((e) => selected.includes(contractKey(e.contract)))
                .map((e) => e.contract.name)
                .join(" + ")}
            </p>
            {preview.issues?.map((issue, i) => (
              <p className="dr-issue" key={i}>
                {issue}
              </p>
            ))}
            <details>
              <summary>
                Combined changes ({preview.changes?.length || 0})
              </summary>
              <Changes changes={preview.changes || []} />
            </details>
            {(["impact", "exposure"] as const).map((k) => (
              <details key={k}>
                <summary>
                  {k === "impact"
                    ? "Architectural impact"
                    : "Technical exposure"}{" "}
                  ({preview[k]?.length || 0})
                </summary>
                {!preview[k]?.length && <p>No findings</p>}
                {preview[k]?.map((item, i) => (
                  <div className="dr-result" key={i}>
                    {item.reason}
                    {path(item.path || [item.subject])}
                  </div>
                ))}
              </details>
            ))}
          </section>
        )}
        {!error && !pending && !entries.length && (
          <p>
            No contracts linked to this subject.{" "}
            <a href="#entities/Contracts">View all Contracts</a>
          </p>
        )}
        {!error &&
          Array.from(groups, ([group, rows]) => {
            if (!rows.length) return null;
            const alternatives = group !== "Released" && group !== "Proposals";
            return (
              <section key={group}>
                <h2>
                  {alternatives
                    ? "Alternatives · " + group.replaceAll("-", " ")
                    : group}{" "}
                  <small>{alternatives ? "Choose one" : rows.length}</small>
                </h2>
                {rows.map(
                  ({ contract: c, category, path: route, changes, issues }) => {
                    const key = contractKey(c);
                    const active = selected.includes(key);
                    const link =
                      "#entities/Contracts/" +
                      c.id +
                      "/" +
                      c.version +
                      "/Architecture";
                    return (
                      <article key={key} data-selected={active}>
                        <div className="dr-line">
                          {!released(c) && (
                            <input
                              type="checkbox"
                              aria-label={"Preview " + c.name}
                              checked={active}
                              disabled={pending}
                              onChange={() => toggle(c)}
                            />
                          )}
                          <a href={link}>
                            {c.name} <ChevronRight />
                          </a>
                          <small>
                            {category} · v{c.version} ·{" "}
                            {c.lifecycle.status}
                          </small>
                          <span data-blocked={!!issues?.length}>
                            {issues?.length
                              ? "Blocked"
                              : changes?.length === 1
                                ? "1 change"
                                : (changes?.length || 0) + " changes"}
                          </span>
                        </div>
                        {view === "Contracts" && (
                          <p>{c.specification.scope?.objective}</p>
                        )}
                        {view === "Changes" && (
                          <Changes
                            changes={changes || []}
                            historical={released(c)}
                          />
                        )}
                        {view === "Map" && (
                          <>
                            {path(
                              route?.length ? route : c.specification.scopes,
                              !!subject,
                            )}
                            <small>
                              {category === "Provider"
                                ? "Consumer → provider"
                                : category === "Member"
                                  ? "Platform → member"
                                  : "Direct scope"}
                            </small>
                            <ScenarioMap
                              id={c.id + "/" + c.version}
                              initial={focus === key}
                            />
                          </>
                        )}
                        {!!issues?.length && (
                          <details>
                            <summary>Review blockers ({issues.length})</summary>
                            {issues.map((s, i) => (
                              <p className="dr-issue" key={i}>
                                {s}
                              </p>
                            ))}
                          </details>
                        )}
                      </article>
                    );
                  },
                )}
              </section>
            );
          })}
      </div>
    </>
  );
}
