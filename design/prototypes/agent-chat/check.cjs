// Checks the T-46 criteria against the prototype, and filter parity against the real backlog.
// Timers run on Playwright's controlled clock: a run stays Running until a test calls tick().
// Needs Playwright on NODE_PATH and the Atlas UI at REAL (read only: GET /api/work is answered here).
// SHOTS is where screenshots go, default /out.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");

const repo = path.resolve(__dirname, "../../..");
const file = "file://" + path.join(__dirname, "index.html");
const REAL = process.env.REAL || "http://host.docker.internal:18085/";
const SHOTS = process.env.SHOTS || "/out";
const RISK = "#entities/Platforms/risk/current/inventory";
const EA = "#entities/Platforms/enterprise-architecture/current/inventory";
const WIDE = { width: 1380, height: 860 }, NARROW = { width: 390, height: 800 };
const SHORT = [{ width: 1280, height: 720 }, { width: 390, height: 700 }];
const REQUEST = "Show blocked high-priority Development tasks";
const ALL = Array.from({ length: 16 }, (_, i) => "T-" + (201 + i));
const CLEAR = { query: "", team: "", owner: "", priority: "", status: "" };
const CASES = [
  ["text", { query: "journal" }, ["T-203", "T-211"]],
  ["catalog reference", { query: "risk#simulation" }, ["T-204", "T-216"]],
  ["team", { team: "Architecture" }, ["T-204", "T-205", "T-206", "T-209", "T-211", "T-215", "T-216"]],
  ["owner", { owner: "atlas_engineer" }, ["T-202", "T-203", "T-212", "T-213"]],
  ["unassigned owner", { owner: "Unassigned" }, ["T-211"]],
  ["priority", { priority: "High" }, ["T-201", "T-203", "T-204", "T-206", "T-207", "T-212", "T-214", "T-216"]],
  ["status", { status: "Blocked" }, ["T-203", "T-206", "T-207", "T-212", "T-213"]],
  ["active status", { status: "Active" }, ALL.filter((id) => !["T-201", "T-209"].includes(id))],
  ["example", { team: "Development", priority: "High", status: "Blocked" }, ["T-203", "T-207", "T-212"]],
  ["all five", { query: "run", team: "Development", owner: "atlas_engineer", priority: "High", status: "Blocked" }, ["T-212"]],
  ["zero", { team: "Architecture", priority: "Low", status: "Blocked" }, []],
];
const LABEL = { team: "Filter by team", owner: "Filter by owner", priority: "Filter by priority", status: "Filter by status" };

const rowIds = (p) => p.locator(".work-row > div > small:first-child").allTextContents().then((a) => a.map((t) => t.trim().split(" · ")[0]));
const rowText = (p) => p.locator(".work-row").allTextContents().then((a) => a.map((t) => t.replace(/\s+/g, "")));
const values = async (p) => {
  const out = { query: await p.getByLabel("Search work").inputValue() };
  for (const [k, label] of Object.entries(LABEL)) out[k] = await p.getByLabel(label).inputValue();
  return out;
};
async function manual(p, f) {
  const all = { ...CLEAR, ...f };
  await p.getByLabel("Search work").fill(all.query);
  for (const [k, label] of Object.entries(LABEL)) await p.getByLabel(label).selectOption(all[k]);
}
// Hash navigation is asynchronous, so wait for the new scope before reading it.
// Waits are polled from here: Playwright's own locator.waitFor can stall on a page whose clock is paused.
async function until(ready, what) {
  for (const end = Date.now() + 10000; !(await ready()); ) {
    assert.ok(Date.now() < end, "timed out waiting for " + what);
    await new Promise((next) => setTimeout(next, 10));
  }
}
const shown = (locator) => until(() => locator.isVisible(), locator);
const gone = (locator) => until(async () => !(await locator.count()), "removal of " + locator);
const scoped = (p, text) => until(async () => (await p.locator("#chat-scope").textContent()) === text, "scope " + text);
const tick = (p, ms = 1000) => p.clock.runFor(ms);
const card = (p, kind) => p.locator(`[data-card=${kind}]`).last();
const submit = async (p, text) => { await p.locator("#ask").fill(text); await p.locator("#ask").press("Enter"); };
// Sends a request, or clicks a quick action, and lets the run finish.
const send = async (p, text) => { await submit(p, text); await tick(p); };
const chip = async (p, name) => { await p.locator(".chat-chips").getByRole("button", { name, exact: true }).click(); await tick(p); };
const chips = (p) => p.locator(".chat-chips button").allTextContents();
const live = (p) => p.locator("#live").textContent();
const work = (p) => p.evaluate(() => JSON.stringify([window.DATA.work.tasks, window.DATA.work.objectives]));
const countOf = (n) => n + (n === 1 ? " task" : " tasks");
const focused = (p) => p.evaluate(() => {
  const el = document.activeElement, s = getComputedStyle(el);
  return { id: el.id, label: el.getAttribute("aria-label"), tag: el.tagName, outline: s.outlineStyle + " " + s.outlineWidth };
});
const tasksJson = (p) => p.evaluate(() => JSON.stringify(window.DATA.work.tasks));

const results = [];
let browser;
async function open(hash, viewport = WIDE) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(() => {
    window.__writes = [];
    const watch = (proto, name) => {
      const real = proto[name];
      proto[name] = function (...args) { window.__writes.push(name + " " + args[0]); return real.apply(this, args); };
    };
    for (const name of ["setItem", "removeItem", "clear"]) watch(Storage.prototype, name);
    watch(IDBFactory.prototype, "open");
  });
  const page = await context.newPage();
  await page.clock.install({ time: new Date("2026-12-29T14:00:00") });
  await page.clock.pauseAt(new Date("2026-12-29T14:00:05"));
  page.requests = []; page.errors = [];
  context.on("request", (r) => page.requests.push(r.method() + " " + r.url()));
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && page.errors.push(m.text()));
  await page.goto(file + hash);
  return page;
}
async function verify(page) {
  const stored = await page.evaluate(async () => [
    ...(window.__writes || []), ...Object.keys(localStorage), ...Object.keys(sessionStorage),
    ...(await indexedDB.databases()).map((d) => d.name),
  ]);
  assert.deepEqual(stored, [], "nothing is written to browser storage");
  const own = ["GET file://" + __dirname + "/", "GET file://" + repo + "/web/src/"];
  assert.deepEqual(page.requests.filter((r) => !own.some((o) => r.startsWith(o))), [], "only the prototype's own files are requested");
  assert.deepEqual(page.errors, []);
}
async function test(name, hash, fn, viewport) {
  const page = await open(hash, viewport);
  try {
    await fn(page);
    await verify(page);
    results.push(["ok", name]);
  } catch (e) {
    results.push(["FAIL", name, e.message.split("\n").slice(0, 12).join("\n")]);
  }
  await page.context().close();
}

const checks = () => [
  test("1 editable conditions, count and inspection before applying", "#tasks/backlog", async (p) => {
    await chip(p, REQUEST);
    const c = card(p, "proposal");
    await shown(c);
    assert.equal(await c.getAttribute("data-state"), "proposed");
    const got = {};
    for (const [k, label] of [["query", "Text"], ["team", "Team"], ["owner", "Owner"], ["priority", "Priority"], ["status", "Status"]])
      got[k] = await c.getByLabel(label, { exact: true }).inputValue();
    assert.deepEqual(got, { query: "", team: "Development", owner: "", priority: "High", status: "Blocked" });
    assert.equal(await c.locator(".chat-count").textContent(), "3 tasks of 16 match");
    const thread = await p.locator("#thread").boundingBox(), apply = await c.getByRole("button", { name: "Apply filters" }).boundingBox();
    assert.ok(apply.y + apply.height <= thread.y + thread.height, "count and Apply are in view together");
    assert.match(await c.textContent(), /Proposed.*Nothing has changed yet/s);
    assert.match(await c.textContent(), /Now: Both teams.*Now: All priorities.*Now: All statuses/s);
    await c.getByText("Show matching tasks").click();
    assert.deepEqual((await c.locator("details li").allTextContents()).map((t) => t.split(" ")[0]), ["T-203", "T-207", "T-212"]);
    assert.deepEqual(await rowIds(p), ALL, "list unchanged before apply");
    assert.deepEqual(await values(p), CLEAR);
    await c.getByLabel("Priority").selectOption("");
    assert.equal(await card(p, "proposal").locator(".chat-count").textContent(), "4 tasks of 16 match");
    await tick(p, 100);
    assert.equal(await live(p), "4 tasks match.");
    for (const [label, value] of [["Text", "journal"], ["Team", "Architecture"], ["Owner", "atlas_engineer"], ["Priority", "Low"], ["Status", "Done"]]) {
      if (label === "Text") await c.getByLabel(label, { exact: true }).fill(value);
      else await c.getByLabel(label, { exact: true }).selectOption(value);
      await c.getByLabel(label, { exact: true }).blur();
      assert.deepEqual(await rowIds(p), ALL, "editing " + label + " leaves the list alone");
      assert.deepEqual(await values(p), CLEAR, "editing " + label + " leaves the list controls alone");
    }
  }),

  test("2 applying equals manual filtering, in the prototype and the real backlog", "#tasks/backlog", async (p) => {
    const data = await p.evaluate(() => window.DATA.work);
    const context = await browser.newContext({ viewport: WIDE });
    const writes = [];
    await context.route("**/*", (r) => {
      if (r.request().method() !== "GET") { writes.push(r.request().url()); return r.abort(); }
      return new URL(r.request().url()).pathname === "/api/work" ? r.fulfill({ json: data }) : r.continue();
    });
    const real = await context.newPage();
    await real.goto(REAL + "#tasks/backlog");
    await shown(real.locator(".work-row").first());
    assert.deepEqual(await rowText(real), await rowText(p), "unfiltered rows");
    for (const label of Object.values(LABEL))
      assert.deepEqual(await p.getByLabel(label).locator("option").allTextContents(), await real.getByLabel(label).locator("option").allTextContents(), label);
    for (const [name, filter, ids] of CASES) {
      await manual(p, {});
      await send(p, REQUEST);
      await shown(p.locator("[data-card=proposal][data-state=proposed]"));
      const c = card(p, "proposal");
      const all = { ...CLEAR, ...filter };
      await c.getByLabel("Text", { exact: true }).fill(all.query);
      for (const [k, label] of [["team", "Team"], ["owner", "Owner"], ["priority", "Priority"], ["status", "Status"]])
        await card(p, "proposal").getByLabel(label, { exact: true }).selectOption(all[k]);
      const count = countOf(ids.length) + " of 16 match";
      assert.equal(await card(p, "proposal").locator(".chat-count").textContent(), count, name);
      await card(p, "proposal").getByRole("button", { name: "Apply filters" }).click();
      assert.match(await card(p, "proposal").textContent(), new RegExp("The list shows " + countOf(ids.length) + "\\."), name + ": applied message");
      await tick(p, 100);
      assert.equal(await live(p), "Filters applied. " + countOf(ids.length) + " shown.", name + ": live region");
      const applied = { ids: await rowIds(p), text: await rowText(p), values: await values(p) };
      assert.deepEqual(applied.ids, ids, name + ": applied rows");
      assert.deepEqual(applied.values, all, name + ": list controls show the applied filters");
      await manual(p, {});
      await manual(p, filter);
      assert.deepEqual(await rowText(p), applied.text, name + ": prototype manual rows");
      await manual(real, filter);
      assert.deepEqual(await rowIds(real), applied.ids, name + ": real backlog rows");
      assert.deepEqual(await rowText(real), applied.text, name + ": real backlog row content");
      assert.equal(await real.locator(".work-row").count(), ids.length);
    }
    assert.deepEqual(writes, []);
    await context.close();
  }),

  test("2 cancel keeps the view, undo and reset restore it", "#tasks/backlog", async (p) => {
    await manual(p, { team: "Development", query: "a" });
    const before = { rows: await rowIds(p), values: await values(p) };
    const items = await work(p);
    await send(p, REQUEST);
    await card(p, "proposal").getByRole("button", { name: "Cancel" }).click();
    assert.equal(await card(p, "proposal").getAttribute("data-state"), "cancelled");
    assert.match(await card(p, "proposal").textContent(), /Cancelled.*Not applied/s);
    assert.deepEqual({ rows: await rowIds(p), values: await values(p) }, before);
    assert.equal((await focused(p)).id, "ask");
    await send(p, REQUEST);
    await card(p, "proposal").getByRole("button", { name: "Apply filters" }).click();
    assert.deepEqual(await rowIds(p), ["T-203", "T-207", "T-212"]);
    await card(p, "proposal").getByRole("button", { name: "Undo" }).click();
    assert.deepEqual({ rows: await rowIds(p), values: await values(p) }, before);
    assert.equal(await card(p, "proposal").getAttribute("data-state"), "undone");
    await send(p, REQUEST);
    await card(p, "proposal").getByRole("button", { name: "Apply filters" }).click();
    await card(p, "proposal").getByRole("button", { name: "Reset all filters" }).click();
    assert.deepEqual(await rowIds(p), ALL);
    assert.deepEqual(await values(p), CLEAR);
    assert.equal(await work(p), items, "cancel, undo and reset change no task or objective");
  }),

  test("3 failed apply keeps the last applied filters, then retries", "#tasks/backlog", async (p) => {
    const tasks = await tasksJson(p);
    await send(p, "Show Architecture tasks");
    await card(p, "proposal").getByRole("button", { name: "Apply filters" }).click();
    const before = { rows: await rowIds(p), values: await values(p) };
    assert.equal(before.rows.length, 7);
    await p.locator("#proto-menu summary").click();
    await p.getByLabel("Make the next apply fail").check();
    await p.locator("#proto-menu summary").click();
    await send(p, REQUEST);
    await card(p, "proposal").getByRole("button", { name: "Apply filters" }).click();
    const c = card(p, "proposal");
    assert.equal(await c.getAttribute("data-state"), "failed");
    assert.match(await c.textContent(), /Failed.*previous filters are unchanged/s);
    assert.deepEqual({ rows: await rowIds(p), values: await values(p) }, before);
    await c.getByRole("button", { name: "Try again" }).click();
    assert.equal(await card(p, "proposal").getAttribute("data-state"), "applied");
    assert.deepEqual(await rowIds(p), ["T-203", "T-207", "T-212"]);
    assert.equal(await p.locator('[data-card=proposal][data-state=replaced]').count(), 1);
    assert.equal(await tasksJson(p), tasks, "no task writes");
  }),

  test("3 zero matches gives a way out", "#tasks/backlog?chat=filter-zero", async (p) => {
    const c = card(p, "proposal");
    assert.equal(await c.locator(".chat-count").textContent(), "0 tasks of 16 match");
    assert.match(await c.textContent(), /No tasks match these conditions/);
    assert.deepEqual(await c.locator("[data-act=drop]").allTextContents(), ["Remove priority (1 task)", "Remove status (1 task)"]);
    await c.getByRole("button", { name: "Apply filters" }).click();
    assert.equal(await p.locator(".work-empty h2").textContent(), "No matching work");
    await p.getByRole("button", { name: "Show all" }).click();
    assert.deepEqual(await rowIds(p), ALL);
    await send(p, "Show blocked low-priority Architecture tasks");
    await card(p, "proposal").getByRole("button", { name: "Remove priority (1 task)" }).click();
    assert.equal(await card(p, "proposal").locator(".chat-count").textContent(), "1 task of 16 match");
  }),

  test("3 seeded failed state", "#tasks/backlog?chat=filter-failed", async (p) => {
    assert.equal(await card(p, "proposal").getAttribute("data-state"), "failed");
    assert.equal((await values(p)).team, "Development");
  }),

  test("4 keyboard, visible focus and focus return", "#tasks/backlog", async (p) => {
    await p.locator("#close-chat").focus();
    await p.keyboard.press("Enter");
    assert.equal((await focused(p)).id, "open-chat");
    await p.keyboard.press("Enter");
    assert.equal((await focused(p)).id, "ask");
    await p.keyboard.type(REQUEST);
    await p.keyboard.press("Enter");
    await tick(p);
    await shown(card(p, "proposal"));
    assert.equal((await focused(p)).id, "ask", "a finished run does not take focus");
    assert.equal(await live(p), "Filter change proposed. Nothing has changed yet.");
    await p.locator("#close-chat").focus();
    const seen = [];
    for (let i = 0; i < 30; i++) {
      await p.keyboard.press("Tab");
      const f = await focused(p);
      if (f.tag === "BODY") break;
      assert.match(f.outline, /solid 2px|auto/, "visible focus on " + JSON.stringify(f));
      seen.push(f.id);
      if (f.id === "ask") break;
    }
    const apply = seen.find((id) => id.startsWith("apply-"));
    assert.ok(apply, "apply reachable by Tab: " + seen);
    await p.locator("#" + apply).focus();
    await p.keyboard.press("Enter");
    assert.match((await focused(p)).id, /^undo-/);
    assert.match((await focused(p)).outline, /solid 2px/);
    await p.keyboard.press("Escape");
    assert.equal((await focused(p)).id, "open-chat");
    assert.equal(await p.locator(".chat").count(), 0);
  }),

  test("4 narrow overlay is dismissible and keeps the list", "#tasks/backlog", async (p) => {
    assert.equal(await p.locator(".chat").count(), 0, "closed by default when narrow");
    await manual(p, { team: "Development" });
    await p.locator("#work-view").evaluate((el) => (el.scrollTop = 300));
    await p.locator("#open-chat").click();
    assert.equal(await p.locator(".desk").getAttribute("inert"), "");
    const box = await p.locator(".chat").boundingBox();
    assert.deepEqual([box.x, box.width], [0, 390]);
    assert.equal((await focused(p)).id, "ask");
    await p.keyboard.press("Escape");
    assert.equal(await p.locator(".chat").count(), 0);
    assert.equal((await focused(p)).id, "open-chat");
    assert.equal((await values(p)).team, "Development");
    assert.equal(await p.locator("#work-view").evaluate((el) => el.scrollTop), 300);
    await p.locator("#open-chat").click();
    await send(p, REQUEST);
    await card(p, "proposal").getByRole("button", { name: "Apply filters" }).click();
    await card(p, "proposal").getByRole("button", { name: "Show list" }).click();
    assert.deepEqual(await rowIds(p), ["T-203", "T-207", "T-212"]);
    await p.setViewportSize({ width: 700, height: 800 });
    await p.locator("#open-chat").click();
    await p.mouse.click(40, 400);
    assert.equal(await p.locator(".chat").count(), 0, "shade dismisses");
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }, NARROW),

  test("5 each page shows its scope and fitting quick actions; chats are kept", RISK, async (p) => {
    await scoped(p, "Platform · Market Risk");
    assert.deepEqual(await chips(p), ["Tell me about this", "What depends on this?", "What is unknown here?", "Create a task to measure the simulation benchmark"]);
    await chip(p, "Tell me about this");
    assert.match(await card(p, "answer").textContent(), /Known.*Market Risk includes one application.*Unknown.*no measurement.*sequence 17/s);
    await p.locator(".rail").getByRole("link", { name: "Platforms" }).click();
    await scoped(p, "Platform · Enterprise Architecture");
    assert.equal(await p.locator(".chat-said").count(), 0);
    assert.deepEqual((await chips(p)).slice(0, 2), ["Tell me about this", "What depends on the Atlas API?"]);
    await p.locator("#others").click();
    await p.locator(".chat-scope").getByRole("link", { name: "Platform · Market Risk" }).click();
    await scoped(p, "Platform · Market Risk");
    assert.equal(await p.locator("[data-card=answer]").count(), 1, "earlier chat is still there");
    await card(p, "answer").getByRole("link", { name: "Monte Carlo Simulation" }).click();
    await scoped(p, "Component · Monte Carlo Simulation");
    await p.goto(file + "#tasks/backlog/T-205");
    await scoped(p, "Task · T-205 Compare the GPU and high-memory simulation proposals");
    assert.deepEqual(await chips(p), ["Start this task", "Tell me about this", "What is it waiting for?"]);
    assert.match(await card(p, "intro").textContent(), /Not started/);
    assert.match(await p.locator(".chat-refs").textContent(), /Created from.*Codex chat.*does not hold this conversation.*Worked on in.*Not started/s);
    await p.goto(file + "#tasks/backlog/T-204");
    assert.deepEqual(await chips(p), ["Continue this task", "Tell me about this", "What is it waiting for?"]);
    assert.equal(await card(p, "intro").locator("li").count(), 2);
    assert.equal(await p.locator(".chat-refs article").count(), 2);
    await chip(p, "Continue this task");
    await shown(p.locator(".chat-refs article").nth(2));
    await p.goto(file + "#tasks/OBJ-21");
    await scoped(p, "Objective · OBJ-21 Decide how the Monte Carlo Simulation is hosted");
    assert.deepEqual(await chips(p), ["Where does this stand?", "What is blocked?", "Tell me about this"]);
    const notes = await p.locator(".work-notes").textContent();
    assert.match(notes, /Decisions.*From T-204 v2.*Replaces:.*Results.*Open questions.*From T-206 v1/s);
    assert.deepEqual(await rowIds(p), ["T-204", "T-205", "T-206"]);
  }),

  test("6 running, then stopped, with next actions", RISK + "?chat=running", async (p) => {
    const run = card(p, "run");
    assert.equal(await run.getAttribute("data-state"), "Running");
    assert.match(await run.textContent(), /atlas_orchestrator.*Running.*Orchestrator · Claude.*atlas_discovery.*Specialist.*Finished.*atlas_modeler.*Specialist.*Running/s);
    await run.getByRole("button", { name: "Stop run" }).click();
    assert.equal(await run.getAttribute("data-state"), "Stopped");
    assert.deepEqual(await run.locator(".work-state").allTextContents(), ["Stopped", "Finished", "Stopped"]);
    assert.match((await focused(p)).id, /^retry-/);
    await run.getByRole("button", { name: "Edit request" }).click();
    assert.equal(await p.locator("#ask").inputValue(), "Tell me about this");
    await card(p, "run").getByRole("button", { name: "Run again" }).click();
    await tick(p);
    await shown(card(p, "answer"));
    assert.equal(await card(p, "run").getAttribute("data-state"), "Finished");
  }),

  test("6 stopping a sent request produces no result", RISK, async (p) => {
    await p.getByRole("button", { name: "Create a task to measure the simulation benchmark" }).click();
    await card(p, "run").getByRole("button", { name: "Stop run" }).click();
    await tick(p, 5000);
    assert.equal(await p.locator("[data-card=task]").count(), 0);
    assert.equal(await p.evaluate(() => window.DATA.work.tasks.length), 16);
  }),

  test("6 failed run offers retry on either client", RISK + "?chat=failed", async (p) => {
    const run = card(p, "run");
    assert.equal(await run.getAttribute("data-state"), "Failed");
    assert.match(await run.textContent(), /Failed.*usage limit.*No answer was produced/s);
    assert.deepEqual(await run.locator("button").allTextContents(), ["Retry", "Retry with Codex"]);
    await run.getByRole("button", { name: "Retry with Codex" }).click();
    await tick(p);
    await shown(card(p, "answer"));
    assert.match(await card(p, "run").textContent(), /Finished.*Orchestrator · Codex.*Specialist activity not reported/s);
    assert.equal(await p.locator("[data-card=run]").count(), 2);
    assert.match(await p.locator(".chat-scope").textContent(), /Your subscription · codex CLI/);
    assert.doesNotMatch(await p.locator(".chat").textContent(), /API key/i);
  }),

  test("6 stopped and Codex screens", RISK + "?chat=codex", async (p) => {
    assert.match(await card(p, "run").textContent(), /Running.*Orchestrator · Codex.*Specialist activity not reported.*Only the orchestrator's status is known/s);
    assert.equal(await card(p, "run").locator(".chat-subs .work-state").count(), 0);
    await p.goto(file + RISK + "?chat=stopped");
    assert.equal(await card(p, "run").getAttribute("data-state"), "Stopped");
  }),

  test("7 a request creates one linked task", RISK + "?chat=request", async (p) => {
    const t = card(p, "task");
    assert.match(await t.textContent(), /Task T-217 created.*Backlog.*Not started.*Created from this chat/s);
    assert.equal(await p.evaluate(() => window.DATA.work.tasks.length), 17);
    await send(p, "Create a task to measure the simulation benchmark");
    await shown(p.getByText("T-217 already covers this request"));
    assert.equal(await p.evaluate(() => window.DATA.work.tasks.length), 17, "no duplicate");
    await card(p, "task").getByRole("link").click();
    assert.equal(await p.locator(".work-detail .ex-label").textContent(), "T-217 · v1");
    assert.match(await p.locator(".chat-refs").textContent(), /Created from.*Atlas chat on Market Risk.*Claude.*Not started/s);
    await p.locator(".chat-refs").getByRole("link", { name: "Atlas chat on Market Risk" }).click();
    await scoped(p, "Platform · Market Risk");
    assert.equal(await p.locator("[data-card=task]").count(), 2);
  }),

  test("7 a question creates nothing; unknown requests say so", EA + "?chat=question", async (p) => {
    const tasks = await tasksJson(p);
    assert.match(await card(p, "answer").textContent(), /Enterprise Explorer requires the Atlas API.*Question only\. No task created\./s);
    assert.equal(await p.locator("[data-card=task]").count(), 0);
    assert.equal(await tasksJson(p), tasks);
    await send(p, "Delete the catalog");
    assert.match(await card(p, "unknown").textContent(), /This prototype only knows these requests.*No run started/s);
    assert.equal(await p.locator("[data-card=run]").count(), 1);
    assert.equal(await tasksJson(p), tasks);
  }),

  test("right side holds one panel and keeps the chat", RISK, async (p) => {
    await chip(p, "Tell me about this");
    const panels = () => p.evaluate(() => [".chat", ".task-panel", ".atlas > .ex-side"].filter((s) => document.querySelector(s)));
    assert.deepEqual(await panels(), [".chat"]);
    await p.locator("#open-tasks").click();
    assert.deepEqual(await panels(), [".task-panel"]);
    await p.locator("#open-inspector").click();
    assert.deepEqual(await panels(), [".atlas > .ex-side"]);
    await p.locator("#open-chat").click();
    assert.deepEqual(await panels(), [".chat"]);
    assert.equal(await p.locator("[data-card=answer]").count(), 1);
  }),

  test("helper off: chat unavailable, the rest works", RISK + "?helper=off", async (p) => {
    assert.match(await card(p, "off").textContent(), /Chat is unavailable.*local helper is not running/s);
    assert.equal(await p.locator("#ask").count(), 0);
    await p.locator("#open-tasks").click();
    assert.ok((await p.locator(".task-item").count()) > 0);
    await p.locator(".task-expand").click();
    await manual(p, { status: "Blocked" });
    assert.equal((await rowIds(p)).length, 5);
    await p.locator("#open-chat").click();
    await p.getByRole("button", { name: "Check again" }).click();
    assert.equal(await p.locator("#ask").count(), 1);
  }),

  test("D1 run again works after a stopped task run", "#tasks/backlog/T-204", async (p) => {
    for (const [hash, verb] of [["#tasks/backlog/T-204", "Continue this task"], ["#tasks/backlog/T-205", "Start this task"]]) {
      await p.goto(file + hash);
      await p.locator(".chat-chips").getByRole("button", { name: verb }).click();
      await card(p, "run").getByRole("button", { name: "Stop run" }).click();
      await card(p, "run").getByRole("button", { name: "Run again" }).click();
      assert.deepEqual(p.errors, [], verb + ": run again throws nothing");
      assert.equal(await card(p, "run").getAttribute("data-state"), "Running");
      await tick(p);
      assert.equal(await card(p, "run").getAttribute("data-state"), "Finished");
    }
  }),

  test("D2 the applied message and live region never give a wrong count", "#tasks/backlog", async (p) => {
    await chip(p, REQUEST);
    await card(p, "proposal").getByRole("button", { name: "Apply filters" }).click();
    await tick(p, 100);
    assert.match(await card(p, "proposal").textContent(), /The list shows 3 tasks\./);
    assert.equal(await live(p), "Filters applied. 3 tasks shown.");
    await p.getByLabel("Search work").pressSequentially("journal");
    await tick(p, 100);
    assert.equal(await p.getByLabel("Search work").inputValue(), "journal", "typing keeps the caret");
    assert.deepEqual(await rowIds(p), ["T-203"]);
    assert.doesNotMatch(await card(p, "proposal").textContent(), /shows 3/);
    assert.match(await card(p, "proposal").textContent(), /filters have changed since this was applied/);
    assert.equal(await live(p), "", "the old announcement is cleared");
    await p.getByLabel("Search work").fill("");
    assert.match(await card(p, "proposal").textContent(), /The list shows 3 tasks\./);
  }),

  test("D3 a proposal's Now values follow the list", "#tasks/backlog", async (p) => {
    await chip(p, REQUEST);
    const now = () => card(p, "proposal").locator(".was").allTextContents();
    assert.deepEqual(await now(), ["", "Now: Both teams", "", "Now: All priorities", "Now: All statuses"]);
    await manual(p, { query: "journal", team: "Development", owner: "atlas_engineer", priority: "Low", status: "Done" });
    assert.deepEqual(await now(), ["Now: journal", "", "Now: atlas_engineer", "Now: Low", "Now: Done"]);
  }),

  test("D4 a finishing run leaves focus where it is", RISK, async (p) => {
    const stays = async (hash, action, targets) => {
      for (const target of targets) {
        await p.goto(file + hash);
        await p.locator(".chat-chips").getByRole("button", { name: action, exact: true }).click();
        const el = await p.locator(target).first().elementHandle();
        await el.focus();
        await tick(p);
        assert.equal(await card(p, "run").getAttribute("data-state"), "Finished", target);
        assert.equal(await el.evaluate((n) => n.isConnected && document.activeElement === n), true, "focus stays on " + target);
      }
    };
    const rail = () => p.locator(".rail > *").allTextContents();
    const entries = await rail();
    await chip(p, "Tell me about this");
    assert.deepEqual(await rail(), entries, "a redraw keeps every rail entry in order");
    await p.goto(file + "#tasks/backlog");
    await p.goto(file + RISK);
    await scoped(p, "Platform · Market Risk");
    assert.deepEqual(await rail(), entries, "and so does navigating");
    await stays(RISK, "Tell me about this", ['.rail a[href="#tasks"]', ".rail-find", "#tab-inventory", "#nav-toggle", ".ex-rows button", "#thread .chat-link", ".chat-client select"]);
    await stays("#tasks/backlog/T-204", "Tell me about this", ['.trail a[href="#tasks/backlog"]', '.perspectives a[href="#tasks"]', ".work-detail .chat-link", '.work-links a', ".page-actions button"]);
    await stays("#tasks/OBJ-21", "Where does this stand?", [".work-row", "#thread .chat-link"]);
    // The focused button goes away with the run, so focus moves to its card.
    await p.goto(file + RISK);
    await p.locator("#chip-0").click();
    await card(p, "run").getByRole("button", { name: "Stop run" }).focus();
    await tick(p);
    assert.equal(await p.evaluate(() => document.activeElement.dataset.card), "run");
    // Following a link that the new page does not have.
    await card(p, "answer").getByRole("link", { name: "Monte Carlo Simulation" }).focus();
    await p.keyboard.press("Enter");
    await scoped(p, "Component · Monte Carlo Simulation");
    assert.notEqual((await focused(p)).tag, "BODY");
  }),

  test("D5 quick actions fit the task's status", "#tasks/backlog/T-201", async (p) => {
    await p.evaluate(() => (window.DATA.work.tasks.find((t) => t.id === "T-211").status = "Cancelled"));
    for (const [id, expected, intro] of [
      ["T-201", ["Tell me about this"], /Done.*T-201 is done/s],
      ["T-211", ["Tell me about this"], /Cancelled.*T-211 is cancelled/s],
      ["T-203", ["What is blocking this?", "Tell me about this"], /Blocked.*Needs a disposable stack/s],
      ["T-202", ["Start this task", "Tell me about this", "What is it waiting for?"], /Not started/],
      ["T-208", ["Start this task", "Tell me about this", "What is it waiting for?"], /Not started/],
      ["T-204", ["Continue this task", "Tell me about this", "What is it waiting for?"], /Earlier results/],
      ["T-210", ["Continue this task", "Tell me about this", "What is it waiting for?"], /Verification.*No chat has worked/s],
    ]) {
      await p.goto(file + "#tasks/backlog/" + id);
      await shown(p.locator(".ex-label").filter({ hasText: id + " " }));
      assert.deepEqual(await chips(p), expected, id);
      assert.match(await card(p, "intro").textContent(), intro, id);
      if (!/Backlog|Ready/.test(await p.locator(".work-meta .work-state").textContent()))
        assert.doesNotMatch(await p.locator(".chat, .chat-refs").allTextContents().then((a) => a.join(" ")), /Not started/, id);
    }
    await p.goto(file + "#tasks/backlog/T-203");
    await chip(p, "What is blocking this?");
    assert.match(await card(p, "run").locator("xpath=following-sibling::*[1]").textContent(), /Blocked: Needs a disposable stack/);
  }),

  ...[WIDE, NARROW].map((size) => test("D6 a task link in the Task manager opens its chat at " + size.width, RISK, async (p) => {
    for (const [kind, scope] of [["Tasks", /^Task · T-/], ["Objectives", /^Objective · OBJ-/]]) {
      await p.goto(file + RISK);
      await shown(p.locator(".page-title"));
      if (await p.locator("#close-chat").count()) await p.locator("#close-chat").click();
      await p.locator("#open-tasks").click();
      await p.locator(".task-switch").getByRole("button", { name: kind }).click();
      await p.locator(".task-item a").first().click();
      await shown(p.locator(".chat"));
      assert.match(await p.locator("#chat-scope").textContent(), scope);
      assert.equal(await p.locator(".task-panel").count(), 0);
      assert.equal((await focused(p)).id, "ask");
    }
  }, size)),

  test("D7 a reload keeps applied filters and says what it resets", "#tasks/backlog", async (p) => {
    assert.match(await p.locator(".proto").textContent(), /Nothing is saved: reloading resets chats and tasks/);
    await chip(p, REQUEST);
    await card(p, "proposal").getByRole("button", { name: "Apply filters" }).click();
    await p.getByLabel("Search work").fill("journal");
    const want = { query: "journal", team: "Development", owner: "", priority: "High", status: "Blocked" };
    assert.deepEqual(await p.evaluate(() => history.state.workFilters), want);
    await p.reload();
    await shown(p.locator(".work-row").first());
    assert.deepEqual(await values(p), want);
    assert.deepEqual(await rowIds(p), ["T-203"]);
    assert.equal(await p.locator("[data-card=proposal]").count(), 0);
  }),

  test("D8 a missing work item offers nothing", "#tasks/backlog/T-999", async (p) => {
    for (const hash of ["#tasks/backlog/T-999", "#tasks/OBJ-99", "#tasks/OBJ-22/T-204"]) {
      await p.goto(file + hash);
      await shown(p.getByText("This work item or link is unavailable."));
      await scoped(p, "Work item · Unavailable");
      assert.match(await p.locator(".chat").textContent(), /This work item is unavailable/, hash);
      assert.equal(await p.locator(".chat-chips button, #ask, #client, .work-filters").count(), 0, hash);
    }
  }),

  test("D9 narrowing closes the chat, keeping it and focus", "#tasks/backlog", async (p) => {
    await chip(p, REQUEST);
    await p.getByLabel("Filter by team").focus();
    await p.setViewportSize(NARROW);
    await gone(p.locator(".chat"));
    assert.equal((await focused(p)).id, "f-team");
    await p.setViewportSize(WIDE);
    await shown(p.locator(".chat"));
    assert.equal(await p.locator("[data-card=proposal]").count(), 1);
    await p.locator("#ask").focus();
    await p.setViewportSize(NARROW);
    await gone(p.locator(".chat"));
    assert.equal((await focused(p)).id, "open-chat");
    await p.locator("#open-chat").click();
    assert.equal(await p.locator("[data-card=proposal]").count(), 1);
  }),

  test("D10 one run at a time, and a retry is used once", RISK, async (p) => {
    const running = () => p.locator("[data-card=run][data-state=Running]").count();
    await p.locator("#chip-0").click();
    assert.match(await p.locator("#why").textContent(), /unavailable while a run is in progress/);
    for (const button of await p.locator(".chat-chips button, #send").all()) assert.equal(await button.getAttribute("aria-disabled"), "true");
    await p.locator("#chip-1").click({ force: true });
    await submit(p, "What depends on this?");
    assert.equal(await p.locator("[data-card=run]").count(), 1);
    assert.equal(await p.locator("#ask").inputValue(), "What depends on this?", "the draft is kept");
    await tick(p);
    assert.equal(await p.locator("#why").textContent(), "");
    for (const [hash, label] of [["failed", "Retry"], ["stopped", "Run again"]]) {
      await p.goto(file + RISK + "?chat=" + hash);
      await shown(p.locator(`[data-card=run][data-state=${hash === "failed" ? "Failed" : "Stopped"}]`).last());
      const before = await p.locator("[data-card=run]").count();
      await card(p, "run").getByRole("button", { name: label, exact: true }).evaluate((b) => { b.click(); b.click(); });
      assert.equal(await p.locator("[data-card=run]").count(), before + 1, label + " twice starts one run");
      assert.equal(await running(), 1);
      assert.equal(await p.locator('[data-act=retry]').count(), hash === "failed" ? 0 : 0, label + " goes away once used");
      await tick(p);
    }
    // An unused retry waits for the run in progress.
    await p.goto(file + RISK + "?chat=running");
    await shown(p.locator("[data-card=run][data-state=Running]"));
    await p.goto(file + RISK + "?chat=codex");
    await shown(p.locator("[data-card=run][data-state=Running]").filter({ hasText: "Codex" }));
    assert.equal(await running(), 1, "seeded screens keep one running run");
  }),

  test("D10 an unused retry waits for the run in progress", RISK + "?chat=failed", async (p) => {
    await p.locator("#chip-0").click();
    const retry = p.getByRole("button", { name: "Retry", exact: true });
    assert.equal(await retry.getAttribute("aria-disabled"), "true");
    await retry.click({ force: true });
    assert.equal(await p.locator("[data-card=run]").count(), 2);
  }),

  test("D11 task chats and objective answers use the shared notes", "#tasks/backlog/T-204", async (p) => {
    for (const [id, verb] of [["T-204", "Continue this task"], ["T-205", "Start this task"]]) {
      await p.goto(file + "#tasks/backlog/" + id);
      await p.locator(".chat-chips").getByRole("button", { name: verb }).click();
      const notes = card(p, "run").locator("details");
      assert.equal(await notes.locator("summary").textContent(), "Started with notes from OBJ-21");
      assert.equal(await notes.getByText("Who supplies the fixed market snapshot?").isVisible(), false);
      await notes.locator("summary").click();
      await tick(p);
      assert.equal(await notes.getByText("Who supplies the fixed market snapshot?").isVisible(), true, "stays open when the run finishes");
      assert.match(await notes.textContent(), /Compare both proposals.*From T-204 v2.*From T-206 v1/s);
    }
    await p.goto(file + "#tasks/backlog/T-202");
    await chip(p, "Start this task");
    assert.equal(await card(p, "run").locator("details").count(), 0, "no objective, no notes");
    await p.goto(file + "#tasks/OBJ-21");
    for (const question of ["Where does this stand?", "Tell me about this"]) {
      await chip(p, question);
      assert.match(await p.locator("#thread > .chat-card").last().textContent(), /shared notes.*Compare both proposals.*From T-204 v2.*Who supplies/s, question);
    }
  }),

  test("helper off keeps results readable and stops new requests", RISK, async (p) => {
    await chip(p, "Tell me about this");
    await p.locator("#chip-1").click();
    await p.goto(file + RISK + "?helper=off");
    await shown(card(p, "off"));
    assert.equal(await card(p, "answer").isVisible(), true);
    assert.equal(await p.locator("#ask, .chat-chips button, #client").count(), 0);
    await tick(p, 5000);
    const run = card(p, "run");
    assert.equal(await run.getAttribute("data-state"), "Unknown");
    assert.match(await run.textContent(), /Status unknown · helper offline/);
    assert.equal(await run.locator("[data-run=Running]").count(), 0);
    assert.equal(await run.getByRole("button", { name: "Stop run" }).getAttribute("aria-disabled"), "true");
    await p.getByRole("button", { name: "Check again" }).click();
    await tick(p);
    assert.equal(await card(p, "run").getAttribute("data-state"), "Finished");
    assert.equal(await p.locator("[data-card=answer]").count(), 2);
    await p.goto(file + RISK + "?chat=failed");
    await shown(p.locator("[data-card=run][data-state=Failed]"));
    await p.goto(file + RISK + "?helper=off");
    await shown(card(p, "off"));
    assert.equal(await p.getByRole("button", { name: "Retry", exact: true }).getAttribute("aria-disabled"), "true");
  }),

  ...SHORT.map((size) => test(`proposal actions need no scrolling at ${size.width}x${size.height}`, "#tasks/backlog?chat=filter", async (p) => {
    const reachable = async (when) => {
      for (const name of [/^(Apply filters|Try again)$/, /^Cancel$/]) {
        const button = card(p, "proposal").getByRole("button", { name });
        assert.equal(await button.evaluate((b) => {
          const r = b.getBoundingClientRect(), t = document.querySelector("#thread").getBoundingClientRect();
          return r.top >= t.top && r.bottom <= t.bottom && r.bottom <= innerHeight && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b;
        }), true, name + " " + when);
      }
    };
    await reachable("as proposed");
    await p.locator("#thread").evaluate((t) => (t.scrollTop = 0));
    await reachable("with the thread at the top");
    assert.equal(await card(p, "proposal").locator(".chat-count").isVisible(), true);
    const scope = await p.locator("#chat-scope").boundingBox(), client = await p.locator(".chat-client").boundingBox();
    assert.ok(scope.y < client.y, "scope comes first");
    assert.ok(client.height <= 30, "client is one line, got " + client.height);
    assert.equal(await p.locator(".chat-client small").evaluate((el) => el.scrollWidth <= el.clientWidth), true, "client line is not cut off");
    await p.goto(file + "#tasks/backlog?chat=filter-failed");
    await shown(card(p, "proposal").getByRole("button", { name: "Try again" }));
    await reachable("after a failure");
  }, size)),

  test("finished activity reads as done", RISK + "?chat=request", async (p) => {
    assert.match(await card(p, "run").textContent(), /Turned the request into a task.*Wrote acceptance criteria/s);
    assert.doesNotMatch(await card(p, "run").textContent(), /Turning|Writing/);
    await p.locator("#chip-0").click();
    assert.match(await card(p, "run").textContent(), /Reading the demo catalog/);
    await tick(p);
    assert.match(await card(p, "run").textContent(), /Read the demo catalog.*Read declared records/s);
  }),

  ...[1280, 1100, 390].map((width) => test("N1 leaving an overflowing perspective strip leaves nothing behind at " + width, RISK, async (p) => {
    const tabButtons = p.locator("[data-side]");
    await shown(tabButtons.first());
    await p.getByRole("button", { name: /^Risk Engine/ }).click();
    await shown(p.locator(".ex-panel").getByText("Declared in the demo catalog"));
    await p.evaluate(() => document.querySelectorAll(".desk *").forEach((el) => el.dispatchEvent(new Event("scroll"))));
    assert.equal(await tabButtons.count(), 0, "no scroll button beside the record");
    await p.goto(file + RISK);
    await shown(tabButtons.first());
  }, { width, height: 800 })),

  test("N2 a new task leaves focus on the focused item in the Task manager", RISK, async (p) => {
    // Tag each element with the item it shows, to see whether a redraw gave it to another one.
    const tag = () => p.locator(".task-item").evaluateAll((all) => all.forEach((el) => (el.shows = el.querySelector("small").textContent)));
    const kept = () => p.locator(".task-item").evaluateAll((all) => all.filter((el) => el.shows && el.shows !== el.querySelector("small").textContent).length);
    for (const control of ["a", "button"]) {
      for (const at of ["T-216", "T-208", "T-201"]) {
        await p.reload();
        await p.locator("#chip-3").click();
        await p.locator("#open-tasks").click();
        await p.getByLabel("Filter work").selectOption("all");
        await tag();
        const el = await p.locator(".task-item").filter({ has: p.getByRole("button", { name: "Edit " + at }) }).locator(control).elementHandle();
        await el.focus();
        await tick(p);
        assert.equal(await p.locator(".task-item").count(), 17, "the run added a task");
        assert.equal(await el.evaluate((n) => n.isConnected && document.activeElement === n), true, "focus stays on " + at + " " + control);
        assert.equal(await el.evaluate((n) => n.closest(".task-item").querySelector("small").textContent), at);
        assert.equal(await kept(), 0, "every item keeps its element");
      }
    }
  }),

  test("N2 a status group that empties moves no other item", RISK, async (p) => {
    await p.locator("#chip-0").click();
    await p.locator("#open-tasks").click();
    const el = await p.getByRole("button", { name: "Edit T-202" }).elementHandle();
    await el.focus();
    await p.evaluate(() => window.DATA.work.tasks.filter((t) => t.status === "Verification").forEach((t) => (t.status = "Done")));
    await tick(p);
    assert.equal(await p.locator(".task-items h3").filter({ hasText: "Verification" }).count(), 0);
    assert.equal(await el.evaluate((n) => n.isConnected && document.activeElement === n), true);
    assert.equal(await el.evaluate((n) => n.getAttribute("aria-label")), "Edit T-202");
  }),

  test("repeated rows keep their identity through a redraw", "#tasks/backlog", async (p) => {
    const tag = (selector) => p.locator(selector).evaluateAll((all) => all.forEach((el) => (el.shows = el.textContent)));
    const moved = (selector) => p.locator(selector).evaluateAll((all) => all.filter((el) => el.shows && el.shows !== el.textContent).map((el) => el.textContent));
    await tag(".work-row");
    const row = await p.locator("#row-T-211").elementHandle();
    await row.focus();
    await p.evaluate(() => {
      const s = document.querySelector("#f-query");
      s.value = "journal";
      s.dispatchEvent(new Event("input", { bubbles: true }));
    });
    assert.deepEqual(await rowIds(p), ["T-203", "T-211"]);
    assert.deepEqual(await moved(".work-row"), [], "a filtered list keeps each row's element");
    assert.equal(await row.evaluate((n) => n.isConnected && document.activeElement === n), true);
    // Other chats is another repeated list: the current chat drops out of it as the page changes.
    for (const hash of [RISK, EA, "#tasks/backlog/T-202"]) {
      await p.goto(file + hash);
      await shown(p.locator("#chip-0"));
      await chip(p, "Tell me about this");
    }
    await p.goto(file + "#tasks/backlog/T-204");
    await scoped(p, "Task · T-204 Record the simulation benchmark baseline");
    await p.locator("#others").click();
    await tag(".chat-scope li");
    const link = await p.locator(".chat-scope").getByRole("link", { name: /T-202/ }).elementHandle();
    await link.focus();
    await p.goto(file + RISK); // Market Risk leaves the list, above the focused entry
    await scoped(p, "Platform · Market Risk");
    assert.deepEqual(await moved(".chat-scope li"), []);
    assert.equal(await link.evaluate((n) => n.isConnected && document.activeElement === n), true);
  }),

  test("Other chats lists every other chat", RISK, async (p) => {
    const others = () => p.locator(".chat-scope li a").allTextContents();
    await chip(p, "Tell me about this");
    for (const hash of [EA, "#tasks/backlog/T-202"]) {
      await p.goto(file + hash);
      await shown(p.locator("#chip-0"));
      await chip(p, "Tell me about this");
    }
    await p.goto(file + "#tasks/backlog");
    await scoped(p, "Tasks · Backlog");
    assert.equal(await p.locator("#others").textContent(), "Other chats (3)");
    assert.deepEqual(await others(), ["Platform · Market Risk", "Platform · Enterprise Architecture", "Task · T-202 Show unknown credential lifetime on the Risk API"]);
  }),

  test("a draft is kept when moving away and back", RISK, async (p) => {
    await p.locator("#ask").fill("half a question");
    await p.locator(".rail").getByRole("link", { name: "Platforms" }).click();
    await scoped(p, "Platform · Enterprise Architecture");
    assert.equal(await p.locator("#ask").inputValue(), "", "each chat has its own draft");
    await p.locator(".rail").getByRole("link", { name: "Market Risk" }).click();
    await scoped(p, "Platform · Market Risk");
    assert.equal(await p.locator("#ask").inputValue(), "half a question");
    await p.locator("#close-chat").click();
    await p.locator("#open-chat").click();
    assert.equal(await p.locator("#ask").inputValue(), "half a question");
  }),

  test("Reset all filters clears the search text too", "#tasks/backlog", async (p) => {
    await chip(p, REQUEST);
    await card(p, "proposal").getByRole("button", { name: "Apply filters" }).click();
    await p.getByLabel("Search work").fill("journal");
    await card(p, "proposal").getByRole("button", { name: "Reset all filters" }).click();
    assert.deepEqual(await values(p), CLEAR);
    assert.deepEqual(await rowIds(p), ALL);
  }),

  ...[WIDE, NARROW].map((size) => test("N3 reopening a chat keeps the reader's place or shows the latest at " + size.width, RISK, async (p) => {
    const top = () => p.locator("#thread").evaluate((t) => t.scrollTop);
    const reopen = async () => { await p.locator("#close-chat").click(); await p.locator("#open-chat").click(); };
    // The newest request sits at the top of the view, or the thread is as far down as it goes.
    const latest = () => p.locator("#thread").evaluate((t) => {
      const said = [...t.querySelectorAll(".chat-said")].pop();
      const offset = said.getBoundingClientRect().top - t.getBoundingClientRect().top;
      return t.scrollTop > 0 && (Math.abs(offset - 8) < 2 || t.scrollHeight - t.clientHeight - t.scrollTop < 2);
    });
    if (!(await p.locator("#ask").count())) await p.locator("#open-chat").click();
    for (const text of ["Tell me about this", "What depends on this?", "What is unknown here?"]) await send(p, text);
    assert.equal(await latest(), true, "a new result is in view");
    await reopen();
    assert.equal(await latest(), true, "reopening shows the latest");
    await p.locator("#thread").evaluate((t) => (t.scrollTop = 40));
    await reopen();
    assert.equal(await top(), 40, "reopening returns to the reader's place");
    await p.goto(file + EA);
    await shown(p.locator(".page-title"));
    await p.goto(file + RISK);
    await shown(p.locator(".page-title").filter({ hasText: "Market Risk" }));
    if (!(await p.locator("#ask").count())) await p.locator("#open-chat").click();
    assert.equal(await top(), 40, "and so does coming back from another chat");
    await submit(p, "Tell me about this");
    await p.locator("#close-chat").click();
    await tick(p);
    await p.locator("#open-chat").click();
    assert.equal(await latest(), true, "a run that finished while closed is shown");
  }, size)),

  test("N4 a Screens entry always shows its state", RISK + "?chat=stopped", async (p) => {
    const choose = async (name) => {
      await p.locator("#proto-menu summary").click();
      await p.locator(".proto-menu").getByRole("link", { name, exact: true }).click();
    };
    const lastRun = () => card(p, "run").getAttribute("data-state");
    await p.locator("#close-chat").click();
    await choose("Stopped run");
    await shown(p.locator(".chat"));
    assert.equal(await p.locator("[data-card=run]").count(), 1, "an untouched state is not repeated");
    await card(p, "run").getByRole("button", { name: "Run again" }).click();
    await tick(p);
    await choose("Stopped run");
    assert.equal(await lastRun(), "Stopped", "after Run again");
    for (const [name, state] of [["Running agents", "Running"], ["Failed run", "Failed"], ["Running agents", "Running"]]) {
      await choose(name);
      await until(async () => (await lastRun()) === state, name);
    }
    await card(p, "run").getByRole("button", { name: "Stop run" }).click();
    await choose("Running agents");
    assert.equal(await lastRun(), "Running", "after Stop run");
    await choose("Request becomes a task");
    await send(p, "Tell me about this");
    await choose("Request becomes a task");
    assert.match(await p.locator("#thread > :last-child").textContent(), /Task T-217 created/);
    await choose("Local helper off");
    await shown(card(p, "off"));
    await p.locator("#close-chat").click();
    await choose("Local helper off");
    await shown(card(p, "off"));
    await choose("Market Risk");
    await shown(p.locator("#ask"));
    await p.locator("#close-chat").click();
    await choose("Market Risk");
    await shown(p.locator("#ask"));
    await choose("Backlog filter, failed");
    await shown(p.locator("[data-card=proposal][data-state=failed]"));
    await card(p, "proposal").getByRole("button", { name: "Cancel" }).click();
    await choose("Backlog filter, failed");
    await shown(p.locator("[data-card=proposal][data-state=failed]"));
    assert.equal((await values(p)).team, "Development");
    await choose("Backlog filter, no matches");
    await card(p, "proposal").getByRole("button", { name: "Remove priority (1 task)" }).click();
    await choose("Backlog filter, no matches");
    assert.equal(await card(p, "proposal").locator(".chat-count").textContent(), "0 tasks of 17 match", "after editing the proposal");
    await choose("Backlog filter, failed");
    // Back still works after choosing from the menu.
    await choose("Market Risk");
    await scoped(p, "Platform · Market Risk");
    await p.goBack();
    await scoped(p, "Tasks · Backlog");
    assert.match(p.url(), /#tasks\/backlog\?chat=filter-failed$/);
    await p.goForward();
    await scoped(p, "Platform · Market Risk");
  }),

  test("N5 an ended run says where it ended", RISK + "?chat=failed", async (p) => {
    assert.match(await card(p, "run").textContent(), /Failed while reading the demo catalog.*Failed while reading declared callers/s);
    assert.doesNotMatch(await card(p, "run").textContent(), /Reading/);
    await p.goto(file + RISK + "?chat=stopped");
    await shown(p.locator("[data-card=run][data-state=Stopped]"));
    assert.match(await card(p, "run").textContent(), /Stopped while summarizing Market Risk.*Listed declared callers.*Stopped while comparing the two/s);
    assert.doesNotMatch(await card(p, "run").textContent(), /Summarizing|Comparing/);
    await p.locator("#chip-0").click();
    await card(p, "run").getByRole("button", { name: "Stop run" }).click();
    assert.match(await card(p, "run").textContent(), /Stopped while reading the demo catalog/);
  }),

  test("Market Risk unknowns include the rotation condition", RISK, async (p) => {
    const seed = require("node:fs").readFileSync(path.join(repo, "api/explorer/decision_seed.yaml"), "utf8");
    assert.match(seed, /Rotate workload secrets within 24 hours\./);
    await chip(p, "What is unknown here?");
    const text = await card(p, "answer").textContent();
    assert.match(text, /rotate workload secrets within 24 hours/);
    assert.match(text, /No credential lifetime is declared/);
    assert.match(text, /Unknown.*meets the 24-hour rotation condition/s);
  }),
];

const screens = [
  ["platform-ea", EA], ["platform-risk", RISK], ["task-not-started", "#tasks/backlog/T-205"], ["task-history", "#tasks/backlog/T-204"],
  ["objective", "#tasks/OBJ-21"], ["running", RISK + "?chat=running"], ["failed", RISK + "?chat=failed"], ["stopped", RISK + "?chat=stopped"],
  ["codex", RISK + "?chat=codex"], ["request-task", RISK + "?chat=request"], ["question", EA + "?chat=question"],
  ["backlog-proposed", "#tasks/backlog?chat=filter"], ["backlog-failed", "#tasks/backlog?chat=filter-failed"],
  ["backlog-zero", "#tasks/backlog?chat=filter-zero"], ["helper-off", RISK + "?helper=off"],
];
const narrowScreens = ["platform-ea", "platform-risk", "running", "backlog-proposed", "backlog-zero", "objective"];
async function shoot(name, hash, viewport, suffix) {
  const page = await open(hash, viewport);
  await shown(page.locator("#app > .desk"));
  await page.screenshot({ path: `${SHOTS}/${name}-${suffix}.png` });
  await page.context().close();
}

// Nothing may hang: the whole check has a time limit.
setTimeout(() => { console.error("FAIL  the check did not finish within 5 minutes"); process.exit(1); }, 300000).unref();

(async () => {
  browser = await chromium.launch();
  await Promise.all(checks());
  await Promise.all(screens.map(([n, h]) => shoot(n, h, WIDE, 1380)));
  await Promise.all(screens.filter(([n]) => narrowScreens.includes(n)).map(([n, h]) => shoot(n, h, NARROW, 390)));
  for (const r of results) console.log(r.join("  "));
  const failed = results.filter((r) => r[0] === "FAIL").length;
  console.log(`${results.length - failed}/${results.length} passed`);
  // States reached by clicking.
  const p = await open("#tasks/backlog?chat=filter");
  await p.getByRole("button", { name: "Apply filters" }).focus();
  await p.keyboard.press("Shift+Tab"); await p.keyboard.press("Tab");
  await p.screenshot({ path: SHOTS + "/backlog-focus-1380.png" });
  await p.keyboard.press("Enter");
  await p.screenshot({ path: SHOTS + "/backlog-applied-1380.png" });
  await p.setViewportSize(NARROW); // closes the chat
  await gone(p.locator(".chat"));
  await p.screenshot({ path: SHOTS + "/backlog-applied-list-390.png" });
  await p.setViewportSize(WIDE);
  await p.goto(file + RISK);
  await p.locator("#open-tasks").click();
  await p.screenshot({ path: SHOTS + "/task-panel-1380.png" });
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
