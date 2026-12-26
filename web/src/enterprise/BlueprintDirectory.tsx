import { useState, type ReactNode } from "react";
import { ChevronRight, Search } from "lucide-react";
import { Icon } from "./Orders";
import { workspace } from "./start";
import { blueprintURL } from "./blueprint-workspace";
import {
  byPreference,
  classification,
  parentId,
  rootId,
} from "./blueprint-catalog";
import type { Choice } from "./orders-model";

const fields = {
  stream: "All streams",
  bucket: "All buckets",
  capability: "All capabilities",
  provider: "All providers",
  hosting: "All hosting",
  lifecycle: "All statuses",
};
const keys = Object.keys(fields) as (keyof typeof fields)[];
type Filters = Partial<Record<keyof typeof fields | "search", string>>;
const unique = (values: string[]) =>
  [...new Set(values)].sort((a, b) => a.localeCompare(b));

export function BlueprintDirectory() {
  const blueprints = Object.values(workspace.catalog)
    .filter((bp) => bp.metadata?.lifecycle !== "Archived")
    .sort(byPreference);
  const preferred = new Map([...blueprints].reverse().map((bp) => [bp.id, bp]));
  const entries = blueprints.map((bp) => {
    const base = preferred.get(rootId(bp)) ?? bp;
    const { stream, bucket, capability, provider, hosting } =
      classification(bp);
    const lifecycle = bp.metadata?.lifecycle || "Published";
    return {
      bp,
      stream,
      bucket,
      capability,
      provider,
      hosting,
      lifecycle,
      search: [
        bp.id,
        bp.name,
        base.name,
        bp.family,
        stream,
        bucket,
        capability,
        provider,
        hosting,
        lifecycle,
        ...(bp.metadata?.requirements.map((r) => r.label) || []),
        "v" + bp.version,
      ]
        .join(" ")
        .toLowerCase(),
    };
  });
  const [filters, setFilters] = useState<Filters>(
    history.state?.blueprints || {},
  );
  const [closed, setClosed] = useState<string[]>(history.state?.folded || []);
  function save(blueprints: Filters, folded: string[] = []) {
    setFilters(blueprints);
    setClosed(folded);
    history.replaceState({ ...history.state, blueprints, folded }, "");
  }
  function toggle(id: string) {
    save(
      filters,
      closed.includes(id)
        ? closed.filter((key) => key !== id)
        : [...closed, id],
    );
  }
  const query = filters.search?.trim().toLowerCase() || "";
  // A version search can surface an older revision. Otherwise prefer current.
  const matches = new Map<string, (typeof entries)[number]>();
  for (const item of entries) {
    if (matches.has(item.bp.id) || !item.search.includes(query)) continue;
    if (keys.every((key) => !filters[key] || filters[key] === item[key]))
      matches.set(item.bp.id, item);
  }
  const rows = [...matches.values()].sort((a, b) =>
    a.bp.name.localeCompare(b.bp.name),
  );
  const buckets = unique(rows.map((r) => r.bucket));
  function group(
    id: string,
    label: string,
    count: number,
    children: ReactNode,
  ) {
    return (
      <section key={id}>
        <button
          className="bp-heading"
          aria-expanded={!closed.includes(id)}
          onClick={() => toggle(id)}
        >
          <ChevronRight />
          {label}
          <small>{count}</small>
        </button>
        {!closed.includes(id) && children}
      </section>
    );
  }
  function row(bp: Choice, depth = 0): ReactNode {
    const children = rows.filter((r) => parentId(r.bp) === bp.id);
    const { provider, hosting } = classification(bp);
    return (
      <section className={depth ? "bp-variant" : ""} key={bp.id}>
        <div
          className="bp-row"
          style={{ "--depth": depth } as React.CSSProperties}
        >
          {!!children.length && (
            <button
              className="bp-toggle"
              aria-expanded={!closed.includes(bp.id)}
              aria-label={bp.name + " variants"}
              onClick={() => toggle(bp.id)}
            >
              <ChevronRight />
            </button>
          )}
          <a href={blueprintURL(bp)}>
            <strong>
              <Icon name={bp.icon} />
              {bp.name}
              {!!bp.definition.abstract && <small>Abstract</small>}
            </strong>
            <span>
              {provider}
              <small>{hosting}</small>
            </span>
            <span>v{bp.version}</span>
            <span>
              {bp.metadata?.lifecycle}
              {!!bp.metadata?.requirements.length && (
                <small>
                  {bp.metadata.requirements.length === 1 &&
                  bp.metadata.requirements[0].policy
                    ? bp.metadata.requirements[0].label
                    : bp.metadata.requirements.length +
                      (bp.metadata.requirements.length === 1
                        ? " requirement"
                        : " requirements")}
                </small>
              )}
            </span>
            <ChevronRight />
          </a>
        </div>
        {!!children.length && !closed.includes(bp.id) && (
          <div className="bp-children">
            {children.map((child) => row(child.bp, depth + 1))}
          </div>
        )}
      </section>
    );
  }
  return (
    <div className="directory bp-directory">
      <div className="directory-search">
        <Search />
        <input
          type="search"
          aria-label="Search Blueprints"
          placeholder="Find blueprints"
          value={filters.search || ""}
          onChange={(e) => save({ ...filters, search: e.target.value })}
        />
        {keys.map((key) => (
          <select
            key={key}
            aria-label={"Filter by " + key}
            value={filters[key] || ""}
            onChange={(e) =>
              save({
                ...filters,
                [key]: e.target.value,
                ...(key === "stream"
                  ? { bucket: "", capability: "" }
                  : key === "bucket"
                    ? { capability: "" }
                    : {}),
              })
            }
          >
            <option value="">{fields[key]}</option>
            {unique(
              entries
                .filter(
                  (r) =>
                    ((key !== "bucket" && key !== "capability") ||
                      !filters.stream ||
                      r.stream === filters.stream) &&
                    (key !== "capability" ||
                      !filters.bucket ||
                      r.bucket === filters.bucket),
                )
                .map((item) => item[key]),
            ).map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        ))}
        <span role="status">
          {rows.length} {rows.length === 1 ? "blueprint" : "blueprints"}
        </span>
        {Object.values(filters).some(Boolean) && (
          <button onClick={() => save({})}>Clear</button>
        )}
      </div>
      <div className="directory-list bp-list">
        <header>
          <span>Blueprint</span>
          <span>Provider</span>
          <span>Version</span>
          <span>Status</span>
        </header>
        {buckets.map((bucket) => {
          const members = rows.filter((r) => r.bucket === bucket);
          return group(
            "bucket:" + bucket,
            bucket,
            members.length,
            unique(members.map((r) => r.capability)).map((capability) => {
              const subset = members.filter((r) => r.capability === capability);
              const roots = subset.filter(
                (r) => !matches.has(parentId(r.bp) || ""),
              );
              return group(
                "capability:" + bucket + "/" + capability,
                capability,
                subset.length,
                roots.map((r) => row(r.bp)),
              );
            }),
          );
        })}
        {!rows.length && <p>No matching blueprints.</p>}
      </div>
    </div>
  );
}
