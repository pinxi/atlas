// Chat panel against a scripted helper. Uses no model and only reads Atlas.
// Run on the machine that serves BASE_URL: the page calls the helper on 127.0.0.1.
const { chromium, expect } = require("@playwright/test");
const http = require("node:http");
const { mkdirSync } = require("node:fs");
const base = process.env.BASE_URL || "http://127.0.0.1:18081";
const shots = process.env.CHAT_SHOTS;
const token = "c0ffee".repeat(10) + "abcd";
const secretHtml = '<img src=x onerror="window.pwned=1"><b>bold</b>';

// The question decides what the helper does.
function fakeHelper() {
  const state = { runs: 0, requests: [], live: new Map(), closed: [], reject: false };
  const server = http.createServer(async (request, response) => {
    const headers = {
      "Access-Control-Allow-Origin": request.headers.origin || "",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST",
    };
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
      return reply(200, { dataClass: "synthetic", clients: {
        claude: { available: true, version: "2", reportsSpecialists: true, reason: "" },
        codex: { available: false, version: "", reportsSpecialists: false, reason: "Codex stays off for this check." },
      } });
    }
    const stopping = /^\/runs\/(RUN-\d+)\/stop$/.exec(request.url);
    if (stopping) {
      state.live.get(stopping[1])("Stopped", "Stopped on request");
      return reply(200, { id: stopping[1], status: "Stopped", result: "Stopped on request" });
    }
    if (body.question === "refuse") return reply(429, { error: "Two runs are already active" });
    response.writeHead(200, { ...headers, "Content-Type": "application/x-ndjson" });
    const send = (event) => response.write(JSON.stringify(event) + "\n");
    const run = (id, parentRunId, agent, status, result = "") => ({
      type: "run", id, parentRunId, continuesRunId: "", client: "claude", agent, status, result,
      startedAt: "2026-01-02T03:04:05Z", endedAt: "", model: "", requestedModel: "", requestedEffort: "",
    });
    const root = "RUN-" + ++state.runs;
    const children = [];
    const child = (agent) => {
      const id = "RUN-" + ++state.runs;
      children.push([id, agent]);
      send(run(id, root, agent, "Running"));
      return id;
    };
    const end = (status, result, answer) => {
      for (const [id, agent] of children) send(run(id, root, agent, status, status === "Finished" ? "Returned findings to the orchestrator" : "End not observed"));
      if (answer) send({ type: "answer", runId: root, sequence: state.sequence, ...answer });
      send(run(root, "", "atlas_orchestrator", status, result));
      send({ type: "end", runId: root, status, result });
      response.end();
    };
    state.live.set(root, end);
    response.on("close", () => state.closed.push(root));
    send({ type: "heartbeat" });
    send(run(root, "", "atlas_orchestrator", "Running"));
    if (body.question === "fail") return end("Failed", "Timed out after 300 seconds");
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
      summary: "Market Risk includes one application.\n" + secretHtml,
      known: [
        { text: "It includes the Market Risk application.", refs: ["Application/risk", "constructor", "Nowhere/missing"], supported: true },
        { text: "Nightly results are always complete.", refs: [], supported: false },
      ],
      unknown: ["Whether callers outside the catalog exist. " + secretHtml],
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ state, server, port: server.address().port })));
}

(async () => {
  const { state, server, port } = await fakeHelper();
  const browser = await chromium.launch();
  try {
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
    await shot("idle");

    // Quick action, specialist activity and an answer.
    await button("Tell me about this").press("Enter");
    await expect(field).toBeFocused();
    await expect(chat.getByRole("list", { name: "Specialists" })).toContainText("atlas_modeler");
    await expect(chat).toContainText("Tracing what points to Market Risk");
    await expect(live).toHaveText("Run started.");
    const answer = chat.getByRole("group", { name: "Answer" });
    await expect(answer).toContainText("Market Risk includes one application.");
    await expect(live).toHaveText("Run finished. The answer is ready.");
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
    await expect(chat.getByRole("list", { name: "Specialists" }).last()).toContainText("Status unknown");

    // Tasks shares the right side. An answer link opens its record.
    await button("Open task manager").click();
    await expect(chat).toHaveCount(0);
    await expect(page.getByRole("complementary", { name: "Task manager" })).toBeVisible();
    await button("Open chat").click();
    await expect(page.locator(".task-panel")).toHaveCount(0);
    await answer.getByRole("link", { name: "Risk Engine" }).press("Enter");
    await expect(chat.getByRole("heading", { name: "Application · Risk Engine" })).toBeVisible();
    await page.goto(base + "/#tasks");
    await expect(button("Open chat")).toHaveCount(0);
    await page.goto(base + "/#entities/Contracts/market-risk-gpu/1/Architecture");
    await expect(chat.getByRole("heading", { name: /^Contract · .* · v1$/ })).toBeVisible();
    await expect(button("What does this change?")).toBeVisible();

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
    await ask("hello");
    await expect(chat.getByRole("group", { name: "Run status unknown" })).toBeVisible();
    await expect(chat).toContainText("The local helper is not responding");
    await expect(button("Check again")).toBeVisible();
    await shot("helper-lost");
    expect(problems).toEqual([]);
    console.log("Chat panel check passed");
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
