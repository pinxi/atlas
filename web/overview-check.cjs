// This creates work records. Only invoke it on a disposable Atlas stack.
const { chromium, expect } = require("@playwright/test");
const { randomUUID } = require("node:crypto");
const base = process.env.BASE_URL || "http://web";
const shots = process.env.SHOTS;

// Synthetic readings for states a disposable stack cannot produce.
const now = "2030-01-15T15:00:00Z";
const ago = (minutes) => new Date(Date.parse(now) - minutes * 60000).toISOString();
const use = (name, sessions, withTokens, inputTokens, withTime = sessions, extra = {}) => ({
  name, sessions, withTokens, withTime, inputTokens, cachedTokens: 0, outputTokens: 0, seconds: withTime * 600, ...extra,
});
const run = (id, status, fields = {}) => ({ id, recorder: "helper", client: "claude", agent: "atlas_engineer", parentRunId: "",
  workedOn: [], status, startedAt: ago(12), endedAt: status === "Running" ? "" : ago(60), ...fields });
const full = () => ({
  now, days: 7,
  work: {
    readAt: now, open: 5, states: { "In progress": 1, Blocked: 1, Waiting: 2, "Not started": 1 }, completed: 9,
    needsUser: [
      { id: "T-901", kind: "task", title: "Choose a retention period", question: "How long should finished sessions be kept?", holding: 4, since: ago(180) },
      { id: "OBJ-90", kind: "objective", title: "Example objective", question: "", holding: 0, since: ago(20) },
    ],
    objectives: [
      { id: "OBJ-90", title: "Example objective with a much longer title that has to wrap on a narrow screen without hiding progress", status: "In progress", done: 5, total: 8, blocked: ["T-901"] },
      { id: "OBJ-91", title: "Later objective", status: "Backlog", done: 0, total: 0, blocked: [] },
    ],
  },
  runs: {
    readAt: now, ended: { Finished: 5, Failed: 1, Stopped: 1 },
    running: [
      run("RUN-12", "Running", { agent: "", parentRunId: "RUN-11", workedOn: [{ id: "T-904", version: 1 }] }),
      run("RUN-11", "Running", { workedOn: [{ id: "T-903", version: 2 }, { id: "OBJ-90", version: 1 }] }),
      run("RUN-10", "Running", { recorder: "session", client: "codex", agent: "atlas_test" }),
    ],
    recent: ["Finished", "Failed", "Stopped", "Finished", "Finished"].map((status, i) => run("RUN-" + (9 - i), status)),
  },
  sessions: {
    readAt: ago(4), recorded: 24, withTokens: 20, withTime: 24, inputTokens: 4120000, cachedTokens: 2884000, outputTokens: 80000, seconds: 15800,
    task: [
      use("T-903", 11, 9, 2400000, 11, { title: "Example repair", shared: 2 }),
      use("", 6, 6, 1200000), use("T-904", 9, 0, 0, 0, { title: "Example check" }),
    ],
    role: [use("atlas_engineer", 13, 13, 2600000), use("", 11, 7, 1520000)],
    client: [use("claude", 14, 14, 2900000), use("codex", 10, 6, 1220000)],
  },
  limits: [
    { client: "claude", readAt: ago(3), stale: false, windows: [
      { name: "5-hour", usedPercent: 38, resetsAt: ago(-140) }, { name: "7-day", usedPercent: 84.5, resetsAt: ago(-3000) }] },
    { client: "codex", readAt: ago(6), stale: false, windows: [{ name: "7-day", usedPercent: 0, resetsAt: null }] },
  ],
});

async function verify() {
  if (process.env.ISOLATED_RECORD_TEST !== "1") {
    throw Error("Overview check requires ISOLATED_RECORD_TEST=1 and a disposable stack.");
  }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1380, height: 910 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(10000);
    const view = page.locator(".work-view");
    const card = (name) => view.getByRole("region", { name });
    const refresh = page.getByRole("button", { name: "Refresh tasks", exact: true });
    const save = async (kind, item) => {
      const requestId = randomUUID();
      const response = await page.request.post(base + "/api/work", {
        data: { requestId, actor: "Overview check", kind, expected: 0, summary: "Fixture", item },
      });
      expect(response.ok()).toBe(true);
      return (await response.json()).activity.find((a) => a.requestId === requestId).item.id;
    };
    const tag = randomUUID().slice(0, 8);
    const task = (title, fields) => save("task", { title: title + " " + tag, team: "Development", priority: "Normal", ...fields });

    // Saved work reaches the page, and each count opens exactly the tasks it counted.
    const asked = await task("Pick the pilot", {
      status: "Blocked", blocker: "Which team goes first " + tag + "?", refs: ["needs:user"] });
    const waiting = await task("Run the pilot", { status: "Backlog", dependsOn: [asked] });
    await task("Write the notes", { status: "Ready" });
    const done = await task("Agree the scope", { status: "Done", criteria: "Agreed", evidence: "Agreed" });
    const goal = await save("objective", { title: "Pilot " + tag, team: "Development", priority: "Normal", status: "In progress",
      links: [asked, waiting, done].map((taskId) => ({ taskId, version: 1 })) });
    const started = await page.request.post(base + "/api/runs", { data: { requestId: randomUUID(), expected: 0,
      run: { recorder: "session", client: "codex", agent: "atlas_discovery", workedOn: [{ id: waiting, version: 1 }] } } });
    expect(started.ok()).toBe(true);
    await page.goto(base + "/#tasks");
    const summary = await (await page.request.get(base + "/api/work/summary")).json();
    const question = card("Needs you").getByRole("link").filter({ hasText: tag });
    await expect(question).toContainText("Which team goes first " + tag + "?");
    await expect(question).toContainText("Holds up 1 task");
    await expect(card("Moving and stuck").getByRole("link").filter({ hasText: goal })).toContainText("1 of 3 done");
    await expect(card("Moving and stuck")).toContainText("Blocked: " + asked);
    const live = card("Running agents").locator("li").filter({ hasText: (await started.json()).run.id });
    await expect(live).toContainText("atlas_discovery");
    await expect(live).toContainText("Codex · Reported by the session");
    await expect(live).toContainText("Run the pilot " + tag);
    await expect(live).toContainText("Started just now");
    await expect(live.getByRole("link")).toHaveAttribute("href", "#tasks/backlog/" + waiting);
    expect(summary.work.states.Waiting).toBeGreaterThan(0);
    for (const state of ["Blocked", "Waiting", "Not started", "Verification"]) {
      const count = summary.work.states[state] ?? 0;
      const link = card("Moving and stuck").locator(".ov-counts a").filter({ hasText: state });
      await expect(link).toHaveText(count + state);
      await link.press("Enter");
      await expect(page.getByLabel("Filter by status")).toHaveValue(state);
      await expect(view.locator(".work-row")).toHaveCount(count);
      await page.goBack();
      await expect(link).toBeVisible();
    }
    // This stack has no development graph. That is a gap, not zero use.
    for (const name of ["Capacity left", "Usage, last 7 days"]) {
      await expect(card(name)).toContainText("not connected to the development graph");
      await expect(card(name)).not.toContainText(/\b0\b/);
    }
    if (shots) await page.screenshot({ path: shots + "/real.png" });
    await question.press("Enter");
    await expect(page).toHaveURL(new RegExp("#tasks/backlog/" + asked + "$"));
    await page.goBack();

    let scene;
    await page.route("**/api/work/summary", (route) => scene
      ? route.fulfill({ json: scene }) : route.fulfill({ status: 503, json: { error: "Task workspace unavailable" } }));
    const show = async (data) => {
      scene = data;
      const answered = page.waitForResponse("**/api/work/summary");
      await refresh.click();
      await answered;
    };

    await show(full());
    await expect(card("Needs you").locator("strong")).toHaveText([
      "How long should finished sessions be kept?", "No question recorded. Open it to see what it needs."]);
    const meters = card("Capacity left").getByRole("meter");
    await expect(meters).toHaveCount(3);
    await expect(meters.first()).toHaveAttribute("aria-valuenow", "62");
    await expect(card("Capacity left")).toContainText("15% left · Low");
    await expect(card("Capacity left")).toContainText("100% left");
    await expect(card("Capacity left")).not.toContainText("just dev limits");
    const agents = card("Running agents");
    const badges = agents.locator("ul").first().locator(".work-state");
    await expect(agents.getByRole("heading")).toHaveText("Running agents · 3");
    await expect(badges).toHaveText(["Status unknown", "Status unknown", "Running"]);
    await expect(agents).toContainText("Unidentified specialist");
    await expect(agents).toContainText("Specialist for RUN-11");
    await expect(agents).toContainText("runs with status unknown may have ended");
    await expect(agents).toContainText("Nothing confirms that a run reported by its session");
    await agents.locator("summary").press("Enter");
    await expect(agents.locator("summary")).toHaveText("Ended in 7 days · 5 finished · 1 failed · 1 stopped");
    await expect(agents.locator("details .work-state")).toHaveText(["Finished", "Failed", "Stopped", "Finished", "Finished"]);
    await expect(agents.locator("details time").first()).toHaveText("Ended 1 h ago");
    await expect(card("Moving and stuck")).toContainText("1 objective in the backlog");
    await expect(card("Capacity left")).toContainText("Reported by Codex · Read 6 min ago");
    const usage = card("Usage, last 7 days");
    await expect(usage.locator(".ov-totals")).toContainText("4.2M");
    await expect(usage.locator(".ov-totals")).toContainText("20 of 24 sessions reported this");
    const rows = usage.locator("tbody tr");
    await expect(rows.nth(0)).toContainText("9 of 11 reported");
    await expect(rows.nth(0)).toContainText("2 shared with other tasks");
    await expect(rows.nth(1)).toContainText("No linked task");
    await expect(rows.nth(2).locator("td")).toHaveText(["", "Unknown", "Unknown", "9"]);
    const byRole = usage.getByRole("button", { name: "By role" });
    await usage.getByRole("button", { name: "By task" }).focus();
    await page.keyboard.press("Tab");
    await expect(byRole).toBeFocused();
    await page.keyboard.press("Space");
    await expect(byRole).toHaveAttribute("aria-pressed", "true");
    await expect(byRole).toBeFocused();
    await expect(rows.first()).toContainText("atlas_engineer");
    await usage.getByRole("button", { name: "By client" }).press("Enter");
    await expect(rows.last()).toContainText("6 of 10 reported");
    await usage.getByRole("button", { name: "By task" }).click();
    for (const width of [1380, 1000, 390]) {
      await page.setViewportSize({ width, height: 910 });
      const wide = await view.evaluate((el) => [...el.querySelectorAll("*")].filter((x) =>
        x.getBoundingClientRect().right > el.getBoundingClientRect().right + 1).map((x) => x.className || x.tagName));
      expect(wide).toEqual([]);
      expect(await usage.locator("thead tr").evaluate((el) => el.getBoundingClientRect().height)).toBeLessThan(40);
      expect(await view.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      if (shots) {
        await page.setViewportSize({ width, height: width === 390 ? 3300 : 1900 });
        await page.screenshot({ path: shots + "/full-" + width + ".png" });
      }
    }
    await page.setViewportSize({ width: 1380, height: 910 });

    // A connected helper vouches for the runs it started. Losing it makes them unknown again.
    let connected = true;
    await page.route("http://127.0.0.1:9/status", (route) => connected ? route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" }, json: { clients: { claude: { available: true } }, canCreateWork: true },
    }) : route.abort());
    await page.goto(base + "/#chat=9." + "c0ffee".repeat(10) + "abcd");
    await page.goto(base + "/#tasks");
    await expect(badges).toHaveText(["Running", "Running", "Running"]);
    await expect(agents).not.toContainText("may have ended");
    connected = false;
    await page.reload();
    await expect(badges).toHaveText(["Status unknown", "Status unknown", "Running"]);

    // Old readings say so. A window that has reset is unknown, never full or empty.
    const old = full();
    old.limits[0].readAt = ago(31);
    old.limits[0].windows[0].resetsAt = ago(1);
    old.limits[1] = { client: "codex", readAt: null, stale: false, windows: [] };
    old.sessions.readAt = ago(400);
    await show(old);
    await expect(card("Capacity left")).toContainText("Stale, read 31 min ago");
    await expect(card("Capacity left")).toContainText("Reset since it was last read");
    await expect(card("Capacity left")).toContainText("No limits recorded");
    await expect(card("Capacity left")).toContainText("just dev limits");
    await expect(meters).toHaveCount(1);
    await expect(usage).toContainText("Stale, read 7 h ago");
    await expect(usage).toContainText("just dev refresh");
    if (shots) { await page.setViewportSize({ width: 1380, height: 1500 }); await page.screenshot({ path: shots + "/stale.png" }); }

    const unknown = full();
    Object.assign(unknown.sessions, { withTokens: 0, withTime: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0, seconds: 0 });
    await show(unknown);
    await expect(usage.locator(".ov-totals b")).toHaveText(["Unknown", "Unknown"]);
    const empty = full();
    empty.work = { readAt: now, open: 0, states: {}, completed: 0, needsUser: [], objectives: [] };
    Object.assign(empty.sessions, { recorded: 0, withTokens: 0, withTime: 0, task: [], role: [], client: [] });
    empty.runs = { readAt: now, running: [], ended: { Finished: 0, Failed: 0, Stopped: 0 }, recent: [] };
    await show(empty);
    await expect(agents).toContainText("No agents recorded as running");
    await expect(agents.locator("details")).toHaveCount(0);
    await expect(view).toContainText("Nothing is marked as needing you");
    await expect(view).toContainText("No open work");
    await expect(card("Needs you").getByRole("link")).toHaveCount(0);
    await expect(view).toContainText("No sessions recorded");
    if (shots) await page.screenshot({ path: shots + "/empty.png" });
    // Nobody marked a question, but blocked work may still hide one.
    const unmarked = full();
    unmarked.work.needsUser = [];
    await show(unmarked);
    if (shots) await page.screenshot({ path: shots + "/unmarked.png" });
    await card("Needs you").getByRole("link", { name: "Check why 1 task is blocked" }).click();
    await expect(page).toHaveURL(/#tasks\/backlog$/);
    await expect(view.getByLabel("Filter by status")).toHaveValue("Blocked");
    await page.goto(base + "/#tasks");
    await show({ ...full(), runs: undefined });
    await expect(agents).toContainText("does not list runs");
    await show({ ...full(), sessions: null, limits: null, sessionsGap: "unavailable" });
    await expect(card("Capacity left")).toContainText("off or was never refreshed");
    await expect(usage).toContainText("just dev-graph-up");
    await expect(card("Needs you")).toContainText("How long should finished sessions be kept?");

    // A failed read keeps the last reading and says so. The next good one clears it.
    await show(undefined);
    await expect(view.getByRole("alert")).toContainText("Showing the last reading");
    await expect(card("Needs you")).toContainText("How long should finished sessions be kept?");
    await show(full());
    await expect(view.getByRole("alert")).toHaveCount(0);
    scene = undefined;
    await page.reload();
    await expect(view.getByRole("alert")).toContainText("Try refreshing");
    await expect(view.locator(".ov-card")).toHaveCount(0);
    expect(errors).toEqual([]);
    console.log("Overview passed for saved work, run states, gaps, stale, empty and failed readings, keyboard use and three widths.");
  } finally {
    await browser.close();
  }
}

verify().catch((error) => { console.error(error); process.exit(1); });
