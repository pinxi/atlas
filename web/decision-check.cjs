const { chromium, expect } = require("@playwright/test");
const base = (process.env.BASE_URL || "http://web") + "/#entities/";
const write = process.env.ISOLATED_RECORD_TEST === "1";

(async () => {
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage({ viewport: { width: 1380, height: 960 } });
    const errors = [];
    p.on("pageerror", (err) => errors.push(err.message));
    p.setDefaultTimeout(6000);
    const button = (name) => p.getByRole("button", { name, exact: true });
    const tab = (name) =>
      p.locator(".perspectives").getByText(name, { exact: true }).click();
    const change = p.locator(".dc-change").first();
    const editor = p.getByLabel("Contract specification");
    await p.goto(
      base + "Applications/orders/current/api/roadmap?view=Contracts",
    );
    await p
      .locator(".dr-line a[href*='Contracts/orders-reporting-isolation/1/']")
      .click();
    await expect(p.locator(".page-title h1")).toHaveText(
      "Orders Reporting Isolation",
    );
    await expect(change).toContainText("Read Scaling");
    await expect(change).toContainText("Order Ledger");
    if (process.env.CAPTURE_DECISIONS)
      await p.screenshot({ path: "test-results/contract-architecture.png" });
    await expect(change.locator(".dc-compare > span > b").first()).toHaveText(
      write ? "Current" : /Current|Before release/,
    );
    await expect(change.locator(".dc-compare > span > b").last()).toHaveText(
      "Orders Reporting Isolation",
    );
    await change.click();
    await button("Relationships").click();
    await expect(p.locator(".ex-side pre")).toContainText("BINDS_TO");
    await p
      .locator(".ex-side .dc-link")
      .filter({ hasText: "Kubernetes Worker" })
      .click();
    await expect(p).toHaveURL(
      /#entities\/Blueprints\/kubernetes-worker\/1.0.0\/architecture/,
    );
    await expect(p.locator(".page-title h1")).toHaveText("Kubernetes Worker");
    await p.goBack();
    await expect(change).toHaveAttribute("aria-pressed", "true");
    await expect(p.locator(".ex-side pre")).toContainText("BINDS_TO");
    await change.click();
    await expect(change).toHaveAttribute("aria-pressed", "false");
    if (process.env.CAPTURE_DECISIONS)
      await p.screenshot({ path: "test-results/decision-review.png" });
    await button("Graph").click();
    for (const name of [
      "Implementations",
      "Functional",
      "Bindings",
      "Connectivity",
    ]) {
      await button(name).click();
      await expect(p.locator(".cg-board .pi-node").first()).toBeVisible();
      if (process.env.CAPTURE_DECISIONS)
        await p.screenshot({ path: "test-results/contract-" + name + ".png" });
    }
    await button("Current").click();
    await expect(p.locator(".cg-board")).toContainText("Order Ledger");
    await button("List").click();
    await p.goto(base + "Contracts");
    await p
      .locator("a[href*='Contracts/orders-reporting-isolation/1']")
      .filter({ hasText: "Orders Reporting Isolation" })
      .click();
    await tab("Agreement");
    await expect(editor).toHaveValue(/Capability\/read-scaling/);
    await expect(p.locator(".dc-main .ex-panel").first()).toContainText(
      "Concurrent workload assessment",
    );
    if (write) {
      const draft = await editor.inputValue();
      await editor.fill("target: [");
      await button("Preview").click();
      await expect(p.getByRole("alert")).toBeVisible();
      await expect(button("Build")).toBeDisabled();
      await editor.fill(draft.replace("60 seconds", "45 seconds"));
      await button("Preview").click();
      await expect(p).toHaveURL(/orders-reporting-isolation\/1\/Agreement/);
      await expect(p.locator(".dc-main .ex-panel").first()).toContainText(
        "45 seconds",
      );
      await button("Save draft").click();
      await expect(p.getByRole("status")).toHaveText("Draft saved");
      await p.reload();
      await expect(p).toHaveURL(/orders-reporting-isolation\/1\/Agreement/);
      await expect(p.locator(".dc-main .ex-panel").first()).toContainText(
        "45 seconds",
      );
      await button("Build").click();
      await expect(button("Validate")).toBeVisible();
      await button("Validate").click();
      await expect(button("Release")).toBeVisible();
      await p.reload();
      p.once("dialog", (d) => d.accept());
      await button("Release").click();
      await expect(p.locator(".page-title")).toContainText("Released");
      await tab("History");
      await p.locator(".dc-list a").filter({ hasText: "Build" }).click();
      await p.reload();
      await expect(p.locator(".page-title")).toContainText("Build · History");
      await expect(button("Release")).toHaveCount(0);
      await p.getByText("Latest review").click();
      await expect(p.locator(".page-title")).toContainText("Released");
    }
    await p.goto(base + "Contracts/orders-historical-archive/1/Architecture");
    const reporting = p
      .locator(".dc-change")
      .filter({ hasText: "Component · Application/orders#reporting" });
    await expect(reporting).toContainText("Order Ledger");
    await expect(reporting).toContainText("Order Archive");
    await reporting.click();
    await button("Effective").click();
    await expect(p.locator(".ex-side pre")).toContainText(
      "Application/orders#archive",
    );
    await expect(
      p.locator(".ex-side .dc-link").filter({ hasText: "Current Orders" }),
    ).toHaveAttribute(
      "href",
      "#entities/Applications/orders/current/api/architecture",
    );
    if (process.env.CAPTURE_DECISIONS)
      await p.screenshot({ path: "test-results/decision-logical.png" });
    await tab("Agreement");
    await button("Component · Reporting").click();
    expect(
      await editor.evaluate((el) =>
        el.value.slice(el.selectionStart, el.selectionEnd),
      ),
    ).toContain("Application/orders#reporting");
    await editor.fill(
      (await editor.inputValue()).replace(
        "retentionYears: 7",
        "retentionYears: 8",
      ),
    );
    await button("Preview").click();
    await expect(p.getByRole("status")).toHaveText("Preview updated");
    await expect(editor).toHaveValue(/retentionYears: 8/);
    await tab("Architecture");
    await expect(p.locator(".dc-main")).toContainText("retentionYears: 8");
    // Exercise downstream Information changes using only editable previews.
    for (const scenario of ["withdraw", "private", "handoff"]) {
      const handoff = scenario === "handoff";
      await tab("Agreement");
      await editor.fill(`baseline: {source: current}
scopes: [Application/orders]
target:
  logical:
    Application/orders#api:
      produces:
        - information: Information/order-created
          ${scenario === "private" ? "visibility: private" : "remove: true"}
${handoff ? `    Application/orders#reporting:
      produces: [{information: Information/order-created, visibility: enterprise}]` : ""}`);
      await button("Preview").click();
      await expect(button("Preview")).toHaveCount(0);
      await expect(button("Build")).toBeEnabled({ enabled: handoff });
      await tab("Impact");
      const status = handoff ? "Reassess" : "Blocked";
      const affected = p.locator(`.dc-finding:has([data-status="${status}"])`);
      const consumers = ["Billing API", "Fraud Monitor", "Returns API"];
      await expect(affected).toHaveCount(consumers.length);
      for (const name of consumers) {
        const row = affected.filter({ hasText: name });
        await expect(row).toContainText("Order Created");
        await expect(row).toContainText("Previous publisher · Orders API");
        if (handoff) await expect(row).toContainText("Proposed publisher · Reporting");
      }
      await button("Graph").click();
      const graph = p.locator(".cg-board");
      await expect(graph).toContainText("Order Created");
      await expect(graph).toContainText("Previous publisher");
      if (handoff) await expect(graph).toContainText("Proposed publisher");
      for (const name of consumers) {
        const consumer = graph.locator(".pi-node").filter({ hasText: name });
        await expect(consumer).toContainText(status);
        await consumer.click();
        await expect(p.locator(".ex-side pre")).toContainText("Information/order-created");
        await consumer.click();
        await expect(consumer).toHaveAttribute("aria-pressed", "false");
      }
      if (process.env.CAPTURE_DECISIONS)
        await p.screenshot({ path: "test-results/information-" + scenario + ".png" });
      for (const width of [390, 1380]) {
        await p.setViewportSize({ width, height: 960 });
        await expect(graph.locator(".pm-wires path[marker-end]")).toHaveCount(
          consumers.length + (handoff ? 2 : 1),
        );
      }
      await button("List").click();
    }
    await p.goto(
      base + "Contracts/ecommerce-returns-onboarding/1/Architecture",
    );
    await expect(change).toContainText("Returns");
    await expect(change).toContainText("Orders");
    await p.goto(base + "Contracts/market-risk-gpu/1/Dependencies");
    await expect(p.locator(".dc-main")).toContainText(
      "GPU compatibility assessment",
    );
    await tab("Impact");
    await expect(p.locator(".dc-main")).toContainText("#simulation-parity");
    await expect(p.locator(".dc-main")).not.toContainText(
      "#workforce-isolation",
    );
    await p.goto(base + "Contracts/messaging-compatible-provider/1/Impact");
    await expect(p.locator(".dc-main")).toContainText("#settlement-delivery");
    await expect(p.getByLabel("External evidence reference")).toHaveCount(0);
    await p.goto(base + "Contracts/orders-secrets/1/Dependencies");
    await expect(p.locator(".dc-main")).toContainText(
      "Rotate workload secrets within one hour",
    );
    await expect(p.locator(".dc-main")).toContainText("Unknown");
    await expect(p.locator(".dc-main")).not.toContainText("Reporting");
    await expect(p.locator(".dc-main")).toContainText("within 24 hours");
    await expect(p.locator(".dc-main")).toContainText(
      "No credential lifetime is declared",
    );
    await expect(p.locator(".dc-main")).toContainText(
      "Approvals required · Security",
    );
    await expect(
      p.locator(".dc-path a[href*='Policies/dynamic-secrets/2']"),
    ).toBeVisible();
    if (process.env.CAPTURE_DECISIONS)
      await p.screenshot({ path: "test-results/orders-secrets.png" });
    await tab("Architecture");
    await change.click();
    await button("Effective").click();
    await expect(p.locator(".ex-side pre")).toContainText(
      "Policy/dynamic-secrets/2",
    );
    await tab("Impact");
    await expect(
      p.locator(".dc-finding").filter({ hasText: "Unknown" }),
    ).toBeVisible();
    for (const width of [1440, 1024, 390]) {
      await p.setViewportSize({ width, height: 900 });
      await p.goto(base + "Contracts/messaging-subscription-loss/1/Impact");
      await p.reload();
      await expect(
        p.locator(".dc-finding").filter({ hasText: "Blocked" }).first(),
      ).toBeVisible();
      await expect(p.locator(".dc-main")).toContainText("Settlement");
      if (process.env.CAPTURE_DECISIONS)
        await p.screenshot({
          path: "test-results/decision-impact-" + width + ".png",
        });
      await button("Graph").click();
      await expect(p.locator(".cg-board")).toContainText("Settlement");
      await button("List").click();
      await p.getByRole("button", { name: /Technical exposure/ }).click();
      await expect(p.locator(".dc-main")).toContainText("Settlement");
      if (process.env.CAPTURE_DECISIONS)
        await p.screenshot({
          path: "test-results/decision-exposure-" + width + ".png",
        });
      await p
        .locator(".dc-finding")
        .filter({ hasText: "Settlement" })
        .first()
        .click();
      await expect(p.locator(".ex-side pre")).toContainText("path");
      await button("Close inspector").click();
      await tab("Dependencies");
      await expect(p.locator(".dc-main")).toContainText(
        "Applicable requirements",
      );
      expect(
        await p.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
    await p.goto(
      base + "Contracts/ecommerce-returns-onboarding/1/Architecture",
    );
    await p.reload();
    await expect(change).toBeVisible();
    await change.click();
    await button("Close inspector").click();
    await expect(p.locator(".ex-side")).toHaveCount(0);
    expect(
      await p.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    if (write || process.env.ISOLATED_COPY_TEST === "1") {
      await p.goto(
        base + "Contracts/orders-reporting-isolation/1/Architecture",
      );
      await expect(p.locator(".page-title")).toContainText("Released");
      await button("New from this").click();
      await p.getByLabel("Draft type").selectOption("revision");
      await button("Create draft").click();
      await expect(p.locator(".page-title")).toContainText(
        "Contract v2 · Assess",
      );
      await expect(editor).toBeEditable();
      const versions = p.getByLabel("Contract version");
      await versions.selectOption("orders-reporting-isolation/1");
      await expect(p.locator(".page-title")).toContainText(
        "Contract v1 · Released",
      );
      await expect(editor).not.toBeEditable();
      await versions.selectOption("orders-reporting-isolation/2");
      await expect(editor).toBeEditable();
      await button("New from this").click();
      await p.getByLabel("Contract ID").fill("orders-reporting-evaluation");
      await p.getByLabel("Name", { exact: true }).fill("Evaluate Reporting");
      await button("Create draft").click();
      await expect(p.locator(".page-title")).toContainText(
        "Contract v1 · Assess",
      );
      await expect(p.locator(".page-title h1")).toHaveText(
        "Evaluate Reporting",
      );
      await p.reload();
      await expect(editor).toBeEditable();
    }
    if (write) {
      // Releasing a known policy conflict must name it. Cancel the release.
      await p.goto(base + "Contracts/orders-secrets/1/Agreement");
      await expect(editor).toHaveValue(/kubernetes-workload\/1\.0\.1/);
      await editor.fill(`baseline: {source: current}
scope: {objective: Release a known conflict}
scopes: [Application/orders#api]
target:
  bindings:
    - from: Application/orders#api
      to: Blueprint/kubernetes-workload/1.0.1
      configuration: {secretLifetimeHours: 24}`);
      await button("Preview").click();
      await expect(p.getByRole("status")).toHaveText("Preview updated");
      await button("Build").click();
      await button("Validate").click();
      await expect(button("Release")).toBeVisible();
      let prompt = "";
      p.once("dialog", (d) => {
        prompt = d.message();
        return d.dismiss();
      });
      await button("Release").click();
      expect(prompt).toContain("conflicts with policy");
      expect(prompt).toContain("The selected lifetime is 24 hours");
      await expect(p.locator(".page-title")).toContainText("Validate");
    }
    expect(errors).toEqual([]);
    console.log(
      "Orders decision review passed" +
        (write ? " with isolated release and history" : ""),
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
