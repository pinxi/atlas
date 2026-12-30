import { useState, useEffect } from "react";
import { flushSync } from "react-dom";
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
  ListChecks,
  PanelLeft,
  PanelRight,
  ChevronRight,
  Box,
} from "lucide-react";
import { byPreference } from "./blueprint-catalog";
import { items, decisionData, workspace } from "./start";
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
import { TaskPanel, Tasks } from "./Tasks";
import { ChatPanel, ChatToggle } from "./ChatPanel";
import { continueChat, linked, takeLink } from "./chat";
import { openWork, type Workspace } from "./work";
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

const focusChat = () =>
  (document.querySelector<HTMLElement>(".chat textarea") || document.querySelector<HTMLElement>(".chat"))?.focus();
const focusChatToggle = () => document.querySelector<HTMLElement>(".chat-toggle")?.focus();

let shown: string | undefined;
function readHash() {
  takeLink(shown);
  const next = canonical(location.hash);
  if (next !== location.hash) history.replaceState(history.state, "", next);
  return (shown = next);
}
function Explorer() {
  const [hash, update] = useState(readHash);
  const [finding, find] = useState(false);
  const [inspecting, inspect] = useState(innerWidth > 980);
  const [compact, setCompact] = useState(innerWidth <= 980);
  const [directoryTasks, setDirectoryTasks] = useState(innerWidth > 980);
  const [recordTasks, setRecordTasks] = useState(false);
  const [chat, setChat] = useState(linked);
  const [developer, setDeveloper] = useState<boolean>();
  const [filterPanel, setFilterPanel] = useState<HTMLDivElement | null>(null);
  const [work, setWork] = useState<Workspace>();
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
  const chatOpen = (root === "#entities" || root === "#tasks" || root === "#data") && chat;
  const tasksOpen = root === "#entities" && !chat && (id ? recordTasks : directoryTasks);
  const preferred = title === "Blueprints" && id && !revision
    ? Object.values(workspace.catalog).filter((bp) => bp.id === id).sort(byPreference)[0]?.version : revision;
  const scope = root === "#data" ? selection
    : app && children(key).includes(selection) ? selection
    : title === "Contracts" || title === "Blueprints" ? key + "/" + preferred : key;
  const opened = root === "#tasks" ? openWork(hash, work) : undefined;
  const item = opened && !opened.missing ? opened.task || opened.objective : undefined;
  // Each objective has its own notes, so a task has a separate chat under each one.
  const itemChat = item && (opened?.task && opened.objective ? opened.objective.id + "/" + item.id : item.id);
  const open = inspecting && !tasksOpen && !chatOpen;
  const show = (visible: boolean) => {
    if (visible) {
      setRecordTasks(false);
      setChat(false);
    }
    inspect(visible);
  };
  function toggleTasks(visible: boolean) {
    setChat(false);
    if (id) setRecordTasks(visible);
    else setDirectoryTasks(visible);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(
      visible ? ".task-panel" : ".task-toggle",
    )?.focus());
  }
  function toggleChat(visible: boolean) {
    flushSync(() => {
      setChat(visible);
      setRecordTasks(false);
      setDirectoryTasks(false);
    });
    if (visible) focusChat();
    else focusChatToggle();
  }
  const chatToggle = !chatOpen && <ChatToggle local={hash === "#tasks/backlog"} open={() => toggleChat(true)} />;
  const taskToggle = (
    <>
      {chatToggle}
      {!tasksOpen && (
        <button className="task-toggle" aria-label="Open task manager" onClick={() => toggleTasks(true)}>
          <ListChecks />Tasks
        </button>
      )}
    </>
  );
  const controls = { hash, open, show, taskToggle, expand: () => expand(!sidebar) };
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
      const connecting = location.hash.startsWith("#chat=");
      update(readHash());
      setDeveloper(undefined);
      setRecordTasks(false);
      if (small()) setDirectoryTasks(false);
      if (connecting) {
        flushSync(() => setChat(true));
        focusChat();
      } else if (small()) {
        // A link followed from the overlay shows the page it points to.
        const within = document.activeElement?.closest(".chat");
        flushSync(() => setChat(false));
        if (within) focusChatToggle();
      }
      if (innerWidth <= 1130) expand(false);
    };
    const keydown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        find(true);
      }
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("dialog[open]")) {
        if (innerWidth <= 1130) expand(false);
        show(false);
      }
    };
    const resize = () => {
      expand(innerWidth > 1130);
      inspect(!small());
    };
    const width = matchMedia("(max-width: 980px)");
    const changeLayout = () => {
      setCompact(width.matches);
      if (!document.querySelector(".work-editor[open]")) setDirectoryTasks(!width.matches);
    };
    if (linked) focusChat();
    width.addEventListener("change", changeLayout);
    addEventListener("hashchange", sync);
    addEventListener("keydown", keydown);
    addEventListener("resize", resize);
    return () => {
      width.removeEventListener("change", changeLayout);
      removeEventListener("hashchange", sync);
      removeEventListener("keydown", keydown);
      removeEventListener("resize", resize);
    };
  }, []);
  useEffect(() => {
    document.title =
      (root === "#tasks" ? "Tasks" : record?.name || title || "Enterprise Explorer") + " · Atlas";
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
      onKeyDown={(e) => {
        if ((tasksOpen || chatOpen) && e.key === "Escape" && !document.querySelector("dialog[open]") &&
            (compact || (e.target as Element).closest(".task-panel, .chat"))) {
          e.preventDefault();
          if (chatOpen) toggleChat(false);
          else toggleTasks(false);
        }
      }}
      onClick={(e) => {
        if (small() && (e.target as Element).closest("a")) show(false);
        // A link to the page under the overlay changes no address, so close the chat to show it.
        if (chatOpen && compact && (e.target as Element).closest(".chat a")?.getAttribute("href") === location.hash) toggleChat(false);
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
            <a href="#tasks" aria-current={root === "#tasks"}>
              <ListChecks />
              Tasks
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
      <div className="desk" inert={compact && (tasksOpen || chatOpen)}>
        {root === "#tasks" ? (
          <Tasks hash={hash} filterPanel={filterPanel} expand={controls.expand} chatToggle={chatToggle} report={setWork}
            resume={(item, run) => {
              setDeveloper(true);
              continueChat(itemChat || item.id, run);
              toggleChat(true);
            }} />
        ) : root === "#data" ? (
          <DataExplorer hash={hash} chatToggle={chatToggle} expand={controls.expand} />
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
              {taskToggle}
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
      {tasksOpen && (
        <>
          {compact && <button className="task-shade" aria-label="Dismiss task manager"
            tabIndex={-1} onClick={() => toggleTasks(false)} />}
          <TaskPanel close={() => toggleTasks(false)} />
        </>
      )}
      {chatOpen && (
        <>
          {compact && <button className="task-shade" aria-label="Dismiss chat"
            tabIndex={-1} onClick={() => toggleChat(false)} />}
          <ChatPanel developer={developer ?? !!itemChat} setDeveloper={setDeveloper}
            filterPanel={hash === "#tasks/backlog" ? setFilterPanel : undefined}
            scope={itemChat ? itemChat : Object.hasOwn(items, scope) ? scope : undefined} item={item} work={work}
            hint={root === "#tasks" ? "Open a task or objective to ask about it."
              : root === "#data" ? "Select a catalog record in Data Explorer to ask about it."
              : "Open a record, such as a platform or application, to ask about it."}
            close={() => toggleChat(false)} />
        </>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Explorer />);
