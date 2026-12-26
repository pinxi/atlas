import { useState } from "react";
import {
  Box,
  Layers,
  Shapes,
  BookOpen,
  FileCode2,
  Package,
  ShieldCheck,
  Search,
  ChevronRight,
  Component,
} from "lucide-react";
import { decisionData, items, type Item } from "./start";
import { entityPath, nameOf, kinds, classifications } from "./entity-path";
import { Icon } from "./Orders";
import "./catalog-directory.css";
export { directory } from "./entity-path";

export const sections: [string, ...[string, typeof Box][]][] = [
  ["Business", ["Platforms", Layers], ["Applications", Box]],
  [
    "Architecture",
    ["Capabilities", Shapes],
    ["Information", BookOpen],
    ["Policies", ShieldCheck],
    ["Contracts", FileCode2],
  ],
  ["Technology", ["Blueprints", Package], ["Products", Package]],
];
export const searchSections: typeof sections = [
  ...sections,
  ["Embedded", ["Components", Component], ["Bindings", Box]],
];
export function listRows(title: string) {
  return decisionData.records
    .filter((r) => r.kind === kinds[title])
    .map((r) => {
      const md = r.metadata || {},
        s = r.specification;
      const incoming = decisionData.edges.filter((e) => e.to === r.key);
      const refs = classifications(r);
      const names = (keys: string[]) =>
        [...new Set(keys.map(nameOf))].join(", ");
      let scope = md.owner || md.provider || "",
        detail = md.description || md.purpose || "";
      if (r.kind === "Application") {
        scope =
          names(
            incoming.filter((e) => e.type === "INCLUDES").map((e) => e.from),
          ) || "Independent";
        const count = Object.keys(s.components || {}).length;
        detail = count + (count === 1 ? " component" : " components");
      }
      if (r.kind === "Platform") {
        scope = s.includes?.length
          ? s.includes.length +
            (s.includes.length === 1 ? " application" : " applications")
          : "Shared platform";
        detail = names([
          ...(s.includes || []),
          ...Object.keys(s.components || {}).map((id) => r.key + "#" + id),
        ]);
      }
      if (r.kind === "Contract") {
        scope =
          (s.scopes?.length > 5
            ? s.scopes.length + " subjects"
            : names(
                (s.scopes || []).map((key: string) => key.split("#")[0]),
              )) || "Enterprise";
        detail = r.lifecycle?.status || r.status || "Assess";
      }
      if (r.kind === "Policy") {
        scope = names(s.scopes || []) || "On reference";
        detail = r.lifecycle?.status;
      }
      if (r.kind === "Information") {
        scope =
          names(
            incoming
              .filter((e) => items[e.from]?.kind === "Application")
              .map((e) => e.from),
          ) ||
          (r.kind === "Information" && !incoming.length
            ? "No current exchanges"
            : scope);
        detail =
          detail ||
          [md.classification, md.sensitivity].filter(Boolean).join(" · ");
      }
      if (r.kind === "Product" || r.kind === "Capability") {
        scope = [...new Set(refs.map((c) => c.bucket))].join(", ");
        detail =
          r.kind === "Product" ? names(s.provides || []) : md.description;
      }
      if (r.parent) scope = nameOf(r.parent);
      return {
        record: r,
        identity: r.key,
        name: r.name,
        scope,
        detail,
        refs,
        icon: md.icon,
        href: entityPath(r.key),
      };
    })
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        b.identity.localeCompare(a.identity, undefined, { numeric: true }),
    );
}
export function Directory({ title }: { title: string }) {
  const [state, set] = useState(() => ({
    filter: "",
    scope: "",
    stream: "",
    ...history.state?.filters,
  }));
  const { filter, scope, stream } = state;
  function change(patch: Record<string, string>) {
    const next = { ...state, ...patch };
    set(next);
    history.replaceState({ ...history.state, filters: next }, "");
  }
  const tech = ["Products", "Capabilities"].includes(title),
    contract = title === "Contracts",
    versioned = contract || title === "Policies";
  const rows = listRows(title);
  const labels = tech
    ? [
        "Stream",
        "Bucket",
        title === "Products" ? "Capabilities" : "Description",
      ]
    : versioned
      ? ["Scope", "Version", "Status"]
      : [
          title === "Applications"
            ? "Platform"
            : title === "Platforms"
              ? "Membership"
              : "Context",
          "Details",
        ];
  const options = [
    ...new Set(
      rows
        .flatMap((r) =>
          tech
            ? r.refs
                .filter((c) => !stream || stream === c.stream)
                .map((c) => c.bucket)
            : [versioned ? r.detail : r.scope],
        )
        .filter(Boolean),
    ),
  ].sort();
  const visible = rows.filter(
    (r) =>
      ((!scope && !stream) ||
        (tech
          ? r.refs.some(
              (c) =>
                (!stream || stream === c.stream) &&
                (!scope || scope === c.bucket),
            )
          : (versioned ? r.detail : r.scope) === scope)) &&
      [
        r.name,
        r.identity,
        r.scope,
        r.detail,
        r.record.specification.scope?.objective,
        ...r.refs.map((c) => c.name),
      ]
        .join(" ")
        .toLowerCase()
        .includes(filter.trim().toLowerCase()),
  );
  return (
    <div className="directory">
      <div className="directory-search">
        <Search />
        <input
          type="search"
          aria-label={"Search " + title}
          placeholder={"Find " + title.toLowerCase()}
          value={filter}
          onChange={(e) => change({ filter: e.target.value })}
        />
        {tech && (
          <select
            aria-label="Filter by stream"
            value={stream}
            onChange={(e) => change({ stream: e.target.value, scope: "" })}
          >
            <option value="">All streams</option>
            {[
              ...new Set(
                rows
                  .flatMap((r) => r.refs.map((c) => c.stream))
                  .filter(Boolean),
              ),
            ]
              .sort()
              .map((name) => (
                <option key={name}>{name}</option>
              ))}
          </select>
        )}
        <select
          aria-label={
            versioned
              ? "Filter by status"
              : tech
                ? "Filter by bucket"
                : "Filter by context"
          }
          value={scope}
          onChange={(e) => change({ scope: e.target.value })}
        >
          <option value="">
            {versioned ? "All statuses" : tech ? "All buckets" : "All contexts"}
          </option>
          {options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
        <span>{visible.length} results</span>
      </div>
      <div
        className={
          "directory-list" + (tech || versioned ? " organization-list" : "")
        }
      >
        <div>
          <span>Name</span>
          {labels.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
        {visible.map((r) => (
          <a key={r.identity} href={r.href}>
            <strong>
              {r.icon ? <Icon name={r.icon} /> : <Box />}
              <span>
                {r.name}
                {contract && (
                  <small>{r.record.specification.scope?.objective}</small>
                )}
              </span>
            </strong>
            {tech && (
              <span>
                {[...new Set(r.refs.map((c) => c.stream))].join(", ") || "—"}
              </span>
            )}
            <span>{r.scope || "—"}</span>
            {versioned && <span>v{r.record.version}</span>}
            <span>{r.detail || "—"}</span>
            <ChevronRight />
          </a>
        ))}
        {!visible.length && <p>No matching records.</p>}
      </div>
    </div>
  );
}
