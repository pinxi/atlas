import { entityPath } from "./entity-path";
import { useEffect, useState } from "react";
import { Box, ChevronDown, FileText, Network, List } from "lucide-react";
import { Icon } from "./Orders";
import type { Entity } from "./Entity";
import type {
  AgreementSpec,
  ArchitecturalState,
  Implementation,
} from "./Agreement";
import "./contract-impact.css";

const ref = (e: Entity) => [e.kind, e.id, e.version].join("/");
const unique = (values: string[]) => [...new Set(values)];
const record = (key: string) => entityPath(key);
type Props = { entity: Entity; all: Entity[] } | { blueprintKey: string };
type Hit = {
  contract: Entity;
  state: ArchitecturalState;
  implementation?: Implementation;
  apps: string[];
  platforms: string[];
  path: string[];
  mode: string;
  step?: string;
  current: boolean;
};
type Selection = { pin: string };

// Capabilities are explicitly implemented by a pattern. Product-only
// functionality must never leak into the set of supported capabilities.
function consumers(
  all: Entity[],
  subject: Entity,
  active: Set<string>,
  versions: boolean,
) {
  const catalog = new Map(all.map((e) => [ref(e), e]));
  const matches = (id: string) =>
    versions
      ? id.startsWith(subject.kind + "/" + subject.id + "/")
      : id === ref(subject);
  const hits: Hit[] = [];
  const business =
    subject.kind === "Capability" &&
    subject.metadata.classification === "Business";
  for (const contract of all.filter((e) => e.kind === "Contract" && !e.lifecycle.supersededBy)) {
    const spec = contract.specification as unknown as AgreementSpec;
    for (const state of spec.states || []) {
      const members = unique([
        ...(state.applications || []),
        ...(state.platforms || []).flatMap((p) =>
          (catalog.get(p)?.specification.includes || []).filter(
            (k): k is string => typeof k === "string",
          ),
        ),
      ]);
      const platformsFor = (apps: string[]) =>
        state.platforms?.length
          ? state.platforms
          : all
              .filter(
                (e) =>
                  e.kind === "Platform" &&
                  apps.some((k) => e.specification.includes?.includes(k)),
              )
              .map(ref);
      if (business) {
        for (const id of [...members, ...(state.workflows || [])]) {
          const s = catalog.get(id)?.specification;
          const apps = id.startsWith("Application/")
            ? [id]
            : members.filter((k) =>
                s?.steps?.some((t) =>
                  k.startsWith(t.performer.split("#")[0] + "/"),
                ),
              );
          for (const capability of [
            ...(s?.provides || []),
            ...(s?.implements || []),
          ].filter(matches)) {
            hits.push({
              contract,
              state,
              apps,
              platforms: platformsFor(apps),
              current: false,
              mode: id.startsWith("Application/")?"Provided by":"Implemented by",
              path: [id, capability],
            });
          }
          for(const step of (s?.steps || []) as {id:string;performer:string;name:string;requires?:string[]}[]){
            for(const capability of (step.requires||[]).filter(matches)){
              const [app,key]=step.performer.split("#");
              const owners=members.filter(m=>m.startsWith(app+"/"));
              const performer=owners.map(m=>catalog.get(m)?.specification.components?.find(c=>c.id===key)?.name || catalog.get(m)?.name).join(", ");
              hits.push({contract,state,apps:owners,platforms:platformsFor(owners),current:false,mode:"Required by",step:step.name+" · "+(performer||step.performer),path:[id,capability]});
            }
          }
        }
        continue;
      }
      for (const implementation of state.implementations || []) {
        const apps = members.filter((k) =>
          implementation.subjects?.some((s) =>
            k.startsWith(s.split("#")[0] + "/"),
          ),
        );
        const current = active.has(
          ref(contract) + "#" + state.id + "/" + implementation.id,
        );
        function trace(id: string, previous: string[], mode: string) {
          if (previous.includes(id)) return;
          const path = [...previous, id];
          if (matches(id))
            hits.push({
              contract,
              state,
              implementation,
              apps,
              platforms: platformsFor(apps),
              path,
              mode,
              current,
            });
          const s = catalog.get(id)?.specification;
          if (!s || !id.startsWith("Blueprint/")) return;
          if (s.specializes)
            trace(
              s.specializes,
              path,
              mode === "Composed" ? mode : "Inherited",
            );
          for (const x of s.includes || []) {
            const child = typeof x === "string" ? x : x.product || x.blueprint;
            // Composition alone does not expose a nested Blueprint's capabilities.
            if (subject.kind === "Capability") continue;
            if (child)
              trace(
                child,
                path,
                child.startsWith("Blueprint/") ? "Composed" : mode,
              );
          }
          for (const c of (s.implements || []) as (
            | string
            | { capability: string }
          )[]) {
            trace(typeof c === "string" ? c : c.capability, path, mode);
          }
        }
        trace(implementation.blueprint, [], "Direct");
      }
    }
  }
  return hits;
}

export function ContractImpact(props: Props) {
  const all = "all" in props ? props.all : undefined;
  const key = "entity" in props ? ref(props.entity) : props.blueprintKey;
  const [data, set] = useState<{
    all: Entity[];
    active: Set<string>;
    warning: boolean;
  }>();
  const [error, fail] = useState("");
  useEffect(() => {
    const ac = new AbortController();
    async function get(url: string) {
      const r = await fetch("/api/entities" + url, { signal: ac.signal });
      if (!r.ok) throw Error("Unable to load contract references.");
      return r.json();
    }
    async function load() {
      const entities: Entity[] = all || (await get(""));
      const contract = entities.find((e) => e.kind === "Contract");
      // Production history is global, regardless of the contract being previewed.
      const result = contract
        ? await get("/" + ref(contract) + "/production").catch(() => null)
        : { active: [] };
      if (!ac.signal.aborted)
        set({
          all: entities,
          active: new Set((result?.active || []).map((p: Selection) => p.pin)),
          warning: !result,
        });
    }
    load().catch((e) => {
      if (!ac.signal.aborted) fail(e.message);
    });
    return () => ac.abort();
  }, [all]);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p>Loading contract references…</p>;
  const subject = data.all.find((e) => ref(e) === key);
  if (!subject) return <p>Record unavailable for {key}.</p>;
  return <Impact key={key} subject={subject} {...data} />;
}

function Impact({
  subject,
  all,
  active,
  warning,
}: {
  subject: Entity;
  all: Entity[];
  active: Set<string>;
  warning: boolean;
}) {
  const [path, query] = location.hash.split("?");
  const params = new URLSearchParams(query);
  // Rapid interactions can precede React's hashchange render.
  const listMode = () => new URLSearchParams(location.hash.split("?")[1]).get("display") === "list";
  const list = listMode();
  const selected = params.get("consumer") || "";
  const filters = Object.fromEntries([...params].filter(([k]) =>
    ["Version", "Usage", "Status", "Path", "Platform", "Application", "State"].includes(k)));
  function change(mode: boolean, id: string, values: Record<string, string>) {
    const next = new URLSearchParams(Object.entries(values).filter(([, v]) => v));
    if (mode) next.set("display", "list");
    if (id) next.set("consumer", id);
    location.hash = path + (next.size ? "?" + next : "");
  }
  const versions = !!filters.Version;
  const business =
    subject.kind === "Capability" &&
    subject.metadata.classification === "Business";
  const rows = consumers(all, subject, active, versions);
  const names = new Map(all.map((e) => [ref(e), e.name + " · " + e.version]));
  const name = (id: string) => names.get(id) || id;
  const proposal = (h: Hit) =>
    h.state.decision === "proposed" ||
    h.contract.lifecycle.status === "Proposed";
  const matches = (label: string, values: string[]) =>
    !filters[label] || values.includes(filters[label]);
  const filtered = rows.filter(
    (h) =>
      matches("State",[h.state.id]) && matches("Path", [h.mode]) &&
      matches("Status", [h.contract.lifecycle.status]) &&
      matches("Usage", [
        h.current ? "Production" : "",
        proposal(h) ? "Proposed" : "",
        h.state.role,
      ]) &&
      matches(
        "Application",
        h.apps.map((id) => id.split("/")[1]),
      ) &&
      matches(
        "Platform",
        h.platforms.map((id) => id.split("/")[1]),
      ),
  );
  const groups = unique(filtered.map((h) => ref(h.contract)));
  const apps = unique(
    filtered.flatMap((h) => h.apps.map((id) => id.split("/")[1])),
  );
  const current = unique(
    filtered
      .filter((h) => h.current)
      .map((h) =>
        [ref(h.contract), h.state.id, h.implementation?.id].join("/"),
      ),
  );
  const filter = (
    label: string,
    placeholder: string,
    values: string[],
    display = (s: string) => s[0].toUpperCase() + s.slice(1),
  ) => (
    <select
      aria-label={label}
      value={filters[label] || ""}
      onChange={(e) => {
        change(listMode(), "",
          label === "Version"
            ? { Version: e.target.value }
            : { ...filters, [label]: e.target.value },
        );
      }}
    >
      <option value="">{placeholder}</option>
      {unique(values).map((v) => (
        <option key={v} value={v}>
          {display(v)}
        </option>
      ))}
    </select>
  );
  function memberFilter(label: string, ids: string[]) {
    const members = new Map(
      ids.map((id) => [
        id.split("/")[1],
        all.find((e) => ref(e) === id)?.name || id,
      ]),
    );
    return filter(
      label,
      "All " + label.toLowerCase() + "s",
      [...members.keys()],
      (id) => members.get(id)!,
    );
  }
  return (
    <div className="ci-view">
      <div className="ci-head">
        <h2>Contract consumers</h2>
        <div className="ci-switch">
          {[false, true].map((v) => (
            <button
              key={String(v)}
              aria-pressed={list === v}
              onClick={() => change(v, selected, filters)}
            >
              {v ? <List /> : <Network />}
              {v ? "List" : "Graph"}
            </button>
          ))}
        </div>
      </div>
      <p className="ci-count">
        {business && <>{unique(filtered.map(h=>h.contract.id)).length} distinct contracts · {unique(filtered.map(h=>ref(h.contract)+"#"+h.state.id)).length} states · </>}
        {groups.length} contract revision{groups.length === 1 ? "" : "s"} ·{" "}
        {apps.length} application{apps.length === 1 ? "" : "s"}
        {!business &&
          (!warning
            ? " · " + current.length + " in production"
            : " · Production unavailable")}
      </p>
      <div className="ci-filters" role="group" aria-label="Filter contract consumers">
        {filter("Version", "v" + subject.version, ["All versions"])}
        {filter("Usage", "All usage", [
          ...(!business && !warning ? ["Production"] : []),
          "Proposed",
          ...rows.map((h) => h.state.role),
        ])}
        {filter(
          "Status",
          "All statuses",
          rows.map((h) => h.contract.lifecycle.status),
        )}
        {business && filter("State","All states",rows.map(h=>h.state.id))}
        {business && filter("Path","All roles",rows.map(h=>h.mode))}
        {!business &&
          filter("Path", "All paths", ["Direct", "Inherited", "Composed"])}
        {memberFilter(
          "Platform",
          rows.flatMap((h) => h.platforms),
        )}
        {memberFilter(
          "Application",
          rows.flatMap((h) => h.apps),
        )}
        {Object.values(filters).some(Boolean) && (
          <button
            onClick={() => {
              change(list, "", {});
            }}
          >
            Reset filters
          </button>
        )}
      </div>
      {!groups.length ? (
        <p>No matching contract references.</p>
      ) : (
        <div className={list ? "ci-list" : "ci-graph"}>
          {!list && (
            <a className="ci-root" href={record(ref(subject))}>
              {subject.metadata.icon ? (
                <Icon name={subject.metadata.icon} />
              ) : (
                <Box />
              )}
              <strong>{subject.name}</strong>
              <span>{versions ? "All versions" : "v" + subject.version}</span>
            </a>
          )}
          <div className="ci-branches">
            {groups.map((id) => {
              const hits = filtered.filter((h) => ref(h.contract) === id);
              const open = selected === id;
              const statuses = unique(
                hits.flatMap((h) => [
                  ...(h.current ? ["Production"] : []),
                  proposal(h) ? "Proposed" : h.state.role,
                ]),
              );
              return (
                <div key={id} className="ci-branch">
                  <button
                    className="ci-node"
                    aria-expanded={open}
                    onClick={() => change(listMode(), open ? "" : id, filters)}
                  >
                    <FileText />
                    <span>
                      <strong>{name(id)}</strong>
                      <small>
                        {hits[0].contract.lifecycle.status} ·{" "}
                        {unique(hits.map((h) => h.state.id)).join(", ")}
                      </small>
                    </span>
                    <span className="ci-badge">
                      {statuses.includes("Production")
                        ? "Production"
                        : statuses.length === 1
                          ? statuses[0]
                          : statuses.length + " usages"}
                    </span>
                    <ChevronDown />
                  </button>
                  {open && (
                    <div className="ci-detail">
                      <a href={record(id)}>Open contract →</a>
                      {hits.map((h, i) => (
                        <div key={i} className="ci-path">
                          <a
                            href={
                              record(id) +
                              "/Architecture/Definition/" +
                              h.state.id +
                              (h.implementation
                                ? "/" + h.implementation.id
                                : "")
                            }
                          >
                            {h.state.id} ·{" "}
                            {h.implementation?.name ||
                              h.implementation?.id ||
                              h.state.name}
                          </a>
                          <small>
                            {h.mode} · {h.step && h.step+" · "}{h.current ? "Production · " : ""}
                            {proposal(h) ? "Proposed · " : ""}
                            {h.state.role}
                          </small>
                          {h.path.map((p, j) => (
                            <span key={p}>
                              {j > 0 && " → "}
                              <a href={record(p)}>{name(p)}</a>
                            </span>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
