// Chat panel against a scripted helper. Uses no model and only reads Atlas: task writes and runs are intercepted.
// Run on the machine that serves BASE_URL: the page calls the helper on 127.0.0.1.
const { chromium, expect } = require("@playwright/test");
const http = require("node:http");
const { mkdirSync } = require("node:fs");
const base = process.env.BASE_URL || "http://127.0.0.1:18081";
const shots = process.env.CHAT_SHOTS;
const token = "c0ffee".repeat(10) + "abcd";
const secretHtml = '<img src=x onerror="window.pwned=1"><b>bold</b>';

const copy = (value) => JSON.parse(JSON.stringify(value));

// Work and runs held here, so the check writes nothing to a real Atlas.
function fakeAtlas() {
  const blank = { version: 1, team: "Development", owner: "", status: "Backlog", priority: "Normal", description: "",
    criteria: "Agreed", evidence: "", nextAction: "", blocker: "", refs: [], dependsOn: [], links: [] };
  const atlas = { tasks: [], objectives: [], activity: [], runs: {}, posts: [], requests: {}, hasRuns: true, next: 0, loseReply: false };
  const find = (id) => [...atlas.tasks, ...atlas.objectives].find((item) => item.id === id);
  const log = (item, requestId, runId) => atlas.activity.unshift({ requestId, actor: "atlas_orchestrator", kind: "",
    summary: "", at: "2026-01-02T03:04:05Z", item: copy(item), ...(runId ? { runId } : {}) });
  atlas.find = find;
  atlas.add = (kind, fields, requestId = "seed-" + atlas.next, runId) => {
    const before = atlas.activity.find((a) => a.requestId === requestId);
    if (before) return { ...find(before.item.id), kind, created: false };
    const item = { ...blank, id: (kind === "task" ? "T-" : "OBJ-") + ++atlas.next, ...fields };
    (kind === "task" ? atlas.tasks : atlas.objectives).push(item);
    log(item, requestId, runId);
    return { ...item, kind, created: true };
  };
  atlas.change = (id, fields, requestId = "other-" + find(id).version, runId) => {
    const item = Object.assign(find(id), fields);
    item.version++;
    log(item, requestId, runId);
  };
  atlas.install = async (page) => {
    await page.route("**/api/work*", async (route) => {
      const reply = (status, json) => route.fulfill({ status, json });
      const { tasks, objectives, activity } = atlas;
      if (route.request().method() === "GET") return reply(200, { tasks, objectives, activity });
      const body = route.request().postDataJSON();
      atlas.posts.push(body);
      if (atlas.activity.some((a) => a.requestId === body.requestId)) {
        return JSON.stringify(atlas.requests[body.requestId]) === JSON.stringify(body) ? reply(200, { tasks, objectives, activity })
          : reply(409, { error: "Request ID already used for a different change" });
      }
      if (find(body.item.id).version !== body.expected) return reply(409, { error: "Work item changed. Read the latest version before retrying" });
      atlas.change(body.item.id, body.item, body.requestId, body.runId);
      atlas.requests[body.requestId] = body;
      if (atlas.loseReply) return route.abort();
      return reply(200, { tasks, objectives, activity });
    });
    await page.route("**/api/runs*", (route) => {
      if (!atlas.hasRuns) return route.fulfill({ status: 404, contentType: "text/plain; charset=utf-8", body: "404 page not found\n" });
      const id = new URL(route.request().url()).searchParams.get("item");
      if (atlas.runsError) return route.fulfill({ status: atlas.runsError, json: { error: "Unknown work item" } });
      if (!find(id)) return route.fulfill({ status: 404, json: { error: "Unknown work item" } });
      return route.fulfill({ json: atlas.runs[id] || { createdFrom: null, runs: [] } });
    });
  };
  return atlas;
}

// The question decides what the helper does.
function fakeHelper() {
  const state = { changesCode: undefined, changesReason: "", changes: {}, sharesNotes: false, notes: () => undefined, canCreateWork: false, runCanCreate: false, lateStop: false, resumes: true, atlas: fakeAtlas(), runs: 0, requests: [], live: new Map(), closed: [], reject: false };
  const server = http.createServer(async (request, response) => {
    const headers = {
      "Access-Control-Allow-Origin": request.headers.origin || "",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST",
    };
    const changing = (id) => (state.changes[id] ||= { change: null, canStart: true, reason: "" });
    const reply = (status, body) => {
      response.writeHead(status, { ...headers, "Content-Type": "application/json" });
      response.end(body && JSON.stringify(body));
    };
    if (request.method === "OPTIONS") return reply(204);
    let body = "";
    for await (const chunk of request) body += chunk;
    body = body && JSON.parse(body);
    state.requests.push({ path: request.url, body });
    if (state.reject || request.headers.authorization !== "Bearer " + token) return reply(401, { error: "Missing or wrong token" });
    if (request.url === "/status") {
      return reply(200, { dataClass: "synthetic", ...(state.sharesNotes ? { sharesNotes: true } : {}),
        ...(state.changesCode === undefined ? {} : { changesCode: state.changesCode, changesReason: state.changesReason }), canCreateWork: state.canCreateWork,
        workReason: state.canCreateWork ? "" : "This Atlas has no run records.", clients: {
        claude: { available: true, version: "2", reportsSpecialists: true, reason: "" },
        codex: { available: false, version: "", reportsSpecialists: false, reason: "Codex stays off for this check." },
      } });
    }
    const [, id, action] = /^\/changes\/(T-\d+)(?:\/([a-z-]+))?$/.exec(request.url) || [];
    if (id && !action) {
      const reading = copy(changing(id));
      if (state.slowRead) await new Promise((resolve) => setTimeout(resolve, state.slowRead));
      // The work behind an action ends after it was seen in progress once.
      if (changing(id).change?.busy) state.settle(changing(id).change);
      return reply(200, reading);
    }
    if (id) {
      const { change } = changing(id);
      if (state.moved || body.commit !== change.commit) {
        state.moved?.(change);
        state.moved = undefined;
        return reply(409, { error: "The change moved on. Review it again" });
      }
      change.busy = { approve: "Putting the change on main", reject: "Removing the separate copy", update: "Updating and checking",
        preview: "Starting the preview", "preview-stop": "Stopping the preview" }[action];
      state.settle = (now) => Object.assign(now, { busy: "" }, { approve: { state: "merged", mergedAs: now.commit, canApprove: false },
        reject: { state: "rejected", canApprove: false }, update: { behind: 0, commit: now.behind ? "d".repeat(40) : now.commit, canApprove: true, why: "",
          checks: now.checks.map((check) => ({ ...check, status: "Passed" })) },
        preview: { preview: { url: state.previewUrl } }, "preview-stop": { preview: { url: "" } } }[action]);
      if (action === "approve") state.atlas.change(id, { status: "Verification" });
      return reply(200, { change });
    }
    const stopping = /^\/runs\/(RUN-\d+)\/stop$/.exec(request.url);
    if (stopping && state.lateStop) {
      state.saving();
      await new Promise((resolve) => setTimeout(resolve, 2000));
      state.live.get(stopping[1])("Finished", "Answered", { summary: "Done.", known: [], unknown: [] },
        { items: [state.atlas.add("task", { title: "Saved despite Stop" })] });
      return reply(200, { id: stopping[1], status: "Finished", result: "Answered" });
    }
    if (stopping) {
      state.live.get(stopping[1])("Stopped", "Stopped on request");
      return reply(200, { id: stopping[1], status: "Stopped", result: "Stopped on request" });
    }
    const developer = body.scope === "developer" || /^(T|OBJ)-/.test(body.scope);
    if (body.mode !== (developer ? "developer" : "atlas") && !(body.mode === "change" && /^T-/.test(body.scope)))
      return reply(400, { error: "Mode and scope do not match" });
    if (body.mode === "change" && !state.changesCode) return reply(400, { error: "Unknown field mode" });
    if (body.objective && !state.sharesNotes) return reply(400, { error: "Unknown field objective" });
    if (!developer && body.question === "add a task") return reply(400, { error: "Switch to Developer to request work" });
    if (body.question === "refuse") return reply(429, { error: "Two runs are already active" });
    response.writeHead(200, { ...headers, "Content-Type": "application/x-ndjson" });
    const send = (event) => response.write(JSON.stringify(event) + "\n");
    const item = copy(state.atlas.find(body.scope) || null);
    const run = (id, parentRunId, agent, status, result = "") => ({
      type: "run", id, parentRunId, continuesRunId: "", client: "claude", agent, status, result,
      startedAt: "2026-01-02T18:04:05Z", endedAt: "", model: "", requestedModel: "", requestedEffort: "", version: 1,
      workedOn: item ? [{ id: item.id, version: item.version }] : [],
      ...(parentRunId ? {} : { recorded: state.runCanCreate, canCreateWork: developer && body.createdTeam !== "Architecture" && state.runCanCreate }),
      ...(body.continuesRunId ? { resumed: state.resumes } : {}),
    });
    const root = "RUN-" + ++state.runs;
    if (body.mode === "change") {
      const now = changing(body.scope);
      // The run outlives its page, so a page that is gone hears of it only from /changes.
      const report = (status, result) => {
        now.canStart = true;
        now.change = { ...state.made, ended: status, outcome: status === "Finished" ? state.outcome : null, runId: root, running: false, unsaved: status !== "Finished" };
        if (status === "Finished") send({ type: "outcome", runId: root, ...state.outcome });
        send({ type: "change", runId: root, change: now.change });
        send(run(root, "", "atlas_frontend", status, result));
        send({ type: "end", runId: root, status, result });
        response.end();
      };
      state.live.set(root, report);
      Object.assign(now, { canStart: false, reason: "An agent is already changing this task",
        change: { ...state.made, commit: "", files: [], checks: [], canApprove: false, runId: root, running: true } });
      send(run(root, "", "atlas_frontend", "Running"));
      send({ type: "activity", runId: root, text: "Editing web/src/x.tsx" });
      if (body.question.startsWith("hold")) return;
      if (body.question.startsWith("fail")) return report("Failed", "Timed out after 30 minutes");
      return setTimeout(() => report("Finished", "Changed"), 200);
    }
    const children = [];
    const child = (agent) => {
      const id = "RUN-" + ++state.runs;
      children.push([id, agent]);
      send(run(id, root, agent, "Running"));
      return id;
    };
    const end = (status, result, answer, work) => {
      for (const [id, agent] of children) send(run(id, root, agent, status, status === "Finished" ? "Returned findings to the orchestrator" : "End not observed"));
      if (answer) send({ type: "answer", runId: root, sequence: state.sequence, ...answer });
      if (work) send({ type: "work", runId: root, error: "", unconfirmed: false, ...work });
      send(run(root, "", "atlas_orchestrator", status, result));
      send({ type: "end", runId: root, status, result });
      response.end();
    };
    state.live.set(root, end);
    state.saving = () => send({ type: "activity", runId: root, text: "Saving to the backlog" });
    response.on("close", () => state.closed.push(root));
    send({ type: "heartbeat" });
    send(run(root, "", "atlas_orchestrator", "Running"));
    const notes = state.sharesNotes && state.notes(body);
    if (notes) send({ type: "notes", runId: root, objective: null, tasks: [], truncated: false, reason: "", ...notes });
    if (body.question === "fail") return end("Failed", "Timed out after 300 seconds");
    // Work is keyed by the request, as the real helper does.
    const make = (n, kind, title, links) => {
      const made = state.atlas.add(kind, { title, ...(links ? { links } : {}) }, "chat-" + body.requestId + "/" + n, root);
      if (made.created) state.atlas.runs[made.id] = { createdFrom: { ...run(root, "", "atlas_orchestrator", "Finished", "Answered"),
        recorder: "helper", sessionRef: "session-1" }, runs: [] };
      return { id: made.id, kind, title: made.title, status: made.status, version: made.version, created: made.created };
    };
    const short = { summary: "Recorded what you asked for.", known: [], unknown: [] };
    if (state.reviewAnswer) return end(state.reviewAnswer.status, "Answered", {
      ...short, summary: "The ticket is done. Please mark it done.", closeReview: state.reviewAnswer.closeReview,
    });
    if (body.question === "Create and start an Architecture task: show callers") {
      return end("Finished", "Answered", short, { items: [make(1, "task", "Wrong team")] });
    }
    if (body.question === "Create and start a task: analyze Architecture") {
      const made = make(1, "task", "Identify callers");
      state.atlas.find(made.id).team = "Architecture";
      return end("Finished", "Answered", short, { items: [made] });
    }
    if (body.question === "add a task" || body.question === "Create and start a task: confirm callers") return end("Finished", "Answered", short, { items: [make(1, "task", "Name an owner " + secretHtml)] });
    if (body.question === "add an objective") {
      const tasks = [make(1, "task", "List the callers"), make(2, "task", "Agree the new term")];
      return end("Finished", "Answered", short, { items: [...tasks, make(3, "objective", "Retire the old route",
        tasks.map((t) => ({ taskId: t.id, version: 1 })))] });
    }
    if (body.question === "add in parts" || body.question === "Report the previous task save. Do not create new work.") {
      const first = make(1, "task", "Part one");
      return end("Finished", "Answered", short, first.created
        ? { items: [first], error: "Atlas stopped answering before the second task was saved" } : { items: [first, make(2, "task", "Part two")] });
    }
    if (body.question === "add unconfirmed") return end("Finished", "Answered", short, { items: [], unconfirmed: true,
      error: "Atlas did not confirm the save" });
    if (body.question === "add some unconfirmed") return end("Finished", "Answered", short, { unconfirmed: true,
      items: [make(1, "task", "Confirmed part")], error: "Atlas did not confirm the rest" });
    if (body.question === "add after restart") {
      return end("Finished", "Answered", short, { items: [{ ...make(1, "task", "Kept part"), created: false }],
        retryable: false, error: "Saved 1 of 3 before the helper restarted. Ask for the missing ones by name." });
    }
    if (body.question === "save slowly") {
      state.saving();
      return state.finish = () => end("Finished", "Answered", short, { items: [make(1, "task", "Saved slowly")] });
    }
    if (body.question === "save then drop") {
      state.saving();
      return setTimeout(() => response.destroy(), 100);
    }
    if (body.question === "add nothing") return end("Finished", "Answered", short, { items: [], error: "The proposal had no criteria" });
    if (body.question === "add then drop") {
      const made = make(1, "task", "Saved before the drop");
      if (!made.created) return end("Finished", "Answered", short, { items: [made] });
      send({ type: "answer", runId: root, sequence: state.sequence, ...short });
      send(run(root, "", "atlas_orchestrator", "Finished", "Answered"));
      return setTimeout(() => response.destroy(), 100);
    }
    if (state.traces?.[body.question]) return end("Finished", "Answered", { ...short, summary: "Traced.", traces: state.traces[body.question] });
    const modeler = child("atlas_modeler");
    send({ type: "activity", runId: root, text: "Asking Atlas modeler" });
    // Split one event over two writes.
    const line = JSON.stringify({ type: "activity", runId: modeler, text: "Tracing what points to Market Risk" }) + "\n";
    response.write(line.slice(0, 20));
    await new Promise((resolve) => setTimeout(resolve, 60));
    response.write(line.slice(20));
    if (body.question === "drop") return setTimeout(() => response.destroy(), 300);
    if (body.question === "hold") return child("");
    await new Promise((resolve) => setTimeout(resolve, 300));
    end("Finished", "Answered", {
      summary: state.summary || "Market Risk includes one application.\n" + secretHtml,
      known: [
        { text: "It includes the Market Risk application.", refs: ["Application/risk", "constructor", "Nowhere/missing"], supported: true, basis: "catalog" },
        { text: "Nightly results are always complete.", refs: [], supported: false, basis: "" },
        ...(state.sharesNotes ? [{ text: "The format is agreed.", refs: ["T-1"], supported: true, basis: "work" }] : []),
      ],
      unknown: ["Whether callers outside the catalog exist. " + secretHtml],
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ state, server, port: server.address().port })));
}

// Changed and retained paths come from Atlas. The page shows them as they are and links both ends.
async function checkTraces(browser) {
  const { state, server, port } = await fakeHelper();
  try {
    const page = await browser.newPage({ viewport: { width: 1380, height: 910 } });
    page.setDefaultTimeout(8000);
    const problems = [];
    page.on("pageerror", (error) => problems.push(error.message));
    state.sequence = (await (await page.request.get(base + "/api/explorer")).json()).sequence;
    const stream = "Platform/enterprise-messaging#stream", from = "Contract/initial-architecture/0";
    const row = (source, access, change) => ({ from: source, to: stream, access, selectedBy: from, change });
    const aurora = "Product/amazon-aurora", database = "Platform/enterprise-database#relational";
    state.traces = {
      "Who loses access?": [{ subject: "Platform/enterprise-messaging", comparison: { without: "subscribe" }, gaps: ["No owner " + secretHtml], issues: [], proposals: [{ key: "Contract/messaging-subscription-loss/1", status: "Assess" }],
        connections: [row("Application/fraud#monitor", "subscribe", "lost"), row("Application/transaction#publisher", "publish", "kept")],
        uses: [{ from: stream, through: ["Blueprint/managed-msk/2.0.0"], product: "Product/msk", selectedBy: from, change: "kept" }] }],
      "What would RDS change?": [{ subject: "Platform/enterprise-database", comparison: { contract: "Contract/enterprise-database-rds/1", status: "Assess", baseline: state.sequence },
        gaps: [], issues: [], connections: [], truncated: true, uses: [{ from: "Application/orders#ledger", through: [database, "Blueprint/managed-rds/2.0.0"],
          product: "Product/amazon-rds", selectedBy: from, change: "changed", before: [database, "Blueprint/managed-aurora/2.0.0", aurora] }] }],
      "Which use it today?": [{ subject: aurora, comparison: {}, gaps: [], issues: [], connections: [],
        uses: [{ from: "Application/orders#ledger", through: [database], product: aurora, selectedBy: from }] }],
      "Where is it used?": [{ subject: "Product/memgraph", comparison: { contract: "Contract/atlas-foundation/1", status: "Released", baseline: 5, sequence: 6 },
        gaps: [], issues: [], connections: [], uses: [{ from: "Application/atlas#graph", through: [], product: "Product/memgraph", selectedBy: from, change: "kept" }] }],
    };
    const chat = page.getByRole("complementary", { name: "Chat" });
    const field = chat.getByRole("textbox");
    const answer = chat.getByRole("group", { name: "Answer" });
    const ask = async (question) => {
      const count = await answer.count();
      await field.fill(question);
      await field.press("Enter");
      await expect(answer).toHaveCount(count + 1);
      return answer.last().locator(".chat-panel").filter({ hasText: "Paths for" });
    };
    await page.goto(base + "/#chat=" + port + "." + token);
    await page.goto(base + "/#entities/Platforms/enterprise-messaging/overview");
    let paths = await ask("Who loses access?");
    // The counts stay on the closed line.
    await expect(paths.locator("summary")).toHaveText("Paths for Enterprise Messaging1 lost, 2 retained");
    await paths.locator("summary").press("Enter");
    await expect(paths).toContainText("This is an assumption, not a recorded proposal.");
    await expect(paths.getByRole("listitem").first()).toContainText("(subscribe)");
    await expect(paths.getByRole("listitem").first().getByRole("link").first()).toHaveAttribute("href", /select=Application%2Ffraud%23monitor/);
    await expect(paths).toContainText("No owner " + secretHtml);
    await expect(paths.getByRole("link", { name: "Transaction Stream Ingestion Only" })).toHaveAttribute("href", /messaging-subscription-loss/);
    await expect(paths.locator("img, b")).toHaveCount(0);
    if (shots) await page.screenshot({ path: shots + "/paths.png" });
    await expect(chat).not.toContainText("The catalog changed");
    expect(await chat.locator(".chat-entry").evaluate((el) => [...el.childNodes].filter((n) => n.nodeType === 3).length)).toBe(0);

    const before = state.sequence;
    state.sequence++;
    paths = await ask("What would RDS change?");
    await expect(chat).toContainText("The catalog changed since the previous answer, from sequence " + before + " to " + (before + 1));
    await expect(paths.locator("summary")).toContainText("1 changedShortened");
    await paths.locator("summary").click();
    await expect(paths).toContainText("If this proposal were released:");
    await expect(paths).toContainText("Today:");
    await expect(paths.getByRole("link", { name: "Amazon Aurora" })).toBeVisible();
    paths = await ask("Which use it today?");
    await expect(paths.locator("summary")).toContainText("1 recorded today");
    await paths.locator("summary").click();
    await expect(paths).not.toContainText("Inferred from the catalog");
    paths = await ask("Where is it used?");
    await paths.locator("summary").click();
    await expect(paths).toContainText("Today compared with the release");
    await expect(paths).toContainText("Released at sequence 6.");

    // A cited link opens that record, with a chat of its own. The first chat is still there.
    await paths.getByRole("listitem").getByRole("link", { name: "Memgraph" }).click();
    await expect(chat.getByRole("heading", { name: /Memgraph/ })).toBeVisible();
    await expect(answer).toHaveCount(0);
    await ask("Which use it today?");
    const runs = state.requests.filter((r) => r.path === "/runs").map((r) => r.body);
    expect(runs.at(-1).scope).toBe("Product/memgraph");
    expect(runs.at(-1).chatId).not.toBe(runs[0].chatId);
    expect(new Set(runs.slice(0, -1).map((r) => r.chatId)).size).toBe(1);
    expect(problems).toEqual([]);
    await page.close();
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

async function checkBacklog(browser) {
  const page = await browser.newPage({ viewport: { width: 1380, height: 910 }, hasTouch: true });
  page.setDefaultTimeout(5000);
  const atlas = fakeAtlas();
  const writes = [];
  await page.route("**/*", (route) => {
    if (route.request().method() === "GET") return route.continue();
    writes.push(route.request().url());
    return route.abort();
  });
  await atlas.install(page);
  const blocked = { status: "Blocked", priority: "High", owner: "test_owner" };
  atlas.add("task", { ...blocked, title: "Journal" });
  atlas.add("task", { ...blocked, title: "Archive", owner: "another" });
  atlas.add("task", { ...blocked, title: "Journal", team: "Architecture" });
  atlas.add("task", { ...blocked, title: "Journal", priority: "Normal" });
  atlas.add("task", { ...blocked, title: "Journal", status: "Done" });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const chat = page.locator(".chat");
  const field = chat.getByRole("textbox", { name: "Filter backlog" });
  const rows = page.locator(".work-row");
  const ids = () => rows.evaluateAll((list) => list.map((a) => a.hash));
  const shot = async (name) => {
    if (!shots) return;
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: shots + "/backlog-" + name + ".png" });
  };
  await page.goto(base + "/#tasks/backlog");
  await page.getByLabel("Search work").fill("Journal");
  for (const [key, value] of Object.entries({ ...blocked, team: "Development" }))
    await page.getByLabel("Filter by " + key).selectOption(value);
  await expect(rows).toHaveCount(1);
  const manual = await ids();
  await page.getByLabel("Search work").fill("");
  await page.getByLabel("Filter by owner").selectOption("");
  await button("Open chat").press("Enter");
  await expect(field).toBeFocused();
  const request = "Show blocked high-priority Development tasks";
  await field.fill(request);
  await field.press("Enter");
  await expect(chat).toContainText("Proposed · 2 tasks");
  await field.press("Tab");
  await expect(button("Preview filters")).toBeFocused();
  expect(await button("Preview filters").evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  await shot("wide");
  await chat.getByLabel("Proposed team").selectOption("Architecture");
  await button("Cancel").press("Enter");
  await expect(field).toBeFocused();
  await expect(rows).toHaveCount(2);
  await field.fill(request + " owned by test_owner about Journal");
  await field.press("Enter");
  await expect(chat).toContainText("Proposed · 1 task");
  await expect(rows).toHaveCount(2);
  await button("Apply filters").press("Enter");
  await expect(chat).toContainText("Applied · 1 task");
  expect(await ids()).toEqual(manual);
  await field.fill("Delete tasks");
  await field.press("Enter");
  await expect(chat.getByRole("alert")).toContainText("unchanged");
  expect(await ids()).toEqual(manual);
  await button("Undo").press("Enter");
  await expect(rows).toHaveCount(2);
  await page.setViewportSize({ width: 390, height: 844 });
  await button(request).tap();
  await chat.getByLabel("Proposed text").fill("unmatched".repeat(30));
  await expect(chat).toContainText("No matches");
  expect(await chat.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await shot("narrow");
  await button("Apply filters").tap();
  await field.press("Escape");
  await expect(button("Open chat")).toBeFocused();
  await expect(page.locator(".work-empty")).toContainText("No matching work");
  await button("Undo filters").tap();
  await expect(rows).toHaveCount(2);
  expect([...writes, ...atlas.posts]).toEqual([]);
  await page.close();
}

// Creating, opening and recording work.
async function checkWork(browser) {
  const { state, server, port } = await fakeHelper();
  const { atlas } = state;
  try {
    state.canCreateWork = state.runCanCreate = true;
    const page = await browser.newPage({ viewport: { width: 1380, height: 910 } });
    page.setDefaultTimeout(8000);
    const problems = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("request", (request) => {
      const own = request.url().startsWith("http://127.0.0.1:" + port) || request.url().endsWith("/api/work");
      if (!own && request.method() !== "GET") problems.push("Atlas write " + request.url());
    });
    state.sequence = (await (await page.request.get(base + "/api/explorer")).json()).sequence;
    await atlas.install(page);
    const one = atlas.add("task", { title: "Confirm the callers", evidence: "Two callers listed." }).id;
    const done = atlas.add("task", { title: "Name the owner", status: "Done", evidence: "Named." }).id;
    const goal = atlas.add("objective", { title: "Move the pricing feed", links: [{ taskId: one, version: 1 }, { taskId: done, version: 1 }] }).id;
    const saved = (id, fields) => ({ id, version: 2, recorder: "helper", client: "claude", agent: "atlas_orchestrator", parentRunId: "",
      continuesRunId: "", sessionRef: "s-" + id, workedOn: [{ id: one, version: 1 }, { id: goal, version: 1 }], status: "Finished", startedAt: "2026-01-01T10:00:00Z",
      endedAt: fields.status === "Running" ? "" : "2026-01-01T10:04:00Z", requestedModel: "", requestedEffort: "", model: "",
      effort: "", result: "", ...fields });
    atlas.runs[one] = { createdFrom: saved("RUN-901", { workedOn: [], result: "Asked for the callers to be confirmed" }), runs: [
      saved("RUN-907", { parentRunId: "RUN-850", sessionRef: "", agent: "atlas_modeler" }),
      saved("RUN-906", { status: "Running" }),
      saved("RUN-905", { status: "Running", recorder: "session", client: "codex", agent: "atlas_engineer" }),
      saved("RUN-904", { parentRunId: "RUN-903", sessionRef: "", agent: "atlas_discovery", workedOn: [], result: "Matched one caller" }),
      saved("RUN-903", { result: "Found two callers. " + secretHtml }),
      saved("RUN-902", { status: "Failed", result: "End not observed" }),
    ] };
    const button = (name) => page.getByRole("button", { name, exact: true });
    const chat = page.getByRole("complementary", { name: "Chat" });
    const field = chat.getByRole("textbox");
    const live = chat.locator("[aria-live]");
    const view = page.locator(".work-view");
    const history = view.getByRole("region", { name: "Agent runs" });
    const answer = chat.getByRole("group", { name: "Answer" });
    const card = (name) => chat.getByRole("group", { name, exact: true });
    const asked = () => state.requests.filter((r) => r.path === "/runs").map((r) => r.body);
    const ask = async (question) => {
      await field.fill(question);
      await field.press("Enter");
      await expect(field).toHaveValue("");
    };
    const shot = async (name) => {
      if (!shots) return;
      await page.screenshot({ path: shots + "/" + name + ".png" });
    };

    // Without a helper the page still shows runs, but cannot say that one is still going.
    await page.goto(base + "/#tasks/backlog/" + one);
    await expect(history).toContainText("Asked for the callers to be confirmed");
    const row = (id) => history.locator("li").filter({ has: page.locator(":scope > small", { hasText: new RegExp("^" + id + " ") }) }).last();
    await expect(row("RUN-906")).toContainText("Status unknown");
    await expect(row("RUN-905")).toContainText("Reported by the session");
    await expect(row("RUN-905")).toContainText("Running");
    await expect(row("RUN-903")).toContainText("Read " + one + " at v1");
    await expect(row("RUN-903").getByRole("list", { name: "Specialists" })).toContainText("Matched one caller");
    await expect(history.locator("img, b")).toHaveCount(0);
    await expect(row("RUN-904")).not.toContainText("Read ");
    await expect(row("RUN-907")).toContainText("Specialist for RUN-850"); // Its parent is not in the list.
    // The run that created the task belongs to another thread.
    await expect(button("Continue chat from RUN-901")).toHaveCount(0);
    await expect(history.getByRole("button")).toHaveCount(1);
    await button("Continue chat from RUN-903").press("Enter");
    await expect(chat).toBeFocused();
    await expect(chat).toContainText("Chat is not connected");
    await page.goto(base + "/#tasks/backlog/" + done);
    await expect(history).toContainText("No run recorded");
    await expect(history).toContainText("No recorded run has worked on this.");

    // An Atlas without runs shows no section and no error.
    atlas.hasRuns = false;
    const gone = page.waitForResponse((r) => r.url().includes("/api/runs"));
    await button("Refresh tasks").click();
    await gone;
    await expect(history).toHaveCount(0);
    await expect(view.getByRole("alert")).toHaveCount(0);
    atlas.hasRuns = true;
    // An unknown item or a storage failure is reported, not hidden.
    for (atlas.runsError of [404, 503]) {
      await button("Refresh tasks").click();
      await expect(view).toContainText("Unable to load runs. Unknown work item.");
      atlas.runsError = 0;
      await button("Refresh tasks").click();
      await expect(view).not.toContainText("Unable to load runs");
    }

    // The backlog chat filters the list locally.
    await page.goto(base + "/#chat=" + port + "." + token);
    await page.goto(base + "/#tasks/backlog");
    await expect(chat.getByRole("textbox", { name: "Filter backlog" })).toBeVisible();

    // Opening a task from the list starts a chat on it.
    await view.locator(".work-row").filter({ hasText: "Confirm the callers" }).click();
    await expect(chat.getByRole("heading", { name: "Task " + one + " · Confirm the callers" })).toBeVisible();
    await expect(row("RUN-906")).toContainText("Running");
    await expect(chat).toContainText("Continuing RUN-903");
    await button("Start new chat").press("Enter");
    await expect(chat).not.toContainText("Continuing RUN-903");
    await expect(field).toBeFocused();
    await expect(chat).toContainText("You choose whether to start it");
    await expect(button("What is blocking this?")).toBeVisible();
    await button("What is left to do?").press("Enter");
    await expect(answer).toBeVisible();
    expect(Object.keys(asked()[0]).sort()).toEqual(["chatId", "client", "mode", "question", "requestId", "scope"]);
    expect(asked()[0].scope).toBe(one);
    expect(asked()[0].requestId).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    // A question creates nothing.
    await expect(chat.getByRole("group", { name: /created|No work/i })).toHaveCount(0);
    expect(atlas.tasks).toHaveLength(2);
    await shot("task-history");

    // Save the answer as evidence. Another client changed the task first.
    await answer.getByText("Text to add").click();
    await expect(answer).toContainText("Read " + one + " at v1");
    const added = await answer.locator("blockquote").innerText();
    expect(added).toMatch(/^2026-01-0[23] · Chat answer from RUN-\d+\n> Market Risk includes one application\.\n> </);
    atlas.change(one, { owner: "atlas_modeler" });
    expect(atlas.posts).toHaveLength(0);
    await button("Save to evidence").press("Enter");
    await expect(answer).toContainText(one + " changed to v2, so nothing was saved.");
    await expect(view).toContainText("atlas_modeler");
    await shot("evidence-changed");
    await button("Save to evidence").click();
    await expect(answer).toContainText("Saved to " + one + " as v3.");
    await expect(live).toHaveText("Saved to " + one + " as v3.");
    await expect(button("Save to evidence")).toHaveCount(0);
    expect(atlas.find(one)).toMatchObject({ evidence: "Two callers listed.\n\n" + added, status: "Backlog", owner: "atlas_modeler" });
    expect(atlas.posts.at(-1)).toMatchObject({ expected: 2, kind: "task", runId: added.match(/RUN-\d+/)[0] });
    await expect(view).toContainText("Chat answer from RUN-");
    await expect(answer).toContainText("It is now v3");
    await answer.getByText("Saved to").scrollIntoViewIfNeeded();
    await shot("evidence-saved");
    // The reply is lost after Atlas saved it. Saving again adds nothing.
    await button("What is blocking this?").click();
    await expect(answer).toHaveCount(2);
    atlas.loseReply = true;
    await button("Save to evidence").click();
    await expect(answer.last()).toContainText("The save was not confirmed.");
    atlas.loseReply = false;
    await button("Save to evidence").click();
    await expect(answer.last()).toContainText("Saved to " + one + " as v4.");
    expect(atlas.find(one).evidence.match(/Chat answer from/g)).toHaveLength(2);

    // Resume a saved chat, then one whose session is gone.
    const before = asked().at(-1).chatId;
    await button("Continue chat from RUN-903").click();
    await expect(field).toBeFocused();
    await ask("Go on");
    await expect(chat).toContainText("Continued from RUN-903.");
    expect(asked().at(-1)).toMatchObject({ continuesRunId: "RUN-903", scope: one });
    expect(asked().at(-1).chatId).not.toBe(before);
    await expect(answer).toHaveCount(3);
    await expect(chat).not.toContainText("Continuing RUN-903");
    await ask("And then");
    await expect(answer).toHaveCount(4);
    expect(asked().at(-1).continuesRunId).toBeUndefined();
    state.resumes = false;
    await button("Continue chat from RUN-903").click();
    await ask("fail");
    await expect(card("Run Failed")).toContainText("This started without the session for RUN-903.");
    await button("Retry").click();
    await expect(card("Run Failed")).toHaveCount(2);
    expect(asked().at(-1)).toEqual(asked().at(-2));
    await expect(chat).toContainText("Continuing RUN-903");

    // An objective has its own chat.
    await page.goto(base + "/#tasks/" + goal);
    await expect(chat.getByRole("heading", { name: "Objective " + goal + " · Move the pricing feed" })).toBeVisible();
    await expect(button("What is left to do?")).toBeVisible();
    await ask("add an objective");
    const objective = card("Work created");
    await expect(objective.getByRole("listitem")).toHaveCount(3);
    await expect(objective.getByRole("listitem").first()).toContainText("Retire the old route");
    await expect(objective).toContainText("Not started.");
    await shot("objective-created");
    await objective.getByRole("link", { name: "Retire the old route" }).press("Enter");
    await expect(view.getByRole("heading", { name: "Retire the old route" })).toBeVisible();
    await expect(view.locator(".work-row")).toHaveCount(2);
    await expect(history).toContainText("atlas_orchestrator");
    await expect(field).toBeFocused();
    await shot("objective-page");

    // Switching keeps pending runs and drafts separate.
    await page.goto(base + "/#entities/Platforms/risk/current/architecture");
    const mode = (name) => chat.getByRole("button", { name, exact: true });
    await expect(mode("Atlas")).toHaveAttribute("aria-pressed", "true");
    await expect(chat).toContainText("Switch to Developer");
    await expect(chat.locator(".chat-scope")).toHaveCount(1);
    const beforeSwitch = atlas.tasks.length;
    await ask("add a task");
    await expect(card("Run not started")).toContainText("Switch to Developer");
    await button("Retry").press("Enter");
    await expect(card("Run not started")).toHaveCount(2);
    expect(asked().at(-1)).toEqual(asked().at(-2));
    expect(atlas.tasks).toHaveLength(beforeSwitch);
    await ask("hold");
    await expect(chat).toContainText("Unidentified specialist"); // Wait for both halves of the scripted event.
    const riskRun = asked().at(-1);
    expect(riskRun).toMatchObject({ mode: "atlas", scope: "Platform/risk" });
    await field.fill("Draft about Risk");
    await mode("Developer").press("Enter");
    await expect(mode("Developer")).toHaveAttribute("aria-pressed", "true");
    await expect(chat).not.toContainText("Market Risk");
    await expect(field).toHaveValue("");
    await field.fill("New UI request");
    [...state.live.values()].at(-1)("Finished", "Answered", { summary: "Catalog reply", known: [], unknown: [] });
    await expect(chat).not.toContainText("Catalog reply");
    await mode("Atlas").press("Space");
    await expect(chat).toContainText("Catalog reply");
    await expect(field).toHaveValue("Draft about Risk");
    await mode("Developer").press("Enter");
    await expect(field).toHaveValue("New UI request");
    await expect(chat).toContainText("A request for work creates a task in the backlog. You choose whether to start it.");
    await ask("add a task");
    const task = card("Task created");
    await expect(task).toContainText("Backlog");
    expect(atlas.tasks).toHaveLength(beforeSwitch + 1);
    expect(asked().at(-1)).toMatchObject({ mode: "developer", scope: "developer" });
    expect(asked().at(-1).chatId).not.toBe(riskRun.chatId);
    expect(asked().at(-1).continuesRunId).toBeUndefined();
    await mode("Atlas").click();
    await expect(task).toHaveCount(0);
    await expect(chat.locator(".chat-scope")).toHaveCount(1);
    await expect(chat).not.toContainText("No task selected");
    await expect(chat).not.toContainText("Name an owner");
    await expect(field).toHaveValue("Draft about Risk");
    await mode("Developer").click();
    await expect(chat.locator(".chat-scope")).toHaveCount(1);
    await expect(task).toContainText("Not started.");
    await expect(task.locator("img, b")).toHaveCount(0);
    await expect(live).toHaveText(/Created T-\d+, not started\.$/);
    await expect(button("Retry")).toHaveCount(0);
    await expect(button("Save to evidence")).toHaveCount(0);
    await shot("task-created");
    await ask("add a task");
    await expect(task).toHaveCount(2); // Asking again is a new request.
    expect(asked().at(-1).requestId).not.toBe(asked().at(-2).requestId);

    // Partial failure: Retry reuses the request and completes it.
    await ask("add in parts");
    const partly = card("Some work was not saved");
    await expect(partly).toContainText("Atlas stopped answering before the second task was saved");
    await expect(partly).toContainText("Part one");
    await shot("partial");
    await button("Retry").press("Enter");
    await expect(card("Work created").getByRole("listitem")).toHaveCount(2);
    await expect(card("Work created")).toContainText("Already created by this request");
    expect(asked().at(-1)).toEqual(asked().at(-2));
    expect(atlas.tasks.filter((t) => t.title.startsWith("Part "))).toHaveLength(2);
    await ask("add nothing");
    await expect(card("No work was saved")).toContainText("The proposal had no criteria");

    // Atlas saved a task but its answer was lost. The page does not claim that nothing was saved.
    await ask("add unconfirmed");
    const unsure = card("Not confirmed");
    await expect(unsure).toContainText("Atlas did not confirm the save");
    await expect(unsure).toContainText("Check the backlog, or Retry. It won't create a second one.");
    await expect(card("No work was saved")).toHaveCount(1);
    await expect(live).toHaveText(/Saving was not confirmed\.$/);
    await shot("not-confirmed");
    await button("Retry").click();
    await expect(unsure).toHaveCount(2);
    expect(asked().at(-1)).toEqual(asked().at(-2));
    await expect(unsure.last().getByRole("link", { name: "the backlog" })).toHaveAttribute("href", "#tasks/backlog");
    await ask("add some unconfirmed");
    await expect(card("Some work is not confirmed")).toContainText("Confirmed part");

    // After a helper restart, the saved items do not read as the whole request.
    await ask("add after restart");
    await expect(partly.last()).toContainText("Saved 1 of 3 before the helper restarted. Ask for the missing ones by name.");
    await expect(partly.last()).toContainText("Already created by this request");
    await expect(card("Already created by this request")).toHaveCount(0);
    await expect(partly.last().getByText("Retry", {exact: true})).toHaveCount(0);
    await shot("after-restart");

    // Stop has no effect once saving starts.
    await ask("save slowly");
    const active = card("Run Running");
    await expect(active).toContainText("Saving to the backlog");
    await expect(active).toContainText("Saving…");
    await expect(button("Stop run")).toHaveCount(0);
    await expect(chat).toContainText("New requests are unavailable until the work is saved.");
    await expect(field).toBeFocused();
    await shot("saving");
    state.finish();
    await expect(task.last()).toContainText("Saved slowly");
    await expect(chat.getByText("Saving…")).toHaveCount(0);
    state.lateStop = true;
    await ask("hold");
    await expect(active).toContainText("Unidentified specialist");
    await button("Stop run").press("Enter");
    await expect(active).toContainText("Saving…");
    await expect(button("Stopping…")).toHaveCount(0);
    await expect(task.last()).toContainText("Saved despite Stop");
    await expect(chat).toContainText("Stop came too late. The run was already saving work.");
    state.lateStop = false;
    await ask("save then drop");
    await expect(chat).toContainText("Work was being saved, so it may be in the backlog. Retry will not create a second one.");

    // The connection drops after the save.
    await ask("add then drop");
    await expect(chat).toContainText("Retry will not create a second one.");
    await expect(live).toHaveText("Connection lost after the run finished.");
    await shot("dropped");
    await button("Retry").click();
    await expect(card("Already created by this request")).toContainText("Saved before the drop");
    expect(asked().at(-1)).toEqual(asked().at(-2));
    expect(atlas.tasks.filter((t) => t.title === "Saved before the drop")).toHaveLength(1);
    // Editing makes a new request, even with the same words.
    await ask("drop");
    await expect(card("Run status unknown").last()).toContainText("a task may have been created");
    await button("Edit request").click();
    await field.press("Enter");
    await expect(card("Run status unknown")).toHaveCount(3);
    expect(asked().at(-1).requestId).not.toBe(asked().at(-2).requestId);

    // Work created while a task view is already open.
    await ask("hold");
    await expect(active).toContainText("Unidentified specialist");
    await button("Open task manager").click();
    const manager = page.getByRole("complementary", { name: "Task manager" });
    await expect(manager).toContainText("Confirm the callers");
    await expect(manager).not.toContainText("Made meanwhile");
    const made = atlas.add("task", { title: "Made meanwhile" });
    [...state.live.values()].at(-1)("Finished", "Answered", { summary: "Done.", known: [], unknown: [] }, { items: [made] });
    await expect(manager).toContainText("Made meanwhile");
    await page.goto(base + "/#tasks/backlog");
    await expect(view.locator(".work-row").filter({ hasText: "Saved before the drop" })).toHaveCount(1);
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state])))
      .not.toMatch(/add|drop|Market Risk/);

    // /status says no, but the run says it can create work. The run is right.
    state.canCreateWork = false;
    await page.reload();
    await page.goto(base + "/#tasks/backlog/" + done);
    await button("Open chat").click();
    await expect(chat).toContainText("Chat can't create tasks here.");
    await button("Tell me about this").click();
    await expect(field).toHaveAttribute("placeholder", "Ask or request work");
    await expect(button("Save to evidence")).toBeVisible();
    await ask("drop");
    await expect(card("Run status unknown")).toContainText("a task may have been created");
    // Losing the connection reads /status again. The run still counts.
    await expect(field).toHaveAttribute("placeholder", "Ask or request work");
    await page.goto(base + "/#tasks/backlog/" + one);
    await expect(chat).toContainText("A request for work creates a task");
    // The other way round: the run says it cannot.
    state.runCanCreate = false;
    state.canCreateWork = true;
    await ask("drop");
    await expect(card("Run status unknown")).toBeVisible();
    await expect(card("Run status unknown")).not.toContainText("may have been created");
    await button("Tell me about this").click();
    await expect(answer).toBeVisible();
    await expect(button("Save to evidence")).toHaveCount(0);
    state.runCanCreate = true;
    await page.goto(base + "/#tasks/backlog");

    // Narrow: the chat covers the task and gives focus back.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base + "/#tasks/backlog/" + one);
    await expect(chat).toHaveCount(0);
    await expect(history).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await history.scrollIntoViewIfNeeded();
    await shot("narrow-history");
    await button("Open chat").press("Enter");
    await expect(field).toBeFocused();
    await expect(page.locator(".desk")).toHaveAttribute("inert", "");
    expect(await chat.boundingBox()).toMatchObject({ x: 0, width: 390 });
    await ask("add an objective");
    await expect(card("Work created")).toBeVisible();
    expect(await chat.locator(".chat-thread").evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await card("Work created").scrollIntoViewIfNeeded();
    await shot("narrow-created");
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement.closest(".chat"))).toBe(true);
    }
    await field.focus();
    await page.keyboard.press("Escape");
    await expect(chat).toHaveCount(0);
    await expect(button("Open chat")).toBeFocused();
    await button("Open chat").click();
    await card("Work created").getByRole("link", { name: "List the callers" }).press("Enter");
    await expect(chat).toHaveCount(0);
    await expect(view.getByRole("heading", { name: "List the callers" })).toBeVisible();
    await expect(button("Open chat")).toBeFocused();
    expect(problems).toEqual([]);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

// Notes shared by the chats of one objective.
async function checkNotes(browser) {
  const { state, server, port } = await fakeHelper();
  const { atlas } = state;
  try {
    state.canCreateWork = state.runCanCreate = state.sharesNotes = true;
    const page = await browser.newPage({ viewport: { width: 1380, height: 910 } });
    page.setDefaultTimeout(8000);
    const problems = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("request", (request) => {
      const own = request.url().startsWith("http://127.0.0.1:" + port) || request.url().endsWith("/api/work");
      if (!own && request.method() !== "GET") problems.push("Atlas write " + request.url());
    });
    state.sequence = (await (await page.request.get(base + "/api/explorer")).json()).sequence;
    await atlas.install(page);
    const task = (title, fields) => atlas.add("task", { title, ...fields }).id;
    const main = task("Pick the format");
    const other = task("Measure the delay", { evidence: "Decision: Measure at the gateway\nThe delay is 40 ms.", status: "Done" });
    const last = task("Agree the owner");
    const link = (taskId) => ({ taskId, version: 1 });
    const one = atlas.add("objective", { title: "Move the pricing feed", links: [link(last), link(other), link(main)] }).id;
    const two = atlas.add("objective", { title: "Retire the batch job", links: [link(main)] }).id;
    atlas.change(other, { evidence: "Decision: Measure at the client" });
    const links = (id) => atlas.find(id).links;
    const noted = (id, fields) => ({ id, version: 1, title: atlas.find(id).title, status: "Backlog", decisions: [], results: "", questions: [], ...fields });
    // What the helper would send, with the versions each objective links.
    const from = (id) => {
      const objective = atlas.find(id);
      const pin = objective.links.find((l) => l.taskId === other)?.version;
      return {
        objective: noted(id, { version: objective.version, description: "Replace the nightly file.", criteria: "No file is sent.", decisions: ["Keep one format"] }),
        tasks: id !== one ? [] : [
          noted(last, { questions: ["Who owns the feed? " + secretHtml] }),
          noted(other, { version: pin, status: "Done", decisions: ["Measure at the gateway"], results: "The delay is 40 ms.\n" + "A long result. ".repeat(60),
            ...(atlas.find(other).version > pin ? { latest: { version: atlas.find(other).version, status: "Done" } } : {}) }),
        ],
      };
    };
    const opened = (body) => ({ id: body.scope, version: atlas.find(body.scope).version, cut: false,
      pinned: links(body.objective || body.scope)?.find((l) => l.taskId === body.scope)?.version || null });
    state.notes = (body) => body.objective || body.scope.startsWith("OBJ-") ? { ...from(body.objective || body.scope), open: opened(body) }
      : body.scope === main ? { open: { ...opened(body), cut: true }, reason: main + " is linked to two objectives. Open it from one of them." } : undefined;
    const button = (name) => page.getByRole("button", { name, exact: true });
    const chat = page.getByRole("complementary", { name: "Chat" });
    const field = chat.getByRole("textbox");
    const live = chat.locator("[aria-live]");
    const answer = chat.getByRole("group", { name: "Answer" });
    const line = chat.locator(".chat-notes summary");
    const open = chat.getByRole("group", { name: "Notes from " + one });
    const asked = () => state.requests.filter((r) => r.path === "/runs").map((r) => r.body);
    const ask = async (question) => {
      const count = await answer.count();
      await field.fill(question);
      await field.press("Enter");
      await expect(answer).toHaveCount(count + 1);
      for (const text of await line.allTextContents()) expect(text).toMatch(/open questions?(\. .+)?$/);
    };
    const shot = async (name) => { if (shots) await page.screenshot({ path: shots + "/" + name + ".png" }); };

    // Under an objective, the chat names it and starts with one closed line of notes.
    await page.goto(base + "/#chat=" + port + "." + token);
    await page.goto(base + "/#tasks/" + one + "/" + main);
    await expect(chat.getByRole("heading", { name: "Task " + main + " in " + one + " · Pick the format" })).toBeVisible();
    await ask("What is left to do?");
    expect(asked().at(-1)).toMatchObject({ scope: main, objective: one });
    await expect(line).toHaveText("Started with notes from " + one + " v1: 2 decisions, 1 result, 1 open question. 1 task has newer work");
    await expect(open).toBeHidden();
    await expect(answer).toBeInViewport();
    await shot("notes-closed");
    await line.focus();
    await page.keyboard.press("Enter");
    await expect(open).toBeVisible();
    await expect(open).toContainText("Measure at the gateway " + other + " at v1");
    await expect(open).toContainText("Who owns the feed? " + secretHtml);
    await expect(open).toContainText("Criteria: No file is sent.");
    await expect(open).not.toContainText("Measure at the client");
    await expect(open.locator("img, b")).toHaveCount(0);
    await expect(open.getByRole("link", { name: last + " at v1" }).first()).toHaveAttribute("href", "#tasks/" + one + "/" + last);
    await expect(open).toContainText(other + " is now v2. These notes use v1.");
    await expect(open).toContainText("Includes every change to " + other + " since v1, up to v2.");
    // The open task was given too, so the notes do not claim to be everything.
    await expect(open).toContainText("The run was given these notes from saved records, and also " + main + " at v1, which is open here.");
    await expect(open).not.toContainText("This chat reads");
    const fact = answer.getByRole("listitem").filter({ hasText: "The format is agreed." });
    await answer.locator("summary", { hasText: "3 facts" }).click();
    await expect(fact).toContainText("From saved work, not checked in the catalog.");
    await expect(answer.getByText("From saved work")).toHaveCount(1);
    await expect(answer.getByText("Unsupported.")).toHaveCount(1);
    await shot("notes-open");

    // Someone else changes the objective first. Nothing is applied until the next click.
    const useLatest = open.getByRole("button", { name: "Use latest: " + other + " v2" });
    atlas.change(one, { nextAction: "Review" });
    expect(atlas.posts).toHaveLength(0);
    await useLatest.press("Enter");
    await expect(open).toContainText(one + " changed to v2, so this was not applied.");
    expect(links(one).map((l) => l.version)).toEqual([1, 1, 1]);
    await open.evaluate((el) => (el.scrollTop = 0));
    await shot("notes-newer");
    // The reply is lost after the change. The next click finds it and does not repeat it.
    atlas.loseReply = true;
    await useLatest.press("Enter");
    await expect(open).toContainText("The change was not confirmed.");
    atlas.loseReply = false;
    await useLatest.press("Enter");
    const changed = one + " now uses " + other + " at v2 instead of v1, including every change in between.";
    await expect(open).toContainText(changed);
    await expect(live).toHaveText(changed);
    await expect(useLatest).toHaveCount(0);
    await expect(field).toBeFocused();
    expect(links(one)).toEqual([link(last), { taskId: other, version: 2 }, link(main)]);
    expect(atlas.find(one)).toMatchObject({ version: 3, nextAction: "Review", title: "Move the pricing feed" });
    expect(Object.keys(atlas.posts.at(-1).item).sort()).toEqual(["id", "links"]);
    expect(atlas.posts.at(-1)).toEqual(atlas.posts.at(-2));

    // A saved answer reaches the other chats only when it is shared.
    await button("Save to evidence").click();
    await expect(answer).toContainText(one + "'s other chats don't see this yet.");
    await expect(answer).toContainText("Includes every change to " + main + " since v1, up to v2.");
    await expect(answer.getByRole("link", { name: main, exact: true }).last()).toHaveAttribute("href", "#tasks/" + one + "/" + main);
    expect(links(one).at(-1)).toEqual(link(main));
    const share = answer.getByRole("button", { name: "Share with " + one + ": " + main + " v2" });
    await expect(answer.getByRole("button", { name: /^Share with/ })).toHaveCount(1);
    await share.scrollIntoViewIfNeeded();
    await shot("share");
    atlas.change(one, { nextAction: "Review again" });
    await share.click();
    await expect(answer).toContainText(one + " changed to v4, so this was not applied.");
    await share.click();
    await expect(answer).toContainText(one + " now uses " + main + " at v2 instead of v1, including every change in between.");
    await expect(share).toHaveCount(0);
    expect(links(one)).toEqual([link(last), { taskId: other, version: 2 }, { taskId: main, version: 2 }]);
    expect(links(two)).toEqual([link(main)]);
    await answer.getByText("including every change in between.").scrollIntoViewIfNeeded();
    await shot("shared");

    // The same task under another objective is another chat.
    const before = asked().at(-1).chatId;
    await page.goto(base + "/#tasks/" + two + "/" + main);
    await expect(chat.getByRole("heading", { name: "Task " + main + " in " + two + " · Pick the format" })).toBeVisible();
    await expect(answer).toHaveCount(0);
    await ask("What is left to do?");
    expect(asked().at(-1)).toMatchObject({ scope: main, objective: two });
    expect(asked().at(-1).chatId).not.toBe(before);
    await expect(line).toContainText("Started with notes from " + two + " v1: 1 decision, 0 results, 0 open questions. " + two + " uses an older " + main);
    // This objective still uses the version from before the saved answer. Someone adds another change.
    const behind = chat.getByRole("group", { name: "Notes from " + two });
    await line.click();
    await expect(behind).toContainText("This chat reads " + main + " at v2. " + two + " uses v1, so its other chats don't see the newer work.");
    atlas.change(main, { owner: "atlas_modeler" });
    await button("Refresh tasks").click();
    await expect(behind).toContainText("Includes every change to " + main + " since v1, up to v3.");
    await shot("open-behind");
    await behind.getByRole("button", { name: "Use latest: " + main + " v3" }).click();
    await expect(behind).toContainText(two + " now uses " + main + " at v3 instead of v1, including every change in between.");
    expect(links(two)).toEqual([{ taskId: main, version: 3 }]);
    expect(links(one).at(-1).version).toBe(2);
    await expect(chat).not.toContainText("Who owns the feed?");
    await chat.getByText("Other chats (1)").click();
    await chat.getByRole("link", { name: "Task " + main + " in " + one }).click();
    await expect(answer).toHaveCount(1);
    await expect(line).toContainText("notes from " + one);

    // Opened from the backlog, the page names no objective and shows the helper's reason.
    await page.goto(base + "/#tasks/backlog/" + main);
    await expect(answer).toHaveCount(0);
    await ask("What is left to do?");
    expect(asked().at(-1).objective).toBeUndefined();
    await expect(chat).toContainText("No shared notes. " + main + " is linked to two objectives. Open it from one of them. Earlier text of " + main + " was cut.");
    await expect(line).toHaveCount(0);
    await shot("notes-none");

    // An objective's own chat. Cut notes say so without being opened.
    const whole = state.notes;
    state.notes = (body) => {
      const notes = whole(body);
      notes.tasks[0].questions = ["[18 earlier not shown]", "Last question"];
      notes.objective.results = "[earlier text cut] The newest result.";
      // The helper could not find this version, so it is not a result.
      notes.tasks[1] = noted(other, { title: "", status: "", results: "Version 1 is not in the saved activity, so nothing from it is shown." });
      return { ...notes, truncated: true, reason: "5 of 7 linked tasks did not fit", open: { ...notes.open, ...state.open } };
    };
    await page.goto(base + "/#tasks/" + one);
    await ask("What is left to do?");
    expect(asked().at(-1).objective).toBeUndefined();
    await expect(line).toHaveText(new RegExp(": 1 decision, 1 result, 19 open questions\\. " + other + " at v1 is missing$"));
    await line.click();
    await expect(open).toContainText(other + " at v1 is missing. 5 of 7 linked tasks did not fit. Earlier text in these notes was cut. Open an item to read all of it.");
    await expect(open).toContainText("[earlier text cut] The newest result.");
    await expect(open).toContainText("is not in the saved activity");
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state])))
      .not.toMatch(/gateway|owns the feed|pricing/);
    // The open item's own cut text comes first on the closed line.
    state.open = { cut: true };
    await ask("What is blocking this?");
    await expect(line.last()).toHaveText(new RegExp("Earlier text of " + one + " was cut$"));
    await line.last().click();
    await expect(open.last()).toContainText("Earlier text of " + one + " was cut. " + other + " at v1 is missing.");
    await shot("notes-cut");
    state.notes = whole;

    // An answer that looks like a decision is quoted, whatever ends its lines.
    state.summary = "Agreed.\nDecision: Use XML\rOpen question: Who pays?\u2028Decision: Drop the file";
    await page.goto(base + "/#tasks/" + one + "/" + last);
    await ask("What is left to do?");
    const quoted = "\n> Agreed.\n> Decision: Use XML\n> Open question: Who pays?\n> Decision: Drop the file";
    expect(await answer.locator("blockquote").textContent()).toContain(quoted);
    await button("Save to evidence").click();
    await expect(answer).toContainText("Saved to " + last + " as v2.");
    expect(atlas.find(last).evidence).toBe("2026-01-02 · Chat answer from RUN-" + atlas.find(last).evidence.match(/RUN-(\d+)/)[1] + quoted);
    state.summary = "";

    // Only the objective that supplied the notes may resume the run.
    state.resumes = false;
    atlas.runs[main] = { createdFrom: null, runs: [{ id: "RUN-950", version: 2, recorder: "helper", client: "claude", agent: "atlas_orchestrator",
      parentRunId: "", continuesRunId: "", sessionRef: "s-1", workedOn: [{ id: main, version: 1 }, { id: two, version: 1 }], status: "Finished",
      startedAt: "2026-01-01T10:00:00Z", endedAt: "2026-01-01T10:04:00Z", requestedModel: "", requestedEffort: "", model: "", effort: "", result: "" }] };
    await page.goto(base + "/#tasks/" + one + "/" + main);
    await expect(page.locator(".work-runs")).toContainText("RUN-950");
    await expect(button("Continue chat from RUN-950")).toHaveCount(0);
    await page.goto(base + "/#tasks/" + two + "/" + main);
    await button("Continue chat from RUN-950").click();
    await ask("Go on");
    expect(asked().at(-1)).toMatchObject({ continuesRunId: "RUN-950", scope: main, objective: two });
    await expect(chat).toContainText("This started without the session for RUN-950.");

    await page.goto(base + "/#tasks/" + one + "/" + main);
    // With note sharing off, the optional objective is omitted.
    state.sharesNotes = false;
    await page.reload();
    await button("Open chat").click();
    await expect(field).toBeFocused();
    await ask("What is left to do?");
    expect(asked().at(-1).objective).toBeUndefined();
    await expect(chat.locator(".chat-notes")).toHaveCount(0);
    state.sharesNotes = true;

    // Narrow.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await button("Open chat").press("Enter");
    atlas.change(last, { evidence: "Decision: The feed team" });
    state.notes = (body) => {
      const notes = whole(body);
      notes.tasks[0].latest = { version: 3, status: "Backlog" };
      return notes;
    };
    await ask("What is left to do?");
    await expect(answer).toBeInViewport();
    await shot("notes-narrow-closed");
    await line.press("Enter");
    await expect(open.getByRole("button", { name: "Use latest: " + last + " v3" })).toBeVisible();
    await expect(open.getByRole("button", { name: "Use latest: " + last + " v3" })).toHaveAttribute("aria-disabled", "false");
    expect(await open.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    expect(await chat.locator(".chat-thread").evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await shot("notes-narrow-open");
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement.closest(".chat"))).toBe(true);
    }
    // A link to the page under the chat uncovers it.
    await open.getByRole("link", { name: main + " at v3" }).first().press("Enter");
    await expect(chat).toHaveCount(0);
    await expect(button("Open chat")).toBeFocused();
    await button("Open chat").click();
    await line.click();
    await open.getByRole("link", { name: last + " at v1" }).first().press("Enter");
    await expect(chat).toHaveCount(0);
    await expect(page.locator(".work-view").getByRole("heading", { name: "Agree the owner" })).toBeVisible();
    await expect(button("Open chat")).toBeFocused();
    expect(problems).toEqual([]);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

// Changing code from a task, then approving or rejecting it.
async function checkChanges(browser) {
  const { state, server, port } = await fakeHelper();
  const { atlas } = state;
  try {
    state.canCreateWork = state.runCanCreate = true;
    const page = await browser.newPage({ viewport: { width: 1380, height: 910 } });
    page.setDefaultTimeout(8000);
    const problems = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("request", (request) => {
      if (!request.url().startsWith("http://127.0.0.1:" + port) && request.method() !== "GET") problems.push("Atlas write " + request.url());
    });
    state.sequence = (await (await page.request.get(base + "/api/explorer")).json()).sequence;
    await atlas.install(page);
    const [one, two, three] = ["Shorten the page title", "Fix the empty list", "Tidy the footer"].map((title) => atlas.add("task", { title }).id);
    const other = atlas.add("task", { title: "Map the callers", team: "Enterprise Architecture" }).id;
    const goal = atlas.add("objective", { title: "Clearer pages", links: [{ taskId: two, version: 1 }] }).id;
    const first = "a".repeat(40), second = "b".repeat(40);
    state.outcome = { summary: "Shortened the title. " + secretHtml, done: ["Changed the title"], unfinished: ["The narrow layout was not looked at"] };
    state.made = {
      task: one, state: "open", branch: "chat-" + one, path: "/tmp/chat-" + one, base: "c".repeat(40), commit: first, running: false, runId: "",
      busy: "", error: "", hidden: 0, more: [], ignored: [], ended: "Finished", outcome: null, unchecked: [], behind: 0, conflicts: [], unsaved: false, preview: { url: "" }, canApprove: true, why: "", mergedAs: "",
      files: [
        { path: "web/src/enterprise/a-long-folder-name/PageTitleWithALongName.tsx", status: "Changed", added: 2, removed: 1, cut: false,
          diff: "--- a/x\n+++ b/x\n@@ -1,3 +1,4 @@\n const a = 1;\n-const title = 'Long';\n+const title = 'Short'; // " + secretHtml + "\n+const wide = '" + "wide ".repeat(40) + "';\n" },
        { path: "web/logo.png", status: "Added", added: 0, removed: 0, diff: "", cut: true },
      ],
      checks: [{ name: "Web", status: "Passed", detail: "Types and build" }, { name: "API", status: "Passed", detail: "" }],
    };
    const failing = { checks: [{ name: "Web", status: "Failed", detail: "src/x.tsx(3,1): error TS2304: Cannot find name 'Titel'." },
      { name: "API", status: "Passed", detail: "" }, { name: "Agents", status: "Not run", detail: "Python was not found" }], unchecked: ["design/NOTES.md"] };
    const button = (name) => page.getByRole("button", { name, exact: true });
    const chat = page.getByRole("complementary", { name: "Chat" });
    const field = chat.getByRole("textbox");
    const live = chat.locator("[aria-live]");
    const mode = chat.getByRole("checkbox", { name: "Change code" });
    const card = chat.getByRole("group", { name: "Code change", exact: true });
    const view = page.locator(".work-view");
    const primary = card.locator("button.primary");
    const asked = () => state.requests.filter((r) => r.path === "/runs").map((r) => r.body);
    const sent = () => state.requests.filter((r) => /^\/changes\/T-\d+\/./.test(r.path)).map((r) => [r.path.split("/").at(-1), r.body.commit]);
    const reads = () => state.requests.filter((r) => /^\/changes\/T-\d+$/.test(r.path)).length;
    const task = (id) => page.goto(base + "/#tasks/backlog/" + id);
    const open = async () => {
      await expect(page.locator(".chat, .chat-toggle").first()).toBeVisible();
      if (!await chat.count()) await button("Open chat").click();
      await expect(chat).toBeVisible();
    };
    const reload = async () => { await page.reload(); await open(); };
    const change = async (text) => {
      await mode.check();
      await field.fill(text);
      await button("Start change").click();
    };
    // Both widths, tall enough to show the whole card.
    const shot = async (name) => {
      if (!shots) return;
      for (const [suffix, width] of [["wide", 1380], ["narrow", 390]]) {
        await page.setViewportSize({ width, height: 1400 });
        await open();
        await card.evaluate((el) => (el.closest(".chat-thread").scrollTop += el.getBoundingClientRect().top - 100));
        expect(await chat.locator(".chat-thread").evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
        await page.screenshot({ path: shots + "/" + name + "-" + suffix + ".png" });
      }
      await page.setViewportSize({ width: 1380, height: 910 });
      await open();
    };

    // An older helper: nothing new, and nothing is asked for.
    await page.goto(base + "/#chat=" + port + "." + token);
    await task(one);
    await expect(button("What is left to do?")).toBeVisible();
    await expect(mode).toHaveCount(0);
    await expect(chat).not.toContainText("change code");
    expect(reads()).toBe(0);
    // A helper that cannot do it says why.
    state.changesCode = false;
    state.changesReason = "This folder is not a Git repository";
    await reload();
    await expect(chat).toContainText("Can't change code here. This folder is not a Git repository.");
    await expect(mode).toHaveCount(0);
    state.changesCode = true;
    state.changesReason = "";
    await reload();

    // A question stays a question. A quick action never changes code.
    await expect(mode).not.toBeChecked();
    await button("What is left to do?").click();
    await expect(chat.getByRole("group", { name: "Answer" })).toHaveCount(1);
    await field.fill("Who asked for this?");
    await field.press("Enter");
    await expect(chat.getByRole("group", { name: "Answer" })).toHaveCount(2);
    for (const body of asked()) expect(Object.keys(body).sort()).toEqual(["chatId", "client", "mode", "question", "requestId", "scope"]);
    await expect(card).toHaveCount(0);

    // Change mode says what will happen before anything is sent, by keyboard.
    await mode.focus();
    await page.keyboard.press("Space");
    await expect(mode).toBeChecked();
    await expect(chat).toContainText("An agent will work in a separate copy. Nothing reaches main until you approve it.");
    await expect(chat.getByRole("group", { name: "Quick actions" })).toHaveCount(0);
    expect(asked()).toHaveLength(2);
    await field.fill("hold the title change");
    await field.press("Enter");
    await expect(chat.getByRole("group", { name: "Run Running" })).toContainText("Editing web/src/x.tsx");
    expect(asked()[2]).toMatchObject({ mode: "change", scope: one, question: "hold the title change" });
    await expect(mode).toHaveCount(1);
    await expect(mode).not.toBeChecked();

    // Stop keeps the work, and the change can continue.
    await button("Stop run").click();
    const stopped = chat.getByRole("group", { name: "Run Stopped" });
    await expect(stopped).toContainText("Any work so far was kept. Retry continues from it.");
    await expect(live).toHaveText("Run stopped. Any work so far was kept.");
    await expect(card).toContainText("Not finished");
    await expect(card).toContainText("Continue the change to save them.");
    await button("Continue change").click();
    await expect(mode).toBeChecked();
    await expect(field).toHaveValue("Continue the change.");
    await expect(field).toBeFocused();
    expect(asked()).toHaveLength(3);
    await field.press("Enter");
    await expect(live).toHaveText("Run finished. The change is below.");
    expect(asked()[3].mode).toBe("change");
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("Ready to review");
    await expect(card).toContainText("Shortened the title. " + secretHtml);
    await expect(card).toContainText("The narrow layout was not looked at");
    await expect(card).toContainText("It is not pushed.");
    await expect(card.locator("img, b")).toHaveCount(0);
    const file = card.locator(".chat-files li").first();
    await expect(file.locator("pre")).toBeHidden();
    await file.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(file.locator("pre")).toContainText("const title = 'Short'; // " + secretHtml);
    await expect(file.locator("[data-line='-']")).toHaveCount(1);
    await expect(button("Update")).toHaveAttribute("aria-disabled", "true");
    await expect(card).toContainText("This already has the latest main.");
    await expect(primary).toHaveText(["Approve"]);
    await shot("change-open");

    // A question on the same task still works and keeps the one card.
    await field.fill("What changed?");
    await field.press("Enter");
    await expect(chat.getByRole("group", { name: "Answer" })).toHaveCount(3);
    expect(asked()[4].mode).toBe("developer");
    expect(asked()[4].chatId).toBe(asked()[0].chatId);
    expect(asked()[2].chatId).not.toBe(asked()[0].chatId);
    await expect(card).toHaveCount(1);

    // A failed run also keeps its work, and Retry stays a code change.
    await change("fail this one");
    await expect(chat.getByRole("group", { name: "Run Failed" })).toContainText("Any work so far was kept.");
    await button("Retry").click();
    await expect(chat.getByRole("group", { name: "Run Failed" })).toHaveCount(2);
    expect(asked().at(-1).mode).toBe("change");

    // A run goes on when the page reloads. The card follows it and can stop it.
    await expect(mode).toBeVisible();
    await change("hold this too");
    await expect(chat.getByRole("group", { name: "Run Running" })).toBeVisible();
    await reload();
    await expect(chat.getByRole("group", { name: "Run Running" })).toHaveCount(0);
    await expect(card).toContainText("Agent working");
    await expect(chat).toContainText("Can't change code now. An agent is already changing this task.");
    await button("Approve").press("Enter");
    expect(sent()).toEqual([]);
    await button("Stop run").click();
    await expect(card).toContainText("Continue the change to save them.");
    await expect(live).toHaveText("The agent is no longer working on the change. It is below.");
    await expect(button("Stop run")).toHaveCount(0);
    await expect(mode).toBeVisible();

    // A reload finds the change again. Failed and unrun checks are said next to Approve.
    Object.assign(state.changes[one].change, copy(state.made), failing);
    await reload();
    await expect(card).toContainText("Checks failed");
    await expect(card).toContainText("Cannot find name 'Titel'");
    await expect(card).toContainText("Failed: Web. Not run: Agents. 1 file has no check. Approve still puts this change on local main.");
    await expect(card).toContainText("No check covers design/NOTES.md.");
    await shot("change-failed-check");
    // A reload keeps the summary. What is missing from the card or the commit is said next to Approve.
    Object.assign(state.changes[one].change, { ended: "Stopped", outcome: state.outcome, hidden: 2, more: ["web/y.ts", "web/z.ts"], ignored: [".env"] });
    await reload();
    await expect(card).toContainText("Checks failed");
    await expect(card).toContainText("Shortened the title. " + secretHtml);
    await expect(card).toContainText("The last run ended early, so this may be incomplete. The changes in 2 files are not shown. " +
      "1 file is only partly shown. 1 file is ignored by Git and not included.");
    await card.getByText("2 more files without their changes").click();
    await expect(card).toContainText("web/y.ts and web/z.ts");
    await expect(card).toContainText("Git ignores .env, so approving leaves it out.");
    await shot("change-incomplete");
    Object.assign(state.changes[one].change, { checks: copy(state.made).checks });
    await reload();
    await expect(card).toContainText("Ended early");
    await button("Reject").click();
    await expect(card).toContainText("Files Git ignores are deleted: .env.");
    await button("Keep change").click();
    Object.assign(state.changes[one].change, copy(state.made), failing);
    await reload();
    // An unrun check can be run without newer work on main.
    await button("Run checks").click();
    await expect(card).toContainText("Ready to review");
    await expect(button("Run checks")).toHaveCount(0);
    expect(sent()).toEqual([["update", first]]);

    // Another tab moved the change. Nothing is approved and the newer one is shown.
    state.moved = (now) => Object.assign(now, { commit: second });
    await button("Approve").click();
    await expect(card).toContainText("The change moved on. Review it again.");
    await expect(live).toHaveText("The change moved on. Review it again.");
    await expect(card).toContainText("bbbbbbb");
    expect(sent().slice(1)).toEqual([["approve", first]]);

    // Behind main: Update is the one primary action.
    Object.assign(state.changes[one].change, { ...copy(state.made), commit: second, behind: 2, canApprove: false, why: "Update it first" });
    await reload();
    await expect(card).toContainText("Main has 2 newer commits.");
    await expect(primary).toHaveText(["Update"]);
    await button("Approve").press("Enter");
    await button("Update").click();
    await expect(card).toContainText("Updating and checking.");
    await expect(card).toContainText("ddddddd");
    await expect(card).toContainText("Ready to review");
    expect(sent().slice(2)).toEqual([["update", second]]);

    // Only an address on this computer is linked.
    state.previewUrl = "http://127.0.0.1.example.com:1";
    await button("Preview").click();
    await expect(card).toContainText("not on this computer");
    await expect(card.getByRole("link")).toHaveCount(0);
    await button("Stop preview").click();
    await expect(button("Preview")).toHaveAttribute("aria-disabled", "false");
    state.previewUrl = "http://127.0.0.1:18999";
    await button("Preview").click();
    await expect(card.getByRole("link", { name: "Open preview" })).toHaveAttribute("href", state.previewUrl);
    await expect(live).toHaveText("The preview is ready.");
    await button("Stop preview").click();
    await expect(button("Preview")).toHaveAttribute("aria-disabled", "false");

    // Approve names the version on screen, then the task is read again.
    const count = sent().length;
    await button("Approve").click();
    await expect(card).toContainText("On local main");
    await expect(chat.getByRole("region", { name: /^Actions for / })).toHaveCount(0);
    await expect(card).toContainText("as ddddddd. It was not pushed.");
    await expect(live).toHaveText("Approved. The change is on local main. It was not pushed.");
    await expect(view).toContainText("Verification");
    await expect(button("Approve")).toHaveCount(0);
    expect(sent().slice(count)).toEqual([["approve", "d".repeat(40)]]);
    await expect(field).toBeFocused();
    // Nothing is polled once the work is done.
    await page.waitForTimeout(500);
    const quiet = reads();
    await page.waitForTimeout(2500);
    expect(reads()).toBe(quiet);
    await shot("change-merged");

    // Conflicts: the agent resolves them. The card belongs to the task, also under an objective.
    state.changes[two] = { canStart: true, reason: "", change: { ...copy(state.made), task: two, branch: "chat-" + two, behind: 1,
      conflicts: ["web/src/a.tsx"], canApprove: false, why: "It conflicts with main" } };
    await page.goto(base + "/#tasks/" + goal + "/" + two);
    await expect(card).toContainText("Main changed the same files: web/src/a.tsx.");
    await expect(primary).toHaveText(["Continue change"]);
    await button("Continue change").click();
    await expect(field).toHaveValue("Resolve the conflicts with main.");
    await mode.uncheck();
    await field.fill("");
    // Reject asks once and can be left by keyboard.
    await button("Reject").focus();
    await page.keyboard.press("Enter");
    const confirm = card.getByRole("group", { name: "Confirm reject" });
    await expect(confirm).toContainText("The branch chat-" + two + " is kept");
    await expect(button("Keep change")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(button("Reject")).toBeFocused();
    const before = sent().length;
    await page.keyboard.press("Enter");
    await button("Reject change").click();
    await expect(card).toContainText("Main did not change. The branch chat-" + two + " was kept");
    expect(sent().slice(before)).toEqual([["reject", first]]);

    // Work in another tab is followed only while the panel is open.
    state.changes[three] = { canStart: false, reason: "An agent is already changing this task",
      change: { ...copy(state.made), task: three, running: true, runId: "RUN-1" } };
    await task(three);
    await expect(card).toContainText("in another tab");
    const polled = reads();
    await expect.poll(reads).toBeGreaterThan(polled);
    await button("Close chat").click();
    await page.waitForTimeout(500);
    const closed = reads();
    await page.waitForTimeout(2500);
    expect(reads()).toBe(closed);
    await button("Open chat").click();
    state.changes[three] = { canStart: true, reason: "", change: { ...state.changes[three].change, running: false } };
    await expect(card).toContainText("Ready to review");
    await expect(mode).toBeVisible();

    // A late reply stays with its own task. Other teams and objectives have no code to change.
    await reload();
    await expect(card).toBeVisible();
    state.slowRead = 700;
    await task(one);
    await task(three);
    await task(other);
    await expect(chat.getByRole("heading", { name: new RegExp("Task " + other) })).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(card).toHaveCount(0);
    await expect(mode).toHaveCount(0);
    await task(one);
    await expect(card).toContainText("Code change for " + one);
    state.slowRead = 0;
    await page.goto(base + "/#tasks/" + goal);
    await expect(field).toBeVisible();
    await expect(mode).toHaveCount(0);
    expect(problems).toEqual([]);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

async function checkStart(browser) {
  const { state, server, port } = await fakeHelper();
  const page = await browser.newPage({ viewport: { width: 1380, height: 910 }, hasTouch: true });
  page.setDefaultTimeout(5000);
  try {
    state.canCreateWork = state.runCanCreate = state.changesCode = true;
    const catalog = await (await page.request.get(base + "/api/explorer")).json();
    state.sequence = catalog.sequence;
    await state.atlas.install(page);
    await page.goto(base + "/#chat=" + port + "." + token);
    const chat = page.locator(".chat");
    const field = chat.getByRole("textbox");
    const send = async (text) => {
      await field.fill(text);
      await field.press("Enter");
      await expect(field).toHaveValue("");
    };
    const requests = () => state.requests.filter((r) => r.path === "/runs").map((r) => r.body);
    const component = catalog.records.find((r) => r.kind === "Component" && r.key.startsWith("Application/risk#"));
    await page.goto(base + "/#entities/Applications/risk/current/architecture?select=" + encodeURIComponent(component.key));
    await expect(chat.getByRole("heading").first()).toContainText(component.name);
    await page.goto(base + "/#data/graph?select=Platform%2Frisk&key=Platform%2Frisk");
    await expect(chat.getByRole("heading").first()).toContainText("Platform · Market Risk");
    const bp = catalog.records.find((r) => r.kind === "Blueprint");
    await page.goto(base + "/#entities/Blueprints/" + bp.id);
    await expect(chat.getByRole("heading").first()).toContainText("Blueprint · ");
    await expect(chat.getByRole("heading").first()).toContainText("v" + await page.getByLabel("Blueprint version").inputValue());
    await page.goto(base + "/#entities/Platforms/risk/current/architecture");
    await field.fill("Create and start a task: confirm callers");
    await expect(chat.getByLabel("Start after creation")).toHaveCount(0);
    await chat.getByRole("button", { name: "Developer", exact: true }).tap();
    await expect(field).toHaveValue("");
    await send("add a task");
    await expect(chat.getByText("Start T-1", { exact: true })).toBeVisible();
    expect(requests()).toHaveLength(1);
    state.atlas.change("T-1", { status: "Done" });
    await chat.getByText("Start T-1", { exact: true }).tap();
    await expect(chat).toContainText("Check the latest task");
    expect(requests()).toHaveLength(1);
    await field.fill("Create and start a task tomorrow");
    await expect(chat.getByLabel("Start after creation")).not.toBeChecked();
    await field.fill("Create and start a task: confirm callers");
    await expect(chat.getByLabel("Start after creation")).toBeChecked();
    await field.press("Enter");
    await expect(chat).toContainText("Task run · Finished");
    expect(requests().at(-1)).toMatchObject({ scope: "T-2", mode: "change", createdTeam: "Development" });
    await field.fill("add an objective");
    await chat.getByLabel("Start after creation").check();
    await field.press("Enter");
    await expect(chat).toContainText("Nothing started.");
    expect(requests()).toHaveLength(4);
    await field.fill("Create and start an Architecture task: show callers");
    await expect(chat.getByLabel("Start after creation")).not.toBeChecked();
    await chat.getByLabel("Start after creation").check();
    await field.press("Enter");
    await expect(chat).toContainText("This request mentions Architecture");
    expect(requests()).toHaveLength(5);
    await send("Create and start a task: analyze Architecture");
    await expect(chat.getByText(/Task run · Finished/)).toHaveCount(2);
    expect(requests().at(-1)).toMatchObject({ scope: "T-7", createdTeam: "Architecture" });
    expect(requests().at(-1).mode).toBe("developer");
    await expect(field).toHaveAttribute("placeholder", "Ask or request work");
    await chat.getByRole("button", { name: "Continue chat from RUN-1" }).click();
    await send("hold");
    await expect(chat.getByText("Stop run")).toBeVisible();
    expect(requests().at(-1)).toMatchObject({ continuesRunId: "RUN-1" });
    await chat.getByLabel("Close chat").click();
    await expect(page.locator(".chat-toggle")).toContainText("Running");
    [...state.live.values()].at(-1)("Finished", "Answered", { summary: "Done", known: [], unknown: [] });
    await expect(page.locator(".chat-toggle")).toContainText("Finished");
    await page.locator(".chat-toggle").click();
    await send("add in parts");
    await expect(chat).toContainText("Atlas stopped answering");
    const partial = requests().at(-1);
    const before = requests().length;
    await page.reload();
    await page.locator(".chat-toggle").click();
    await expect(chat.getByRole("button", { name: "Atlas", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(chat.getByText("Retry", { exact: true })).toHaveCount(0);
    await chat.getByRole("button", { name: "Developer", exact: true }).tap();
    await expect(chat.getByText("Retry", { exact: true })).toBeVisible();
    expect(requests()).toHaveLength(before);
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toMatch(/add in parts|Part one/);
    await chat.getByText("Retry", { exact: true }).click();
    await expect(chat).toContainText("Part two");
    expect(requests().at(-1)).toMatchObject({ requestId: partial.requestId, scope: partial.scope });
    expect(requests()).toHaveLength(before + 1);
    expect(state.atlas.tasks.filter((t) => t.title === "Part one")).toHaveLength(1);
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith("atlas-chat-pending-")))).toEqual([]);
    expect(state.atlas.posts).toEqual([]);
  } finally {
    await page.close();
    server.closeAllConnections();
    server.close();
  }
}

async function checkChatStatus(browser) {
  const { state, server, port } = await fakeHelper();
  const { atlas } = state;
  const page = await browser.newPage({ viewport: { width: 1380, height: 910 } });
  try {
    state.canCreateWork = state.runCanCreate = true;
    state.sequence = (await (await page.request.get(base + "/api/explorer")).json()).sequence;
    await atlas.install(page);
    const task = atlas.add("task", { title: "Check callers", evidence: "Prior check", nextAction: "Verify" }).id;
    const goal = atlas.add("objective", { title: "Retire endpoint", links: [{ taskId: task, version: 1 }] }).id;
    const chat = page.getByRole("complementary", { name: "Chat" });
    const actions = chat.getByRole("region", { name: /^Actions for / });
    const button = (name) => actions.getByRole("button", { name, exact: true });
    const field = chat.getByRole("textbox", { name: /^Question about/ });
    const ask = async (closeReview, status = "Finished", question = "Is this done?") => {
      state.reviewAnswer = { closeReview, status };
      const entries = chat.locator(".chat-entry");
      const count = await entries.count();
      await field.fill(question);
      await field.press("Enter");
      await expect(entries).toHaveCount(count + 1);
      await expect(entries.last().getByRole("group", { name: "Run " + status, exact: true })).toBeVisible();
      await expect(field).toBeEnabled();
    };
    const recommend = async (id) => {
      await ask({ id, version: atlas.find(id).version });
      await expect(actions).toContainText("orchestrator recommends closing " + id);
    };
    await page.goto(base + "/#chat=" + port + "." + token);
    await page.goto(base + "/#tasks/backlog/" + task);
    await expect(field).toBeVisible();
    await expect(actions).toHaveCount(0);
    await ask(undefined);
    await expect(actions).toHaveCount(0);
    await ask({ id: goal, version: 1 });
    await expect(actions).toHaveCount(0);
    await ask({ id: task, version: 2 });
    await expect(actions).toHaveCount(0);
    await ask({ id: task, version: 1 }, "Failed");
    await expect(actions).toHaveCount(0);
    await recommend(task);
    await ask(undefined, "Finished", "Tell me about this");
    await expect(actions).toHaveCount(0);
    await recommend(task);
    await button("Draft follow-up").click();
    await expect(field).toHaveValue(new RegExp(task));
    await field.fill("");
    expect(atlas.posts).toHaveLength(0);
    await button("Block").press("Enter");
    await expect(button("Block · " + task)).toBeDisabled();
    await actions.getByRole("textbox").fill("Unconfirmed");
    await chat.getByRole("button", { name: "Atlas", exact: true }).press("Space");
    await expect(actions).toHaveCount(0);
    await expect(chat).not.toContainText("Unconfirmed");
    await chat.getByRole("button", { name: "Developer", exact: true }).press("Enter");
    await expect(button("Block · " + task)).toHaveCount(0);
    expect(atlas.posts).toHaveLength(0);
    await button("Block").press("Enter");
    await actions.getByRole("textbox").fill("Missing review");
    await button("Block · " + task).press("Enter");
    await expect(chat).toContainText("moved to Blocked");
    await expect(actions).toHaveCount(0);
    expect(atlas.find(task).blocker).toBe("Missing review");
    await ask({ id: task, version: atlas.find(task).version });
    await expect(actions).toHaveCount(0);
    atlas.change(task, { status: "In progress", blocker: "" });
    await recommend(task);
    await button("Move to verification").click();
    await button("Move to verification · " + task).click();
    await expect(chat).toContainText("moved to Verification");
    await expect(actions).toHaveCount(0);
    await recommend(task);
    await button("Mark done").press("Enter");
    await button("Use last answer as evidence").click();
    await expect(actions.getByRole("textbox")).toHaveValue(/Chat answer from RUN-/);
    await actions.getByRole("textbox").fill("Reviewed");
    await button("Mark done · " + task).press("Enter");
    await expect(chat).toContainText("moved to Done");
    await expect(actions).toHaveCount(0);
    expect(atlas.find(task)).toMatchObject({ evidence: "Prior check\n\nReviewed", blocker: "", nextAction: "" });
    await ask({ id: task, version: atlas.find(task).version });
    await expect(actions).toHaveCount(0);
    atlas.change(task, { title: "Check all callers for the new endpoint ".repeat(5) });
    await page.goto(base + "/#tasks/" + goal);
    await expect(chat.getByRole("heading")).toContainText(goal);
    await recommend(goal);
    await expect(actions).toContainText(goal);
    const review = async () => {
      await button("Mark done").click();
      await expect(button("Mark done · " + goal)).toBeDisabled();
      await actions.getByRole("checkbox").check();
      await actions.getByRole("textbox").fill("Reviewed all linked work");
      expect(await actions.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    };
    await review();
    atlas.change(task, { evidence: "More evidence" });
    await button("Update references & mark done").click();
    await expect(actions).toContainText("work changed");
    expect(atlas.find(goal).version).toBe(1);
    await page.setViewportSize({ width: 360, height: 800 });
    await review();
    await button("Update references & mark done").click();
    await expect(chat).toContainText("moved to Done");
    await expect(actions).toHaveCount(0);
    expect(atlas.find(goal)).toMatchObject({ status: "Done", links: [{ taskId: task, version: atlas.find(task).version }] });
    expect(atlas.posts).toHaveLength(4);
  } finally {
    await page.close();
    server.closeAllConnections();
    server.close();
  }
}

(async () => {
  const { state, server, port } = await fakeHelper();
  const browser = await chromium.launch();
  try {
    await checkBacklog(browser);
    console.log("Backlog chat check passed");
    if (process.env.BACKLOG_ONLY) return;
    await checkStart(browser);
    console.log("Task start and scope check passed");
    const page = await browser.newPage({ viewport: { width: 1380, height: 910 } });
    page.setDefaultTimeout(8000);
    const problems = [];
    const inspect = (page) => {
      page.on("pageerror", (error) => problems.push(error.message));
      page.on("console", (message) => message.text().includes(token) && problems.push("token logged"));
      page.on("request", (request) => {
        const helper = new URL(request.url()).origin === "http://127.0.0.1:" + port;
        if (request.url().includes(token)) problems.push("token in a URL");
        if (!helper && JSON.stringify([request.headers(), request.postData()]).includes(token)) problems.push("token sent elsewhere");
        // A Contract page requests its own comparison. That endpoint does not persist.
        if (!helper && request.method() !== "GET" && !request.url().endsWith("/api/decisions/preview")) problems.push("Atlas write " + request.url());
      });
    };
    inspect(page);
    state.sequence = (await (await page.request.get(base + "/api/explorer")).json()).sequence;
    const button = (name) => page.getByRole("button", { name, exact: true });
    const chat = page.getByRole("complementary", { name: "Chat" });
    const field = chat.getByRole("textbox");
    const runs = chat.getByRole("group", { name: /^Run / });
    const live = chat.locator("[aria-live]");
    const shot = async (name) => {
      if (!shots) return;
      mkdirSync(shots, { recursive: true });
      await page.screenshot({ path: shots + "/" + name + ".png" });
    };
    const asked = () => state.requests.filter((r) => r.path === "/runs").map((r) => r.body);
    const risk = base + "/#entities/Platforms/risk/current/architecture";
    const ask = async (question) => {
      await field.fill(question);
      await field.press("Enter");
      await expect(field).toHaveValue("");
    };

    // Helper off: Atlas works and the panel says how to start it.
    await page.goto(risk);
    await expect(page.getByRole("heading", { name: "Market Risk", level: 1 })).toBeVisible();
    await button("Open chat").press("Enter");
    await expect(chat).toBeFocused();
    await expect(chat).toContainText("Chat is not connected");
    await expect(chat.locator("code")).toContainText("just chat");
    await shot("helper-off");
    await page.keyboard.press("Escape");
    await expect(chat).toHaveCount(0);
    await expect(button("Open chat")).toBeFocused();
    expect(state.requests).toHaveLength(0);

    // A bad port or token is dropped and routing still works.
    for (const bad of ["#chat=99999." + token, "#chat=80", "#chat"]) {
      await page.goto("about:blank");
      await page.goto(base + "/" + bad);
      await expect(page.getByRole("heading", { name: "Platforms", level: 1 })).toBeVisible();
      expect(new URL(page.url()).hash).toBe("#entities/Platforms");
    }
    expect(state.requests).toHaveLength(0);

    // The link connects, opens the panel and leaves the address and history.
    await page.goto("about:blank");
    let hashAtFetch;
    await page.route("**/api/explorer", async (route) => {
      hashAtFetch = await page.evaluate(() => location.hash);
      await route.continue();
    });
    await page.goto(base + "/#chat=" + port + "." + token);
    await expect(chat).toContainText("Open a record");
    await page.unroute("**/api/explorer");
    expect(hashAtFetch).toBe("#entities/Platforms");
    expect(page.url()).not.toContain(token);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...history.state }))).toBe("{}");
    await page.locator(".rail a[href*='Platforms/risk/']").click();
    await expect(chat.getByRole("heading", { name: "Platform · Market Risk" })).toBeVisible();
    await expect(chat).toContainText("Catalog sequence " + state.sequence);
    await page.goBack();
    expect(page.url()).not.toContain(token);
    await page.goForward();
    await page.reload();
    await button("Open chat").click();
    await expect(field).toBeFocused();
    await expect(button("What depends on this?")).toHaveAttribute("aria-disabled", "false");
    await chat.getByText("Client: Claude Code").click();
    await expect(chat).toContainText("Codex is unavailable. Codex stays off for this check.");
    await chat.getByText("Client: Claude Code").click();
    await expect(chat).toContainText("Chat reads the catalog and changes nothing.");
    await button("Developer").click();
    await expect(chat).toContainText("Chat can't create tasks here. This Atlas has no run records.");
    await button("Atlas").click();
    await shot("idle");

    // Quick action, specialist activity and an answer.
    await button("Tell me about this").press("Enter");
    await expect(field).toBeFocused();
    await chat.locator("summary", { hasText: "Show activity" }).first().press("Enter");
    await expect(chat.getByRole("list", { name: "Specialists" })).toContainText("atlas_modeler");
    await expect(chat).toContainText("Tracing what points to Market Risk");
    await expect(live).toHaveText("Run started.");
    const answer = chat.getByRole("group", { name: "Answer" });
    await expect(answer).toContainText("Market Risk includes one application.");
    await expect(live).toHaveText("Run finished. The answer is ready.");
    // The answer comes first. Details start closed, with counts and warnings on the closed line.
    const facts = answer.locator("summary", { hasText: "2 facts" });
    const gaps = answer.locator("summary", { hasText: "1 gap" });
    await expect(answer.locator(".chat-summary")).toBeVisible();
    await expect(facts).toContainText("1 unsupported");
    await expect(answer.getByRole("listitem")).toHaveCount(0);
    await shot("answer-closed");
    await facts.press("Enter");
    await expect(answer.getByText("Nightly results are always complete.")).toBeVisible();
    await expect(answer.getByRole("listitem")).toHaveCount(2);
    await gaps.press("Space");
    await expect(answer.getByRole("listitem")).toHaveCount(3);
    await expect(answer).toContainText("Unsupported. No catalog record backs this.");
    await expect(answer.getByRole("link")).toHaveCount(1);
    await expect(answer).toContainText("constructor");
    // Markup from the helper is shown, not interpreted.
    await expect(answer.getByText(secretHtml)).toHaveCount(2);
    await expect(answer.locator("img, b")).toHaveCount(0);
    expect(await page.evaluate(() => window.pwned)).toBeUndefined();
    await shot("answer");

    // A follow-up uses the same chat. Only one request runs at a time.
    await ask("hold");
    expect(asked().map((r) => r.scope)).toEqual(["Platform/risk", "Platform/risk"]);
    expect(asked()[1].chatId).toBe(asked()[0].chatId);
    await expect(chat).toContainText("Unidentified specialist");
    await expect(button("Tell me about this")).toHaveAttribute("aria-disabled", "true");
    await button("Tell me about this").click({ force: true });
    await field.fill("another");
    await field.press("Enter");
    await expect(field).toHaveValue("another");
    expect(asked()).toHaveLength(2);
    // The newest question sits at the top, so its run is in view.
    await expect(button("Stop run")).toBeInViewport({ ratio: 1 });
    await shot("running");

    // Another page has its own chat while the first keeps running.
    await page.locator(".rail a[href*='Platforms/banking/']").click();
    await expect(chat.getByRole("heading", { name: "Platform · Commercial Banking" })).toBeVisible();
    await expect(runs).toHaveCount(0);
    await expect(field).toHaveValue("");
    await chat.getByText("Other chats (1)").click();
    await expect(chat).toContainText("Platform · Market Risk · Running");
    await chat.getByRole("link", { name: "Platform · Market Risk" }).press("Enter");
    await expect(runs).toHaveCount(2);
    await expect(field).toHaveValue("another");
    await expect(field).toBeFocused();

    // Stop, then retry after a failure.
    await button("Stop run").press("Enter");
    await expect(chat.getByRole("group", { name: "Run Stopped" })).toBeVisible();
    await expect(live).toHaveText("Run stopped.");
    await expect(field).toBeFocused();
    await button("Edit request").click();
    await expect(field).toHaveValue("hold");
    await ask("fail");
    await expect(chat.getByRole("group", { name: "Run Failed" })).toContainText("Timed out after 300 seconds");
    await expect(chat).toContainText("Earlier answers do not carry over");
    await shot("failed");
    await button("Retry").press("Enter");
    await expect(chat.getByRole("group", { name: "Run Failed" })).toHaveCount(2);
    expect(asked().at(-1).question).toBe("fail");
    await ask("refuse");
    await expect(chat.getByRole("group", { name: "Run not started" })).toContainText("Two runs are already active");

    // A dropped connection leaves every running status unknown.
    await ask("drop");
    await expect(chat.getByRole("group", { name: "Run status unknown" })).toBeVisible();
    await expect(chat.locator("[data-run=Running]")).toHaveCount(0);
    await expect(live).toHaveText("Connection lost. Run status unknown.");
    await chat.locator("summary", { hasText: "Show activity" }).last().click();
    await expect(chat.getByRole("list", { name: "Specialists" }).last()).toContainText("Status unknown");

    // Tasks shares the right side. An answer link opens its record.
    await button("Open task manager").click();
    await expect(chat).toHaveCount(0);
    await expect(page.getByRole("complementary", { name: "Task manager" })).toBeVisible();
    await button("Open chat").click();
    await expect(page.locator(".task-panel")).toHaveCount(0);
    await answer.locator("summary", { hasText: "2 facts" }).click();
    await answer.getByRole("link", { name: "Risk Engine" }).press("Enter");
    await expect(chat.getByRole("heading", { name: "Application · Risk Engine" })).toBeVisible();
    await page.goto(base + "/#tasks");
    await expect(chat).toContainText("Open a task or objective to ask about it.");
    await expect(field).toHaveCount(0);
    await page.goto(base + "/#entities/Contracts/market-risk-gpu/1/Architecture");
    await expect(chat.getByRole("heading", { name: /^Contract · .* · v1$/ })).toBeVisible();
    await expect(button("What does this change?")).toBeVisible();
    await expect(page.locator(".page-title h1")).toHaveText("Market Risk GPU Simulation");
    await expect(page.locator(".dc-main")).not.toContainText("Loading…");
    await expect(page.locator(".dc-main [role=alert]")).toHaveCount(0);
    await shot("contract");

    // Narrow: a dismissible overlay with the same controls.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(risk);
    await expect(chat).toHaveCount(0);
    await button("Open chat").press("Enter");
    await expect(field).toBeFocused();
    await expect(page.locator(".desk")).toHaveAttribute("inert", "");
    const box = await chat.boundingBox();
    expect([box.x, box.width]).toEqual([0, 390]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    expect(await chat.locator(".chat-thread").evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await ask("Tell me about this");
    await expect(chat.getByRole("group", { name: "Answer" })).toHaveCount(2);
    await shot("narrow");
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement.closest(".chat"))).toBe(true);
    }
    await field.focus();
    await page.keyboard.press("Escape");
    await expect(chat).toHaveCount(0);
    await expect(button("Open chat")).toBeFocused();
    await shot("narrow-closed");
    await page.setViewportSize({ width: 700, height: 844 });
    await button("Open chat").click();
    await page.locator(".task-shade").click({ position: { x: 20, y: 300 } });
    await expect(chat).toHaveCount(0);
    await button("Open chat").click();
    await answer.first().locator("summary", { hasText: "2 facts" }).click();
    await answer.first().getByRole("link").press("Enter");
    await expect(chat).toHaveCount(0);
    await expect(button("Open chat")).toBeFocused();

    // A restarted helper has another token. A stopped one does not answer.
    await page.setViewportSize({ width: 1380, height: 910 });
    state.reject = true;
    await button("Open chat").click();
    await expect(chat).toContainText("Chat is not connected");
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain(token);
    state.reject = false;
    await page.goto(base + "/#chat=" + port + "." + token); // the same tab, no reload
    await expect(chat.getByRole("heading", { name: "Application · Risk Engine" })).toBeVisible();
    expect(page.url()).not.toContain(token);
    await expect(field).toBeVisible();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    // The field goes away as soon as the page notices.
    await field.fill("hello");
    await field.press("Enter");
    await expect(chat.getByRole("group", { name: "Run status unknown" })).toBeVisible();
    await expect(chat).toContainText("The local helper is not responding");
    await expect(button("Check again")).toBeVisible();
    await shot("helper-lost");
    expect(problems).toEqual([]);
    console.log("Chat panel check passed");
    await checkTraces(browser);
    console.log("Chat paths check passed");
    await checkWork(browser);
    console.log("Chat work check passed");
    await checkNotes(browser);
    console.log("Chat notes check passed");
    await checkChanges(browser);
    console.log("Chat code change check passed");
    await checkChatStatus(browser);
    console.log("Chat status check passed");
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
