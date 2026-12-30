import { createPortal } from "react-dom";
import { BacklogChat, type Filters } from "./BacklogChat";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertCircle, ArrowRight, ArrowUpRight, ChevronRight, ListChecks, PanelLeft, Pencil,
  Plus, RefreshCw, Target, X,
} from "lucide-react";
import { items } from "./start";
import { entityPath, nameOf } from "./entity-path";
import { Perspectives } from "./Perspectives";
import { WorkEditor, type Edit } from "./WorkEditor";
import { Overview } from "./Overview";
import { Runs, type SavedRun } from "./Runs";
import { openWork, readWork, statuses, workPath, workSaved, type Work, type Workspace } from "./work";
import { RecordedWorkspace, WorkspaceSummary, workspaceRef } from "./RecordedWorkspace";
import "./tasks.css";

const taskPath = (id: string, objective?: Work) =>
  objective ? workPath(objective.id) + "/" + id : workPath(id);
const linked = (objective: Work, id: string) =>
  objective.links.find((link) => link.taskId === id);
const closed = (item: Work) => ["Done", "Cancelled"].includes(item.status);
/** An open task that has not started is Waiting while a prerequisite is unfinished. */
const waitingFor = (item: Work, tasks: Work[]) => item.dependsOn.filter((id) =>
  tasks.find((t) => t.id === id)?.status !== "Done");
const starts = ["Waiting", "Not started"];
const hasStatus = (item: Work, status: string, tasks: Work[]) =>
  status === "Active" ? !closed(item)
    : starts.includes(status) ? ["Backlog", "Ready"].includes(item.status) &&
      (waitingFor(item, tasks).length > 0) === (status === "Waiting")
    : item.status === status;
const attention = ["Blocked", "In progress", "Verification", "Ready", "Backlog", "Done", "Cancelled"];
const priorities = ["High", "Normal", "Low"];
const byAttention = (a: Work, b: Work) =>
  attention.indexOf(a.status) - attention.indexOf(b.status) ||
  priorities.indexOf(a.priority) - priorities.indexOf(b.priority) ||
  a.id.localeCompare(b.id, undefined, { numeric: true });

function State({ item }: { item: Work }) {
  return <span className="work-state" data-status={item.status}>{item.status}</span>;
}

function Progress({ tasks }: { tasks: Work[] }) {
  const done = tasks.filter((task) => task.status === "Done").length;
  return (
    <div className="work-progress">
      <progress max={tasks.length || 1} value={done} aria-label="Tasks completed" />
      {tasks.length ? done + " of " + tasks.length + (tasks.length === 1 ? " task done" : " tasks done") : "No linked tasks"}
    </div>
  );
}

function TaskRow({ item, objective, data }: { item: Work; objective?: Work; data: Workspace }) {
  const pin = objective && linked(objective, item.id);
  const waiting = waitingFor(item, data.tasks);
  const uses = data.objectives.filter((o) => linked(o, item.id)).length;
  return (
    <a className="work-row" href={taskPath(item.id, objective)}>
      <div>
        <small>{item.id} · {item.team} · {pin ? "Evidence v" + pin.version
          : uses ? uses + (uses === 1 ? " objective" : " objectives") : "Standalone"}</small>
        <strong>{item.title}</strong>
        <WorkspaceSummary refs={item.refs} />
        {waiting.length > 0 && <small>Waiting for {waiting.join(", ")}</small>}
        {item.blocker && <span className="work-warning"><AlertCircle />{item.blocker}</span>}
      </div>
      <span>{item.owner || "Unassigned"}</span>
      <span data-priority={item.priority}>{item.priority} priority</span>
      <State item={item} />
      <ChevronRight />
    </a>
  );
}

function WorkList({ data, backlog, filterPanel }: { data: Workspace; backlog: boolean; filterPanel: HTMLDivElement | null }) {
  const clear = { query: "", team: "", owner: "", priority: "", status: "" };
  const [filters, setFilters] = useState<typeof clear>(() => ({
    ...clear, status: backlog ? "" : "Active", ...history.state?.workFilters,
  }));
  const [undo, setUndo] = useState<Filters>();
  function change(patch: Partial<typeof clear>) {
    const next = { ...filters, ...patch };
    history.replaceState({ ...history.state, workFilters: next }, "");
    setFilters(next);
    setUndo(undefined);
  }
  const list = backlog ? data.tasks : data.objectives;
  const owners = [...new Set(list.map((w) => w.owner || "Unassigned"))].sort();
  function matching({ query, team, owner, priority, status }: Filters) {
    const search = query.trim().toLowerCase();
    return list.filter((item) =>
      (!team || item.team === team) &&
      (!priority || item.priority === priority) &&
      (!owner || (item.owner || "Unassigned") === owner) &&
      (!status || hasStatus(item, status, data.tasks)) &&
      (backlog && search.startsWith("class:")
        ? item.refs.some((ref) => ref.toLowerCase() === search)
        : [item.title, item.id, ...item.refs].join(" ").toLowerCase().includes(search)));
  }
  const shown = matching(filters);
  function fields({ query, team, owner, priority, status }: Filters, change: (patch: Partial<Filters>) => void, preview = false) {
    return (
      <div className={preview ? "proposal-fields" : "work-filters"}>
        <input aria-label={preview ? "Proposed text" : "Search work"} type="search" value={query} onChange={(e) => change({ query: e.target.value })}
          placeholder={backlog ? "Title, ID, reference or class:Agent" : "Search title, ID or catalog reference"} />
        <select aria-label={preview ? "Proposed team" : "Filter by team"} value={team} onChange={(e) => change({ team: e.target.value })}>
          <option value="">Both teams</option><option>Architecture</option><option>Development</option>
        </select>
        <select aria-label={preview ? "Proposed owner" : "Filter by owner"} value={owner} onChange={(e) => change({ owner: e.target.value })}>
          <option value="">All owners</option>
          {owners.map((value) => <option key={value}>{value}</option>)}
        </select>
        <select aria-label={preview ? "Proposed priority" : "Filter by priority"} value={priority} onChange={(e) => change({ priority: e.target.value })}>
          <option value="">All priorities</option><option>High</option><option>Normal</option><option>Low</option>
        </select>
        <select aria-label={preview ? "Proposed status" : "Filter by status"} value={status} onChange={(e) => change({ status: e.target.value })}>
          <option value="">All statuses</option>
          <option value="Active">Active</option>
          {statuses.map((value) => <option key={value}>{value}</option>)}
          {backlog && starts.map((value) => <option key={value}>{value}</option>)}
        </select>
      </div>
    );
  }
  return (
    <>
      {fields(filters, change)}
      {backlog && <div className="work-count" role="status">
        {shown.length} of {list.length} tasks
        {undo && <button onClick={() => change(undo)}>Undo filters</button>}
      </div>}
      {backlog && filterPanel && createPortal(
        <BacklogChat owners={owners} statuses={["Active", ...statuses, ...starts]} priorities={priorities}
          fields={fields} count={(draft) => matching(draft).length} current={filters} undo={undo}
          apply={(draft) => { change(draft); setUndo(filters); }} restore={() => undo && change(undo)} />,
        filterPanel,
      )}
      {!shown.length ? (
        <div className="work-empty">
          {backlog ? <ListChecks /> : <Target />}
          <h2>{list.length ? "No matching work" : backlog ? "No tasks yet" : "No objectives yet"}</h2>
          {list.length ? <button onClick={() => change(clear)}>Show all</button>
            : <p>{backlog ? "Create a task now and link it to an objective later."
              : "Create an objective to track the outcome, evidence and next action."}</p>}
        </div>
      ) : backlog ? (
        <div className="work-list">{shown.map((item) => <TaskRow key={item.id} item={item} data={data} />)}</div>
      ) : (
        <div className="work-objectives">
          {shown.map((item) => {
            const tasks = data.tasks.filter((task) => linked(item, task.id));
            const blockers = tasks.filter((task) => task.status === "Blocked");
            return (
              <a key={item.id} className="work-objective" href={workPath(item.id)}>
                <div className="work-between">
                  <small>{item.id} · {item.team}</small><State item={item} />
                </div>
                <strong>{item.title}</strong>
                <span>{item.owner || "Unassigned"} · {item.priority} priority</span>
                <Progress tasks={tasks} />
                {item.blocker && <span className="work-warning"><AlertCircle />{item.blocker}</span>}
                {blockers.length > 0 && <span className="work-warning"><AlertCircle />Blocked tasks · {blockers.map((t) => t.id).join(", ")}</span>}
                <div className="work-between work-next">
                  <div><small>Next action</small>{item.nextAction || "No next action"}</div>
                  <ArrowRight />
                </div>
              </a>
            );
          })}
        </div>
      )}
    </>
  );
}

function History({ data, id }: { data: Workspace; id: string }) {
  return (
    <section className="work-history">
      <h3>Activity</h3>
      {data.activity.filter((a) => a.item.id === id).map((event) => {
        const requested = [event.requestedProvider, event.requestedModel, event.requestedEffort].filter(Boolean).join(" · ");
        const actual = [event.provider, event.model, event.effort].filter(Boolean).join(" · ");
        return (
          <details key={event.requestId}>
            <summary>
              v{event.item.version} · {event.actor} · {event.item.status}
              <small>{new Date(event.at).toLocaleString()}</small>
            </summary>
            {event.summary && <p>{event.summary}</p>}
            {event.runId && <p>Run · {event.runId}</p>}
            {requested && <p>Requested · {requested}</p>}
            {(requested || actual) && <p>Reported · {actual || "Unverified"}</p>}
            <p>{event.item.title} · {event.item.priority} priority · {event.item.owner || "Unassigned"}</p>
            {event.item.criteria && <p>Criteria · {event.item.criteria}</p>}
            {event.item.evidence && <p>Evidence · {event.item.evidence}</p>}
            {event.item.blocker && <p>Blocker · {event.item.blocker}</p>}
            {event.item.nextAction && <p>Next action · {event.item.nextAction}</p>}
            {event.item.refs.length > 0 && <p>References · {event.item.refs.join(", ")}</p>}
            {event.item.dependsOn.length > 0 && <p>Depends on · {event.item.dependsOn.join(", ")}</p>}
            {event.item.links.map((link) => <p key={link.taskId}>{link.taskId} · v{link.version}</p>)}
          </details>
        );
      })}
    </section>
  );
}

function Evidence({ task, objective, data }: { task: Work; objective?: Work; data: Workspace }) {
  const objectives = data.objectives.filter((o) => linked(o, task.id));
  const pin = objective && linked(objective, task.id);
  const snapshot = pin && data.activity.find((a) =>
    a.item.id === task.id && a.item.version === pin.version)?.item;
  return (
    <>
      <h3>Linked objectives</h3>
      <div className="work-links">
        {objectives.map((o) => (
          <a key={o.id} href={taskPath(task.id, o)}
            aria-current={o.id === objective?.id ? "page" : undefined}>
            <span className="work-between"><small>{o.id}</small><State item={o} /></span>
            {o.title}
            <small>Evidence v{linked(o, task.id)?.version}</small>
          </a>
        ))}
        {!objectives.length && <p>Edit an objective to link this task.</p>}
      </div>
      {objective && pin && (
        <section className="work-evidence" aria-label="Objective evidence" aria-live="polite">
          <div className="work-between">
            <strong>{objective.id} · Evidence v{pin.version}</strong>
            <a href={workPath(objective.id)}>Open objective <ArrowRight /></a>
          </div>
          <small>Objective criteria</small>{objective.criteria || "No criteria recorded"}
          {snapshot?.criteria && <><small>Task criteria at v{pin.version}</small>{snapshot.criteria}</>}
          <small>Task evidence at v{pin.version}</small>
          {snapshot ? snapshot.evidence || "No evidence recorded" : "Evidence unavailable"}
          {!!snapshot?.refs.length && <><small>References at v{pin.version}</small>{snapshot.refs.join(", ")}</>}
          {pin.version !== task.version && <p>Current task is v{task.version}. Edit the objective to update its evidence.</p>}
        </section>
      )}
    </>
  );
}

function WorkDetail({ data, objective, task, edit, resume }: {
  data: Workspace; objective?: Work; task?: Work; edit: (target: Edit) => void;
  resume: (item: Work, run: SavedRun) => void;
}) {
  const item = task || objective!;
  const refs = task ? item.refs.filter((key) => !workspaceRef(key)) : item.refs;
  const related = data.tasks.filter((t) =>
    task ? task.dependsOn.includes(t.id) : linked(item, t.id));
  return (
    <div className="work-detail">
      <div>
        <div className="work-between">
          <span className="ex-label">{item.id} · v{item.version}</span>
          <button onClick={() => edit({ kind: task ? "task" : "objective", item })}>
            <Pencil />Edit {task ? "task" : "objective"}
          </button>
        </div>
        <h2>{item.title}</h2>
        <div className="work-meta">
          <State item={item} />{item.team} · {item.owner || "Unassigned"} · {item.priority} priority
        </div>
        {task && <RecordedWorkspace key={task.id} id={task.id} refs={task.refs} />}
        {item.description && <p>{item.description}</p>}
        {item.blocker && <p className="work-warning"><AlertCircle />{item.blocker}</p>}
        {item.nextAction && <p><strong>Next action</strong> · {item.nextAction}</p>}
        <h3>Acceptance criteria</h3>
        <p>{item.criteria || "No criteria recorded"}</p>
        <h3>Current evidence</h3>
        <p>{item.evidence || "No evidence recorded"}</p>
        {refs.length > 0 && <>
          <h3>References</h3>
          <div className="work-meta">{refs.map((key) => items[key]
            ? <a key={key} href={entityPath(key)}>{nameOf(key)} <ArrowRight /></a>
            : <span key={key}>{key}</span>)}</div>
        </>}
        <Runs key={item.id} item={item} objective={task && objective?.id} data={data} resume={(run) => resume(item, run)} />
        {task && <Evidence task={task} objective={objective} data={data} />}
        {(!task || related.length > 0) && <>
          <h3>{task ? "Depends on" : "Linked tasks"}</h3>
          {!task && <Progress tasks={related} />}
          {related.length ? <div className="work-list">{related.map((row) =>
            <TaskRow key={row.id} item={row} objective={task ? undefined : objective} data={data} />)}</div>
            : <p>Edit this objective to link tasks from the backlog.</p>}
        </>}
      </div>
      <History id={item.id} data={data} />
    </div>
  );
}

function useWorkspace() {
  const [data, setData] = useState<Workspace>();
  const [error, setError] = useState("");
  const [editor, edit] = useState<Edit>();
  const pending = useRef<AbortController | undefined>(undefined);
  function refresh() {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    readWork(controller.signal).then((work) => {
      if (controller.signal.aborted) return;
      setData(work);
      setError("");
    }).catch((e) => {
      if (!controller.signal.aborted) setError(e.message);
    });
  }
  useEffect(() => {
    refresh();
    const sync = (event: Event) => {
      const work = (event as CustomEvent<Workspace | undefined>).detail;
      if (!work) return refresh();
      pending.current?.abort();
      setData(work);
      setError("");
    };
    window.addEventListener("focus", refresh);
    window.addEventListener(workSaved, sync);
    return () => {
      pending.current?.abort();
      window.removeEventListener("focus", refresh);
      window.removeEventListener(workSaved, sync);
    };
  }, []);
  function saved(work: Workspace) {
    pending.current?.abort();
    setData(work);
    setError("");
    edit(undefined);
  }
  return { data, error, refresh, editor, edit, saved };
}

export function TaskPanel({ close }: { close: () => void }) {
  const { data, error, refresh, editor, edit, saved } = useWorkspace();
  const [kind, setKind] = useState<Edit["kind"]>("task");
  const [active, setActive] = useState(true);
  const tasks = kind === "task";
  const list = (tasks ? data?.tasks : data?.objectives) ?? [];
  const visible = list.filter((item) => !active || !closed(item)).sort(byAttention);
  return (
    <aside className="task-panel" aria-label="Task manager" tabIndex={-1}>
      <div className="task-heading">
        <ListChecks /><h2>Task manager</h2>
        <button aria-label="Refresh tasks" title="Refresh tasks" onClick={refresh}><RefreshCw /></button>
        <button aria-label="Close task manager" title="Close task manager" onClick={close}><X /></button>
      </div>
      <div className="task-switch">
        <button aria-pressed={tasks} onClick={() => setKind("task")}>Tasks</button>
        <button aria-pressed={!tasks} onClick={() => setKind("objective")}>Objectives</button>
      </div>
      <div className="task-actions">
        <select aria-label="Filter work" value={active ? "open" : "all"}
          onChange={(e) => setActive(e.target.value === "open")}>
          <option value="open">Open</option>
          <option value="all">All statuses</option>
        </select>
        <button className="primary" disabled={!data} onClick={() => edit({ kind })}>
          <Plus />New {kind}
        </button>
      </div>
      <div className="task-items" key={kind}>
        {error && <p role="alert">{error}</p>}
        {!data ? !error && <p>Loading tasks…</p> : !visible.length ? (
          <p>{list.length ? "No open " + kind + "s." : "No " + kind + "s yet."}</p>
        ) : visible.flatMap((item, i) => [
          item.status !== visible[i - 1]?.status && (
            <h3 key={item.status}>
              <State item={item} />{visible.filter((w) => w.status === item.status).length}
            </h3>
          ),
          <div key={item.id} className="task-item">
            <div>
              <small>{item.id}</small>
              {item.priority === "High" && <small data-priority="High">High priority</small>}
              <button aria-label={"Edit " + item.id} title={"Edit " + kind}
                onClick={() => edit({ kind, item })}><Pencil /></button>
            </div>
            <a href={workPath(item.id)}>{item.title}</a>
            <small>{item.team} · {item.owner || "Unassigned"}</small>
            {tasks && <WorkspaceSummary refs={item.refs} />}
            {item.blocker && <p className="work-warning"><AlertCircle />{item.blocker}</p>}
          </div>,
        ])}
      </div>
      <a className="task-expand" href={tasks ? "#tasks/backlog" : "#tasks/objectives"}>
        Open {tasks ? "backlog" : "objectives"} <ArrowUpRight />
      </a>
      {editor && data && <WorkEditor edit={editor} data={data} close={() => edit(undefined)}
        saved={(work, id) => {
          saved(work);
          const item = (tasks ? work.tasks : work.objectives).find((w) => w.id === id);
          if (item && closed(item)) setActive(false);
          // A new status or priority can move the card, which drops the focus it had.
          if (editor.item) requestAnimationFrame(() => document.querySelector<HTMLElement>(
            '.task-panel [aria-label="Edit ' + id + '"]',
          )?.focus());
        }} />}
    </aside>
  );
}

export function Tasks({ hash, expand, chatToggle, report, resume, filterPanel }: {
  hash: string; expand: () => void; chatToggle: ReactNode; filterPanel: HTMLDivElement | null;
  report: (work: Workspace) => void; resume: (item: Work, run: SavedRun) => void;
}) {
  const { data, error, refresh, editor, edit, saved } = useWorkspace();
  useEffect(() => edit(undefined), [hash]);
  // The chat beside this page needs the open item.
  useEffect(() => { if (data) report(data); }, [data]);
  const { overview, backlog, objective, task, missing } = openWork(hash, data);
  function showTasks(status: string) {
    history.pushState({ workFilters: { status } }, "", "#tasks/backlog");
    dispatchEvent(new HashChangeEvent("hashchange"));
  }
  function openSaved(work: Workspace, id: string) {
    saved(work);
    if (editor && !editor.item) {
      location.hash = workPath(id);
    }
  }
  return (
    <>
      <div className="crumbs" role="navigation" aria-label="Breadcrumbs">
        <button aria-label="Toggle navigation" onClick={expand}><PanelLeft /></button>
        <div className="trail">
          <span>Enterprise Explorer</span><ChevronRight /><a href="#tasks">Tasks</a>
          {!overview && <><ChevronRight />{backlog ? <a href="#tasks/backlog">Backlog</a> : <a href="#tasks/objectives">Objectives</a>}</>}
          {objective && <><ChevronRight /><a href={workPath(objective.id)}>{objective.id}</a></>}
          {task && <><ChevronRight /><strong>{task.id}</strong></>}
        </div>
        <button className="work-refresh" aria-label="Refresh tasks" onClick={refresh}><RefreshCw /></button>
        {chatToggle}
      </div>
      <div className="page-title">
        <div className="title-mark"><ListChecks /></div>
        <h1>Tasks</h1>
        <div className="page-actions">
          <button disabled={!data} onClick={() => edit({ kind: "task" })}><Plus />New task</button>
          <button className="primary" disabled={!data} onClick={() => edit({ kind: "objective" })}><Plus />New objective</button>
        </div>
      </div>
      <Perspectives>
        <a href="#tasks" aria-current={overview ? "page" : undefined}>Overview</a>
        <a href="#tasks/objectives" aria-current={!overview && !backlog ? "page" : undefined}>Objectives</a>
        <a href="#tasks/backlog" aria-current={backlog ? "page" : undefined}>Backlog</a>
      </Perspectives>
      <div className="work-view" key={hash}>
        {error && <p role="alert">{error}</p>}
        {!data ? !error && <p>Loading tasks…</p> : missing ? <p>This work item or link is unavailable.</p>
          : objective || task ? <WorkDetail data={data} objective={objective} task={task} edit={edit} resume={resume} />
          : overview ? <Overview work={data} filter={showTasks} />
          : <WorkList data={data} backlog={backlog} filterPanel={filterPanel} />}
      </div>
      {editor && data && <WorkEditor edit={editor} data={data} close={() => edit(undefined)} saved={openSaved} />}
    </>
  );
}
