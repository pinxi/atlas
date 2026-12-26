import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Boxes,
  GitBranch,
  Search,
  Layers,
  ShoppingBag,
  ChartNoAxesCombined,
  Users,
  Landmark,
  Database,
  PanelLeft,
  PanelRight,
  ChevronRight,
  Box,
} from "lucide-react";
import { items, decisionData } from "./start";
import {
  kinds,
  canonical,
  entityPath,
  directory,
  children,
} from "./entity-path";
import { sections, Directory } from "./Directory";
import { FindEntity } from "./FindEntity";
import { BlueprintPerspectives } from "./BlueprintPerspectives";
import { ContractDetail } from "./ContractDetail";
import { EmbeddedRoadmap } from "./EmbeddedRoadmap";
import { DataExplorer } from "./DataExplorer";
import { Perspectives } from "./Perspectives";
import { Maps, Inventory } from "./Maps";
import { Inspector } from "./Inspector";
import "./explorer.css";
import "./shell.css";

const platformIcons: Record<string, typeof Layers> = {
  banking: Landmark,
  ecommerce: ShoppingBag,
  risk: ChartNoAxesCombined,
  erp: Users,
};

function readHash() {
  const next = canonical(location.hash);
  if (next !== location.hash) history.replaceState(history.state, "", next);
  return next;
}
function Explorer() {
  const [hash, update] = useState(readHash);
  const [finding, find] = useState(false);
  const [open, show] = useState(innerWidth > 980);
  const [sidebar, expand] = useState(innerWidth > 1130);
  const [path, query] = hash.split("?");
  const [root, title, id, revision, part, view] = path.split("/");
  const policy = title === "Policies";
  const key = kinds[title] + "/" + id + (policy ? "/" + revision : "");
  const record = items[key];
  const platform = title === "Platforms",
    app = title === "Applications";
  const tab = (platform || policy ? part : app ? view : revision) || "overview";
  const params = new URLSearchParams(query);
  const selection = params.get("select") || "";
  const controls = { hash, open, show, expand: () => expand(!sidebar) };
  const small = () => innerWidth <= 980;
  const parents = app
    ? decisionData.edges
        .filter((e) => e.to === key && e.type === "INCLUDES")
        .map((e) => items[e.from])
    : [];
  const apps: string[] = record?.specification.includes || [];
  const tabs: Record<string, string> =
    app || platform
      ? {
          architecture: "Architecture",
          information: "Information flow",
          bindings: "Bindings",
          connectivity: "Connectivity",
          ...(platform ? { shared: "Shared resources" } : {}),
          roadmap: "Roadmap",
          capabilities: "Capabilities",
          inventory: "Inventory",
        }
      : {
          overview: "Overview",
          ...(title === "Information"
            ? { information: "Information flow" }
            : {}),
          relationships: "Relationships",
          specification: "Specification",
        };
  const map = [
    "architecture",
    "information",
    "bindings",
    "connectivity",
  ].includes(tab);
  const select = (target: string) => {
    if (!target || (open && selection === target)) {
      params.delete("select");
      if (small()) show(false);
    } else {
      params.set("select", target);
      show(true);
    }
    location.hash = path + (params.size ? "?" + params : "");
  };

  useEffect(() => {
    const sync = () => {
      find(false);
      update(readHash());
      if (innerWidth <= 1130) expand(false);
    };
    const keydown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        find(true);
      }
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        if (innerWidth <= 1130) expand(false);
        show(false);
      }
    };
    const resize = () => {
      expand(innerWidth > 1130);
      show(!small());
    };
    addEventListener("hashchange", sync);
    addEventListener("keydown", keydown);
    addEventListener("resize", resize);
    return () => {
      removeEventListener("hashchange", sync);
      removeEventListener("keydown", keydown);
      removeEventListener("resize", resize);
    };
  }, []);
  useEffect(() => {
    document.title =
      (record?.name || title || "Enterprise Explorer") + " · Atlas";
  }, [hash]);
  const HeadingIcon =
    (platform && platformIcons[id]) ||
    sections.flatMap(([, ...a]) => a).find(([name]) => name === title)?.[1] ||
    Box;
  const quick = Object.keys(platformIcons).filter(
    (p) => items["Platform/" + p],
  );
  const componentCount = (n: number) =>
    n + (n === 1 ? " component" : " components");
  const summary = platform
    ? [
        apps.length + (apps.length === 1 ? " application" : " applications"),
        componentCount(
          children(key).length +
            apps.reduce((n, k) => n + children(k).length, 0),
        ),
      ]
    : app
      ? [componentCount(children(key).length)]
      : [
          policy && record?.lifecycle?.status,
          record?.metadata?.classification,
          record?.metadata?.provider,
        ];
  return (
    <div
      className="ex atlas"
      data-nav={sidebar}
      onClick={(e) => {
        if (small() && (e.target as Element).closest("a")) show(false);
        if (innerWidth <= 1130 && (e.target as Element).closest(".rail a"))
          expand(false);
      }}
    >
      {finding && <FindEntity close={() => find(false)} />}
      {sidebar && (
        <>
          <button
            className="rail-shade"
            aria-label="Dismiss navigation"
            onClick={() => expand(false)}
          />
          <div
            className="rail"
            role="navigation"
            aria-label="Entity directories"
          >
            <a href="#entities/Platforms" className="atlas-logo">
              <Boxes />
              Atlas
            </a>

            <button
              className="rail-find"
              aria-label="Find an entity"
              onClick={() => find(true)}
            >
              <Search />
              Find entity
              <kbd>{navigator.platform.includes("Mac") ? "⌘" : "Ctrl "}K</kbd>
            </button>
            <div className="rail-section">Quick access</div>
            {quick.map((p) => {
              const P = platformIcons[p];
              return (
                <a
                  key={p}
                  href={entityPath("Platform/" + p)}
                  className="rail-pin"
                  aria-current={platform && p === id}
                >
                  <P />
                  {items["Platform/" + p].name}
                </a>
              );
            })}
            <a href="#data/records" aria-current={root === "#data"}>
              <Database />
              Data Explorer
            </a>
            {sections.map(([group, ...entries]) => (
              <div key={group}>
                <div className="rail-section">{group}</div>
                {entries.map(([name, I]) => (
                  <a
                    key={name}
                    href={directory(name)}
                    aria-current={title === name}
                  >
                    <I />
                    {name}
                  </a>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
      <div className="desk">
        {root === "#data" ? (
          <DataExplorer hash={hash} expand={controls.expand} />
        ) : title === "Blueprints" ? (
          <BlueprintPerspectives {...controls} />
        ) : title === "Contracts" && id ? (
          <ContractDetail {...controls} />
        ) : (
          <>
            <div className="crumbs" role="navigation" aria-label="Breadcrumbs">
              <button
                aria-label="Toggle navigation"
                aria-expanded={sidebar}
                onClick={controls.expand}
              >
                <PanelLeft />
              </button>
              <div className="trail">
                {id ? (
                  <>
                    <a href={directory(title)}>{title}</a>
                    {parents.map((parent) => (
                      <span key={parent.key}>
                        <ChevronRight />
                        <a href={entityPath(parent.key)}>{parent.name}</a>
                      </span>
                    ))}
                  </>
                ) : (
                  <span>Enterprise Explorer</span>
                )}
                <ChevronRight />
                <strong>{record?.name || title}</strong>
              </div>
              {record && tab !== "roadmap" && (
                <button
                  aria-label="Toggle inspector"
                  aria-expanded={open}
                  onClick={() => show(!open)}
                >
                  <PanelRight />
                </button>
              )}
            </div>
            {!id && kinds[title] ? (
              <>
                <div className="page-title">
                  <h1>{title}</h1>
                </div>
                <Directory key={title} title={title} />
              </>
            ) : !record ? (
              <div className="ex-canvas">
                <h2>Record unavailable</h2>
                <a href="#entities/Platforms">Browse platforms</a>
              </div>
            ) : (
              <>
                <div className="page-title">
                  <div className="title-mark">
                    <HeadingIcon />
                  </div>
                  <div className="ex-title">
                    <h1>{record.name}</h1>
                    <p>
                      {[record.kind, ...summary].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {policy && (
                    <label className="pin-picker">
                      <GitBranch />
                      <select
                        aria-label="Policy version"
                        value={revision}
                        onChange={(e) =>
                          (location.hash = entityPath(
                            "Policy/" + id + "/" + e.target.value,
                            tab,
                          ))
                        }
                      >
                        {decisionData.records
                          .filter((r) => r.kind === "Policy" && r.id === id)
                          .map((r) => (
                            <option key={r.key} value={r.version}>
                              v{r.version}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                </div>
                <Perspectives>
                  {Object.entries(tabs).map(([v, label]) => (
                    <a
                      key={v}
                      href={entityPath(key, v)}
                      aria-current={tab === v ? "page" : undefined}
                    >
                      {label}
                    </a>
                  ))}
                </Perspectives>
                {tab === "roadmap" ? (
                  <EmbeddedRoadmap subject={key} hash={hash} />
                ) : (
                  <div className="ex-body">
                    <div
                      className={"ex-canvas" + (map ? " is-map" : "")}
                      key={path}
                    >
                      {map ? (
                        <Maps
                          subject={key}
                          view={tab}
                          selected={selection}
                          onSelect={select}
                        />
                      ) : (
                        <Inventory
                          subject={key}
                          view={tab}
                          selected={selection}
                          onSelect={select}
                        />
                      )}
                    </div>
                    {open && (
                      <Inspector
                        subject={key}
                        selected={selection}
                        close={() => show(false)}
                      />
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Explorer />);
