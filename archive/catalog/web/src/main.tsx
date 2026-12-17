import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  Boxes,
  CheckCircle2,
  TriangleAlert,
  Layers,
  Network,
  Workflow,
  ChevronRight,
  GitBranch,
  ShoppingCart,
  ReceiptText,
  Download,
  Search,
  ArrowUpRight,
  Plus,
  ArrowLeft,
} from "lucide-react";
import "@xyflow/react/dist/style.css";
import "./style.css";
import ContractPlan from "./ContractPlan";
import Explorer from "./Explorer";
import Graph from "./Graph";
import Editor from "./Editor";
import { api, type D, fmt, pairs } from "./data";

import { PlatformIcon, InspectorToggle } from "./Workbench";
import AwsIcon from "./AwsIcon";

// Defaults only apply when browsing. Every route and saved instance uses an exact ID.
function newest(a: D, b: D) {
  return b.version.localeCompare(a.version, "en", { numeric: true });
}
const client = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });
function read(path: string, enabled = true, interval = 0) {
  return useQuery({
    queryKey: [path],
    queryFn: () => api(path),
    enabled,
    refetchInterval: interval || false,
  });
}
function Info({ data }: { data: D }) {
  return (
    <dl>
      {pairs(data)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>
              {typeof v === "object" && v ? (
                <details>
                  <summary>
                    {Array.isArray(v) ? v.length + " entries" : "Details"}
                  </summary>
                  <Info data={v} />
                </details>
              ) : (
                fmt(v)
              )}
            </dd>
          </div>
        ))}
    </dl>
  );
}
function App() {
  const catalog = read("catalog"),
    health = read("health", true, 2400);
  const [url, setURL] = useState(location.hash.slice(1));
  useEffect(() => {
    const change = () => setURL(location.hash.slice(1));
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  const [term, search] = useState(""),
    [searchOpen, setSearchOpen] = useState(false),
    [shown, show] = useState(true),
    [editing, edit] = useState(""),
    [loaded, mount] = useState(false);
  const [id = " ", tab = "Structure", sel = ""] = url
    ? url.split("|").map(decodeURIComponent)
    : ["cloud/compute/variant/public-web@1.0.0"];
  const explore = tab === "Explorer" || tab === "Impact" || tab === "Inspect";
  const plan = tab === "Plan";
  useEffect(() => {
    if (explore) mount(true);
  }, [explore]);
  const go = (to: string, t = "Structure", s = "") =>
    (location.hash = [to, t, s].map(encodeURIComponent).join("|"));
  const list: D[] = catalog.data?.records || [];
  const db: D = Object.fromEntries(list.map((d) => [d.id, d]));
  const chosen = db[id],
    record = db[chosen?.parent] || chosen;
  const contract = record?.type === "Snapshot";
  function closeSearch() {
    search("");
    setSearchOpen(false);
  }
  useEffect(closeSearch, [contract, explore]);
  const ready = !health.error && health.data?.ready;
  const path = "?id=" + encodeURIComponent(id);
  const expansion = read("expand" + path, !!chosen && !explore);
  const parent = read(
    "expand?id=" + encodeURIComponent(record?.id),
    editing === "Derive blueprint",
  );
  const impact = read(
    "impact" + path + "&seq=" + health.data?.seq,
    ready && tab === "Consumers",
  );
  const x = expansion.data;

  if (!catalog.data)
    return <p role="alert">{catalog.error?.message || "Loading catalog…"}</p>;
  const select = (key: string) => {
    show(true);
    go(id, tab, key);
  };
  const variants = list.filter((d) => d.parent === record?.id).sort(newest);
  const platforms = list
    .filter((d) => d.type === "Platform")
    .sort(
      (a, b) =>
        Number(b.logical === "platform/ecommerce") -
        Number(a.logical === "platform/ecommerce"),
    );
  const platformFor = (logical: string) =>
    platforms.find((p) => p.applications.includes(logical));
  const platform = contract && platformFor(record.logical);
  const blueprints = list.filter((d) => d.type === "Blueprint").sort(newest);
  function browse(d: D) {
    const options = list.filter((v) => v.parent === d.id).sort(newest);
    const preferred =
      options.find((v) => v.logical === chosen?.logical) ||
      options.find((v) =>
        ["Public Web", "Standard", "Regional HA"].includes(v.label),
      );
    go((preferred || options[0] || d).id);
  }
  const snapshots = list.filter((d) => d.type === "Snapshot");
  const family = list.filter(
    (d) => d.logical === chosen?.logical && d.type === chosen?.type,
  );
  const pickFirst = (logical: string) =>
    snapshots.find((d) => d.logical === logical && d.version === "hybrid") ||
    snapshots.find((d) => d.logical === logical && d.version === "target") ||
    snapshots.find((d) => d.logical === logical);
  const open = (key: string) => {
    const d = db[key];
    if (!d) return go(key, "Inspect");
    if (d.type === "Platform") go(d.id, "Explorer");
    else if (d.type === "Resource") go(d.platform, "Explorer");
    else if (d.type === "Subsystem") {
      const snap = snapshots.find((s) =>
        Object.values(s.subsystems).includes(key),
      );
      if (snap) go(snap.id);
    } else if (["Service", "Dependency", "Core"].includes(d.type)) {
      const p = list.find(
        (s) =>
          Object.values(s.components || {}).includes(key) ||
          s.dependencies?.includes(key) ||
          Object.values(s.components || {}).some(
            (v: any) => db[v].core === key,
          ),
      );
      if (p) go(p.id, "Structure", key);
    } else go(key);
  };
  const items = contract
    ? snapshots.filter((d) => pickFirst(d.logical) === d)
    : blueprints.filter(
        (d, i) => blueprints.findIndex((b) => b.logical === d.logical) === i,
      );
  const results = items.filter((d) =>
    [
      d,
      ...list.filter(
        (s) => db[s.parent]?.logical === d.logical || s.logical === d.logical,
      ),
    ].some((s) =>
      [
        s.label,
        s.owner,
        s.version,
        s.logical,
        s.description,
        s.unit,
        contract && platformFor(d.logical)?.label,
      ]
        .join(" ")
        .toLowerCase()
        .includes(term.toLowerCase()),
    ),
  );
  const row = (d: D) => (
    <button
      key={d.id}
      className="row"
      title={d.label}
      aria-label={d.label}
      data-active={d.logical === record?.logical}
      onClick={() => {
        closeSearch();
        if (contract) go(d.id, plan ? "Plan" : "Structure");
        else browse(d);
      }}
    >
      {contract ? (
        d.logical === "orders" ? (
          <ShoppingCart />
        ) : d.logical === "billing" ? (
          <ReceiptText />
        ) : (
          <Workflow />
        )
      ) : (
        <AwsIcon name={d.label} size={searchOpen ? 19 : 23} />
      )}
      {d.label}
    </button>
  );
  const instance = x?.instances?.[sel],
    service = db[x?.components?.[sel]] || db[sel];
  const focus = instance || x;
  function ports(key: string) {
    return (
      <>
        <h3>
          {key} · {pairs(focus[key]).length}
        </h3>
        {pairs(focus[key]).map(([name, d]) => (
          <details className="port" key={name}>
            <summary>
              <b>{name}</b>
              <span>{fmt(d.value)}</span>
              <small>{d.source || d.type}</small>
            </summary>
            <Info data={d} />
            {d.service && (
              <button
                onClick={() =>
                  instance
                    ? go(instance.variant, "Structure", d.service)
                    : select(d.service)
                }
              >
                Inspect {d.service} →
              </button>
            )}
          </details>
        ))}
      </>
    );
  }
  function inspect() {
    if (service && sel !== "$" && sel !== "#")
      return (
        <>
          <h2>{service.label}</h2>
          <Info data={service} />
          {service.core && (
            <>
              <h3>Terraform · Core</h3>
              <Info data={db[service.core]} />
            </>
          )}
          {pairs(x.inputs)
            .filter(([, v]) => v.service === sel)
            .map(([k, v]) => (
              <p key={k}>
                {k} → {v.mapping} · {fmt(v.value)}
              </p>
            ))}
        </>
      );
    if (sel.includes(" → "))
      return (
        <>
          <h2>Connection</h2>
          <p>{sel}</p>
          {contract ? (
            <Info
              data={record.bindings.filter((b: D) =>
                sel.startsWith(b.source + " → " + b.target),
              )}
            />
          ) : (
            <p>Service configuration · {chosen.label}</p>
          )}
        </>
      );
    if (instance)
      return (
        <>
          <h2>{sel}</h2>
          {instance.variant ? (
            <button onClick={() => go(instance.variant)}>
              {db[instance.variant].label} · {db[instance.variant].version} ↗
            </button>
          ) : (
            instance.existing
          )}
          {ports("inputs")}
          {ports("outputs")}
          <h3>Connections</h3>
          {record.bindings
            ?.filter((b: D) => [b.source, b.target].includes(sel))
            .map((b: D, i: number) => (
              <details key={i}>
                <summary>
                  {b.source} → {b.target}
                </summary>
                <Info data={b} />
                <button
                  onClick={() => select(b.source === sel ? b.target : b.source)}
                >
                  Follow connection
                </button>
              </details>
            ))}
        </>
      );
    return (
      <>
        <h2>{record.label}</h2>
        <p>{record.description}</p>
        <Info
          data={{
            owner: record.owner,
            version: record.version,
            unit: record.unit,
            costCenter: record.costCenter,
            classification: record.classification,
          }}
        />
        {chosen !== record && (
          <>
            <h3>
              {chosen.label} · {chosen.version}
            </h3>
            <p>{chosen.description}</p>
          </>
        )}
        {contract ? (
          <>
            <h3>Components</h3>
            {pairs(x.instances).map(([k, i]) => (
              <button className="row" key={k} onClick={() => select(k)}>
                {k}
                <small>{i.existing || db[i.variant]?.label}</small>
              </button>
            ))}
          </>
        ) : (
          <>
            {ports("inputs")}
            {ports("outputs")}
          </>
        )}
        <details>
          <summary>Design & references</summary>
          <Info data={record} />
          {record !== chosen && <Info data={chosen} />}
        </details>
      </>
    );
  }
  const title = contract ? "Contracts" : "Blueprints";
  const inspectorToggle = <InspectorToggle shown={shown} show={show} />;
  const inspectorHeading = (
    <button className="heading" onClick={() => select("")}>
      {sel ? "← Overview" : "Inspector"}
    </button>
  );
  return (
    <>
      <nav>
        <strong>
          <Boxes /> Atlas
        </strong>
        <button
          className={!explore && !contract ? "on" : ""}
          onClick={() => go("cloud/compute/variant/public-web@1.0.0")}
        >
          <Layers />
          Blueprints
        </button>
        <button
          className={!explore && contract ? "on" : ""}
          onClick={() => go("orders@hybrid")}
        >
          <Workflow />
          Contracts
        </button>
        <button
          className={explore ? "on" : ""}
          onClick={() => go("", "Explorer")}
        >
          <Network />
          Explorer
        </button>
        <span>
          {ready ? (
            <>
              <CheckCircle2 /> Graph current
            </>
          ) : (
            <>
              <TriangleAlert />{" "}
              {health.error || health.data?.lag === 0
                ? "Graph unavailable"
                : "Projection lag · " + (health.data?.lag ?? "…")}
            </>
          )}
        </span>
      </nav>
      {(loaded || explore) && (
        <div
          style={{
            height: "calc(100vh - 52px)",
            display: explore ? "block" : "none",
          }}
        >
          <Explorer
            active={explore}
            inspect={tab === "Inspect" ? id : undefined}
            scope={tab === "Inspect" ? sel : undefined}
            impactMode={tab === "Impact"}
            seq={ready ? health.data?.seq : undefined}
            focus={id}
            onOpen={open}
          />
        </div>
      )}
      {!explore && (
        <main className="workbench">
          <aside
            className={searchOpen ? "search-open" : ""}
            onKeyDown={(event) => {
              if (event.key === "Escape") closeSearch();
            }}
            onBlur={(event) => {
              if (
                searchOpen &&
                !event.currentTarget.contains(event.relatedTarget)
              )
                closeSearch();
            }}
          >
            <h3>{title}</h3>
            {!searchOpen ? (
              <button
                className="search"
                title="Search catalog"
                aria-label="Search catalog"
                onClick={() => setSearchOpen(true)}
              >
                <Search />
              </button>
            ) : (
              <label className="search">
                <Search />
                <input
                  type="search"
                  autoFocus
                  aria-label="Search catalog"
                  placeholder="Search catalog"
                  value={term}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
            )}
            {contract ? (
              <>
                {platforms.map((p) => {
                  const apps = results.filter((d) =>
                    p.applications.includes(d.logical),
                  );
                  if (
                    term &&
                    !apps.length &&
                    !p.label.toLowerCase().includes(term.toLowerCase())
                  )
                    return null;
                  return (
                    <section key={p.id} className="platform-group">
                      <button
                        className="platform-link row"
                        title={p.label}
                        aria-label={p.label}
                        onClick={() => go(p.id, "Explorer")}
                      >
                        <PlatformIcon logical={p.logical} />
                        {p.label}
                        {searchOpen && <ArrowUpRight />}
                      </button>
                      {apps.length
                        ? apps.map(row)
                        : searchOpen && <p>No contracts</p>}
                    </section>
                  );
                })}
                {results.some((d) => !platformFor(d.logical)) && (
                  <section className="platform-group">
                    <h3>Unassigned</h3>
                    {results.filter((d) => !platformFor(d.logical)).map(row)}
                  </section>
                )}
              </>
            ) : (
              results.map(row)
            )}
            {!results.length && term && <p>No matches</p>}
            <button
              className="new"
              title={contract ? "New contract" : "New blueprint"}
              onClick={() => edit(contract ? "New contract" : "New blueprint")}
            >
              <Plus />
              New {contract ? "contract" : "blueprint"}
            </button>
          </aside>
          {!record ? (
            <p>Revision unavailable</p>
          ) : (
            <div
              className="work"
              data-docked={!plan && shown && !!x}
              data-structure={tab === "Structure"}
            >
              <header>
                <button aria-label="Back" onClick={() => history.back()}>
                  <ArrowLeft />
                </button>
                {platform ? (
                  <button
                    className="platform-link"
                    onClick={() => go(platform.id, "Explorer")}
                  >
                    <Network />
                    {platform.label}
                    <ArrowUpRight />
                  </button>
                ) : (
                  title
                )}
                <ChevronRight />
                <b>{record.label}</b>
                {contract ? (
                  <select
                    aria-label="Snapshot"
                    value={id}
                    onChange={(e) =>
                      go(e.target.value, plan ? "Plan" : "Structure")
                    }
                  >
                    {family.map((s) => {
                      const roles = Object.entries(
                        catalog.data.roles?.[s.logical] || {},
                      )
                        .filter(([, v]) => v === s.id)
                        .map(([role]) => role);
                      const suffix = roles.length
                        ? roles.filter((role) => role !== s.version).join(", ")
                        : "Historical";
                      return (
                        <option key={s.id} value={s.id}>
                          {s.version}
                          {suffix && " · " + suffix}
                        </option>
                      );
                    })}
                  </select>
                ) : (
                  <select
                    aria-label="Blueprint version"
                    value={record.id}
                    onChange={(e) => browse(db[e.target.value])}
                  >
                    {blueprints
                      .filter((b) => b.logical === record.logical)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          v{b.version}
                        </option>
                      ))}
                  </select>
                )}
                {!contract && (
                  <div className="bar">
                    {Array.from(new Set(variants.map((v) => v.logical))).map(
                      (k) => {
                        const v = variants.find((s) => s.logical === k)!;
                        return (
                          <button
                            key={k}
                            className={chosen.logical === k ? "active" : ""}
                            onClick={() => go(v.id)}
                          >
                            {v.label}
                          </button>
                        );
                      },
                    )}
                    <select
                      aria-label="Version"
                      value={id}
                      onChange={(e) =>
                        go(
                          e.target.value,
                          tab === "Consumers" ? tab : "Structure",
                        )
                      }
                    >
                      <option value={record.id}>{record.label} base</option>
                      {family
                        .filter((s) => s.type === "Variant")
                        .sort(newest)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            v{s.version}
                            {s.parent !== record.id
                              ? " · " +
                                db[s.parent].label +
                                " " +
                                db[s.parent].version
                              : ""}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
                <div className="spacer" />
                <div className="revision-actions">
                  {contract && (
                    <button
                      onClick={async () => {
                        const role = prompt(
                          "Assign a role to " +
                            id +
                            " (replaces the previous assignment)",
                        );
                        if (!role?.trim()) return;
                        try {
                          await api(
                            "assign" +
                              path +
                              "&role=" +
                              encodeURIComponent(role.trim()),
                            { seq: catalog.data.seq },
                          );
                          await client.invalidateQueries();
                        } catch (error) {
                          alert(String(error));
                        }
                      }}
                    >
                      Assign role
                    </button>
                  )}
                  <a title="Export JSON" href={"/api/export" + path} download>
                    <Download />
                    Export
                  </a>
                  {!contract && (
                    <select
                      aria-label="Definition actions"
                      value=""
                      onChange={(e) => edit(e.target.value)}
                    >
                      <option value="" disabled>
                        More
                      </option>
                      <option>New variant</option>
                      <option>Derive blueprint</option>
                    </select>
                  )}
                  <button
                    className="primary"
                    onClick={() =>
                      edit(
                        contract
                          ? "Branch"
                          : chosen === record
                            ? "Derive blueprint"
                            : "Derive variant",
                      )
                    }
                  >
                    <GitBranch />
                    {contract
                      ? "Branch"
                      : chosen === record
                        ? "Derive blueprint"
                        : "Derive variant"}
                  </button>
                </div>
              </header>
              <div className="tabs">
                {[
                  "Structure",
                  ...(contract ? ["Plan"] : ["Mapping"]),

                  "Consumers",
                ].map((k) => (
                  <button
                    className={tab === k ? "active" : ""}
                    key={k}
                    onClick={() => go(id, k)}
                  >
                    {k}
                  </button>
                ))}
                <div className="spacer" />
                {!plan && !shown && inspectorToggle}
              </div>
              {plan && contract ? (
                <ContractPlan
                  id={id}
                  go={(key) => go(key, "Plan")}
                  inspect={(key) => go(key, "Inspect", id)}
                />
              ) : expansion.error ? (
                <p role="alert">{expansion.error.message}</p>
              ) : !x ? (
                <p>Expanding…</p>
              ) : (
                <div className="body">
                  <div className="canvas">
                    {tab === "Structure" ? (
                      <>
                        <Graph
                          key={id + shown}
                          record={record}
                          db={db}
                          expanded={x}
                          selected={sel}
                          pick={select}
                        />
                        {x.dependencies?.length > 0 && (
                          <details className="deps">
                            <summary>
                              Landing zone · {x.dependencies.length}{" "}
                              dependencies
                            </summary>
                            {x.dependencies.map((k: string) => (
                              <button
                                key={k}
                                className="row"
                                onClick={() => select(k)}
                              >
                                {db[k]?.label} · {db[k]?.owner} ·{" "}
                                {db[k]?.purpose}
                              </button>
                            ))}
                          </details>
                        )}
                      </>
                    ) : (
                      <div className="scroll">
                        {tab === "Mapping" &&
                          ["inputs", "outputs"].map((key) => (
                            <div key={key}>
                              <h2>{key}</h2>
                              <table>
                                <thead>
                                  <tr>
                                    <th>Field</th>
                                    <th>Value</th>
                                    <th>Source</th>
                                    <th>Service mapping</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {pairs(x[key]).map(([k, v]) => (
                                    <tr key={k}>
                                      <td>{k}</td>
                                      <td>{fmt(v.value)}</td>
                                      <td>{v.source || v.type}</td>
                                      <td>
                                        <button
                                          onClick={() => select(v.service)}
                                        >
                                          {v.service} · {v.mapping}
                                        </button>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ))}
                        {tab === "Consumers" && (
                          <>
                            <h2>
                              Consumers · {chosen.label} {chosen.version}
                            </h2>
                            <button onClick={() => go(id, "Impact")}>
                              Explore impact ↗
                            </button>
                            {!ready ? (
                              <p>Waiting for projection</p>
                            ) : impact.error ? (
                              <p role="alert">{impact.error.message}</p>
                            ) : !impact.data ? (
                              <p>Tracing…</p>
                            ) : (
                              <>
                                {!impact.data.paths.length && (
                                  <p>No consumers</p>
                                )}
                                {impact.data.truncated && (
                                  <p>Results truncated</p>
                                )}
                                {impact.data.paths.map(
                                  (path: string[], i: number) => (
                                    <article key={i}>
                                      <small>
                                        {path.length === 2
                                          ? "Direct"
                                          : "Transitive"}
                                      </small>
                                      <div>
                                        {path.map((k) => (
                                          <button
                                            key={k}
                                            onClick={() => open(k)}
                                          >
                                            {db[k]?.label || k} ·{" "}
                                            {db[k]?.version}
                                          </button>
                                        ))}
                                      </div>
                                    </article>
                                  ),
                                )}
                              </>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  {shown && (
                    <aside key={id + "|" + sel} data-testid="inspector">
                      <div className="dock">
                        {inspectorHeading}
                        {inspectorToggle}
                      </div>
                      {inspect()}
                    </aside>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      )}
      {editing === "Derive blueprint" && parent.error && (
        <p role="alert">{parent.error.message}</p>
      )}
      {editing && x && (editing !== "Derive blueprint" || parent.data) && (
        <Editor
          mode={editing === "New contract" ? "New Snapshot" : editing}
          record={
            editing === "New variant" || editing === "Derive blueprint"
              ? record
              : chosen
          }
          expanded={editing === "Derive blueprint" ? parent.data : x}
          db={db}
          seq={catalog.data.seq}
          close={() => edit("")}
          saved={async (key) => {
            await client.invalidateQueries();
            edit("");
            go(key);
          }}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
);
