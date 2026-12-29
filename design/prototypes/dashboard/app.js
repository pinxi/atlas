// Renders the T-101 dashboard prototype. work and sessions match the T-102 summary.
// limits (T-103) and runs (T-105) are proposed shapes.
(() => {
  const paths = {
    "panel-left": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>', "chevron-right": '<path d="m9 18 6-6-6-6"/>',
    "list-checks": '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8M13 12h8M13 18h8"/>', plus: '<path d="M5 12h14M12 5v14"/>',
    "refresh-cw": '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    boxes: '<path d="m7.5 4.27 9 5.15M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16ZM3.3 7l8.7 5 8.7-5M12 22V12"/>',
  };
  const icon = (n) => `<svg class="lucide" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[n]}</svg>`;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const $ = (q) => document.querySelector(q);
  const S = { scene: new URLSearchParams(location.search).get("data") || "real", by: "task", rail: innerWidth > 980 };
  const unknown = '<span class="unknown">Unknown</span>';
  const compact = (n) => n == null ? unknown : new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
  const duration = (s) => s == null ? unknown : s < 60 ? Math.round(s) + "s" : s < 3600 ? Math.round(s / 60) + " min" : (s / 3600).toFixed(1) + " h";
  const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");
  const href = (id) => (id.startsWith("OBJ-") ? "#tasks/" : "#tasks/backlog/") + id;
  const age = (at, now) => { const m = Math.round((Date.parse(now) - Date.parse(at)) / 6e4); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; };
  const read = (source, at, now, limit = 30) => {
    const old = Date.parse(now) - Date.parse(at) > limit * 6e4;
    return `<small>${source} · <span class="${old ? "stale" : ""}">${old ? "Stale, read " : "read "}${age(at, now)}</span></small>`;
  };
  const card = (title, meta, body, wide) => `<section${wide ? ' class="wide"' : ""} aria-label="${title}"><header><h2>${title}</h2>${meta}</header>${body}</section>`;
  const none = (title, text) => `<p class="none"><strong>${title}</strong>${text}</p>`;

  function needs(d) {
    if (!d.work) return card("Needs you", "", none("Tasks unavailable", "Atlas could not read Tasks. This does not mean nothing needs you."));
    const list = d.work.needsUser;
    return card("Needs you" + (list.length ? " · " + list.length : ""), read("Tasks", d.work.readAt, d.now), list.length ? list.map((x) => `
      <a class="ask" href="${href(x.id)}"><strong>${esc(x.question)}</strong><small>${x.id} · ${esc(x.title)} · waiting ${age(x.since, d.now).replace(" ago", "")}</small>
      <span class="hold">${x.holding ? "Holds up " + plural(x.holding, "task") : ""}</span>${icon("chevron-right")}</a>`).join("")
      : none("Nothing needs you", d.work.open ? "Agents can continue with the work below." : "Create an objective to start tracking work."));
  }
  function capacity(d) {
    const rows = (d.limits || []).map((c) => {
      const old = c.readAt && Date.parse(d.now) - Date.parse(c.readAt) > 18e5;
      const windows = c.windows.map((w) => {
        const reset = w.resetsAt && Date.parse(w.resetsAt) <= Date.parse(d.now);
        if (w.used == null || reset) return `<div class="limit"><div><span>${w.name}</span>${unknown}</div><small>${reset ? "The window has reset since the last read" : "Not reported by the client"}</small></div>`;
        const left = 100 - w.used, low = left <= 20;
        return `<div class="limit" data-level="${old ? "stale" : low ? "low" : ""}"><div><span>${w.name}</span><b>${left}% left${low ? " · Low" : ""}</b></div>
          <div class="meter" role="meter" aria-label="${c.name} ${w.name} capacity left" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${left}"><i style="width:${left}%"></i></div>
          <small>Resets ${new Date(w.resetsAt).toLocaleString("en", { weekday: "short", hour: "numeric", minute: "2-digit" })}</small></div>`;
      }).join("");
      return `<div class="client"><h3>${c.name}</h3>${windows || `<small>No limits read yet</small>`}${c.readAt ? `<small class="${old ? "stale" : ""}">${old ? "Stale, read " : "Read "}${age(c.readAt, d.now)}</small>` : ""}</div>`;
    }).join("");
    return card("Capacity left", "", `<div class="limits">${rows}</div><p class="note">Your whole account, including work outside Atlas.</p>`);
  }
  function moving(d) {
    if (!d.work) return "";
    const w = d.work, order = ["In progress", "Verification", "Blocked", "Waiting", "Not started"];
    const active = w.objectives.filter((o) => o.status !== "Backlog"), later = w.objectives.length - active.length;
    return card("Moving and stuck", read("Tasks", w.readAt, d.now), !w.open && !w.completed ? none("No work yet", "Tasks and objectives appear here once they exist.") : `
      <div class="counts">${order.map((k) => `<a href="#tasks/backlog"><b>${w.states[k] || 0}</b>${k}</a>`).join("")}<a href="#tasks/backlog"><b>${w.completed}</b>Done in ${d.days} days</a></div>
      ${active.map((o) => `<a class="goal" href="${href(o.id)}"><span><small>${o.id} · ${o.status}${o.blocked.length ? ` · <span class="warn">Blocked: ${o.blocked.join(", ")}</span>` : ""}</small><strong>${esc(o.title)}</strong></span>
        <span class="work-progress"><progress max="${o.total || 1}" value="${o.done}" aria-label="Tasks completed"></progress>${o.total ? o.done + " of " + o.total + " done" : "No tasks"}</span>${icon("chevron-right")}</a>`).join("")}
      <p class="note">Waiting means a prerequisite is unfinished. Done does not prove quality.${later ? ` ${plural(later, "objective")} not started.` : ""}</p>`, true);
  }
  function running(d) {
    const r = d.runs;
    const meta = r && r.readAt ? read("Run records", r.readAt, d.now) : "";
    const body = !r ? none("Not available yet", "Atlas cannot list running agents until T-105.")
      : r.list.length ? r.list.map((x) => `<div class="run"><span class="work-state" data-status="${r.connected ? "In progress" : ""}">${r.connected ? "Running" : "Status unknown"}</span>
        <span><strong>${esc(x.role)}</strong><small>${x.client} · ${x.task ? `${x.task} ${esc(x.title)}` : "No linked task"}</small></span><time>Started ${age(x.startedAt, d.now)}</time></div>`).join("")
      : none("No agents running", "Agents started from chat appear here.");
    return card("Running agents", meta, body + `<p class="note">${r && !r.connected ? "The chat helper is disconnected, so these runs may have ended. " : ""}Desktop sessions are not included yet.</p>`, true);
  }
  function usage(d) {
    const u = d.sessions, title = `Usage, last ${d.days} days`;
    if (!u) return card(title, "", none("Usage unavailable", "The development graph is not running. Start it with just dev-graph-up. Usage is unknown, not zero."), true);
    const meta = read("Development graph", u.readAt, d.now);
    const scope = '<p class="note">Agents started through Atlas only. Chat and desktop sessions are not included yet.</p>';
    if (!u.recorded) return card(title, meta, none("No sessions recorded", "Usage appears after an agent is started through Atlas.") + scope, true);
    const some = (n) => n === u.recorded ? plural(n, "session") : `${n} of ${u.recorded} sessions reported this`;
    const tokens = (x) => x.withTokens ? x.inputTokens + x.outputTokens : null;
    const rows = u[S.by], top = Math.max(1, ...rows.map((x) => tokens(x) || 0));
    return card(title, meta, `
      <div class="totals"><div><b>${compact(tokens(u))}</b>Tokens<small>${some(u.withTokens)}. ${compact(u.withTokens ? u.cachedTokens : null)} of the input was cached.</small></div>
        <div><b>${duration(u.withTime ? u.seconds : null)}</b>Elapsed time<small>${some(u.withTime)}. Not working time, and parallel sessions overlap.</small></div></div>
      <div class="by" role="group" aria-label="Group usage">${["task", "role", "client"].map((k) => `<button data-by="${k}" aria-pressed="${S.by === k}">By ${k}</button>`).join("")}</div>
      <table class="use"><thead><tr><th>${S.by[0].toUpperCase() + S.by.slice(1)}</th><th class="share"><span class="sr-only">Share</span></th><th class="n">Tokens</th><th class="n">Time</th><th class="n">Sessions</th></tr></thead><tbody>
      ${rows.map((x) => { const t = tokens(x); return `<tr title="${esc(x.name || "Unlinked")}: ${x.withTokens} of ${x.sessions} sessions reported tokens"><td>${!x.name ? (S.by === "task" ? "Unlinked" : "Not recorded") : S.by === "task" ? `<a href="${href(x.name)}">${x.name}</a> ${esc(x.title)}` : esc(x.name)}${x.shared ? `<small>${x.shared} shared with other tasks</small>` : ""}</td>
        <td class="share">${t == null ? "" : `<i style="width:${(t / top) * 100}%"></i>`}</td><td class="n">${compact(t)}${t != null && x.withTokens < x.sessions ? "<small>partial</small>" : ""}</td><td class="n">${duration(x.withTime ? x.seconds : null)}</td><td class="n">${x.sessions}</td></tr>`; }).join("")}
      </tbody></table>${scope}`, true);
  }
  function rail() {
    const a = (label, on) => `<a href="#"${on ? ' aria-current="true"' : ""}>${icon("list-checks")}${label}</a>`;
    return S.rail ? `<button class="rail-shade" data-rail aria-label="Dismiss navigation"></button><div class="rail" role="navigation" aria-label="Entity directories"><a class="atlas-logo" href="#">${icon("boxes")}Atlas</a><div class="rail-section">Quick access</div>${a("Tasks", true)}</div>` : "";
  }
  function render() {
    const scene = DASHBOARD[S.scene], d = scene.data;
    $("#scene-note").textContent = scene.note;
    $("#app").innerHTML = `${rail()}<div class="desk"><div class="crumbs" role="navigation" aria-label="Breadcrumbs"><button data-rail aria-label="Toggle navigation">${icon("panel-left")}</button><div class="trail"><span>Enterprise Explorer</span>${icon("chevron-right")}<strong>Tasks</strong></div><button class="work-refresh" aria-label="Refresh">${icon("refresh-cw")}</button></div>
      <div class="page-title"><div class="title-mark">${icon("list-checks")}</div><h1>Tasks</h1><div class="page-actions"><button>${icon("plus")}New task</button><button class="primary">${icon("plus")}New objective</button></div></div>
      <div class="perspective-strip"><div role="navigation" class="perspectives" aria-label="Perspectives"><a href="#" aria-current="page">Overview</a><a href="#tasks">Objectives</a><a href="#tasks/backlog">Backlog</a></div></div>
      <div class="work-view"><div class="over">${needs(d)}${capacity(d)}${moving(d)}${running(d)}${usage(d)}</div></div></div>`;
  }
  $("#scene").innerHTML = Object.entries(DASHBOARD).map(([k, s]) => `<option value="${k}">${s.name}</option>`).join("");
  $("#scene").value = S.scene;
  $("#scene").onchange = (e) => { S.scene = e.target.value; render(); };
  document.addEventListener("click", (e) => {
    const by = e.target.closest("[data-by]"), nav = e.target.closest("[data-rail]"), link = e.target.closest("#app a");
    if (link) e.preventDefault();
    if (by) { S.by = by.dataset.by; render(); $(`[data-by=${S.by}]`).focus(); }
    if (nav) { S.rail = !S.rail; render(); }
  });
  render();
})();
