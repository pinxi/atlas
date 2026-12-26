// Read only. Discover revisions and perspectives from the running catalog.
const { chromium, expect } = require("@playwright/test");
const base = process.env.BASE_URL || "http://web";
const directories = {
  Platform: "Platforms",
  Application: "Applications",
  Contract: "Contracts",
  Policy: "Policies",
  Information: "Information",
  Blueprint: "Blueprints",
  Capability: "Capabilities",
  Product: "Products",
};
(async () => {
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
    });
    p.setDefaultTimeout(6000);
    const failures = [],
      counts = {};
    const report = (m) => failures.push(p.url() + " " + m);
    p.on("pageerror", (e) => report(e.message));
    p.on("response", (r) => {
      if (r.status() >= 400) report(r.status() + " " + r.url());
    });
    p.on("console", (m) => {
      if (m.type() === "error") report(m.text());
    });
    const catalog = await (await p.request.get(base + "/api/explorer")).json();
    const go = async (path) => {
      await p.goto(base + "/#" + path);
    };
    async function check(group) {
      const problems = await p.evaluate(async () => {
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        const issues = [];
        if (document.documentElement.scrollWidth > innerWidth + 1)
          issues.push("overflow");
        const content = document.querySelector(
          ".oc-main, .ex-canvas, .dr-body, .dx-body, .directory",
        );
        if (content) {
          if (
            !content.innerText.trim() &&
            !content.querySelector("textarea,svg")
          )
            issues.push("blank canvas");
          if (content.innerText.trim() === "{}")
            issues.push("empty definition");
          if (content.scrollWidth > content.clientWidth + 2)
            issues.push("canvas overflow");
        }
        if (
          /\bundefined\b|\[object Object\]|Could not load Enterprise|Unknown record|Failed to fetch/.test(
            document.body.innerText,
          )
        )
          issues.push("invalid content");
        if (
          document.querySelector("img") &&
          [...document.images].some((i) => i.complete && !i.naturalWidth)
        )
          issues.push("broken image");
        return issues;
      });
      counts[group] = (counts[group] || 0) + 1;
      if (problems.length) report(problems.join(", "));
    }
    for (const dir of Object.values(directories)) {
      await go("entities/" + dir);
      await expect(p.locator(".page-title h1")).toHaveText(dir);
      await check("Directories");
    }
    for (const tab of ["records", "graph", "schema"]) {
      await go("data/" + tab);
      await expect(p.locator(".dx-tabs [aria-current=page]")).toHaveText(
        new RegExp(tab, "i"),
      );
      await check("Data Explorer");
    }
    for (const r of catalog.records) {
      const dir = directories[r.kind];
      if (!dir) continue;
      const path =
        "entities/" +
        dir +
        "/" +
        r.id +
        "/" +
        (r.version
          ? r.version + "/"
          : r.kind === "Application"
            ? "current/all/"
            : r.kind === "Platform"
              ? "current/"
              : "");
      const first =
        r.kind === "Contract"
          ? "Architecture"
          : ["Application", "Platform", "Blueprint"].includes(r.kind)
            ? "architecture"
            : "overview";
      await go(path + first);
      await expect(p.locator(".page-title h1")).toHaveText(r.name);
      await expect(p.locator(".perspectives [aria-current=page]")).toHaveText(
        new RegExp("^" + first + "$", "i"),
      );
      const tabs = await p
        .locator(".perspectives a")
        .evaluateAll((els) =>
          els.map((e) => [e.hash.slice(1), e.textContent.trim()]),
        );
      expect(tabs.length).toBeGreaterThan(1);
      for (const [href, title] of tabs) {
        await go(href);
        await expect(p.locator(".perspectives [aria-current=page]")).toHaveText(
          title,
        );
        if (title === "Roadmap") {
          await expect(p.locator(".dr-body")).toHaveAttribute(
            "aria-busy",
            "false",
          );
          for (const v of ["Contracts", "Changes", "Map"]) {
            await p.locator(".dr-tabs").getByText(v, { exact: true }).click();
            await expect(p.locator(".dr-body")).toHaveAttribute(
              "aria-busy",
              "false",
            );
            await check("Roadmap");
          }
        } else {
          if (r.kind === "Contract")
            await expect(p.locator(".dc-main")).not.toContainText("Loading…");
          await check(r.kind);
        }
      }
    }
    console.log({
      counts,
      failures: failures.length,
      first: failures.slice(0, 8),
    });
    if (failures.length) {
      console.log(failures.join("\n"));
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
