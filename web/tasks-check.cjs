// This creates work records. Only invoke it on a disposable Atlas stack.
const { chromium, expect } = require("@playwright/test");
const { randomUUID } = require("node:crypto");
const base = process.env.BASE_URL || "http://web";

async function verify() {
  if (process.env.ISOLATED_RECORD_TEST !== "1") {
    throw Error("Tasks check requires ISOLATED_RECORD_TEST=1 and a disposable stack.");
  }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1380, height: 910 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(10000);
    const read = async (path) => {
      const response = await page.request.get(base + "/api/" + path);
      expect(response.ok()).toBe(true);
      return response.json();
    };
    const first = (await read("decisions")).sequence;
    const button = (name) => page.getByRole("button", { name, exact: true });
    const dialog = page.getByRole("dialog");
    const field = (name) => dialog.getByLabel(new RegExp("^" + name));
    const tab = (name) => page.locator(".perspectives").getByText(name, { exact: true });
    const view = page.locator(".work-view");
    const history = view.locator(".work-history");
    const pinned = view.getByRole("region", { name: "Objective evidence" });
    const unique = Date.now();
    const task = "Identify partner routes " + unique;
    const original = "Inventory routes " + unique;
    const revised = "Approve the pilot " + unique;
    // A separate tag, not a substring of `unique`, so this task never joins the
    // row counts asserted below for the rest of the workflow. The reason is
    // deliberately short: a long reason wraps and hides a spacing regression
    // that only shows with a short one.
    const blockedTag = randomUUID().slice(0, 8);
    const blockedTitle = "Confirm vendor contract " + blockedTag;
    const blockerText = "Call vendor " + blockedTag;
    const save = async (name = "Save changes") => {
      await button(name).click();
      await expect(dialog).toHaveCount(0);
    };
    const create = async (kind, title, fill) => {
      await button("New " + kind).click();
      await field("Title").fill(title);
      await fill();
      await save("Create " + kind);
      await expect(view.getByRole("heading", { name: title, exact: true })).toBeVisible();
      return page.url().split("/").at(-1);
    };

    await page.goto(base + "/");
    await page.locator('.rail a[href="#tasks"]').press("Enter");
    await expect(tab("Objectives")).toHaveAttribute("aria-current", "page");
    const id = await create("task", task, async () => {
      await field("Status").selectOption("Done");
      await field("Owner").fill("Discovery");
      await field("Acceptance criteria").fill("Count routes without an owner");
      await field("Evidence").fill("31 unclassified routes");
      await field("Catalog references").selectOption({ index: 1 });
    });
    await expect(view.locator(".work-meta a")).toHaveCount(1);
    const originalId = await create("objective", original, async () => {
      await field("Status").selectOption("Done");
      await field("Acceptance criteria").fill("Initial count recorded");
      await field("Evidence").fill("Inventory reviewed");
      await field("Linked tasks").selectOption(id);
    });
    await view.locator(".work-row").filter({ hasText: task }).click();
    await button("Edit task").click();
    await field("Evidence").fill("6 unclassified routes");
    await save();
    await expect(pinned).toContainText("31 unclassified routes");
    const revisedId = await create("objective", revised, async () => {
      await field("Status").selectOption("Blocked");
      await field("Blocker").fill("Pilot approval pending");
      await field("Next action").fill("Consult the platform team");
      await field("Linked tasks").selectOption(id);
    });
    await tab("Objectives").click();
    await expect(view).not.toContainText(original);
    await expect(view).toContainText("Pilot approval pending");
    await expect(view).toContainText("Consult the platform team");
    await expect(view).toContainText("1 of 1 task done");
    await page.getByLabel("Filter by status").selectOption("");
    await expect(view).toContainText(original);
    await view.locator(".work-objective").filter({ hasText: revised }).click();
    await view.locator(".work-row").filter({ hasText: task }).press("Enter");
    await expect(pinned).toContainText("6 unclassified routes");
    await view.locator(".work-links a").filter({ hasText: original }).click();
    await page.reload();
    await expect(pinned).toContainText("31 unclassified routes");
    await page.goBack();
    await expect(pinned).toContainText("6 unclassified routes");

    // Another client updates the same task while this draft is open.
    await button("Edit task").click();
    await field("Priority").selectOption("High");
    const response = await page.request.post(base + "/api/work", {
      data: {
        requestId: randomUUID(), actor: "Discovery", kind: "task", expected: 2,
        item: { id, owner: "Modeler" }, summary: "Hand off the inventory",
      },
    });
    expect(response.ok()).toBe(true);
    await button("Save changes").click();
    await expect(dialog.getByRole("alert")).toContainText("Version 3");
    await expect(dialog.getByRole("alert")).toContainText("Modeler");
    await button("Apply draft to latest version").click();
    await expect(field("Owner")).toHaveValue("Modeler");
    await expect(field("Priority")).toHaveValue("High");
    await save();
    await expect(history.locator("summary")).toHaveCount(4);
    await history.locator("summary").filter({ hasText: "Discovery" }).click();
    await expect(history).toContainText("Hand off the inventory");
    await expect(pinned).toContainText("Evidence v2");
    const standalone = "Document exceptions " + unique;
    await create("task", standalone, async () => {
      await field("Team").selectOption("Development");
      await field("Depends on").selectOption(id);
    });
    await expect(view.locator(".work-row")).toContainText(task);

    // A blocked backlog task must show its blocker reason in the row itself,
    // so a reader can tell what needs attention without opening each item.
    await tab("Backlog").press("Enter");
    const blockedId = await create("task", blockedTitle, async () => {
      await field("Status").selectOption("Blocked");
      await field("Blocker").fill(blockerText);
    });
    await tab("Backlog").click();
    await page.getByLabel("Search work").fill(blockedTag);
    const blockedRow = view.locator(".work-row").filter({ hasText: blockedTitle });
    await expect(blockedRow).toContainText(blockerText);
    // An unrelated search term must still show the empty state, not a stale blocker row.
    await page.getByLabel("Search work").fill(blockedTag + "-none-such");
    await expect(view.locator(".work-empty")).toContainText("No matching work");
    await expect(view.locator(".work-empty")).not.toContainText(blockerText);
    await view.getByRole("button", { name: "Show all" }).click();
    await page.getByLabel("Search work").fill(blockedTag);
    await expect(blockedRow).toBeVisible();
    // An unblocked row shows no warning at all.
    await expect(view.locator(".work-row").filter({ hasText: task }).locator(".work-warning")).toHaveCount(0);

    // At the narrow layout, a short reason sits beside its icon (not shoved to
    // the far edge by a chevron-only rule), and the icon uses the warning
    // color (not the row's dim chevron color).
    await page.setViewportSize({ width: 390, height: 810 });
    await expect(blockedRow).toContainText(blockerText);
    expect(await blockedRow.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const warning = blockedRow.locator(".work-warning");
    const icon = warning.locator("svg");
    const warnBox = await warning.boundingBox();
    const iconBox = await icon.boundingBox();
    expect(iconBox.x - warnBox.x).toBeLessThan(20);
    const warnColor = await warning.evaluate((el) => getComputedStyle(el).color);
    const iconColor = await icon.evaluate((el) => getComputedStyle(el).color);
    expect(iconColor).toBe(warnColor);
    await page.setViewportSize({ width: 1380, height: 910 });

    // A blocked task linked in an objective shows its reason there too,
    // and the row opens with the keyboard.
    const blockedObjTitle = "Review vendor blockers " + blockedTag;
    await create("objective", blockedObjTitle, async () => {
      await field("Linked tasks").selectOption(blockedId);
    });
    const linkedBlockedRow = view.locator(".work-row").filter({ hasText: blockedTitle });
    await expect(linkedBlockedRow).toContainText(blockerText);
    await linkedBlockedRow.press("Enter");
    await expect(view.getByRole("heading", { name: blockedTitle, exact: true })).toBeVisible();

    await tab("Objectives").press("ArrowRight");
    await page.keyboard.press("Enter");
    await page.getByLabel("Search work").fill(String(unique));
    const rows = view.locator(".work-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: task })).toContainText("2 objectives");
    await page.getByLabel("Filter by priority").selectOption("High");
    await expect(rows).toHaveCount(1);
    await rows.click();
    await expect(history.locator("summary")).toHaveCount(4);
    await page.goBack();
    await expect(page.getByLabel("Filter by priority")).toHaveValue("High");
    await page.getByLabel("Filter by priority").selectOption("");
    await page.getByLabel("Filter by owner").selectOption("Unassigned");
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("Standalone");
    await page.getByLabel("Filter by team").selectOption("Architecture");
    await expect(rows).toHaveCount(0);
    await button("Show all").click();
    await page.setViewportSize({ width: 390, height: 810 });
    await rows.filter({ hasText: task }).click();
    await expect(view.locator(".work-links a")).toHaveCount(2);
    expect(await view.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await button("Edit task").click();
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    // Classify an existing unlabeled task. Keep the original task, pins and catalog link.
    const labels = ["Product", "Architecture", "Engineering", "Defect", "Agent",
                    "Skill", "Orchestration", "Evaluation", "Memory"];
    const checkbox = (name) => dialog.getByRole("checkbox", { name, exact: true });
    const existing = (await read("work")).tasks.find((t) => t.id === id);
    expect(existing.refs).toHaveLength(1);
    await button("Edit task").click();
    for (const name of labels) await checkbox(name).check();
    await save();
    await page.reload();
    await expect(view.getByRole("heading", { name: task, exact: true })).toBeVisible();
    const tagged = (await read("work")).tasks.find((t) => t.id === id);
    expect(tagged.refs).toEqual([...existing.refs, ...labels.map((name) => "class:" + name)]);
    await tab("Backlog").click();
    const lookup = page.getByLabel("Search work");
    for (const name of labels) {
      await lookup.fill("class:" + name);
      await expect(rows.filter({ hasText: task })).toHaveCount(1);
    }
    await lookup.fill("class:Ag");
    await expect(rows.filter({ hasText: task })).toHaveCount(0);
    await lookup.fill("class:agent");
    await rows.filter({ hasText: task }).click();
    await button("Edit task").click();
    for (const name of labels) await checkbox(name).uncheck();
    await save();
    const restored = (await read("work")).tasks.find((t) => t.id === id);
    expect(restored.refs).toEqual(existing.refs);
    expect(restored.team).toBe(existing.team);
    await tab("Backlog").click();
    await page.getByLabel("Search work").fill("class:Agent");
    await expect(rows.filter({ hasText: task })).toHaveCount(0);

    // The right column shares the workspace, without navigating away on save.
    await page.setViewportSize({ width: 1380, height: 910 });
    await page.goto(base + "/#entities/Applications");
    const panel = page.getByRole("complementary", { name: "Task manager" });
    const search = page.getByLabel("Search Applications");
    await search.fill("Orders");
    await expect(panel).toContainText(standalone);
    await expect(panel).not.toContainText(task);
    expect(await panel.evaluate((el) =>
      el.getBoundingClientRect().left >= document.querySelector(".directory").getBoundingClientRect().right
    )).toBe(true);
    await panel.getByLabel("Filter work").selectOption("all");
    await expect(panel).toContainText(task);
    await button("Objectives").click();
    await expect(panel).toContainText(revised);
    await button("Tasks").click();
    const followUp = "Review exceptions " + unique;
    await button("New task").press("Enter");
    await field("Title").fill(followUp);
    await save("Create task");
    const entry = panel.locator(".task-item").filter({ hasText: followUp });
    await entry.getByRole("button").click();
    await field("Owner").fill("Discovery");
    await save();
    await expect(entry).toContainText("Discovery");
    await expect(search).toHaveValue("Orders");

    // Changing status moves the task to its new group. Keyboard focus follows it.
    const blockedCount = Number((await panel.locator("h3").filter({ hasText: "Blocked" }).innerText()).match(/\d+$/)[0]);
    await entry.getByRole("button").press("Enter");
    await field("Status").selectOption("Blocked");
    await field("Blocker").fill("Waiting for the owner");
    await save();
    await expect(panel.getByRole("heading", { name: "Blocked " + (blockedCount + 1), exact: true })).toBeVisible();
    await expect(entry).toContainText("Waiting for the owner");
    await expect(entry.getByRole("button")).toBeFocused();
    await entry.getByRole("button").press("Enter");
    await field("Status").selectOption("Backlog");
    await field("Blocker").fill("");
    await save();
    await expect(panel.getByRole("heading", { name: "Blocked " + blockedCount, exact: true })).toBeVisible();
    await expect(entry).not.toContainText("Waiting for the owner");
    await expect(entry.getByRole("button")).toBeFocused();
    await button("Close task manager").click();
    await expect(panel).toHaveCount(0);
    await button("Open task manager").press("Enter");
    await expect(panel).toContainText(followUp);
    await page.locator(".directory-list a").first().click();
    await expect(page.locator(".ex-side")).toBeVisible();
    await expect(panel).toHaveCount(0);
    await button("Open task manager").click();
    await expect(panel).toBeVisible();
    await expect(page.locator(".ex-side")).toHaveCount(0);
    await button("Toggle inspector").click();
    await expect(page.locator(".ex-side")).toBeVisible();
    await expect(panel).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 810 });
    await page.goto(base + "/#entities/Applications");
    // Crossing the narrow breakpoint closes the panel on the next frame. Wait for
    // that frame, or it can close the panel opened below.
    await page.evaluate(() => new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done))));
    await expect(panel).toHaveCount(0);
    await button("Open task manager").press("Enter");
    await expect(entry).toContainText("Discovery");
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await button("New task").click();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(button("Open task manager")).toBeFocused();
    await button("Open task manager").press("Enter");
    await entry.getByRole("link").click();
    await expect(view.getByRole("heading", { name: followUp })).toBeVisible();
    await expect(panel).toHaveCount(0);

    // The panel leads with what needs attention. Fixed responses make the whole
    // list exact without saving more records.
    const [sample] = (await read("work")).tasks;
    const longTitle = "Confirm the retention period for every derived event and its original source ".repeat(3).trim();
    const longBlocker = "Waiting for the records team to confirm who approves the exception ".repeat(4).trim();
    const item = (id, title, status, priority = "Normal", blocker = "") =>
      ({ ...sample, id, title, status, priority, blocker, links: [], dependsOn: [] });
    let tasks = [
      item("T-10", "Second ready", "Ready"), item("T-11", "Closed", "Done", "High"),
      item("T-12", "Later", "Backlog", "Low"), item("T-13", "Urgent route", "In progress", "High"),
      item("T-14", "Short blocker", "Blocked", "Normal", "No candidate"),
      item("T-15", "Under review", "Verification"), item("T-16", "Dropped", "Cancelled"),
      item("T-2", "First ready", "Ready"), item("T-3", "Started", "In progress"),
      item("T-7", longTitle, "Blocked", "High", longBlocker),
    ];
    await page.route("**/api/work", (route) => route.fulfill({ json: { objectives: [], tasks, activity: [] } }));
    const listed = () => panel.locator(".task-items").evaluate((el) =>
      [...el.querySelectorAll("h3, .task-item > a, .task-items > p")].map((n) => n.innerText.replace(/\s+/g, " ").trim()));
    const open = [
      "Blocked 2", longTitle, "Short blocker", "In progress 2", "Urgent route", "Started",
      "Verification 1", "Under review", "Ready 2", "First ready", "Second ready", "Backlog 1", "Later",
    ];
    for (const width of [1380, 390]) {
      await page.setViewportSize({ width, height: 810 });
      await page.goto(base + "/#entities/Applications");
      await page.reload();
      if (width === 390) await button("Open task manager").press("Enter");
      await expect(panel.getByRole("heading", { name: "Blocked 2", exact: true })).toBeInViewport();
      expect(await listed()).toEqual(open);
      await expect(panel.getByText("High priority", { exact: true })).toHaveCount(2);
      await expect(panel.locator(".task-item").first()).toContainText("High priority");
      await expect(panel.locator(".task-item").first()).toContainText(longBlocker);
      expect(await panel.locator(".task-items").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

      // Moving back up the list never hides the focused control under a heading.
      await panel.getByRole("link", { name: /^Open backlog/ }).focus();
      for (let i = 0; i < 16; i++) {
        await page.keyboard.press("Shift+Tab");
        expect(await page.evaluate(() => {
          const el = document.activeElement;
          const box = el.getBoundingClientRect();
          return !!el.closest(".task-item") &&
            el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + 2));
        })).toBe(true);
      }
      await panel.getByLabel("Filter work").selectOption("all");
      expect(await listed()).toEqual([...open, "Done 1", "Closed", "Cancelled 1", "Dropped"]);
      await button("Objectives").press("Enter");
      expect(await listed()).toEqual(["No objectives yet."]);
    }
    tasks = tasks.filter((t) => ["Done", "Cancelled"].includes(t.status));
    await button("Tasks").press("Enter");
    await button("Refresh tasks").press("Enter");
    await expect(panel.locator(".task-item")).toHaveCount(2);
    await panel.getByLabel("Filter work").selectOption("open");
    expect(await listed()).toEqual(["No open tasks."]);
    await page.unroute("**/api/work");

    const data = await read("work");
    expect(data.tasks.find((t) => t.id === id)).toMatchObject({
      owner: "Modeler", priority: "High", version: 6,
    });
    for (const [objective, version] of [[originalId, 1], [revisedId, 2]]) {
      expect(data.objectives.find((o) => o.id === objective).links).toEqual([{ taskId: id, version }]);
    }
    expect((await read("decisions")).sequence).toBe(first);
    expect(errors).toEqual([]);
    console.log("Tasks workflow passed including shared evidence, conflicts and catalog isolation.");
  } finally {
    await browser.close();
  }
}

verify().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
