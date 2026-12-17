import { useState } from "react";
import {
  ArrowUpRight,
  Boxes,
  Box,
  Layers,
  Workflow,
  BookOpen,
  Shapes,
  FileCode2,
  Package,
  Cloud,
  Database,
  Braces,
  Search,
  Network,
  Component,
  ChevronRight,
} from "lucide-react";
import {
  applications,
  preferred,
  catalog,
  platforms,
  type Platform,
} from "./explorer-model";
import { workspace, technologyRecords } from "./start";
import {
  objectUrl,
  platformIDs,
  platformPath,
  activity,
  entityLink,
  type Context,
} from "./navigation";
import { approvalLabel } from "./BlueprintRecord";

import { Icon } from "./Orders";

export const sections: [string, ...[string, typeof Box][]][] = [
  [
    "Business",
    ["Platforms", Layers],
    ["Applications", Box],
    ["Business capabilities", Shapes],
    ["Workflows", Workflow],
  ],
  [
    "Architecture",
    ["Information objects", BookOpen],
    ["Contracts", FileCode2],
  ],
  [
    "Technology",
    ["Blueprints", Package],
    ["Technical capabilities", Cloud],
    ["Products", Package],


  ],
];
export const searchSections: typeof sections = [
 ...sections, ["Embedded",["Subsystems",Boxes],["Components",Component]]
];
export const directory = (title: string) =>
  title === "Contracts"
    ? "#records/Contract/"
    : "#entities/" + encodeURIComponent(title);
export function listRows(title: string, pins: Record<Platform, string>) {
  const rows: {
    name: string;
    scope: string;
    detail: string;
    href: string;
    icon?: string;
    blueprint?: (typeof catalog)[string];
    stream?: string;
    classifications?: { stream: string; bucket: string }[];
    product?: string;
  }[] = [];
  function add(
    name: string,
    scope: string,
    detail: string,
    href: string,
    icon?: string,
    blueprint?: (typeof catalog)[string],
  ) {
    rows.push({ name, scope, detail, href, icon, blueprint });
  }
  for (const id of platformIDs) {
    const p = platforms[id],
      pin = pins[id],
      apps = applications(pin),
      root = platformPath(id, pin);
    if (title === "Platforms")
      add(p.title, p.owner, p.apps.length + " applications", root);
    for (const a of p.apps) {
      const app = apps[a],
        data = workspace.activities[a + "/" + app.snapshot];
      const path = "#" + id + "/" + pin + "/" + a + "/";
      const appPath = path + preferred[a] + "/application";
      if (title === "Applications") add(app.name, p.title, app.cap, appPath);
      if (title === "Workflows")
        for (const flow of data.workflows)
          add(
            flow.name,
            app.name,
            flow.steps.length + " steps",
            appPath + "/workflows/" + flow.id,
          );
      if (title === "Information objects")
        for (const o of data.information) {
          const href = objectUrl(id, pin, o.id);
          if (rows.some((row) => row.href === href)) continue;
          const members = p.apps.filter((k) =>
            workspace.activities[k + "/" + apps[k].snapshot].information.some(
              (i) => i.id === o.id,
            ),
          );
          add(
            o.name,
            p.title + " · " + pin.toUpperCase(),
            o.classification +
              " · " +
              members.map((k) => apps[k].name).join(" / "),
            href,
          );
        }
      if (title === "Subsystems")
        for (const g of new Set(app.parts.map((c) => c.group)))
          add(g, app.name, p.title, appPath + "/architecture/group:" + g);
      if (title === "Components")
        for (const part of app.parts)
          add(
            part.name,
            app.name,
            part.group,
            path + part.key + "/application/architecture/component:" + part.key,
          );
    }
  }
  const catalogPath = (bp: string, focus: string, view: string) => {
    const refs = workspace.consumers[bp] || [];
    const match = refs.find((r) => r.pin === pins[r.platform]) || refs[0];
    return (
      (match
        ? "#" +
          [match.platform, match.pin, match.app, match.component].join("/")
        : "#ecommerce/" + pins.ecommerce + "/orders/api") +
      "/blueprint/" +
      view +
      "/" +
      bp +
      "/" +
      focus
    );
  };
  if (title === "Contracts")
    for (const [key, item] of Object.entries(workspace.agreements))
      add(
        item.name,
        item.subjects,
        "v" + item.version + " · " + item.status,
        "#records/" + key,
      );
  if (title === "Blueprints")
    for (const [key, bp] of Object.entries(catalog))
      add(
        bp.name,
        bp.family,
        (bp.definition.abstract ? "Abstract · " : "") +
          "v" +
          bp.version +
          " · " +
          approvalLabel(bp),
        catalogPath(key, "blueprint", "architecture"),
        bp.icon,
        bp,
      );
  if (
    ["Technical capabilities", "Business capabilities", "Products"].includes(
      title,
    )
  ) {
    const catalog = new Map(
      technologyRecords.map((e) => [[e.kind, e.id, e.version].join("/"), e]),
    );
    const kind = title === "Products" ? "Product" : "Capability";
    for (const [key, e] of catalog) {
      if (e.kind !== kind) continue;
      if (
        kind === "Capability" &&
        (title === "Business capabilities") !==
          (e.metadata.classification === "Business")
      )
        continue;
      const refs =
        kind === "Capability" ? [key] : e.specification.provides || [];
      const caps = refs.flatMap((k) => catalog.get(k) || []);
      const classifications = caps.flatMap(({ metadata: m }) =>
        m.stream && m.bucket ? [{ stream: m.stream, bucket: m.bucket }] : [],
      );
      const href = "#records/" + key;
      const product = catalog.get(e.specification.implements?.[0] || "")?.name;
      const icon =
        e.metadata.icon || caps.find((c) => c.metadata.icon)?.metadata.icon;
      const providers =
        kind === "Capability"
          ? technologyRecords.filter((c) =>
              c.specification.provides?.includes(key),
            )
          : [];
      const detail =
        kind === "Capability"
          ? providers.length + " provider" + (providers.length === 1 ? "" : "s")
          : caps.map((c) => c.name).join(", ") || "Unknown";
      if (title === "Business capabilities") {
        add(e.name, "Business", "v" + e.version, href, icon);
        continue;
      }
      rows.push({
        name: e.name,
        classifications,
        href,
        icon,
        product,
        detail,
        stream:
          [...new Set(classifications.map((c) => c.stream))].join(", ") ||
          "Unclassified",
        scope:
          [...new Set(classifications.map((c) => c.bucket))].join(", ") || "—",
      });
    }
  }
  if (title === "Contracts")
    return rows.sort(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        b.detail.localeCompare(a.detail, undefined, { numeric: true }),
    );
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}
type DirectoryRow = ReturnType<typeof listRows>[number];

function BlueprintList({
  rows,
  all,
}: {
  rows: DirectoryRow[];
  all: DirectoryRow[];
}) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  function toggle(key: string) {
    const next = new Set(closed);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setClosed(next);
  }
  function row(
    name: string,
    entry?: DirectoryRow,
    group?: string,
    count?: number,
  ) {
    const bp = entry?.blueprint;
    const expanded = group && !closed.has(group);
    return (
      <div className="bp-row" key={entry?.href || group}>
        {group && bp && (
          <button
            className="bp-toggle"
            aria-expanded={!!expanded}
            aria-label={name + " variants"}
            onClick={() => toggle(group)}
          >
            <ChevronRight />
          </button>
        )}
        {bp ? (
          <a href={entry.href}>
            <strong>
              <Icon name={bp.icon} />
              {name}
              {count ? (
                <small>
                  {count} {count === 1 ? "variant" : "variants"}
                </small>
              ) : null}
            </strong>
            <span>
              {bp.definition.abstract ? "Abstract · " : ""}v{bp.version}
            </span>
            <span>{approvalLabel(bp)}</span>
            <ChevronRight />
          </a>
        ) : (
          <button
            className="bp-family"
            aria-expanded={!!expanded}
            onClick={() => toggle(group!)}
          >
            <ChevronRight />
            <strong>
              <Layers />
              {name}
              <small>
                {count} {count === 1 ? "variant" : "variants"}
              </small>
            </strong>
          </button>
        )}
      </div>
    );
  }
  const families = [...new Set(rows.map((r) => r.scope))].sort();
  return (
    <div className="directory-list bp-list">
      <header>
        <span>Blueprint</span>
        <span>Version</span>
        <span>Review</span>
      </header>
      {families.map((family) => {
        const members = rows
          .filter((r) => r.scope === family)
          .sort(
            (a, b) =>
              a.name.localeCompare(b.name) ||
              b.blueprint!.version.localeCompare(
                a.blueprint!.version,
                undefined,
                { numeric: true },
              ),
          );
        const parent = members.find((r) => r.name === family);
        const variants = members.filter((r) => r !== parent);
        if (
          !variants.length ||
          all.filter((r) => r.scope === family).length === 1
        )
          return (
            <section key={family}>{row(members[0].name, members[0])}</section>
          );
        const ids = [...new Set(variants.map((r) => r.blueprint!.id))];
        return (
          <section key={family}>
            {row(family, parent, family, ids.length)}
            {!closed.has(family) && (
              <div className="bp-children">
                {ids.map((id) => (
                  <div className="bp-variant" key={id}>
                    {variants
                      .filter((r) => r.blueprint!.id === id)
                      .map((r) => row(r.name, r))}
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}
      {!rows.length && <p>No matching blueprints.</p>}
    </div>
  );
}

export function Directory({
  title,
  pins,
}: {
  title: string;
  pins: Record<Platform, string>;
}) {
  const [filter, set] = useState<string>(history.state?.filter || "");
  const [scope, choose] = useState<string>(history.state?.scope || "");
  const { streams } = workspace;
  const technology = ["Technical capabilities", "Products"].includes(title);
  const [stream, setStream] = useState<string>(history.state?.stream || "");
  const all = listRows(title, pins);
  const contexts = [...new Set(all.map((row) => row.scope))].sort();
  function change(filter: string, scope: string, nextStream = stream) {
    setStream(nextStream);
    set(filter);
    choose(scope);
    history.replaceState(
      { ...history.state, filter, scope, stream: nextStream },
      "",
    );
  }
  const rows = all.filter(
    (r) =>
      (technology
        ? (!scope && !stream) ||
          r.classifications?.some(
            (c) =>
              (!scope || c.bucket === scope) &&
              (!stream || c.stream === stream),
          )
        : !scope || r.scope === scope) &&
      [r.name, r.scope, r.detail, r.product, r.stream]
        .join(" ")
        .toLowerCase()
        .includes(filter.toLowerCase()),
  );
  return (
    <div className="directory">
      <div className="directory-search">
        <Search />
        <input
          type="search"
          aria-label={"Search " + title}
          value={filter}
          onChange={(e) => change(e.target.value, scope)}
          placeholder={"Find " + title.toLowerCase()}
        />
        {technology ? (
          <>
            <select
              aria-label="Filter by stream"
              value={stream}
              onChange={(e) => change(filter, "", e.target.value)}
            >
              <option value="">All streams</option>
              {streams.map((s) => (
                <option key={s.name}>{s.name}</option>
              ))}
            </select>
            <select
              aria-label="Filter by bucket"
              value={scope}
              onChange={(e) => change(filter, e.target.value)}
            >
              <option value="">All buckets</option>
              {streams
                .filter((s) => !stream || stream === s.name)
                .map((s) => (
                  <optgroup key={s.name} label={s.name}>
                    {s.buckets.map((b) => {
                      const count = all.filter((r) =>
                        r.classifications?.some((c) => c.bucket === b.name),
                      ).length;
                      return (
                        <option
                          key={b.name}
                          value={b.name}
                          title={b.includes}
                          disabled={!count}
                        >
                          {b.name} ({count})
                        </option>
                      );
                    })}
                  </optgroup>
                ))}
            </select>
          </>
        ) : (
          (contexts.length > 1 || scope) && (
            <select
              aria-label={
                title === "Contracts"
                  ? "Filter by subject"
                  : "Filter by context"
              }
              value={scope}
              onChange={(e) => change(filter, e.target.value)}
            >
              <option value="">
                {title === "Blueprints"
                  ? "All families"
                  : title === "Contracts"
                    ? "All subjects"
                    : "All contexts"}
              </option>
              {contexts.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          )
        )}
        <span role="status">
          {rows.length} {rows.length === 1 ? "result" : "results"}
        </span>
        {(filter || scope || stream) && (
          <button onClick={() => change("", "", "")}>Clear</button>
        )}
      </div>
      {title === "Blueprints" ? (
        <BlueprintList
          key={JSON.stringify([filter, scope])}
          rows={rows}
          all={all}
        />
      ) : (
        <div
          className={
            technology ? "directory-list stream-list" : "directory-list"
          }
        >
          <div>
            <span>Name</span>
            {technology ? (
              <>
                <span>Stream</span>
                <span>Bucket</span>
              </>
            ) : (
              <span>{title === "Contracts" ? "Subject" : "Context"}</span>
            )}
            <span>
              {technology
                ? title === "Technical capabilities"
                  ? "Providers"
                  : "Capabilities"
                : "Details"}
            </span>
          </div>
          {rows.map((r) => (
            <a key={r.name + r.href + r.scope} href={r.href}>
              <strong>
                {r.icon ? <Icon name={r.icon} /> : <Box />}
                {r.product ? (
                  <span>
                    {r.name}
                    <small>{r.product}</small>
                  </span>
                ) : (
                  r.name
                )}
              </strong>
              {r.stream && <span>{r.stream}</span>}
              <span>{r.scope}</span>
              <span>{r.detail}</span>
              <ChevronRight />
            </a>
          ))}
          {!rows.length && (
            <p>
              {technology
                ? "No matching " + title.toLowerCase() + "."
                : "No matching entities in these snapshots."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function Records({
  c,
  view,
  onSelect,
}: {
  c: Context;
  view: string;
  onSelect: (key: string) => void;
}) {
  const [filter, set] = useState("");
  const { app, platformData, apps, appId, route, pin, index } = c;
  const ids = index ? [appId] : platformData.apps;
  const pick = (id: string, label: string, sub: string) => (
    <button
      key={id}
      aria-pressed={id === c.selection}
      onClick={() => onSelect(id)}
    >
      <Box />
      <span>
        {label}
        <small>{sub}</small>
      </span>
      <ChevronRight />
    </button>
  );
  if (view === "capabilities")
    return (
      <div className="records">
        {ids.map((id) => (
          <div className="cap-row" key={id}>
            <a href={route(1, id, preferred[id])}>
              <Box />
              {apps[id].name}
            </a>
            <span>Provides →</span>
            <button onClick={() => onSelect("cap:" + id)}>
              <Shapes />
              {apps[id].cap}
            </button>
          </div>
        ))}
      </div>
    );
  if (view === "dependencies") {
    const data = activity(c);
    const partName = (k: string) =>
      app.parts.find((p) => p.key === k)?.name || k;
    const needs = data.workflows.flatMap((f) =>
      f.steps.flatMap((s) => s.requires.map((cap) => ({ cap, f, s }))),
    );
    const consumed = data.exchanges.filter(
      (x) => x.relationship === "CONSUMES",
    );
    const shared = data.exchanges.filter(
      (x) =>
        x.relationship === "PRODUCES" &&
        workspace.exchangeRollups[c.id + "/" + pin]?.some(
          (row) =>
            row.relationship === "CONSUMES" &&
            row.object === x.object &&
            row.origins.some((y) => y.app !== appId),
        ),
    );
    const inputs = app.links;
    return (
      <div className="records requirements">
        <h2>Business capabilities</h2>
        {!needs.length && <p>No workflow prerequisites declared.</p>}
        {[...new Set(needs.map((n) => n.cap))].map((cap) => {
          const steps = needs.filter((n) => n.cap === cap);
          return (
            <details key={cap}>
              <summary>
                {cap}{" "}
                <span>
                  Required by {steps.length} workflow{" "}
                  {steps.length === 1 ? "step" : "steps"}
                </span>
              </summary>
              {steps.map(({ f, s }) => (
                <a
                  className="dep"
                  key={f.id + s.id + cap}
                  href={route(
                    1,
                    appId,
                    s.performer,
                    pin,
                    "workflows",
                    f.id + "/" + s.id,
                  )}
                >
                  <span>
                    {s.name}
                    <small>{f.name}</small>
                  </span>
                  <span>Requires</span>
                  <span>{cap}</span>
                  <ChevronRight />
                </a>
              ))}
            </details>
          );
        })}
        <h2>Information exchanges</h2>
        {!consumed.length && !shared.length && (
          <p>No consumed objects or cross-application outputs declared.</p>
        )}
        {[...consumed, ...shared].map((x) => {
          const o = data.information.find((i) => i.id === x.object)!;
          const incoming = x.relationship === "CONSUMES";
          const others =
            workspace.exchangeRollups[c.id + "/" + pin]?.find(
              (row) =>
                row.object === o.id && row.relationship !== x.relationship,
            )?.origins || [];
          const peers = [
            ...new Set(
              others.map((y) =>
                y.app === appId ? partName(y.component) : apps[y.app].name,
              ),
            ),
          ];
          return (
            <a
              key={x.relationship + x.component + x.object}
              className="dep"
              href={objectUrl(c.id, pin, o.id, "flow")}
            >
              <span>
                {partName(x.component)}
                <small>
                  {x.direct
                    ? "Direct declaration"
                    : x.evidence
                        .map(
                          (e) =>
                            data.workflows.find((f) => f.id === e.workflow)
                              ?.name,
                        )
                        .join(", ")}
                </small>
              </span>
              <span>{incoming ? "Consumes" : "Produces"}</span>
              <span>
                {o.name}
                <small>
                  {peers.length
                    ? (incoming ? "From " : "To ") + peers.join(", ")
                    : "No producer declared"}
                </small>
              </span>
              <ChevronRight />
            </a>
          );
        })}
        <h2>Technical inputs</h2>
        {!inputs.length && appId !== "transaction" && (
          <p>No input bindings declared.</p>
        )}
        {appId === "transaction" && (
          <a
            className="dep"
            href={route(0, appId, "api", pin, "network", "apigee")}
          >
            <span>Shared Apigee</span>
            <span>Connects to</span>
            <span>
              Transaction API<small>mTLS</small>
            </span>
            <ArrowUpRight />
          </a>
        )}
        {inputs.map(([source, input, target, out, protocol]) => {
          const resource = target.startsWith("Shared");
          return (
            <a
              key={source + input}
              className="dep"
              href={
                resource
                  ? route(
                      0,
                      appId,
                      source,
                      pin,
                      "network",
                      target === "Shared cache" ? "cache" : "msk",
                    )
                  : appId === "orders"
                    ? route(
                        2,
                        appId,
                        source,
                        pin,
                        "bindings",
                        source + "-" + input,
                      )
                    : route(2, appId, source)
              }
            >
              <span>
                {partName(source)}
                <small>{input}</small>
              </span>
              <span>Binds to</span>
              <span>
                {partName(target)}
                <small>{[out, protocol].filter(Boolean).join(" · ")}</small>
              </span>
              <ChevronRight />
            </a>
          );
        })}
        <h2>Blueprint requirements</h2>
        {app.parts.map((p) => (
          <a className="dep" key={p.key} href={route(2, appId, p.key)}>
            <span>{p.name}</span>
            <span>Requires</span>
            <span>
              {catalog[p.bp].name} · {catalog[p.bp].version}
            </span>
            <ChevronRight />
          </a>
        ))}
        {c.id === "ecommerce" && (
          <>
            <h2>Outside this snapshot</h2>
            <p>
              Orders and Billing share the Ecommerce platform. The payment
              request is proposed.
            </p>
          </>
        )}
        {data.information.some((o) => o.id === "transaction-completed") && (
          <a href={route(0, appId, c.part.key, pin, "flow", "event")}>
            View transaction to settlement flow
            <ArrowUpRight />
          </a>
        )}
      </div>
    );
  }
  const matches = (s: string) => s.toLowerCase().includes(filter.toLowerCase());
  return (
    <div className="records">
      <input
        type="search"
        aria-label="Filter inventory"
        value={filter}
        onChange={(e) => set(e.target.value)}
        placeholder="Filter inventory"
      />
      {index === 0 ? (
        <div className="ex-apps">
          {ids
            .filter((k) =>
              matches(
                apps[k].name +
                  " " +
                  apps[k].owner +
                  " " +
                  apps[k].parts.map((p) => p.name).join(" "),
              ),
            )
            .map((k) => {
              const a = apps[k];
              return (
                <section
                  key={k}
                  className={
                    "ex-app " + (c.selection === "app:" + k ? "chosen" : "")
                  }
                >
                  <a className="ex-enter" href={route(1, k, preferred[k])}>
                    <Box />
                    <div>
                      <b>{a.name}</b>
                      <small>{a.owner}</small>
                    </div>
                    <ChevronRight />
                  </a>
                  <div className="ex-parts">
                    {a.parts.map((part) => (
                      <a
                        key={part.key}
                        href={route(
                          1,
                          k,
                          part.key,
                          pin,
                          "architecture",
                          "component:" + part.key,
                        )}
                      >
                        {part.name}
                      </a>
                    ))}
                  </div>
                  <button onClick={() => onSelect("app:" + k)}>
                    {a.snapshot} · {a.parts.length} components
                    <span>Inspect</span>
                  </button>
                </section>
              );
            })}
        </div>
      ) : (
        <>
          {Array.from(new Set(app.parts.map((p) => p.group))).map((g) => (
            <section key={g}>
              <h3>{g} subsystem</h3>
              {app.parts
                .filter(
                  (p) =>
                    p.group === g && matches(p.name + " " + p.role + " " + g),
                )
                .map((p) => pick("component:" + p.key, p.name, p.role))}
            </section>
          ))}
          <h3>Information objects</h3>
          {activity(c)
            .information.filter((o) => matches(o.name + " " + o.classification))
            .map((o) => pick("info:" + o.id, o.name, o.classification))}
        </>
      )}
    </div>
  );
}
