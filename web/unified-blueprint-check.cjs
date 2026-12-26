const { parse, stringify } = require("yaml");
const { chromium, expect } = require("@playwright/test");
const base = (process.env.BASE_URL || "http://web") + "/#entities/Blueprints";
const write =
  process.env.ISOLATED_RECORD_TEST === "1" ||
  process.env.ISOLATED_BLUEPRINT_TEST === "1";

(async () => {
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage({ viewport: { width: 1380, height: 950 } });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("response", (r) => {
      if (r.status() >= 400 && r.request().resourceType() === "image")
        errors.push(r.url());
    });
    p.setDefaultTimeout(8000);
    const tab = (name) =>
      p.locator(".perspectives").getByText(name, { exact: true }).click();
    const button = (name) => p.getByRole("button", { name, exact: true });
    const variant = p.getByLabel("Variant", { exact: true });
    const version = p.getByLabel("Blueprint version");
    const row = p.locator(
      '.bp-row a[href^="#entities/Blueprints/private-api/"]',
    );
    await p.goto(base);
    await expect(row).toHaveCount(1);
    await button("Compute variants").click();
    await expect(row).toHaveCount(0);
    await button("Compute variants").click();
    await row.click();
    await expect(version).toHaveValue("1.0.0");
    await expect(variant).toHaveValue("private-api");
    await expect(p.locator('.bt-lane[data-lane="Compute"]')).toContainText(
      "Capacity 2–6",
    );
    await expect(
      p.locator(".bt-product").filter({ hasText: "Elastic Load Balancing" }),
    ).toContainText("HTTPS listener");
    await expect(
      p.locator(".bt-product").filter({ hasText: "Amazon VPC" }),
    ).toContainText("Security group");
    const scaling = p
      .locator(".oc-main .oc-card")
      .filter({ hasText: "Amazon EC2 Auto Scaling" })
      .first();
    await scaling.click();
    await expect(p.locator(".ex-side h2")).toHaveText(
      "Amazon EC2 Auto Scaling",
    );
    await scaling.click();
    await expect(p.locator(".ex-side h2")).toHaveText("Private API");
    await tab("Composition");
    await expect(p.locator(".oc-parent")).toContainText("Compute");
    await variant.selectOption("compute");
    await expect(p.locator(".ex-title")).toContainText("Abstract");
    await p.goBack();
    await expect(variant).toHaveValue("private-api");
    await tab("Consumers");
    const agreement = p.locator(
      '.bp-graph [data-id="Contract/initial-architecture/0"] button',
    );
    await agreement.click();
    await expect(p.locator(".ex-side h2")).toHaveText(
      "Initial production architecture",
    );
    await expect(p.locator(".bp-open")).toHaveAttribute(
      "href",
      /#entities\/Contracts\/initial-architecture\/0\/Architecture/,
    );
    await agreement.click();
    await expect(p.locator(".ex-side h2")).toHaveText("Private API");
    await button("List").click();
    await expect(p.locator(".bp-usage a").first()).toHaveAttribute(
      "href",
      /#entities\/Contracts\/initial-architecture\/0\/Architecture/,
    );
    await expect(p.locator(".bp-graph")).toHaveCount(0);
    await button("Graph").click();
    await expect(p.locator(".bp-graph").first()).toBeVisible();
    await version.selectOption("1.1.0");
    await expect(p).toHaveURL(/private-api\/1\.1\.0\/consumers/);
    await tab("Configuration");
    await expect(p.locator(".oc-main")).toContainText("max");
    await tab("Specification");
    const editor = p.getByRole("textbox", { name: "Blueprint specification" });
    await expect(editor).toBeEditable();
    const draft = parse(await editor.inputValue());
    draft.inputs = {
      ...draft.inputs,
      requirements: ["Policy/workload-security/2"],
    };
    const ceiling = draft.configuration.max;
    ceiling.default = ceiling.default === 10 ? 11 : 10;
    await editor.fill(stringify(draft));
    await button("Validate & preview").click();
    await expect(p.locator(".oc-main")).toContainText("Effective preview");
    if (write) {
      await button("Save specification").click();
      await expect(p.locator(".oc-main")).toContainText("Specification saved.");
      await tab("Overview");
      await button("Edit metadata").click();
      await p
        .getByRole("textbox", { name: "Purpose" })
        .fill("Test a larger capacity ceiling for private APIs.");
      await button("Save metadata").click();
      await expect(p.locator(".oc-main")).toContainText("Metadata saved.");
      await tab("Requirements");
      await expect(p.locator(".oc-main")).toContainText("Workload Security");
      await p.reload();
      await expect(p.locator(".oc-main")).toContainText("Policy · v2");
      await version.selectOption("1.0.0");
      await expect(p.locator(".oc-main")).not.toContainText(
        "Workload Security",
      );
    }
    await p.goto(base + "/kubernetes-worker/1.0.0/requirements");
    await expect(p.locator(".oc-main")).toContainText("Workload Security");
    await expect(p.locator(".oc-main")).toContainText("Policy · v1");
    await p.goto(base + "/kubernetes-workload/1.0.1/requirements");
    await expect(p.locator(".oc-main")).toContainText("Policy · v2");
    await p
      .locator(".oc-main .oc-card")
      .filter({ hasText: "Workload Security" })
      .click();
    await expect(p.locator(".ex-side pre")).toContainText(
      "Policy/dynamic-secrets/2",
    );
    await p
      .locator(".ex-side a")
      .filter({ hasText: "Open Workload Security" })
      .click();
    await expect(p).toHaveURL(
      /#entities\/Policies\/workload-security\/2\/overview/,
    );
    await p.goBack();
    await expect(p.locator(".ex-side h2")).toHaveText("Workload Security");
    await p.goto(base + "/regional-ha/1.1.2/architecture");
    await expect(p.locator(".bt-head")).toContainText("Readers · 1");
    await expect(p.locator(".bt-outputs")).toContainText("replicationEndpoint");
    for (const width of [1380, 840, 390]) {
      await p.setViewportSize({ width, height: 940 });
      await p.goto(base + "/managed-aurora/2.0.0/architecture");
      await expect(p.locator(".oc-main")).toContainText("Amazon Aurora");
      if (width <= 980 && (await button("Close inspector").isVisible()))
        await button("Close inspector").click();
      for (const name of [
        "Overview",
        "Requirements",
        "Specification",
        "Composition",
        "Configuration",
        "Consumers",
        "History",
        "Architecture",
      ]) {
        await tab(name);
        await expect(p.locator(".perspectives [aria-current=page]")).toHaveText(
          name,
        );
        expect(
          await p
            .locator(".oc-main")
            .evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBeLessThanOrEqual(1);
      }
      if (process.env.CAPTURE_DECISIONS)
        await p.screenshot({
          path: "test-results/unified-blueprint-" + width + ".png",
        });
    }
    expect(errors).toEqual([]);
    console.log(
      "Unified Blueprint directory, version, variants, perspectives and consumers verified" +
        (write ? " with isolated writes" : ""),
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
