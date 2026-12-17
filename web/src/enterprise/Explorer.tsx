import { orderContractKey } from "./orders-model";
import { useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  Diamond,
  Search,
  Boxes,
  Box,
  Layers,
  ArrowRight,
  ArrowLeft,
  Check,
  ChevronRight,
  PanelRight,
  PanelLeft,
  Route,
  GitBranch,
  Landmark,
  ShoppingBag,
  ChevronDown,
  FileCode2,
  Package,
  X,
} from "lucide-react";
import { workspace } from "./start";
import { DataExplorer } from "./DataExplorer";
import { Database } from "lucide-react";
import { EntityDesk } from "./Entity";
import { Icon, Orders } from "./Orders";
import { BankingPreview, bankingFocus, isBankingView } from "./BankingPreview";
import { ObjectDetail } from "./ObjectDetail";
import { Information } from "./Information";
import { Maps } from "./Maps";
import { Workflow } from "./Workflow";
import { FindEntity } from "./FindEntity";
import { BlueprintRecord, approvalLabel } from "./BlueprintRecord";
import { Inspector } from "./Inspector";
import { ContractImpact } from "./ContractImpact";
import { LinkedContracts } from "./LinkedContracts";
import {
  Records,
  Directory,
  sections,
  searchSections,
  directory,
} from "./Directory";
import { journey } from "./tour";
import {
  applications,
  services,
  catalog,
  platforms,
  preferred,
  type Platform,
} from "./explorer-model";
import {
  objectUrl,
  resolveRoute,
  perspectives,
  entityLink,
  platformPath,
  platformIDs,
  activity,
  blueprintId,
} from "./navigation";
import "./explorer.css";
import "./shell.css";

function pinsFromSession() {
  try {
    return JSON.parse(sessionStorage.getItem("atlas.pins") || "{}");
  } catch {
    return {};
  }
}
function readHash() {
  const legacy = location.hash;
  if (/^#records\/ArchitectureContract(\/|$)/.test(legacy))
    history.replaceState(
      history.state,
      "",
      legacy.replace("ArchitectureContract", "Contract"),
    );
  if (legacy === "#entities/Shared%20resources")
    history.replaceState(history.state, "", directory("Products"));
  if (/^#(banking|ecommerce)\/[^/]+\/[^/]+\/[^/]+\/contract\/?$/.test(legacy)) {
    const ctx = resolveRoute(legacy);
    const source = workspace.contractStates[ctx.appId + "/" + ctx.app.snapshot];
    if (source) {
      const realization = source.components[ctx.part.key];
      history.replaceState(
        history.state,
        "",
        "#records/" +
          source.contract +
          "/Architecture/Definition/" +
          source.state +
          (realization ? "/" + realization : ""),
      );
    }
  }
  if (location.hash === "#entities/Cores")
    history.replaceState(history.state, "", directory("Products"));
  if (
    location.hash === "#entities/Services" ||
    location.hash === "#entities/Capabilities"
  )
    history.replaceState(
      history.state,
      "",
      directory(
        location.hash === "#entities/Services"
          ? "Technical capabilities"
          : "Business capabilities",
      ),
    );
  if (
    [
      "#entities/Contracts",
      "#entities/Contracts/",
      "#records/Contract",
    ].includes(location.hash)
  ) {
    history.replaceState(history.state, "", directory("Contracts"));
  }
  return location.hash;
}
function Explorer() {
  const [hash, update] = useState(readHash);
  const [finding, find] = useState(false);
  const [open, show] = useState(innerWidth > 980);
  const [sidebar, expand] = useState(innerWidth > 1130);
  const [pins, remember] = useState<Record<Platform, string>>(() => ({
    ecommerce: "p3",
    banking: "p3",
    ...pinsFromSession(),
  }));
  const [tour, start] = useState<{ steps: string[][]; n: number } | null>(null);
  const [notice, notify] = useState("");
  const dataExplorer =
    hash === "#records" || hash === "#data" || hash.startsWith("#data/");
  const contract = hash.startsWith(directory("Contracts"));
  const records =
    dataExplorer ||
    (hash.startsWith("#records/") && hash !== directory("Contracts"));
  const list = searchSections
    .flatMap(([, ...items]) => items)
    .find(([title]) => directory(title) === hash)?.[0];
  const c = resolveRoute(hash);
  const {
    id,
    pin,
    index,
    appId,
    app,
    apps,
    platformData,
    part,
    route,
    serviceId,
    bp,
  } = c;
  const platformRecord = workspace.platformRecords[id + "/" + pin];
  const bank = id === "banking";
  const objectId = c.objectId;
  const object = objectId
    ? platformData.apps
        .flatMap((a) => activity(c, a).information)
        .find((o) => o.id === objectId)
    : undefined;
  const options = perspectives(c);
  const view = Object.hasOwn(options, c.v)
    ? c.v
    : objectId
      ? "overview"
      : index < 2
        ? "architecture"
        : "overview";
  const current = catalog[blueprintId(c)];
  const family = Object.entries(catalog)
    .filter(([, item]) => item.family === current.family)
    .sort(([, a], [, b]) =>
      b.version.localeCompare(a.version, undefined, { numeric: true }),
    );
  const versions = family.filter(([, item]) => item.id === current.id);
  const variants = [
    ...new Map(family.map(([, item]) => [item.id, item.name])),
  ].sort(
    ([, a], [, b]) =>
      Number(b === current.family) - Number(a === current.family) ||
      a.localeCompare(b),
  );
  function changeBlueprint(variant: string, version: string) {
    const choices = family.filter(([, item]) => item.id === variant);
    const [key] =
      choices.find(([, item]) => item.version === version) ??
      choices.find(([, item]) => item.metadata?.lifecycle === "Published") ??
      choices[0];
    location.hash = route(3, appId, part.key, pin, view, key);
  }
  const title =
    list ||
    (objectId ? object?.name || "Information object unavailable" : "") ||
    [platformData.title, app.name, app.name + " architecture", current.name][
      index
    ];
  const category = ["Platforms", "Applications", "Contracts", "Blueprints"][
    index
  ];
  const [focused, ...tail] = c.selection.split("/");
  const workflow =
    activity(c).workflows.find((f) => f.id === focused) ||
    activity(c).workflows[0];
  const [, refreshRecord] = useState(0);
  const linked =
    !objectId &&
    ((index === 0 && view === "roadmap") ||
      (index === 1 && view === "contracts"));
  const impact =
    index === 3 &&
    view === "consumers" &&
    !tour &&
    (!tail[0] || tail[0] === "blueprint");
  const technical = index >= 2 && view !== "overview" && view !== "approvals";
  const banking = !objectId && !index && bank && isBankingView(view);
  const map = index < 2 && (view === "architecture" || view === "information");
  const selectedId = c.selection.includes(":") ? c.selection : "";
  const selection = objectId
    ? "info:" + objectId
    : view === "capabilities"
      ? selectedId.startsWith("cap:")
        ? selectedId
        : ""
      : map || view === "inventory"
        ? selectedId
        : "";
  const scopePin = (p: Platform) =>
    !records && !list && p === id ? pin : pins[p];
  const orderState = workspace.orderStages[pin];
  const contractKey =
    appId === "orders"
      ? orderContractKey(orderState, c.selection.endsWith("/baseline"))
      : appId;
  const revision = workspace.orderContracts[contractKey]?.revision ?? 1;
  const snapshotLabel =
    appId === "orders"
      ? app.snapshot + " · " + workspace.states[orderState].label
      : app.snapshot;
  const activeList = objectId ? "Information objects" : list || category;
  const selectRoute = (to: string) => {
    show(true);
    location.hash = to;
  };
  const select = (key: string) => {
    if (key && (!open || key !== selection))
      selectRoute(entityLink(c, key, view));
    else {
      if (small()) show(false);
      location.hash = route(index, appId, part.key, pin, view);
    }
  };
  const small = () => innerWidth <= 980;
  useEffect(() => {
    const sync = () => {
      find(false);
      update(readHash());
      if (innerWidth <= 1130) expand(false);
    };
    const escape = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        find(true);
        return;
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
    addEventListener("keydown", escape);
    addEventListener("resize", resize);
    return () => {
      removeEventListener("hashchange", sync);
      removeEventListener("keydown", escape);
      removeEventListener("resize", resize);
    };
  }, []);
  useEffect(() => {
    if (records) return;
    document.title = title + " · Atlas";
    if (!list && pins[id] !== pin) {
      const next = { ...pins, [id]: pin };
      remember(next);
      try {
        sessionStorage.setItem("atlas.pins", JSON.stringify(next));
      } catch {}
    }
  }, [hash]);
  const panel = (title: string, content: ReactNode) => (
    <section className="ex-panel">
      <div className="ex-label">{title}</div>
      {content}
    </section>
  );
  const label = (text: string) => <div className="ex-label">{text}</div>;
  const link = (target: string, text: string) => (
    <a className="ex-more" href={target}>
      {text}
      <ChevronRight />
    </a>
  );
  const connected = app.links.filter(
    ([a, , b]) => a === part.key || b === part.key,
  );
  const nameOf = (k: string) => app.parts.find((p) => p.key === k)?.name || k;
  const activeService = c.v === "service" ? serviceId : undefined;
  const selected = activeService && services[activeService];
  function tabUrl(v: string) {
    if (objectId) return objectUrl(id, pin, objectId, v);
    if (index === 3 && v === "overview")
      return route(3, appId, part.key, pin, v, blueprintId(c));
    if (index === 3 && v !== "overview")
      return route(
        3,
        appId,
        part.key,
        pin,
        v,
        blueprintId(c) +
          "/" +
          (v === "composition" && c.v === "service"
            ? "svc-" + serviceId
            : "blueprint"),
      );
    if (index === 2 && v !== "overview")
      return route(
        index,
        appId,
        part.key,
        pin,
        v,
        ["realization", "configuration", "architecture"].includes(v)
          ? part.key
          : "",
      );
    if (index === 0 && bank && (banking || isBankingView(v)))
      return route(0, appId, part.key, pin, v, bankingFocus(v, c.selection));
    let focus = "";
    if (v === "workflows" && workflow) {
      const match = activity(c).workflows.find((flow) =>
        flow.steps.some(
          (s) =>
            selection === "component:" + s.performer ||
            [...s.produces, ...s.consumes].some(
              (id) => selection === "info:" + id,
            ),
        ),
      );
      focus =
        view === "workflows"
          ? c.selection
          : match
            ? match.id + "/" + selection
            : workflow.id;
    } else if (
      v === "architecture" ||
      v === "information" ||
      v === "inventory"
    ) {
      if (view === "workflows") {
        const k = tail.join("/");
        const step = workflow?.steps.find((s) => s.id === k);
        focus = step
          ? "component:" + step.performer
          : /^(info|component):/.test(k)
            ? k
            : "";
      } else if (/^component:|^app:|^info:/.test(selection)) focus = selection;
    }
    return route(index, appId, part.key, pin, v, focus);
  }
  function changePin(next: string) {
    if (objectId) {
      location.hash = objectUrl(id, next, objectId, view);
      return;
    }
    const a = applications(next)[appId],
      has = a.parts.some((x) => x.key === part.key);
    const fresh = workspace.activities[appId + "/" + a.snapshot];
    let key = has ? part.key : preferred[appId],
      focus = c.selection;
    if (
      !has ||
      (focus.startsWith("info:") &&
        !fresh.information.some((o) => "info:" + o.id === focus)) ||
      (view === "workflows" &&
        !fresh.workflows.some((f) => f.id === focused)) ||
      focus.startsWith("edge:") ||
      (focus.startsWith("group:") &&
        !a.parts.some((p) => "group:" + p.group === focus))
    )
      focus = "";
    if (index === 3 && blueprintId(c) === part.bp)
      focus =
        a.parts.find((p) => p.key === key)!.bp +
        (technical ? "/blueprint" : "");
    if (index === 2 && view === "roadmap") focus = "snapshot";
    const url = route(index, appId, key, next, view, focus);
    notify(c.selection && !focus ? url : "");
    location.hash = url;
  }
  function walkthrough(steps: string[][], n: number) {
    if (n < 0 || n >= steps.length) {
      start(null);
      return;
    }
    start({ steps, n });
    show(!small());
    location.hash = steps[n][1];
  }
  const quickTour = [0, 1, 2, 3, 2, 1, 0].map((i, n) => [
    [
      "Start with " + app.name,
      "Find " + part.name,
      "Check " + part.group + " r" + part.rev,
      "Inspect " + bp.name,
      "Review the bindings",
      "Return to " + app.name,
      "Return to " + platformData.title,
    ][n],
    route(
      i,
      appId,
      part.key,
      pin,
      i < 2 ? "architecture" : i === 2 ? "overview" : "",
      i === 0 ? "app:" + appId : i === 1 ? "component:" + part.key : "",
    ),
  ]);
  function contractPage() {
    const overview = c.selection === "summary";
    return (
      <>
        {panel(
          "Component specifications",
          <div className="ex-rows">
            {app.parts.map((c) => (
              <button
                key={c.key}
                aria-pressed={!overview && part === c}
                onClick={() =>
                  selectRoute(
                    open && !overview && part === c
                      ? route(2, appId, c.key, pin, "overview", "summary")
                      : route(2, appId, c.key, pin, "overview"),
                  )
                }
              >
                <Layers />
                <span>
                  <b>{c.name}</b>
                  <small>
                    {c.group} r{c.rev}
                  </small>
                </span>
                <span className="ex-pin">
                  <Icon name={catalog[c.bp].icon} />
                  <span>
                    {catalog[c.bp].name}
                    <small>v{catalog[c.bp].version}</small>
                  </span>
                </span>
                {!overview && c === part ? <Check /> : <ChevronRight />}
              </button>
            ))}
          </div>,
        )}
        {!overview && (
          <>
            {" "}
            <div className="ex-sub">
              {label(part.name + " · Bindings")}
              {link(route(3), "Open " + bp.name)}
            </div>
            <div className="ex-links">
              {connected.map(([a, x, b, y]) => (
                <div key={a + x}>
                  <span>
                    {nameOf(a)}
                    <small>{x}</small>
                  </span>
                  <div>
                    Binds to
                    <ArrowRight />
                  </div>
                  <span>
                    {nameOf(b)}
                    <small>
                      {y}
                      {b.startsWith("Shared")
                        ? " · Platform " + pin.toUpperCase()
                        : ""}
                    </small>
                  </span>
                </div>
              ))}
            </div>
          </>
        )}{" "}
      </>
    );
  }
  function blueprintPage() {
    if (view === "approvals")
      return (
        <BlueprintRecord
          key={blueprintId(c)}
          id={blueprintId(c)}
          bp={current}
          refresh={() => refreshRecord((n) => n + 1)}
        />
      );
    return (
      <>
        {current.metadata && (
          <a className="bp-overview" href={tabUrl("approvals")}>
            <span>
              <b>{current.metadata.owner}</b> · {current.metadata.lifecycle}
              <br />
              {current.metadata.purpose}
              <br />
              {current.metadata.guidance}
            </span>
            <span>
              View approvals
              <ChevronRight />
            </span>
          </a>
        )}
        {panel(
          "Product resources",
          <div className="ex-services">
            {bp.services.map((s) => (
              <button
                key={s}
                aria-pressed={activeService === s}
                onClick={() =>
                  selectRoute(
                    open && activeService === s
                      ? tabUrl("overview")
                      : route(
                          3,
                          appId,
                          part.key,
                          pin,
                          "service",
                          blueprintId(c) + "/" + s,
                        ),
                  )
                }
              >
                <Icon name={services[s][1]} />
                {services[s][0]}
              </button>
            ))}
          </div>,
        )}
        {selected &&
          panel(
            "Implementation",
            <div className="ex-flow">
              <strong>{current.name}</strong>
              <div>
                Includes
                <ArrowRight />
              </div>
              <strong>{selected[2]}</strong>
            </div>,
          )}
      </>
    );
  }

  const HeadingIcon = objectId
    ? Diamond
    : [bank ? Landmark : ShoppingBag, Box, FileCode2, Package][index];
  const subtitle = objectId
    ? [platformData.title, object?.classification, object?.version]
        .filter(Boolean)
        .join(" · ")
    : [
        [
          platformData.owner === platformData.title
            ? "Platform"
            : platformData.owner,
          platformData.apps.length + " applications",
          platformData.apps.reduce(
            (sum, id) => sum + apps[id].parts.length,
            0,
          ) + " components",
        ].join(" · "),
        [app.owner, app.cap, app.snapshot].join(" · "),
        "Contract · r" + revision + " · " + snapshotLabel,
        [
          current.family,
          current.definition.abstract ? "Abstract" : "Consumable",
          approvalLabel(current),
        ].join(" · "),
      ][index];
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
      {finding && <FindEntity pins={pins} close={() => find(false)} />}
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
            <a
              href={platformPath("ecommerce", pins.ecommerce)}
              className="atlas-logo"
            >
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
            {platformIDs.map((p) => (
              <a
                key={p}
                href={platformPath(p, scopePin(p))}
                className="rail-pin"
                aria-current={!records && !list && p === id}
              >
                {p === "banking" ? <Landmark /> : <ShoppingBag />}
                {platforms[p].title}
              </a>
            ))}

            <a href="#data/records" aria-current={records && !contract}>
              <Database /> Data Explorer
            </a>
            {sections.map(([name, ...items]) => (
              <div key={name}>
                <div className="rail-section">{name}</div>
                {items.map(([title, I]) => (
                  <a
                    key={title}
                    href={directory(title)}
                    aria-current={
                      contract
                        ? title === "Contracts"
                        : !records && activeList === title
                    }
                  >
                    <I />
                    {title}
                  </a>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
      <div className="desk">
        {dataExplorer ? (
          <DataExplorer hash={hash} expand={() => expand(!sidebar)} />
        ) : records ? (
          <EntityDesk
            hash={hash}
            sidebar={sidebar}
            expand={() => expand(!sidebar)}
            open={open}
            show={show}
          />
        ) : (
          <>
            <div className="crumbs" role="navigation" aria-label="Breadcrumbs">
              <button
                onClick={() => expand(!sidebar)}
                aria-expanded={sidebar}
                aria-label="Toggle navigation"
              >
                <PanelLeft />
              </button>
              <div
                className="trail"
                ref={(el) => {
                  if (el) el.scrollLeft = el.scrollWidth;
                }}
              >
                {list ? (
                  <span>Enterprise Explorer</span>
                ) : objectId ? (
                  <a href={directory("Information objects")}>
                    Information objects
                  </a>
                ) : (
                  <>
                    <a
                      href={directory(
                        index === 3 && current !== catalog[part.bp]
                          ? "Blueprints"
                          : "Platforms",
                      )}
                    >
                      {index === 3 && current !== catalog[part.bp]
                        ? "Blueprints"
                        : "Platforms"}
                    </a>
                    {index > 0 &&
                      (index !== 3 || current === catalog[part.bp]) && (
                        <>
                          <ChevronRight />
                          <a href={platformPath(id, pin)}>
                            {platformData.title}
                          </a>
                        </>
                      )}
                    {index > 1 &&
                      (index !== 3 || current === catalog[part.bp]) && (
                        <>
                          <ChevronRight />
                          <a
                            href={route(
                              1,
                              appId,
                              part.key,
                              pin,
                              "architecture",
                              "component:" + part.key,
                            )}
                          >
                            {app.name}
                          </a>
                        </>
                      )}
                    {index === 3 && current === catalog[part.bp] && (
                      <>
                        <ChevronRight />
                        <a href={route(2)}>Contract</a>
                      </>
                    )}
                  </>
                )}
                <ChevronRight />
                {view === "workflows" && workflow ? (
                  <>
                    <a href={route(1)}>{title}</a>
                    <ChevronRight />
                    <b>{workflow.name}</b>
                  </>
                ) : (
                  <b>{title}</b>
                )}
              </div>
              {!sidebar && (
                <button
                  className="compact-find"
                  aria-label="Find an entity"
                  onClick={() => find(true)}
                >
                  <Search />
                </button>
              )}
              {!list && (
                <>
                  <button
                    className="ex-guide"
                    onClick={() =>
                      tour ? start(null) : walkthrough(quickTour, 0)
                    }
                  >
                    <Route />
                    {tour ? "End walkthrough" : "Walk through"}
                  </button>
                  <a
                    className="dx-shortcut"
                    aria-label="Explore snapshot in Data Explorer"
                    title="Explore snapshot in Data Explorer"
                    href={
                      "#data/records?scope=" +
                      encodeURIComponent(
                        JSON.stringify({
                          type: "platform",
                          pins: { [id]: pin },
                        }),
                      )
                    }
                  >
                    <Database />
                  </a>
                  <a
                    className="open-record"
                    href={
                      "#records/" +
                      (objectId
                        ? "InformationObject/" + objectId
                        : view === "workflows" && workflow
                          ? "Workflow/" + workflow.id
                          : index === 3 && tail[0]?.startsWith("product-")
                            ? workspace.serviceDefinitions[serviceId].productRef
                            : index === 3 &&
                                (activeService || /^(core|svc)-/.test(tail[0]))
                              ? workspace.serviceDefinitions[serviceId].ref
                              : [
                                  platformRecord,
                                  app.record,
                                  workspace.contractStates[
                                    appId + "/" + app.snapshot
                                  ]?.contract || "Contract/" + contractKey,
                                  current.record,
                                ][index])
                    }
                  >
                    <FileCode2 /> Record
                  </a>
                  <button
                    aria-label="Toggle inspector"
                    aria-expanded={open}
                    onClick={() => show(!open)}
                  >
                    <PanelRight />
                  </button>
                </>
              )}
            </div>
            {list ? (
              <>
                <div className="page-title">
                  <h1>{contract ? "Contracts" : title}</h1>
                  {!contract && (
                    <small>
                      Current selections · Ecommerce{" "}
                      {pins.ecommerce.toUpperCase()} / Commercial Banking{" "}
                      {pins.banking.toUpperCase()}
                    </small>
                  )}
                </div>
                <Directory key={list} title={list} pins={pins} />
              </>
            ) : (
              <>
                <div className="page-title">
                  <div className="title-mark">
                    <HeadingIcon />
                  </div>
                  <div className="ex-title">
                    <h1>{title}</h1>
                    <p>{subtitle}</p>
                  </div>
                  <label className="pin-picker">
                    <GitBranch />
                    {index === 3 ? (
                      <select
                        aria-label="Blueprint version"
                        value={current.version}
                        onChange={(e) =>
                          changeBlueprint(current.id, e.target.value)
                        }
                      >
                        {versions.map(([key, item]) => (
                          <option key={key} value={item.version}>
                            v{item.version}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <select
                        aria-label="Platform snapshot"
                        value={pin}
                        onChange={(e) => changePin(e.target.value)}
                      >
                        {Object.entries(platformData.states).map(
                          ([k, text]) => (
                            <option key={k} value={k}>
                              {k.toUpperCase()} · {text}
                            </option>
                          ),
                        )}
                      </select>
                    )}
                  </label>
                  <div className="page-actions">
                    {index === 1 && appId === "orders" && !tour && (
                      <button
                        className="oc-guide"
                        onClick={() => walkthrough(journey, 0)}
                      >
                        Walk through Orders
                      </button>
                    )}
                    {!objectId &&
                      index !== 2 &&
                      index !== 1 &&
                      !linked &&
                      !impact && (
                        <a
                          className="jump-contract"
                          href={
                            "#records/" +
                            (index === 0
                              ? platformRecord
                              : index === 1
                                ? app.record
                                : current.record) +
                            "/Contracts"
                          }
                        >
                          Contracts
                          <ArrowRight />
                        </a>
                      )}
                    {index === 3 && (
                      <label className="variant-picker">
                        Variant:
                        <select
                          aria-label="Variant"
                          value={current.id}
                          onChange={(e) =>
                            changeBlueprint(e.target.value, current.version)
                          }
                        >
                          {variants.map(([id, name]) => (
                            <option value={id} key={id}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                </div>
                <div
                  className="perspectives"
                  role="navigation"
                  aria-label="Perspectives"
                  ref={(el) =>
                    el
                      ?.querySelector("[aria-current=page]")
                      ?.scrollIntoView({ block: "nearest", inline: "nearest" })
                  }
                >
                  {Object.entries(options).map(([k, name]) => (
                    <a
                      href={tabUrl(k)}
                      aria-current={view === k ? "page" : undefined}
                      key={k}
                    >
                      {name}
                    </a>
                  ))}
                </div>
                {notice === hash && notice && (
                  <div className="notice" role="status">
                    Previous selection unavailable in this snapshot. Showing{" "}
                    {title}.
                  </div>
                )}
                {tour && (
                  <div className="ex-tour">
                    <b>
                      {tour.n + 1} / {tour.steps.length}
                    </b>
                    <span>{tour.steps[tour.n][0]}</span>
                    {tour.n > 0 && (
                      <button
                        onClick={() => walkthrough(tour.steps, tour.n - 1)}
                      >
                        Previous
                      </button>
                    )}
                    <button
                      className="ex-next"
                      onClick={() => walkthrough(tour.steps, tour.n + 1)}
                    >
                      {tour.n === tour.steps.length - 1 ? "Finish" : "Next"}
                      <ArrowRight />
                    </button>
                  </div>
                )}
                {linked || impact ? (
                  <div className="ex-body">
                    <div className="ex-canvas" key={"canvas-" + hash}>
                      {impact ? (
                        <ContractImpact blueprintKey={current.record} />
                      ) : (
                        <LinkedContracts context={c} />
                      )}
                    </div>
                    {open && (
                      <Inspector
                        c={c}
                        selected={selection}
                        key={hash}
                        close={() => show(false)}
                      />
                    )}
                  </div>
                ) : banking ? (
                  <BankingPreview context={c} shown={open} show={show} />
                ) : technical ? (
                  <Orders
                    scopePin={scopePin}
                    context={c}
                    open={open}
                    show={show}
                  />
                ) : view === "workflows" && workflow ? (
                  <Workflow
                    context={c}
                    selected={tail.join("/")}
                    workflowId={workflow.id}
                    open={open}
                    onOpen={show}
                  />
                ) : (
                  <div className="ex-body">
                    <div
                      className={
                        "ex-canvas" + (objectId || map ? " is-map" : "")
                      }
                      key={
                        id +
                        (objectId || "") +
                        index +
                        (index ? appId : "") +
                        view +
                        pin
                      }
                    >
                      {objectId ? (
                        <ObjectDetail c={c} object={object} view={view} />
                      ) : index === 1 && view === "information" ? (
                        <Information
                          c={c}
                          selected={selection}
                          onSelect={select}
                        />
                      ) : map ? (
                        <Maps
                          context={c}
                          view={view}
                          selected={selection}
                          onSelect={select}
                        />
                      ) : index === 2 ? (
                        contractPage()
                      ) : index === 3 ? (
                        blueprintPage()
                      ) : (
                        <Records c={c} view={view} onSelect={select} />
                      )}
                    </div>
                    {open && (!objectId || object) && (
                      <Inspector
                        c={c}
                        selected={selection}
                        key={hash}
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
