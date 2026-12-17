import { useEffect, useState } from "react";
import { ChevronDown, ArrowUpRight, FileCode2 } from "lucide-react";
import type { AgreementSpec, ArchitecturalState } from "./Agreement";
import type { Entity } from "./Entity";
import type { Context } from "./navigation";
import { workspace } from "./start";
import "./linked-contracts.css";

const ref = (e: Entity) => [e.kind, e.id, e.version].join("/");
const unique = (xs: string[]) => [...new Set(xs)];

function membership(state: ArchitecturalState, catalog: Map<string, Entity>) {
  return unique([
    ...(state.applications || []),
    ...(state.platforms || []).flatMap(
      (p) =>
        catalog
          .get(p)
          ?.specification.includes?.filter(
            (x): x is string => typeof x === "string",
          ) || [],
    ),
  ]);
}

export function LinkedContracts({ context: c }: { context: Context }) {
  const [all, set] = useState<Entity[]>([]);
  const [err, fail] = useState("");
  const [group, by] = useState(false);
  const [status, filter] = useState("");
  const [app, limit] = useState("");
  const [open, expand] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/entities", { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error("Unable to load contracts");
        return r.json();
      })
      .then(set)
      .catch((e) => {
        if (!controller.signal.aborted) fail(e.message);
      });
    return () => controller.abort();
  }, []);
  const platform = c.index === 0;
  const subject = platform
    ? workspace.platformRecords[c.id + "/" + c.pin]
    : c.app.record;
  const selected =
    workspace.contractStates[
      platform ? c.id + "/" + c.pin : c.appId + "/" + c.app.snapshot
    ];
  const catalog = new Map(all.map((e) => [ref(e), e]));
  const apps = platform
    ? c.platformData.apps.map((k) => c.apps[k].record)
    : [subject];
  const component =
    !platform && c.selection.startsWith("component:")
      ? c.selection.slice(10)
      : "";
  const matches = (k: string, id: string) =>
    k.startsWith(id.split("/").slice(0, 2).join("/") + "#") &&
    (!component || k.endsWith("#" + component));
  const links = all
    .filter((e) => e.kind === "Contract")
    .flatMap((e) => {
      const spec = e.specification as unknown as AgreementSpec;
      const states = spec.states || [];
      const related = states.flatMap((s) => {
        const members = membership(s, catalog);
        const endpoints = [
          ...(s.bindings || []),
          ...(s.connectivity || []),
        ].flatMap((b) => [b.from, b.to]);
        const relevant = apps.filter(
          (a) => members.includes(a) || s.externalReferences?.includes(a),
        );
        const managed = relevant.filter((a) =>
          s.realizations?.some((r) => r.subjects?.some((k) => matches(k, a))),
        );
        const external = relevant.filter(
          (a) =>
            endpoints.some((k) => matches(k, a)) ||
            (s.externalReferences?.includes(a) && !component),
        );
        const direct = platform && s.platforms?.includes(subject);
        if (
          !direct &&
          (!relevant.length ||
            (component && !managed.length && !external.length))
        )
          return [];
        return [{ s, direct, relevant, managed, external }];
      });
      if (!related.length) return [];
      const coverage = related.some((r) => r.direct)
        ? "Platform"
        : related.some((r) => r.s.platforms?.length)
          ? "Cross-application"
          : !related.some((r) => r.managed.length)
            ? related.some((r) => r.external.length)
              ? "Dependency"
              : "Participant"
            : related.some((r) => r.s.boundary?.coverage === "partial")
              ? "Partial"
              : "Application";
      return [
        {
          e,
          spec,
          related,
          coverage,
          apps: unique(related.flatMap((r) => r.relevant)),
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(ref(b.e) === selected?.contract) -
          Number(ref(a.e) === selected?.contract) ||
        Number(b.e.lifecycle.current) - Number(a.e.lifecycle.current) ||
        a.e.name.localeCompare(b.e.name) ||
        b.e.version.localeCompare(a.e.version, undefined, { numeric: true }),
    );
  const visible = links.filter(
    (x) =>
      (!status || x.e.lifecycle.status === status) &&
      (!app || x.apps.includes(app)),
  );
  const groups = group ? apps.filter((a) => !app || a === app) : [""];
  function row(x: (typeof links)[number], id: string) {
    const { e, related, coverage, spec } = x;
    const root = "#records/" + ref(e);
    const key = id + ref(e);
    const active = key === open;
    const filtered = related.filter(
      (r) => !(id || app) || r.relevant.includes(id || app),
    );
    const baseline = spec.states.find((s) => s.role === "baseline");
    const target = spec.states.find((s) => s.role === "target");
    const focus = id || app || (!platform ? subject : "");
    const show = (s: ArchitecturalState) =>
      s.realizations?.filter(
        (r) => !focus || r.subjects?.some((k) => matches(k, focus)),
      ) || [];
    const selectedState = ref(e) === selected?.contract ? selected?.state : "";
    const primary =
      filtered.find((x) => x.s.id === selectedState)?.s || target || baseline;
    const roles = primary ? show(primary) : [];
    const label = (s: ArchitecturalState) =>
      s.id.startsWith("p") ? s.id.toUpperCase() : s.id;
    const destinations = unique(filtered.map((r) => r.s.id));
    return (
      <div className="lc-item" key={key}>
        <button
          className="lc-summary"
          aria-expanded={active}
          onClick={() => expand(active ? "" : key)}
        >
          <ChevronDown size={16} />
          <span>
            <strong>{e.name}</strong>
            <small>
              v{e.version} · {coverage}
              {selectedState ? " · Viewing " + selectedState.toUpperCase() : ""}
            </small>
          </span>
          <span className="lc-stages">
            {filtered
              .filter((r) => r.s.role !== "alternative")
              .map((r, i) => (
                <span key={r.s.id}>
                  {i > 0 ? " → " : ""}
                  {label(r.s)}
                </span>
              ))}
            {filtered
              .filter((r) => r.s.role === "alternative")
              .map((r) => (
                <small key={r.s.id}>{label(r.s)} alternative</small>
              ))}
          </span>
          <span className="lc-status">
            {e.lifecycle.status}
            {e.lifecycle.implementationStatus && (
              <small>{e.lifecycle.implementationStatus}</small>
            )}
          </span>
        </button>
        {active && (
          <div className="lc-info">
            {spec.scope?.objective && <p>{spec.scope.objective}</p>}
            <div className="lc-actions">
              <a href={root}>
                Open contract <ArrowUpRight size={14} />
              </a>
              {target && baseline && (
                <a
                  href={
                    root +
                    "/Changes/Definition/" +
                    target.id +
                    "/" +
                    baseline.id
                  }
                >
                  Review changes
                </a>
              )}
            </div>
            <div className="lc-states">
              {filtered.map(({ s }) => (
                <a key={s.id} href={root + "/Architecture/Definition/" + s.id}>
                  {label(s) === s.role ? s.role : label(s) + " · " + s.role}
                </a>
              ))}
            </div>
            {primary && roles.length > 0 && (
              <div className="lc-role lc-head">
                <span>Responsibility</span>
                <span>
                  {label(primary) === primary.role
                    ? primary.role
                    : label(primary) + " · " + primary.role}
                </span>
              </div>
            )}
            {primary &&
              destinations.includes(primary.id) &&
              roles.map((r) => (
                <div key={r.id} className="lc-role">
                  <span>{r.name || r.id}</span>
                  <a
                    href={
                      root +
                      "/Architecture/Definition/" +
                      primary.id +
                      "/" +
                      r.id
                    }
                  >
                    {catalog.get(r.blueprint)?.name || r.blueprint} ·{" "}
                    {r.blueprint.split("/")[2]}
                  </a>
                </div>
              ))}
            {coverage === "Dependency" && (
              <p>
                Connected across the contract boundary. Hosting stays outside
                this agreement.
              </p>
            )}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="lc bp-record">
      <section>
        <header>
          <h2>
            <FileCode2 size={18} />
            {platform ? "Contract roadmap" : "Linked contracts"}
          </h2>
          {platform && (
            <div className="lc-group">
              {["By contract", "By application"].map((v, i) => (
                <button
                  key={v}
                  aria-pressed={group === !!i}
                  onClick={() => {
                    by(!!i);
                    expand("");
                  }}
                >
                  {v}
                </button>
              ))}
            </div>
          )}
        </header>
        <p>
          {catalog.get(subject)?.name} · v{subject.split("/")[2]}
          {component &&
            " / " + c.app.parts.find((p) => p.key === component)?.name}{" "}
          · {visible.length} linked revisions
        </p>
        <div className="lc-filters">
          {platform && (
            <select
              aria-label="Filter applications"
              value={app}
              onChange={(ev) => limit(ev.target.value)}
            >
              <option value="">All applications</option>
              {apps.map((a) => (
                <option key={a} value={a}>
                  {catalog.get(a)?.name || a}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Filter contract status"
            value={status}
            onChange={(ev) => filter(ev.target.value)}
          >
            <option value="">All statuses</option>
            {unique(links.map((x) => x.e.lifecycle.status)).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          {component && (
            <a href={c.route(1, c.appId, c.part.key, c.pin, "contracts")}>
              Clear component
            </a>
          )}
        </div>
        {err ? (
          <p role="alert">{err}</p>
        ) : !all.length ? (
          <p>Loading contracts…</p>
        ) : !visible.length ? (
          <p>No contracts match this selection.</p>
        ) : (
          groups.map((id) => {
            const rows = visible.filter((x) => !id || x.apps.includes(id));
            if (!rows.length) return null;
            return (
              <div key={id}>
                {id && <h3>{catalog.get(id)?.name}</h3>}
                {rows.map((r) => row(r, id))}
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
