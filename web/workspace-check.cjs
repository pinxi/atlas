// Standalone UI check. Only the read-only catalog bootstrap comes from Atlas.
const { chromium, expect } = require("@playwright/test");
const base = process.env.BASE_URL || "http://127.0.0.1:18081";
const catalog = process.env.CATALOG_URL || base;

async function check(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 860 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const long = "feature/" + "review-handoffs-".repeat(6) + "42";
  const keep = ["class:Engineering", "T-62", "other:partner"];
  const task = {
    id: "T-63", version: 1, title: "Review the deployment plan", team: "Development", status: "Ready",
    owner: "atlas_engineer", priority: "Normal", description: "", criteria: "", evidence: "",
    nextAction: "", blocker: "", dependsOn: [], links: [], refs: [...keep, "branch:pilot", "branch:" + long],
  };
  const work = { tasks: [task, { ...task, id: "T-64", title: "Unassigned checkout", refs: [] }],
    objectives: [], activity: [] };
  let conflict = true;
  await page.route("**/*", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/work") {
      if (request.method() === "POST") {
        if (conflict) {
          conflict = false;
          task.refs.push("concurrent:release");
          task.version++;
          return route.fulfill({ status: 409, json: { error: "Conflict" } });
        }
        const command = request.postDataJSON();
        Object.assign(task, command.item);
        task.version++;
        work.activity.push({ requestId: command.requestId, at: new Date().toISOString(), actor: "Explorer",
          item: { ...task }, summary: "Changed references" });
      }
      return route.fulfill({ json: work });
    }
    if (request.method() !== "GET") return route.abort();
    if (path === "/api/explorer") return route.fulfill({ response: await page.request.get(catalog + path) });
    if (path === "/api/runs") return route.fulfill({ json: { createdFrom: null, runs: [] } });
    if (!request.url().startsWith(base + "/")) return route.abort();
    return route.continue();
  });
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
    value: { writeText(text) { if (window.rejectCopy) throw Error(); window.copied = text; } },
  }));
  const shot = async (name) => {
    if (process.env.CAPTURE_DIR) await page.screenshot({ path: process.env.CAPTURE_DIR + "/" + width + "-" + name + ".png" });
  };
  const fits = async (selector) => expect(await page.locator(selector)
    .evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  const press = (name) => page.getByRole("button", { name, exact: true }).press("Enter");
  await page.goto(base + "/#tasks/backlog");
  const search = page.getByLabel("Search work");
  await search.fill("nothing-matches-this");
  await expect(page.getByText("No matching work")).toBeVisible();
  await press("Show all");
  await expect(page.getByText("No workspace recorded")).toBeVisible();
  await search.fill("branch:pilot");
  const row = page.locator(".work-row");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Branch (2) · pilot");
  await fits(".work-view");
  await shot("list");
  await row.press("Enter");
  const workspace = page.getByRole("region", { name: "Recorded workspace" });
  await expect(workspace).toContainText("Branch (2)");
  await expect(workspace).toContainText("Not recorded");
  await fits(".work-view");
  await shot("detail");
  for (const [name, value] of [["task id", task.id], ["branch", long]]) {
    await press("Copy " + name + " " + value);
    expect(await page.evaluate(() => window.copied)).toBe(value);
  }
  await page.evaluate(() => window.rejectCopy = true);
  await press("Copy branch pilot");
  await expect(workspace.getByRole("status")).toContainText("Clipboard unavailable");
  await press("Edit task");
  const dialog = page.getByRole("dialog");
  const branch = dialog.getByRole("textbox", { name: "Branch", exact: true });
  await expect(branch).toHaveValue("pilot\n" + long);
  await branch.fill(" main \nmain");
  await dialog.getByRole("textbox", { name: "Worktree", exact: true }).fill("workshop\nreview");
  await fits(".work-editor");
  await shot("editor");
  await press("Save changes");
  await press("Apply draft to latest version");
  await press("Save changes");
  await expect(dialog).toHaveCount(0);
  expect(task.refs).toEqual([...keep, "concurrent:release", "branch:main", "worktree:workshop", "worktree:review"]);
  await expect(workspace).toContainText("Worktree (2)");
  await page.evaluate(() => window.rejectCopy = false);
  await press("Copy worktree workshop");
  expect(await page.evaluate(() => window.copied)).toBe("workshop");
  await press("Edit task");
  await branch.fill("");
  await press("Save changes");
  await expect(workspace).toContainText("Not recorded");
  expect(task.refs).toEqual([...keep, "concurrent:release", "worktree:workshop", "worktree:review"]);
  await page.goto(base + "/#tasks/backlog");
  await search.fill("worktree:workshop");
  await expect(row).toContainText("Worktree (2) · workshop, review");
  await shot("updated");
  expect(errors).toEqual([]);
  await page.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [1380, 390]) await check(browser, width);
    console.log("Workspace handoff passed at 1380 and 390 px.");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
