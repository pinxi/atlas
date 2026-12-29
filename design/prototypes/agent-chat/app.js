// Clickable design prototype. Nothing here talks to Atlas, Claude or Codex.
(() => {
  const D = window.DATA;
  const work = D.work;
  const statuses = ["Backlog", "Ready", "In progress", "Blocked", "Verification", "Done", "Cancelled"];
  const clear = { query: "", team: "", owner: "", priority: "", status: "" };
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const narrow = () => matchMedia("(max-width: 980px)").matches;

  // lucide icons used by the app shell and the chat
  const paths = {
    boxes: '<path d="M2.97 12.92A2 2 0 0 0 2 14.63v3.24a2 2 0 0 0 .97 1.71l3 1.8a2 2 0 0 0 2.06 0L12 19v-5.5l-5-3-4.03 2.42Z"/><path d="m7 16.5-4.74-2.85M7 16.5l5-3M7 16.5v5.17"/><path d="M12 13.5V19l3.97 2.38a2 2 0 0 0 2.06 0l3-1.8a2 2 0 0 0 .97-1.71v-3.24a2 2 0 0 0-.97-1.71L17 10.5l-5 3Z"/><path d="m17 16.5-5-3M17 16.5l4.74-2.85M17 16.5v5.17"/><path d="M7.97 4.42A2 2 0 0 0 7 6.13v4.37l5 3 5-3V6.13a2 2 0 0 0-.97-1.71l-3-1.8a2 2 0 0 0-2.06 0l-3 1.8ZM12 8 7.26 5.15M12 8l4.74-2.85M12 13.5V8"/>',
    search: '<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>',
    layers: '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83zM2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/>',
    "shopping-bag": '<path d="M16 10a4 4 0 0 1-8 0M3.103 6.034h17.794"/><path d="M3.4 5.467a2 2 0 0 0-.4 1.2V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.667a2 2 0 0 0-.4-1.2l-2-2.667A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8z"/>',
    "chart-no-axes-combined": '<path d="M12 16v5M16 14v7M20 10v11M4 18v3M8 14v7"/><path d="m22 3-8.646 8.646a.5.5 0 0 1-.708 0L9.354 8.354a.5.5 0 0 0-.707 0L2 15"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M16 3.128a4 4 0 0 1 0 7.744M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>',
    landmark: '<path d="M10 18v-7M14 18v-7M18 18v-7M3 22h18M6 18v-7"/><path d="M11.12 2.198a2 2 0 0 1 1.76.006l7.866 3.847c.476.233.31.949-.22.949H3.474c-.53 0-.695-.716-.22-.949z"/>',
    database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5M3 12A9 3 0 0 0 21 12"/>',
    "list-checks": '<path d="m3 17 2 2 4-4M3 7l2 2 4-4M13 6h8M13 12h8M13 18h8"/>',
    "panel-left": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
    "panel-right": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/>',
    "chevron-right": '<path d="m9 18 6-6-6-6"/>',
    "chevron-left": '<path d="m15 18-6-6 6-6"/>',
    package: '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73zM12 22V12M3.29 7 12 12l8.71-5M7.5 4.27l9 5.15"/>',
    box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16ZM3.3 7l8.7 5 8.7-5M12 22V12"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    "refresh-cw": '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5"/>',
    plus: '<path d="M5 12h14M12 5v14"/>',
    pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4"/>',
    "arrow-right": '<path d="M5 12h14M12 5l7 7-7 7"/>',
    "arrow-up-right": '<path d="M7 7h10v10M7 17 17 7"/>',
    "circle-alert": '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
    target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    "message-square": '<path d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"/>',
    "arrow-up": '<path d="m5 12 7-7 7 7M12 19V5"/>',
    square: '<rect width="14" height="14" x="5" y="5" rx="2"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    "loader-circle": '<path d="M21 12a9 9 0 1 1-6.219-8.56"/>',
    unplug: '<path d="m19 5 3-3M2 22l3-3M7.5 13.5 10 11M10.5 16.5 13 14"/><path d="M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4ZM12 6l6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0Z"/>',
    shapes: '<path d="M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z"/><rect x="3" y="14" width="7" height="7" rx="1"/><circle cx="17.5" cy="17.5" r="3.5"/>',
    "book-open": '<path d="M12 7v14M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
    "shield-check": '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1zM9 12l2 2 4-4"/>',
    "file-code-2": '<path d="M4 22h14a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v4M14 2v4a2 2 0 0 0 2 2h4M5 12l-3 3 3 3M9 18l3-3-3-3"/>',
  };
  const icon = (n) => `<svg class="lucide" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[n]}</svg>`;

  /* ---------- state ---------- */
  const S = {
    filters: { backlog: { ...clear }, objectives: { ...clear, status: "Active" } },
    slot: undefined, rail: innerWidth > 1130, helperOff: false, failNext: false,
    panelKind: "task", panelOpen: true, threads: {}, seq: 0,
  };
  let route;

  function parse() {
    const [path, query] = (location.hash || "#entities/Platforms/enterprise-architecture/current/inventory").split("?");
    const params = new URLSearchParams(query);
    const p = path.split("/");
    const r = { path, params, root: p[0] };
    if (p[0] === "#entities" && D.platforms[p[2]]?.apps) {
      r.page = "platform"; r.id = p[2]; r.view = p[4] || "inventory";
      r.scope = { key: "Platform/" + p[2], type: "Platform", name: D.platforms[p[2]].name };
    } else if (p[0] === "#record" && D.records[params.get("key")]) {
      r.page = "record"; r.id = params.get("key");
      r.scope = { key: r.id, type: D.records[r.id].kind, name: D.records[r.id].name };
    } else if (p[0] === "#tasks") {
      r.page = "tasks"; r.backlog = p[1] === "backlog";
      r.objective = work.objectives.find((o) => o.id === p[1]);
      r.task = work.tasks.find((t) => t.id === p[2]);
      r.missing = (p[1] && !r.backlog && !r.objective) || (p[2] && (!r.task || (r.objective && !linked(r.objective, p[2]))));
      const item = r.task || r.objective;
      r.scope = r.missing ? { key: "missing:" + path, type: "Work item", name: "Unavailable" }
        : item ? { key: item.id, type: r.task ? "Task" : "Objective", name: item.id + " " + item.title }
        : r.backlog ? { key: "backlog", type: "Tasks", name: "Backlog" }
        : { key: "objectives", type: "Tasks", name: "Objectives" };
    } else {
      r.page = "other";
      r.scope = { key: "other", type: "Page", name: "Not in this prototype" };
    }
    r.scope.href = location.hash || path;
    r.scope.href = r.scope.href.split("?")[0] + (r.page === "record" ? "?key=" + encodeURIComponent(r.id) : "");
    return r;
  }
  function thread(scope = route.scope) {
    return (S.threads[scope.key] ||= { scope, items: [], seen: {}, client: "Claude", draft: "" });
  }
  let saying;
  function say(text) {
    clearTimeout(saying);
    const live = $("#live");
    live.textContent = "";
    if (text) saying = setTimeout(() => (live.textContent = text), 30);
  }
  const notice = (text) => { $("#notice").textContent = text; };

  /* ---------- work list, same predicate as web/src/enterprise/Tasks.tsx ---------- */
  const closed = (w) => ["Done", "Cancelled"].includes(w.status);
  const owners = (list) => [...new Set(list.map((w) => w.owner || "Unassigned"))].sort();
  const matching = (list, f) => list.filter((item) =>
    (!f.team || item.team === f.team) &&
    (!f.priority || item.priority === f.priority) &&
    (!f.owner || (item.owner || "Unassigned") === f.owner) &&
    (!f.status || (f.status === "Active" ? !closed(item) : item.status === f.status)) &&
    [item.title, item.id, ...item.refs].join(" ").toLowerCase().includes(f.query.trim().toLowerCase()));
  const listKey = () => (route.backlog ? "backlog" : "objectives");
  const defaults = { backlog: clear, objectives: { ...clear, status: "Active" } };
  // As web/src/enterprise/Tasks.tsx: applied filters live in history.state, so a reload or Back keeps them.
  function setFilters(next) {
    S.filters[listKey()] = next;
    history.replaceState({ ...history.state, workFilters: next }, "");
    say("");
  }
  const options = (key) => ({
    team: [["", "Both teams"], ["Architecture"], ["Development"]],
    owner: [["", "All owners"], ...owners(work.tasks).map((o) => [o])],
    priority: [["", "All priorities"], ["High"], ["Normal"], ["Low"]],
    status: [["", "All statuses"], ["Active"], ...statuses.map((s) => [s])],
  })[key];
  const select = (attrs, key, value, list = options(key)) =>
    `<select ${attrs}>${list.map(([v, label]) => `<option value="${esc(v)}"${v === value ? " selected" : ""}>${esc(label || v)}</option>`).join("")}</select>`;

  const state = (item) => `<span class="work-state" data-status="${esc(item.status)}">${esc(item.status)}</span>`;
  const warning = (text) => `<span class="work-warning">${icon("circle-alert")}${esc(text)}</span>`;
  const taskPath = (id, o) => (o ? "#tasks/" + o.id : "#tasks/backlog") + "/" + id;
  const linked = (o, id) => o.links.find((l) => l.taskId === id);
  const progress = (tasks) => {
    const done = tasks.filter((t) => t.status === "Done").length;
    return `<div class="work-progress"><progress max="${tasks.length || 1}" value="${done}" aria-label="Tasks completed"></progress>${tasks.length ? done + " of " + tasks.length + (tasks.length === 1 ? " task done" : " tasks done") : "No linked tasks"}</div>`;
  };
  function row(item, objective) {
    const waiting = item.dependsOn.filter((id) => work.tasks.find((t) => t.id === id)?.status !== "Done");
    const uses = work.objectives.filter((o) => linked(o, item.id)).length;
    const pin = objective && linked(objective, item.id);
    return `<a class="work-row" id="row-${item.id}" href="${taskPath(item.id, objective)}"><div>
      <small>${item.id} · ${item.team} · ${pin ? "Evidence v" + pin.version : uses ? uses + (uses === 1 ? " objective" : " objectives") : "Standalone"}</small>
      <strong>${esc(item.title)}</strong>
      ${waiting.length ? `<small>Waiting for ${waiting.join(", ")}</small>` : ""}
      ${item.blocker ? warning(item.blocker) : ""}</div>
      <span>${esc(item.owner || "Unassigned")}</span><span data-priority="${item.priority}">${item.priority} priority</span>${state(item)}${icon("chevron-right")}</a>`;
  }
  function results(backlog) {
    const f = S.filters[backlog ? "backlog" : "objectives"];
    const list = backlog ? work.tasks : work.objectives;
    const shown = matching(list, f);
    if (!shown.length) return `<div class="work-empty">${icon(backlog ? "list-checks" : "target")}<h2>No matching work</h2><button id="show-all" data-act="show-all">Show all</button></div>`;
    if (backlog) return `<div class="work-list">${shown.map((w) => row(w)).join("")}</div>`;
    return `<div class="work-objectives">${shown.map((item) => {
      const tasks = work.tasks.filter((t) => linked(item, t.id));
      const blocked = tasks.filter((t) => t.status === "Blocked");
      return `<a class="work-objective" href="#tasks/${item.id}"><div class="work-between"><small>${item.id} · ${item.team}</small>${state(item)}</div>
        <strong>${esc(item.title)}</strong><span>${item.owner} · ${item.priority} priority</span>${progress(tasks)}
        ${blocked.length ? warning("Blocked tasks · " + blocked.map((t) => t.id).join(", ")) : ""}
        <div class="work-between work-next"><div><small>Next action</small>${esc(item.nextAction || "No next action")}</div>${icon("arrow-right")}</div></a>`;
    }).join("")}</div>`;
  }
  function filterBar(backlog) {
    const f = S.filters[backlog ? "backlog" : "objectives"];
    const list = backlog ? work.tasks : work.objectives;
    const one = (key, label, opts) => select(`id="f-${key}" data-filter="${key}" aria-label="${label}"`, key, f[key], opts);
    return `<div class="work-filters"><input id="f-query" data-filter="query" aria-label="Search work" type="search" value="${esc(f.query)}" placeholder="Search title, ID or catalog reference">
      ${one("team", "Filter by team")}${one("owner", "Filter by owner", [["", "All owners"], ...owners(list).map((o) => [o])])}
      ${one("priority", "Filter by priority")}${one("status", "Filter by status")}</div>`;
  }

  /* ---------- workspace pages ---------- */
  function ref(key) {
    const href = key.startsWith("Platform/") ? `#entities/Platforms/${key.slice(9)}/current/inventory` : "#record?key=" + encodeURIComponent(key);
    const name = D.records[key]?.name || D.platforms[key.slice(9)]?.name;
    return name ? `<a class="chat-link" href="${href}">${esc(name)}</a>` : esc(key);
  }
  function chatRef(c) {
    const where = c.href ? `<a class="chat-link" href="${c.href}">${esc(c.label)}</a>` : esc(c.label);
    return `${where}${c.label.startsWith(c.client) ? "" : " · " + c.client}${c.ref ? `<br><small>Reference ${esc(c.ref)}, reported by that session. Atlas does not hold this conversation. Open it in ${c.client === "Codex" ? "Codex" : "Claude Code"}.</small>` : ""}`;
  }
  function chats(task) {
    const from = D.createdFrom[task.id];
    const on = D.workedOn[task.id] || [];
    return `<section class="chat-refs" aria-label="Chats"><h3>Created from</h3><p>${from ? chatRef(from) : "No chat recorded"}</p>
      <h3>Worked on in</h3>${on.length ? on.map((c) => `<article><p>${chatRef(c)}</p><p><span class="work-state" data-status="${{ Finished: "Done", Failed: "Blocked", Running: "In progress" }[c.state] || ""}">${c.state}</span> ${c.day}</p><p>${esc(c.result)}</p></article>`).join("") : `<p>${["Backlog", "Ready"].includes(task.status) ? "Not started. " : ""}No chat has worked on this task.</p>`}</section>`;
  }
  function detail() {
    const { task, objective } = route;
    const item = task || objective;
    const related = work.tasks.filter((t) => (task ? task.dependsOn.includes(t.id) : linked(item, t.id)));
    const objectives = task ? work.objectives.filter((o) => linked(o, task.id)) : [];
    const notes = D.notes[item.id];
    return `<div class="work-detail"><div>
      <div class="work-between"><span class="ex-label">${item.id} · v${item.version}</span><button data-act="na">${icon("pencil")}Edit ${task ? "task" : "objective"}</button></div>
      <h2>${esc(item.title)}</h2>
      <div class="work-meta">${state(item)}${item.team} · ${item.owner || "Unassigned"} · ${item.priority} priority</div>
      ${item.blocker ? `<p class="work-warning">${icon("circle-alert")}${esc(item.blocker)}</p>` : ""}
      ${item.nextAction ? `<p><strong>Next action</strong> · ${esc(item.nextAction)}</p>` : ""}
      <h3>Acceptance criteria</h3><p>${esc(item.criteria || "No criteria recorded")}</p>
      <h3>Current evidence</h3><p>${esc(item.evidence || "No evidence recorded")}</p>
      ${item.refs.length ? `<h3>References</h3><div class="work-meta">${item.refs.map(ref).join(" ")}</div>` : ""}
      ${task ? chats(task) + `<h3>Linked objectives</h3><div class="work-links">${objectives.map((o) => `<a href="#tasks/${o.id}"><span class="work-between"><small>${o.id}</small>${state(o)}</span>${esc(o.title)}</a>`).join("") || "<p>Not linked to an objective.</p>"}</div>` : ""}
      ${!task ? `<section class="work-notes" aria-label="Shared notes"><h3>Shared notes</h3><p>A task chat started or continued here begins with these notes. No transcript is stored.</p>
        ${notes ? Object.entries(notes).map(([name, list]) => `<p><strong>${name}</strong></p><ul>${list.map((n) => `<li>${esc(n.text)} <small>From ${n.from}</small>${n.was ? `<small>Replaces: <s>${esc(n.was)}</s></small>` : ""}</li>`).join("")}</ul>`).join("") : "<p>No notes yet.</p>"}</section>` : ""}
      ${!task || related.length ? `<h3>${task ? "Depends on" : "Linked tasks"}</h3>${task ? "" : progress(related)}<div class="work-list">${related.map((t) => row(t, task ? undefined : objective)).join("")}</div>` : ""}
      </div><section class="work-history"><h3>Activity</h3><p>Version history is unchanged by this design.</p></section></div>`;
  }
  function crumbs(trail, extra = "") {
    return `<div class="crumbs" role="navigation" aria-label="Breadcrumbs"><button id="nav-toggle" data-act="rail" aria-label="Toggle navigation" aria-expanded="${S.rail}">${icon("panel-left")}</button>
      <div class="trail">${trail.join(icon("chevron-right"))}</div>${extra}
      ${S.slot !== "chat" ? `<button class="task-toggle chat-toggle" id="open-chat" data-act="open-chat" aria-label="Open chat">${icon("message-square")}Chat${S.helperOff ? " <small>Off</small>" : ""}</button>` : ""}</div>`;
  }
  const perspectives = (links) => `<div class="perspective-strip" data-region="perspectives"><div role="navigation" class="perspectives" aria-label="Perspectives">${links}</div></div>`;
  function platformPage() {
    const p = D.platforms[route.id];
    const apps = p.apps.map((k) => [k, D.records[k]]);
    const parts = apps.flatMap(([, a]) => a.components);
    const tabs = ["Architecture", "Information flow", "Bindings", "Connectivity", "Shared resources", "Roadmap", "Capabilities", "Inventory"];
    const rows = (keys) => `<div class="ex-rows">${keys.map((k) => `<button id="rec-${esc(k)}" data-act="record" data-key="${esc(k)}">${icon("package")}<span><b>${esc(D.records[k].name)}</b><small>${D.records[k].kind}</small></span>${icon("chevron-right")}</button>`).join("")}</div>`;
    const extra = (S.slot === "inspector" ? "" : `<button id="open-inspector" data-act="open-inspector" aria-label="Toggle inspector">${icon("panel-right")}</button>`) +
      (S.slot === "tasks" ? "" : `<button class="task-toggle" id="open-tasks" data-act="open-tasks" aria-label="Open task manager">${icon("list-checks")}Tasks</button>`);
    const body = route.view === "inventory"
      ? `<section class="ex-panel"><div class="ex-label">Applications</div>${rows(p.apps)}</section><section class="ex-panel"><div class="ex-label">Components</div>${rows(parts)}</section>`
      : `<p>This perspective is not part of the prototype.</p>`;
    return crumbs([`<span>Platforms</span>`, `<strong>${p.name}</strong>`], extra) +
      `<div class="page-title"><div class="title-mark">${icon(p.icon)}</div><div class="ex-title"><h1>${p.name}</h1><p>Platform · 1 application · ${parts.length} components</p></div></div>` +
      perspectives(tabs.map((t) => {
        const v = t === "Information flow" ? "information" : t === "Shared resources" ? "shared" : t.toLowerCase();
        return `<a id="tab-${v}" href="#entities/Platforms/${route.id}/current/${v}"${route.view === v ? ' aria-current="page"' : ""}>${t}</a>`;
      }).join("")) + `<div class="ex-body"><div class="ex-canvas">${body}</div></div>`;
  }
  function desk() {
    if (route.page === "platform") return platformPage();
    if (route.page === "record") {
      const r = D.records[route.id];
      return crumbs([`<span>Catalog</span>`, `<strong>${esc(r.name)}</strong>`]) +
        `<div class="page-title"><div class="title-mark">${icon("box")}</div><div class="ex-title"><h1>${esc(r.name)}</h1><p>${r.kind} · Catalog sequence ${D.sequence}</p></div></div>
        <div class="ex-body"><div class="ex-canvas"><section class="ex-panel"><div class="ex-label">Declared in the demo catalog</div><p>${esc(r.facts)}</p><p><small>${esc(route.id)}</small></p></section></div></div>`;
    }
    if (route.page !== "tasks") return crumbs(["<strong>Not in this prototype</strong>"]) + `<div class="ex-canvas"><h2>Not part of this prototype</h2><a href="#entities/Platforms/risk/current/inventory">Open Market Risk</a></div>`;
    const { backlog, objective, task } = route;
    const trail = ["<span>Enterprise Explorer</span>", '<a href="#tasks">Tasks</a>'];
    if (backlog) trail.push('<a href="#tasks/backlog">Backlog</a>');
    if (objective) trail.push(`<a href="#tasks/${objective.id}">${objective.id}</a>`);
    if (task) trail.push(`<strong>${task.id}</strong>`);
    return crumbs(trail, `<button class="work-refresh" data-act="na" aria-label="Refresh tasks">${icon("refresh-cw")}</button>`) +
      `<div class="page-title"><div class="title-mark">${icon("list-checks")}</div><h1>Tasks</h1><div class="page-actions"><button data-act="na">${icon("plus")}New task</button><button class="primary" data-act="na">${icon("plus")}New objective</button></div></div>` +
      perspectives(`<a href="#tasks"${!backlog ? ' aria-current="page"' : ""}>Objectives</a><a href="#tasks/backlog"${backlog ? ' aria-current="page"' : ""}>Backlog</a>`) +
      `<div class="work-view" id="work-view">${route.missing ? "<p>This work item or link is unavailable.</p>" : objective || task ? detail() : filterBar(backlog) + `<div id="results">${results(backlog)}</div>`}</div>`;
  }
  function rail() {
    if (!S.rail) return "";
    const a = (href, ic, label, current, cls = "") => `<a href="${href}"${cls}${current ? ' aria-current="true"' : ""}>${icon(ic)}${label}</a>`;
    const na = "#unavailable";
    const platform = (id) => `#entities/Platforms/${id}/current/inventory`;
    return `<button class="rail-shade" data-region="rail-shade" aria-label="Dismiss navigation" data-act="rail"></button><div class="rail" data-region="rail" role="navigation" aria-label="Entity directories">
      <a href="${platform("enterprise-architecture")}" class="atlas-logo">${icon("boxes")}Atlas</a>
      <button class="rail-find" data-act="na" aria-label="Find an entity">${icon("search")}Find entity<kbd>Ctrl K</kbd></button>
      <div class="rail-section">Quick access</div>
      ${["banking", "ecommerce", "risk", "erp"].map((id) => a(D.platforms[id].apps ? platform(id) : na, D.platforms[id].icon, D.platforms[id].name, route.id === id, ' class="rail-pin"')).join("")}
      ${a(na, "database", "Data Explorer")}${a("#tasks", "list-checks", "Tasks", route.page === "tasks")}
      <div class="rail-section">Business</div>${a(platform("enterprise-architecture"), "layers", "Platforms", route.page === "platform")}${a(na, "box", "Applications")}
      <div class="rail-section">Architecture</div>${a(na, "shapes", "Capabilities")}${a(na, "book-open", "Information")}${a(na, "shield-check", "Policies")}${a(na, "file-code-2", "Contracts")}
      <div class="rail-section">Technology</div>${a(na, "package", "Blueprints")}${a(na, "package", "Products")}</div>`;
  }
  function taskPanel() {
    const tasks = S.panelKind === "task";
    const list = tasks ? work.tasks : work.objectives;
    const order = ["Blocked", "In progress", "Verification", "Ready", "Backlog", "Done", "Cancelled"];
    const rank = ["High", "Normal", "Low"];
    const visible = list.filter((i) => !S.panelOpen || !closed(i)).sort((a, b) =>
      order.indexOf(a.status) - order.indexOf(b.status) || rank.indexOf(a.priority) - rank.indexOf(b.priority) || a.id.localeCompare(b.id, undefined, { numeric: true }));
    return `<aside class="task-panel" data-region="task-panel" aria-label="Task manager" tabindex="-1">
      <div class="task-heading">${icon("list-checks")}<h2>Task manager</h2><button data-act="na" aria-label="Refresh tasks">${icon("refresh-cw")}</button><button id="close-tasks" data-act="close" aria-label="Close task manager">${icon("x")}</button></div>
      <div class="task-switch"><button id="kind-task" data-act="kind" data-key="task" aria-pressed="${tasks}">Tasks</button><button id="kind-objective" data-act="kind" data-key="objective" aria-pressed="${!tasks}">Objectives</button></div>
      <div class="task-actions">${select('id="panel-filter" aria-label="Filter work"', "", S.panelOpen ? "open" : "all", [["open", "Open"], ["all", "All statuses"]])}<button class="primary" data-act="na">${icon("plus")}New ${S.panelKind}</button></div>
      <div class="task-items">${visible.map((item, i) => (item.status !== visible[i - 1]?.status ? `<h3 id="group-${item.status}">${state(item)}${visible.filter((w) => w.status === item.status).length}</h3>` : "") +
        `<div class="task-item" id="item-${item.id}"><div><small>${item.id}</small>${item.priority === "High" ? '<small data-priority="High">High priority</small>' : ""}<button data-act="na" aria-label="Edit ${item.id}">${icon("pencil")}</button></div>
        <a href="${tasks ? taskPath(item.id) : "#tasks/" + item.id}">${esc(item.title)}</a><small>${item.team} · ${item.owner || "Unassigned"}</small>${item.blocker ? `<p class="work-warning">${icon("circle-alert")}${esc(item.blocker)}</p>` : ""}</div>`).join("")}</div>
      <a class="task-expand" href="${tasks ? "#tasks/backlog" : "#tasks"}">Open ${tasks ? "backlog" : "objectives"} ${icon("arrow-up-right")}</a></aside>`;
  }
  function inspector() {
    const r = route.scope;
    return `<aside class="ex-side" data-region="inspector" aria-label="Inspector" tabindex="-1"><div class="ex-sub"><div class="ex-label">Inspector</div><button id="close-inspector" data-act="close" aria-label="Close inspector">${icon("x")}</button></div>
      <h2>${esc(r.name)}</h2><div class="ins-kind">Platform · Current</div><pre>includes:\n  - ${D.platforms[route.id].apps[0]}</pre></aside>`;
  }

  /* ---------- chat ---------- */
  const tool = { Claude: "claude", Codex: "codex" };
  const runIcon = { Running: "loader-circle", Finished: "check", Failed: "circle-alert", Stopped: "square", Unknown: "unplug" };
  const runColor = { Running: "In progress", Finished: "Done", Failed: "Blocked" };
  // Without the helper nothing can say whether a run is still working.
  const seen = (s) => (s === "Running" && S.helperOff ? "Unknown" : s);
  const badge = (s) => `<span class="work-state" data-status="${runColor[seen(s)] || ""}" data-run="${seen(s)}">${icon(runIcon[seen(s)])}${seen(s) === "Unknown" ? "Status unknown · helper offline" : s}</span>`;
  const agentName = (role) => "atlas_" + role;
  const ended = (x) => `${x.state} while ${x.work[0].toLowerCase()}${x.work.slice(1)}`;
  const activity = (x) => (x.state === "Finished" ? x.done : x.state === "Running" ? x.work : ended(x));
  const running = (t) => t.items.find((m) => m.type === "run" && m.state === "Running");
  // Why this chat cannot take a new request. Empty when it can.
  const unavailable = (t) => S.helperOff ? "New requests are unavailable while the local helper is offline."
    : running(t) ? "New requests are unavailable while a run is in progress. Stop it or wait." : "";
  const off = (t) => (unavailable(t) ? ' aria-disabled="true" aria-describedby="why"' : "");

  const notesList = (notes) => Object.entries(notes).map(([name, list]) => `<p><strong>${name}</strong></p><ul>${list.map((n) => `<li>${esc(n.text)} <small>From ${n.from}</small></li>`).join("")}</ul>`).join("");
  const startedWith = (m) => (m.notes || []).map(([id, notes]) => `<details><summary id="notes-${m.id}-${id}">Started with notes from ${id}</summary>${notesList(notes)}</details>`).join("");

  function runCard(m) {
    const t = thread();
    const state = seen(m.state);
    // A finished run with no specialists needs one line, not a card that pushes its result out of view.
    if (m.state === "Finished" && m.subs?.length === 0) return `<div class="chat-card" data-card="run" data-state="Finished" role="group" aria-label="Run Finished"><div class="chat-row"><strong>${agentName("orchestrator")}</strong>${badge("Finished")}</div><small>Orchestrator · ${m.client} · started ${m.time}</small></div>`;
    const subs = m.subs === null
      ? `<ul class="chat-subs"><li><strong>Specialist activity not reported</strong><small>Codex has not said which specialists are working. Some may be. Only the orchestrator's status is known.</small></li></ul>`
      : m.subs.length ? `<ul class="chat-subs" aria-label="Specialists">${m.subs.map((s) => `<li><div class="chat-row"><strong>${agentName(s.role)}</strong><small>Specialist</small>${badge(s.state)}</div><small>${esc(activity(s))}</small></li>`).join("")}</ul>` : "";
    const button = (id, act, label) => `<button id="${id}-${m.id}" data-act="${act}" data-id="${m.id}"${act === "edit-request" || (act === "stop" && !S.helperOff) ? "" : off(t)}>${label}</button>`;
    let actions = "";
    if (m.state === "Running") actions = button("stop", "stop", icon("square") + "Stop run");
    if (m.state === "Failed" && !m.used) actions = button("retry", "retry", "Retry") + button("other", "retry-other", "Retry with " + (m.client === "Claude" ? "Codex" : "Claude"));
    if (m.state === "Stopped") actions = (m.used ? "" : button("retry", "retry", "Run again")) + button("edit", "edit-request", "Edit request");
    return `<div class="chat-card" data-card="run" data-state="${state}" role="group" aria-label="Run ${state === "Unknown" ? "status unknown" : state}">
      <div class="chat-row"><strong>${agentName("orchestrator")}</strong>${badge(m.state)}</div>
      <small>Orchestrator · ${m.client} · started ${m.time}</small><p>${esc(activity(m))}</p>${subs}${startedWith(m)}
      ${m.why ? (m.state === "Failed" ? `<p class="work-warning">${icon("circle-alert")}${esc(m.why)}</p>` : `<p>${esc(m.why)}</p>`) : ""}
      ${actions ? `<div class="chat-row chat-actions">${actions}</div>` : ""}</div>`;
  }
  const fields = [["query", "Text"], ["team", "Team"], ["owner", "Owner"], ["priority", "Priority"], ["status", "Status"]];
  const describe = (key, v) => (key === "query" ? v || "Any text" : options(key).find(([x]) => x === v)?.[1] || v);
  const count = (n) => n + (n === 1 ? " task" : " tasks");
  const same = (a, b) => fields.every(([k]) => a[k] === b[k]);
  const nowNote = (m, k) => (S.filters.backlog[k] === m.to[k] ? "" : "Now: " + describe(k, S.filters.backlog[k]));
  function preview(m) {
    const found = matching(work.tasks, m.to);
    let help = "";
    if (!found.length) {
      const wider = fields.filter(([k]) => m.to[k]).map(([k, label]) => [k, label, matching(work.tasks, { ...m.to, [k]: "" }).length]).filter((x) => x[2]);
      help = `<p>No tasks match these conditions.${wider.length ? " Remove one to widen the list." : " Change a condition."}</p><div class="chat-row">${wider.map(([k, label, n]) => `<button id="drop-${m.id}-${k}" data-act="drop" data-id="${m.id}" data-key="${k}">Remove ${label.toLowerCase()} (${count(n)})</button>`).join("")}</div>`;
    }
    return `<p class="chat-count">${count(found.length)} of ${work.tasks.length} match</p>${help}
      ${found.length ? `<details><summary id="peek-${m.id}">Show matching tasks</summary><ul>${found.map((t) => `<li>${t.id} ${esc(t.title)}</li>`).join("")}</ul></details>` : ""}`;
  }
  const proposalLabel = { proposed: "Proposed", applied: "Applied", failed: "Failed", cancelled: "Cancelled", undone: "Undone", replaced: "Applied earlier" };
  const proposalColor = { proposed: "Verification", applied: "Done", failed: "Blocked" };
  function proposalCard(m) {
    const editable = m.state === "proposed" || m.state === "failed";
    const shown = fields.map(([k, label]) => {
      const was = nowNote(m, k);
      if (!editable) return `<span>${label}</span><strong>${esc(describe(k, m.to[k]))}</strong>`;
      const control = k === "query"
        ? `<input id="p${m.id}-query" data-proposal="${m.id}" data-key="query" value="${esc(m.to.query)}" placeholder="Any text">`
        : select(`id="p${m.id}-${k}" data-proposal="${m.id}" data-key="${k}"`, k, m.to[k]);
      return `<label for="p${m.id}-${k}">${label}</label>${control}<span class="was" id="was${m.id}-${k}">${esc(was)}</span>`;
    }).join("");
    let message = "", actions = "";
    if (m.state === "proposed") { message = "Nothing has changed yet. Applying replaces all five filters."; actions = `<button class="primary" id="apply-${m.id}" data-act="apply" data-id="${m.id}">Apply filters</button><button id="cancel-${m.id}" data-act="cancel" data-id="${m.id}">Cancel</button>`; }
    if (m.state === "failed") { message = "Could not apply. The task list did not refresh, so your previous filters are unchanged."; actions = `<button class="primary" id="apply-${m.id}" data-act="apply" data-id="${m.id}">Try again</button><button id="cancel-${m.id}" data-act="cancel" data-id="${m.id}">Cancel</button>`; }
    if (m.state === "applied") {
      const now = S.filters.backlog;
      message = same(now, m.to) ? `The list shows ${count(matching(work.tasks, now).length)}.` : "The list filters have changed since this was applied. Undo restores the ones from before it.";
      actions = `<button id="undo-${m.id}" data-act="undo" data-id="${m.id}">Undo</button><button id="reset-${m.id}" data-act="reset" data-id="${m.id}">Reset all filters</button>${narrow() ? `<button id="see-${m.id}" data-act="close">Show list</button>` : ""}`;
    }
    if (m.state === "cancelled") message = "Not applied. The list is as it was.";
    if (m.state === "undone") message = "Filters were restored.";
    return `<div class="chat-card" data-card="proposal" data-state="${m.state}" role="group" aria-label="Filter change ${proposalLabel[m.state]}">
      <div class="chat-row"><strong>Filter change</strong><span class="work-state" data-status="${proposalColor[m.state] || ""}">${proposalLabel[m.state]}</span></div>
      ${m.state === "failed" ? `<p class="work-warning">${icon("circle-alert")}${message}</p>` : `<p>${message}</p>`}
      ${editable ? `<div id="preview-${m.id}">${preview(m)}</div>` : ""}
      <div class="chat-change">${shown}</div>
      ${actions ? `<div class="chat-row chat-actions">${actions}</div>` : ""}</div>`;
  }
  function message(m) {
    if (m.type === "user") return `<div class="chat-said"><span class="sr-only">You asked: </span>${esc(m.text)}</div>`;
    if (m.type === "run") return runCard(m);
    if (m.type === "proposal") return proposalCard(m);
    if (m.type === "answer") return `<div class="chat-card" data-card="answer"><h3>Known</h3><ul>${m.known.map(([text, ...keys]) => `<li>${esc(text)} ${keys.map(ref).join(", ")}</li>`).join("")}</ul>
      <h3>Unknown</h3><ul>${m.unknown.map((u) => `<li>${esc(u)}</li>`).join("")}</ul><small>${m.source}</small><p><strong>Question only. No task created.</strong></p></div>`;
    if (m.type === "task") {
      const t = work.tasks.find((x) => x.id === m.id);
      return `<div class="chat-card" data-card="task"><div class="chat-row"><strong>${m.repeat ? t.id + " already covers this request" : "Task " + t.id + " created"}</strong>${state(t)}</div>
        <p><a class="chat-link" id="open-${t.id}" href="#tasks/backlog/${t.id}">${esc(t.title)}</a></p>
        <p>${m.repeat ? "Nothing new was created." : "Not started. Creating a task does not run it or approve a change."}</p><small>Created from this chat.</small></div>`;
    }
    if (m.type === "unknown") return `<div class="chat-card" data-card="unknown"><strong>This prototype only knows these requests</strong><ul>${m.list.map((x) => `<li>${esc(x)}</li>`).join("")}</ul><small>No run started and nothing changed.</small></div>`;
    return `<div class="chat-card">${m.html}</div>`;
  }
  const startable = (item) => ["Backlog", "Ready"].includes(item.status);
  function intro(t) {
    const { task, objective, missing } = route;
    if (missing) return `<div class="chat-card" data-card="intro"><strong>This work item is unavailable</strong><p>It does not exist or this link is wrong. There is nothing to ask about or start here.</p></div>`;
    if (task) {
      const on = D.workedOn[task.id] || [];
      const earlier = on.length
        ? `<strong>Earlier results</strong><ul>${on.map((c) => `<li>${c.day}, ${c.client}, ${c.state.toLowerCase()}: ${esc(c.result)}</li>`).join("")}</ul><small>Atlas keeps short results and links, not conversations.${closed(task) || task.status === "Blocked" ? "" : " A new run starts from these results."}</small>`
        : "";
      let note;
      if (closed(task)) note = `<strong>${task.status}</strong><p>${task.id} is ${task.status.toLowerCase()}. You can ask about it. There is nothing to start.</p>`;
      else if (task.status === "Blocked") note = `<strong>Blocked</strong><p>${esc(task.blocker || "No blocker is recorded.")}</p>`;
      else if (on.length) note = "";
      else if (startable(task)) note = `<strong>Not started</strong><p>Nothing has run for ${task.id}. Starting it opens a short chat with the task's criteria and references.</p>`;
      else note = `<strong>${task.status}</strong><p>No chat has worked on ${task.id} yet. Continuing it starts from the task's criteria and references.</p>`;
      return `<div class="chat-card" data-card="intro">${note}${earlier}</div>`;
    }
    if (objective) return `<div class="chat-card" data-card="intro"><strong>Longer work</strong><p>This chat coordinates ${objective.links.length} linked tasks and reads the shared notes on this page.</p></div>`;
    return t.items.length || S.helperOff ? "" : `<div class="chat-card" data-card="intro"><p>Ask about ${esc(t.scope.name)} or ask for work. A question creates nothing. A request for work creates a task.</p></div>`;
  }
  // Every message has a stable id, so a redraw keeps its element and whatever has focus in it.
  const keyed = (m) => message(m).replace("<div ", `<div id="msg-${(m.uid ||= ++S.seq)}" tabindex="-1" `);
  function chat() {
    const t = thread();
    const s = route.scope;
    const others = Object.values(S.threads).filter((x) => x.scope.key !== s.key && x.items.length);
    const title = `${s.type} · ${s.name}`;
    const head = `<div class="task-heading">${icon("message-square")}<h2 class="sr-only">Chat</h2><strong id="chat-scope" title="${esc(title)}">${esc(title)}</strong><button id="close-chat" data-act="close" aria-label="Close chat">${icon("x")}</button></div>
      <div class="chat-scope"><div class="chat-meta"><small>Demo catalog sequence ${D.sequence}</small>
      ${others.length ? `<details><summary id="others">Other chats (${others.length})</summary><ul>${others.map((x) => `<li id="other-${esc(x.scope.key)}"><a class="chat-link" href="${x.scope.href}">${esc(x.scope.type)} · ${esc(x.scope.name)}</a></li>`).join("")}</ul></details>` : ""}</div>
      ${S.helperOff || route.missing ? "" : `<div class="chat-client"><label>Client ${select('id="client" aria-label="Client for the next run"', "", t.client, [["Claude", "Claude Code"], ["Codex", "Codex"]])}</label><small>Your subscription · ${tool[t.client]} CLI</small></div>`}</div>`;
    const known = Object.keys(requests(s)).filter((k) => !k.startsWith("_"));
    const chips = known.slice(0, s.key === "backlog" && t.items.length ? 2 : 4); // a filter change needs the height
    const foot = route.missing ? "" : S.helperOff
      ? `<div class="chat-foot" id="foot"><div data-card="off"><div class="chat-row">${icon("unplug")}<strong>Chat is unavailable</strong></div>
        <p id="why">The local helper is not running on this computer. Start it to send requests. Claude Code and Codex still work.</p>
        <button id="check-helper" data-act="check-helper">Check again</button></div></div>`
      : `<div class="chat-foot" id="foot"><p class="chat-why" id="why">${unavailable(t)}</p><div class="chat-chips" aria-label="Quick actions" role="group">${chips.map((c, i) => `<button id="chip-${i}" data-act="ask" data-text="${esc(c)}"${off(t)}>${esc(c)}</button>`).join("")}</div>
      <form id="composer"><textarea id="ask" rows="2" aria-label="Message about ${esc(s.name)}" placeholder="Ask or request work">${esc(t.draft)}</textarea><button class="primary" id="send" type="submit" aria-label="Send"${off(t)}>${icon("arrow-up")}</button></form></div>`;
    return `<aside class="chat" data-region="chat" aria-label="Chat">${head}
      <div class="chat-thread" id="thread">${intro(t)}${t.items.map(keyed).join("")}</div>${foot}</aside>`;
  }

  /* ---------- scripted replies ---------- */
  const source = () => `Demo catalog, sequence ${D.sequence}. Declared facts only.`;
  // Activity is written twice: while it happens, and once it is done.
  const answer = (known, unknown) => ({ kind: "answer", work: ["Reading the demo catalog", "Read the demo catalog"],
    subs: [["discovery", "Reading declared records and relationships", "Read declared records and relationships"]],
    result: () => ({ type: "answer", known, unknown, source: source() }) });
  const create = (title, extra) => ({ kind: "task", work: ["Turning the request into a task", "Turned the request into a task"],
    subs: [["product", "Writing acceptance criteria", "Wrote acceptance criteria"]], title, extra });
  const filter = (patch) => ({ kind: "filter", work: ["Translating the request into list filters", "Translated the request into list filters"], subs: [], to: { ...clear, ...patch } });
  const question = "<p><strong>Question only. No task created.</strong></p>";
  const note = (doing, did, html) => ({ kind: "note", work: [doing, did], subs: [], html: html + question });
  function requests(scope) {
    if (scope.key === "Platform/risk") return {
      "Tell me about this": answer([
        ["Market Risk includes one application.", "Application/risk"],
        ["Market Snapshot takes input from the Trading API and Sales API.", "Application/risk#snapshot"],
        ["The simulation must finish within 20 minutes and within 0.1 percent of the baseline.", "Application/risk#simulation"]],
      ["Whether the current simulation meets that benchmark. Atlas holds no measurement.", "The deployed state of any component."]),
      "What depends on this?": answer([["The Trading API requires invoke access to the Risk API.", "Application/trading#api"], ["The Sales API requires invoke access to the Risk API.", "Application/sales#api"]],
        ["Callers that are not declared in the catalog."]),
      "What is unknown here?": answer([
        ["The Risk API's selected Blueprint, Private Kubernetes Service 1.0.0, carries a condition: rotate workload secrets within 24 hours.", "Application/risk#api"],
        ["No credential lifetime is declared for that selection.", "Application/risk#api"]],
      ["Whether the Risk API meets the 24-hour rotation condition.", "Whether the required image assessment exists."]),
      "Create a task to measure the simulation benchmark": create("Measure the Monte Carlo Simulation against the parity benchmark", { team: "Architecture", refs: ["Application/risk#simulation"], criteria: "Run time and result difference are recorded for one fixed market snapshot." }),
    };
    if (scope.key === "Platform/enterprise-architecture") return {
      "Tell me about this": answer([["Enterprise Architecture includes one application.", "Application/atlas"], ["The Atlas Foundation Contract is released.", "Contract/atlas-foundation/1"]],
        ["Whether its two tests have been run. Results live outside Atlas."]),
      "What depends on the Atlas API?": answer([["Enterprise Explorer requires the Atlas API.", "Application/atlas#web"]], ["Callers outside the catalog."]),
      "What is unknown here?": answer([["Recovery of the graph requires a rebuild comparison.", "Contract/atlas-foundation/1"]], ["Whether a rebuild comparison exists."]),
      "Create a task to run the graph rebuild comparison": create("Run the graph rebuild comparison", { team: "Development", refs: ["Application/atlas#graph", "Application/atlas#journal"], criteria: "An empty projection is rebuilt and every relationship matches." }),
    };
    if (scope.key === "backlog") return {
      "Show blocked high-priority Development tasks": filter({ team: "Development", priority: "High", status: "Blocked" }),
      "Find tasks about the journal": filter({ query: "journal" }),
      "Show blocked low-priority Architecture tasks": filter({ team: "Architecture", priority: "Low", status: "Blocked" }),
      "Show tasks owned by atlas_engineer": filter({ owner: "atlas_engineer" }),
      "Show Architecture tasks": filter({ team: "Architecture" }),
      "Show high-priority tasks": filter({ priority: "High" }),
      "Show tasks in verification": filter({ status: "Verification" }),
    };
    const item = work.tasks.find((t) => t.id === scope.key) || work.objectives.find((t) => t.id === scope.key);
    if (scope.type === "Task") {
      const verb = startable(item) ? "Start" : ["In progress", "Verification"].includes(item.status) ? "Continue" : "";
      const out = {};
      if (verb) out[verb + " this task"] = { kind: "work", item, subs: [["modeler", "Checking the referenced records", "Checked the referenced records"]],
        work: [(verb === "Start" ? "Starting " : "Continuing ") + item.id + ", read only", (verb === "Start" ? "Started " : "Continued ") + item.id + ", read only"] };
      const waiting = item.blocker ? "<p>Blocked: " + esc(item.blocker) + "</p>" : "<p>" + (item.dependsOn.length ? "Depends on " + item.dependsOn.join(", ") + "." : "No blocker or dependency is recorded.") + "</p>";
      if (item.status === "Blocked") out["What is blocking this?"] = note("Reading dependencies", "Read dependencies", waiting);
      out["Tell me about this"] = note("Reading the task", "Read the task", `<p><strong>${item.id}</strong> is ${item.status.toLowerCase()}. ${esc(item.criteria || "No criteria recorded.")}</p><p><strong>Unknown:</strong> anything not recorded on the task.</p>`);
      if (item.status !== "Blocked" && !closed(item)) out["What is it waiting for?"] = note("Reading dependencies", "Read dependencies", waiting);
      return out;
    }
    if (scope.type === "Objective") {
      const linkedTasks = work.tasks.filter((t) => linked(item, t.id));
      const list = (l) => (l.length ? "<ul>" + l.map((t) => `<li><a class="chat-link" href="#tasks/${item.id}/${t.id}">${t.id}</a> ${t.status}: ${esc(t.title)}</li>`).join("") + "</ul>" : "<p>None.</p>");
      const shared = D.notes[item.id] ? "<h3>From the shared notes</h3>" + notesList(D.notes[item.id]) : "<p>No shared notes yet.</p>";
      return {
        "Where does this stand?": note("Reading the linked tasks and notes", "Read the linked tasks and notes", list(linkedTasks) + shared),
        "What is blocked?": note("Reading blockers", "Read blockers", list(linkedTasks.filter((t) => t.status === "Blocked"))),
        "Tell me about this": note("Reading the objective", "Read the objective", `<p>${esc(item.criteria)}</p><p>Next action: ${esc(item.nextAction || "none")}</p>` + shared),
      };
    }
    if (route.missing) return {};
    if (scope.key === "objectives") return {
      "Tell me about this": note("Reading the objectives", "Read the objectives", `<p>${work.objectives.filter((o) => !closed(o)).length} objectives are open, ${work.objectives.length} in total.</p>`),
    };
    const r = D.records[scope.key];
    return r ? { "Tell me about this": answer([[r.facts, scope.key]], ["The deployed state."]) } : {};
  }

  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9_]+/g, " ").trim();
  const now = () => new Date().toTimeString().slice(0, 5);
  function newRun(t, spec, text, extra = {}) {
    // A task run in an objective starts from that objective's notes as they are now.
    const notes = spec.kind === "work" ? work.objectives.filter((o) => linked(o, spec.item.id) && D.notes[o.id]).map((o) => [o.id, structuredClone(D.notes[o.id])]) : [];
    return { type: "run", id: ++S.seq, client: t.client, state: "Running", time: now(), work: spec.work[0], done: spec.work[1], text, spec, notes,
      subs: t.client === "Codex" ? null : spec.subs.map(([role, w, did]) => ({ role, work: w, done: did, state: "Running" })), ...extra };
  }
  function settle(run, to) {
    run.state = to;
    (run.subs || []).forEach((s) => { if (s.state === "Running") s.state = to; });
  }
  function createTask(t, spec) {
    let task = work.tasks.find((x) => x.title === spec.title);
    if (task) return { type: "task", id: task.id, repeat: true };
    const id = "T-" + (Math.max(...work.tasks.map((x) => +x.id.slice(2))) + 1);
    task = { id, version: 1, title: spec.title, team: "Architecture", owner: "", priority: "Normal", status: "Backlog", description: "", criteria: "", evidence: "", nextAction: "", blocker: "", refs: [], dependsOn: [], links: [], ...spec.extra };
    work.tasks.push(task);
    D.createdFrom[id] = { label: "Atlas chat on " + t.scope.name, client: t.client, href: t.scope.href };
    return { type: "task", id };
  }
  function outcome(t, run, spec) {
    if (spec.kind === "answer") return spec.result();
    if (spec.kind === "task") return createTask(t, spec);
    if (spec.kind === "note") return { type: "note", html: spec.html };
    if (spec.kind === "filter") return { type: "proposal", id: ++S.seq, state: "proposed", from: { ...S.filters.backlog }, to: { ...spec.to } };
    const id = spec.item.id;
    (D.workedOn[id] ||= []).push({ label: "Atlas chat on " + id, client: run.client, day: "29 Dec", state: "Finished", href: "#tasks/backlog/" + id, result: "Checked the referenced records. No measurement or external result was found." });
    return { type: "note", html: `<p><strong>Finished.</strong> Checked the referenced records. No measurement or external result was found.</p><p>In Atlas this short result would be saved to ${id} as evidence. The prototype keeps it on this page only.</p>` };
  }
  function finishLater(t, run) {
    run.timer = setTimeout(() => {
      if (S.helperOff) return; // picked up again when the helper is back
      settle(run, "Finished");
      const result = outcome(t, run, run.spec);
      t.items.splice(t.items.indexOf(run) + 1, 0, result);
      render();
      say(result.type === "proposal" ? "Filter change proposed. Nothing has changed yet." : result.type === "task" ? (result.repeat ? result.id + " already covers this. Nothing new created." : "Task " + result.id + " created. Not started.") : "Run finished.");
    }, 900);
  }
  function start(t, spec, text) {
    const run = newRun(t, spec, text);
    t.items.push(run);
    say("Run started. " + run.work + ".");
    finishLater(t, run);
    return run;
  }
  function reconnect() {
    if (!S.helperOff) return;
    S.helperOff = false;
    Object.values(S.threads).forEach((t) => { const run = running(t); if (run?.timer) { clearTimeout(run.timer); finishLater(t, run); } });
  }
  function ask(text) {
    const t = thread();
    if (unavailable(t)) { say(unavailable(t)); return; }
    const known = requests(t.scope);
    const key = Object.keys(known).find((k) => norm(k) === norm(text));
    t.items.push({ type: "user", text });
    t.draft = "";
    if (!key) {
      t.items.push({ type: "unknown", list: Object.keys(known) });
      say("This prototype only knows the listed requests.");
    } else start(t, known[key], key);
    render();
  }

  // Seeded screens, reachable by hash.
  const shape = (m) => JSON.stringify([m.state, m.to]);
  // Back and Forward keep what a screen added. Choosing it from Screens adds it again unless it is still as seeded.
  function scenario(name, chosen) {
    const t = thread();
    const seeded = t.seen[name];
    const asSeeded = () => seeded.items.every((m, i) => t.items.at(i - seeded.items.length) === m && shape(m) === seeded.shapes[i]);
    if (seeded && !(chosen && !asSeeded())) return;
    t.items = t.items.filter((m) => !seeded?.items.includes(m));
    const from = t.items.length;
    const known = requests(t.scope);
    const user = (text) => t.items.push({ type: "user", text });
    const run = (text, state, extra) => {
      const spec = known[text];
      const busy = running(t); // one run at a time in a chat
      if (busy) { clearTimeout(busy.timer); settle(busy, "Stopped"); busy.why = "Stopped to show another screen."; }
      user(text);
      const r = newRun(t, spec, text, { time: "14:02", ...extra });
      if (state !== "Running") settle(r, state);
      t.items.push(r);
      return r;
    };
    const platform = t.scope.key === "Platform/risk";
    const two = (second) => [{ role: "discovery", work: "Listing declared callers and inputs", done: "Listed declared callers and inputs", state: "Finished" },
      { role: "modeler", work: "Comparing the two simulation proposals", done: "Compared the two simulation proposals", state: second }];
    if (platform && name === "running") run("Tell me about this", "Running", { work: "Summarizing Market Risk", done: "Summarized Market Risk", subs: two("Running") });
    if (platform && name === "stopped") run("Tell me about this", "Stopped", { work: "Summarizing Market Risk", done: "Summarized Market Risk", subs: two("Stopped"), why: "You stopped this run at 14:03. No answer was produced and nothing was saved." });
    if (platform && name === "failed") run("What depends on this?", "Failed", { subs: [{ role: "discovery", work: "Reading declared callers", done: "Read declared callers", state: "Failed" }], why: "The claude command-line tool reported that the subscription's usage limit was reached. No answer was produced." });
    if (platform && name === "codex") { t.client = "Codex"; run("Tell me about this", "Running", { work: "Summarizing Market Risk", done: "Summarized Market Risk" }); }
    if (platform && name === "request") {
      const text = "Create a task to measure the simulation benchmark";
      const r = run(text, "Finished");
      t.items.push({ ...outcome(t, r, known[text]), repeat: false });
    }
    if (name === "question" && known["What depends on the Atlas API?"]) {
      const text = "What depends on the Atlas API?";
      run(text, "Finished");
      t.items.push(known[text].result());
    }
    if (t.scope.key === "backlog" && name.startsWith("filter")) {
      const text = name === "filter-zero" ? "Show blocked low-priority Architecture tasks" : "Show blocked high-priority Development tasks";
      if (name === "filter-failed") setFilters({ ...clear, team: "Development" });
      const r = run(text, "Finished");
      const p = outcome(t, r, known[text]);
      if (name === "filter-failed") p.state = "failed";
      t.items.push(p);
    }
    const items = t.items.slice(from);
    t.seen[name] = { items, shapes: items.map(shape) };
  }

  /* ---------- render and events ---------- */
  // Redraw only what changed: an element that is still on the page stays the same element, with its focus,
  // scroll position, caret and open state.
  const keyOf = (n) => (n.nodeType === 1 ? n.id || n.dataset.region || (n.tagName === "A" ? "a " + n.getAttribute("href") : "") : "");
  const added = (n) => n?.nodeType === 1 && n.dataset.side; // the scroll buttons chevrons() adds
  function patch(from, to) {
    const next = [...to.childNodes];
    const keys = new Set(next.map(keyOf));
    [...from.childNodes].forEach((n) => { if (keyOf(n) && !keys.has(keyOf(n))) n.remove(); });
    let at = from.firstChild;
    for (const node of next) {
      while (added(at)) at = at.nextSibling;
      const key = keyOf(node);
      let old = at;
      while (key && old && keyOf(old) !== key) old = old.nextSibling; // several links can share a target
      if (!old || old.nodeName !== node.nodeName || keyOf(old) !== key) { from.insertBefore(node, at); continue; }
      if (old !== at) from.insertBefore(old, at);
      at = old.nextSibling;
      if (old.nodeType !== 1) { if (old.nodeValue !== node.nodeValue) old.nodeValue = node.nodeValue; continue; }
      for (const { name } of [...old.attributes]) if (!node.hasAttribute(name) && !(name === "open" && old.tagName === "DETAILS")) old.removeAttribute(name);
      for (const { name, value } of node.attributes) if (old.getAttribute(name) !== value) old.setAttribute(name, value);
      const field = /^(INPUT|SELECT|TEXTAREA)$/.test(old.tagName), value = field && node.value; // read before the children move
      patch(old, node);
      if (field && old.value !== value) old.value = value;
    }
    while (at) { const gone = at; at = at.nextSibling; if (!added(gone)) gone.remove(); }
  }
  function render() {
    const active = document.activeElement;
    const held = $("#app").contains(active) && active !== $("#app");
    const around = [];
    for (let el = active; held && el !== $("#app"); el = el.parentElement) if (el.id) around.push(el.id);
    const slot = S.slot === "chat" ? chat() : S.slot === "tasks" && route.page === "platform" ? taskPanel() : S.slot === "inspector" && route.page === "platform" ? inspector() : "";
    const overlay = slot && narrow();
    const next = document.createElement("div");
    next.innerHTML = rail() + `<div class="desk" data-region="desk"${overlay ? " inert" : ""}>${desk()}</div>` +
      (overlay ? '<button class="task-shade" data-region="shade" tabindex="-1" aria-label="Dismiss panel" data-act="close"></button>' : "") + slot;
    if (overlay) next.querySelector(".rail")?.setAttribute("inert", "");
    $("#app").dataset.nav = S.rail;
    const before = $("#thread");
    if (before) S.shown.top = before.scrollTop;
    patch($("#app"), next);
    $(".proto").inert = !!overlay;
    const th = $("#thread");
    if (th) {
      // Something new: show the newest request at the top of the thread, so its run and result read downwards.
      // Otherwise a thread that was closed, or showed another chat, returns to where the reader left it.
      const t = thread();
      if (t.count !== t.items.length || t.last !== t.items.at(-1)) {
        // A filter change is taller, so put its own top in view with the Apply button.
        const said = t.items.at(-1)?.type === "proposal" ? th.lastElementChild : [...th.querySelectorAll(".chat-said")].pop();
        th.scrollTop = said ? said.getBoundingClientRect().top - th.getBoundingClientRect().top + th.scrollTop - 8 : 0;
      } else if (th !== before || t !== S.shown) th.scrollTop = t.top ?? 0;
      Object.assign(t, { count: t.items.length, last: t.items.at(-1) });
      S.shown = t;
    }
    const bar = $(".perspectives");
    if (bar) {
      bar.addEventListener("scroll", chevrons);
      chevrons();
    }
    // What had focus is gone: stay as close to it as possible.
    if (held && (!active.isConnected || document.activeElement === document.body)) {
      for (const el of [...around.map((id) => document.getElementById(id)), $("#ask"), $("#open-chat")]) {
        el?.focus({ preventScroll: true });
        if (el && document.activeElement === el) break;
      }
    }
  }
  // Same scroll buttons as web/src/enterprise/Perspectives.tsx.
  function chevrons() {
    const bar = $(".perspectives");
    const want = { left: bar.scrollLeft > 1, right: bar.scrollWidth - bar.clientWidth - bar.scrollLeft > 1 };
    for (const [side, label] of [["left", "Earlier perspectives"], ["right", "More perspectives"]]) {
      let button = $(`[data-side=${side}]`, bar.parentElement);
      if (want[side] && !button) {
        bar.parentElement.insertAdjacentHTML(side === "left" ? "afterbegin" : "beforeend", `<button data-act="scroll-tabs" data-side="${side}" aria-label="${label}">${icon("chevron-" + side)}</button>`);
      } else if (!want[side]) button?.remove();
    }
  }
  const focus = (selector) => $(selector)?.focus();
  const focusChat = () => focus(S.helperOff ? "#check-helper" : $("#ask") ? "#ask" : "#close-chat");
  function open(slot) {
    S.slot = slot;
    S.tucked = false;
    if (narrow()) S.rail = false;
    render();
    if (slot === "chat") focusChat();
    else focus(slot === "tasks" ? ".task-panel" : ".ex-side");
  }
  function close() {
    const was = S.slot;
    S.slot = null;
    render();
    focus("#open-" + was);
  }
  const find = (id) => thread().items.find((m) => m.id === +id && (m.type === "run" || m.type === "proposal"));

  const actions = {
    rail: () => { S.rail = !S.rail; render(); focus("#nav-toggle"); },
    "open-chat": () => open("chat"), "open-tasks": () => open("tasks"), "open-inspector": () => open("inspector"), close,
    na: () => notice("Editing and search are not part of this prototype."),
    record: (el) => (location.hash = "#record?key=" + encodeURIComponent(el.dataset.key)),
    "scroll-tabs": (el) => $(".perspectives").scrollBy({ left: el.dataset.side === "left" ? -220 : 220 }),
    kind: (el) => { S.panelKind = el.dataset.key; render(); },
    "show-all": () => { setFilters({ ...clear }); render(); focus("#f-query"); },
    ask: (el) => { ask(el.dataset.text); focus("#ask"); },
    stop: (el) => {
      const run = find(el.dataset.id);
      if (S.helperOff) { say(unavailable(thread())); return; }
      clearTimeout(run.timer);
      settle(run, "Stopped");
      run.why = "You stopped this run. No answer was produced and nothing was saved.";
      render(); focus("#retry-" + run.id); say("Run stopped.");
    },
    retry: (el, other) => {
      const t = thread();
      const old = find(el.dataset.id);
      if (unavailable(t)) { say(unavailable(t)); return; }
      if (other) t.client = old.client === "Claude" ? "Codex" : "Claude";
      old.used = true;
      const run = start(t, old.spec, old.text);
      render(); focus("#stop-" + run.id);
    },
    "retry-other": (el) => actions.retry(el, true),
    "edit-request": (el) => { thread().draft = find(el.dataset.id).text; render(); focus("#ask"); },
    apply: (el) => {
      const m = find(el.dataset.id);
      if (S.failNext) {
        S.failNext = false; $("#fail-next").checked = false; m.state = "failed";
        render(); focus("#apply-" + m.id); say("Filter change failed. Previous filters are unchanged."); return;
      }
      thread().items.forEach((x) => { if (x.type === "proposal" && x.state === "applied") x.state = "replaced"; });
      m.from = { ...S.filters.backlog };
      setFilters({ ...m.to });
      m.state = "applied";
      render(); focus("#undo-" + m.id); say("Filters applied. " + count(matching(work.tasks, m.to).length) + " shown.");
    },
    cancel: (el) => { find(el.dataset.id).state = "cancelled"; render(); focus("#ask"); say("Cancelled. The list is unchanged."); },
    undo: (el) => {
      const m = find(el.dataset.id);
      setFilters({ ...m.from }); m.state = "undone";
      render(); focus("#ask"); say("Previous filters restored.");
    },
    reset: (el) => { setFilters({ ...clear }); find(el.dataset.id).state = "undone"; render(); focus("#ask"); say("All filters reset."); },
    drop: (el) => {
      const m = find(el.dataset.id);
      m.to[el.dataset.key] = "";
      render(); focus("#apply-" + m.id); say(count(matching(work.tasks, m.to).length) + " match.");
    },
    "check-helper": () => { reconnect(); history.replaceState(history.state, "", location.hash.replace(/[?&]helper=off/, "")); route = parse(); render(); focus("#ask"); say("Helper connected. Simulated."); },
  };

  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (el) actions[el.dataset.act](el);
    const screen = e.target.closest("#proto-menu a");
    if (screen) {
      reconnect();
      $("#proto-menu").open = false;
      // A link to the current hash fires no hashchange, so every choice is handled here.
      if (!(e.metaKey || e.ctrlKey || e.shiftKey)) {
        e.preventDefault();
        const hash = screen.getAttribute("href");
        history[hash === location.hash ? "replaceState" : "pushState"](null, "", hash);
        navigate(true);
      }
    }
    const link = e.target.closest(".task-panel a");
    if (link && !(e.metaKey || e.ctrlKey || e.shiftKey)) S.follow = link.classList.contains("task-expand") ? "list" : "item";
  });
  document.addEventListener("input", (e) => {
    const el = e.target;
    if (el.id === "ask") thread().draft = el.value;
    if (el.dataset.filter === "query") { setFilters({ ...S.filters[listKey()], query: el.value }); render(); }
    if (el.dataset.proposal && el.dataset.key === "query") {
      const m = find(el.dataset.proposal);
      m.to.query = el.value;
      $(`#preview-${m.id}`).innerHTML = preview(m);
      $(`#was${m.id}-query`).textContent = nowNote(m, "query");
    }
  });
  document.addEventListener("change", (e) => {
    const el = e.target;
    if (el.id === "fail-next") S.failNext = el.checked;
    else if (el.id === "client") { thread().client = el.value; render(); }
    else if (el.id === "panel-filter") { S.panelOpen = el.value === "open"; render(); }
    else if (el.dataset.filter && el.tagName === "SELECT") { setFilters({ ...S.filters[listKey()], [el.dataset.filter]: el.value }); render(); }
    else if (el.dataset.proposal) {
      const m = find(el.dataset.proposal);
      m.to[el.dataset.key] = el.value;
      if (el.tagName === "SELECT") { render(); say(count(matching(work.tasks, m.to).length) + " match."); }
    }
  });
  document.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = $("#ask").value.trim();
    if (text) { ask(text); focus("#ask"); }
  });
  document.addEventListener("keydown", (e) => {
    if (e.target.id === "ask" && e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#composer").requestSubmit(); }
    if (e.key === "Escape") {
      if ($("#proto-menu").open) { $("#proto-menu").open = false; focus("#proto-menu summary"); }
      else if (S.slot && (narrow() || e.target.closest(".chat, .task-panel, .ex-side"))) { e.preventDefault(); close(); }
      else if (S.rail && innerWidth <= 1130) actions.rail();
    }
  });
  // chosen: picked from Screens, so it looks as it does when first opened.
  function navigate(chosen) {
    if (chosen) { S.slot = undefined; S.tucked = false; }
    const previous = route?.scope.key;
    const follow = S.follow;
    S.follow = null;
    route = parse();
    if (route.params.get("helper") === "off") S.helperOff = true;
    const name = route.params.get("chat");
    if (S.slot === undefined) S.slot = !narrow() || name || S.helperOff ? "chat" : null;
    else if (name || route.params.get("helper") || follow === "item") S.slot = "chat";
    // Following a link out of the overlay shows the page it points to.
    else if (follow === "list" || (narrow() && previous !== route.scope.key)) S.slot = null;
    if (innerWidth <= 1130) S.rail = false;
    if (route.page === "tasks") S.filters[listKey()] = { ...defaults[listKey()], ...history.state?.workFilters };
    if (name && !S.helperOff && !route.missing) scenario(name, chosen);
    notice("");
    document.title = route.scope.name + " · Atlas prototype";
    const changed = previous !== route.scope.key;
    render();
    if (changed) for (const el of document.querySelectorAll("#work-view, .ex-canvas")) el.scrollTop = 0;
    $(".perspectives [aria-current=page]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (follow === "item") focusChat();
    if (follow === "list") focus("#f-query");
  }
  addEventListener("hashchange", () => navigate());
  // As the app does: crossing into the compact width closes the panel. The chat is kept and comes back when wide.
  matchMedia("(max-width: 980px)").addEventListener("change", (e) => {
    const inPanel = document.activeElement?.closest(".chat, .task-panel, .ex-side");
    const was = S.slot;
    if (e.matches && was) { S.tucked = was; S.slot = null; }
    else if (!e.matches && !was && S.tucked) { S.slot = S.tucked; S.tucked = false; }
    render();
    if (e.matches && inPanel) focus("#open-" + was);
  });
  matchMedia("(max-width: 1130px)").addEventListener("change", (e) => {
    const inRail = document.activeElement?.closest(".rail");
    S.rail = !e.matches;
    render();
    if (e.matches && inRail) focus("#nav-toggle");
  });
  navigate();
})();
