const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://web";
async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    const errors = new Set();
    page.on("pageerror", (e) => errors.add(e.message));
    page.on("response", (r) => {
      if (!r.ok() && r.status() !== 304) errors.add(r.status() + " " + r.url());
    });
    await page.goto(base);
    await page.waitForSelector(".ex-canvas");
    const data = await (await page.request.get(base + "/api/explorer")).json();
    const scenarios = [];
    for (const {
      Platform: p,
      Pin: pin,
      Members: members,
      Bindings: shared,
    } of data.scopes) {
      const objects = new Map(
        Object.values(members).flatMap((ref) =>
          data.activities[ref].information.map((o) => [o.id, o]),
        ),
      );
      for (const [id, o] of objects) {
        for (const [tab, heading] of Object.entries({
          overview: "Participants",
          flow: "Information flow",
          lineage: "Workflow lineage",
        })) {
          scenarios.push([
            [p, pin, "information", id, tab].join("/"),
            "ex",
            o.name,
            [heading],
          ]);
        }
      }
      for (const [key, ref] of Object.entries(members)) {
        const app = data.snapshots[ref];
        const links = [
          ...app.links,
          ...shared.filter((b) => b[0] === key).map((b) => b.slice(1)),
        ];
        for (const [from, input, to, output] of links) {
          const choice = (id) =>
            data.catalog[app.parts.find((c) => c.key === id).bp];
          if (!(input in choice(from).inputs))
            errors.add(ref + " " + from + " missing input " + input);
          if (!shared.some(([appId, , , target]) => appId === key && target === to) && !choice(to).outputs.includes(output))
            errors.add(ref + " " + to + " missing output " + output);
        }
        const pageRoot = [p, pin, key, data.preferred[key], "application"].join(
          "/",
        );
        const act = data.activities[ref];
        for (const tab of [
          "capabilities",
          "dependencies",
          "inventory",
          "information",
        ])
          scenarios.push([
            pageRoot + "/" + tab,
            "ex",
            app.name,
            tab === "information"
              ? act.information.map((o) => o.name)
              : tab === "inventory"
                ? app.parts.map((c) => c.name)
                : tab === "capabilities"
                  ? [app.cap]
                  : app.parts.map((c) => data.catalog[c.bp].name),
          ]);
        for (const workflow of act.workflows)
          scenarios.push([
            pageRoot + "/workflows/" + workflow.id,
            "wf",
            app.name,
            workflow.steps.map((s) => s.name),
          ]);
        if (key === data.platforms[p].apps[0])
          for (const t of ["inventory", "capabilities"])
            scenarios.push([
              [p, pin, key, data.preferred[key], "platform", t].join("/"),
              "ex",
              data.platforms[p].title,
              Object.keys(members).map((k) => data.snapshots[members[k]].name),
            ]);
        for (const part of app.parts) {
          const path = [p, pin, key, part.key].join("/");
          const bp = data.catalog[part.bp];
          for (const level of [
            "platform",
            "application",
            "contract",
            "blueprint",
          ]) {
            const expected = {
              platform: data.platforms[p].title,
              application: app.name,
              contract: app.name + " architecture",
              blueprint: bp.name,
            }[level];
            const facts = {
              platform: Object.keys(members).map(
                (k) => data.snapshots[members[k]].name,
              ),
              application: app.parts.map((c) => c.name),
              contract: links
                .filter(([a, , b]) => [a, b].includes(part.key))
                .flatMap(([, i, , o]) => [i, o]),
              blueprint: bp.services.map((id) => data.services[id][0]),
            };
            scenarios.push([
              path + "/" + level + (level === "contract" ? "/overview" : ""),
              "ex",
              expected,
              facts[level],
              level === "blueprint" ? part.bp : null,
            ]);
          }
          const matches = data.consumers[part.bp].filter(
            (c) =>
              c.platform === p &&
              c.pin === pin &&
              c.app === key &&
              c.component === part.key,
          );
          if (matches.length !== 1)
            errors.add(path + " graph consumer mismatch");
        }
      }
    }
    const orders = "ecommerce/p3/orders/api/application!";
    for (const [pin, s] of Object.entries(data.orderStages)) {
      const ref = data.scopes.find(
        (c) => c.Platform === "ecommerce" && c.Pin === pin,
      ).Members.orders;
      const app = data.snapshots[ref];
      for (const [section, tabs] of Object.entries({
        contract: [
          "roadmap",
          "implementation",
          "architecture",
          "architecture/network",
          "architecture/security",
          "bindings",
          "bindings/information",
          "configuration",
          "history",
        ],
      })) {
        for (const t of tabs) {
          const [tab, m = ""] = t.split("/");
          let facts = [];
          if (["structure", "implementation", "configuration"].includes(t))
            facts = app.parts.map((c) => c.name);
          if (
            [
              "bindings",
              "architecture/network",
              "architecture/security",
            ].includes(t)
          )
            facts = app.links.map((b) => b[3]);
          scenarios.push([
            orders + [section, tab, s, app.parts[1].bp, "", m].join("/"),
            "oc",
            "Orders architecture",
            facts,
          ]);
        }
      }
    }
    for (const [id, bp] of Object.entries(data.catalog)) {
      for (const tab of [
        "architecture",
        "composition",
        "configuration",
        "consumers",
        "history",
      ]) {
        scenarios.push([
          orders + "blueprint/" + tab + "/target/" + id + "/blueprint",
          "oc",
          bp.name,
          tab === "composition"
            ? bp.services.map((k) => data.services[k][0])
            : [],
        ]);
      }
    }
    for (const pin of Object.keys(data.platforms.banking.states)) {
      for (const [view, facts] of Object.entries({
        roadmap: ["Transaction Processing", "P4"],
        flow: ["Transaction Completed", "Settlement Worker"],
        network: ["Event distribution", "Consumer group"],
        resources: ["Shared Cache", "Transactions Topic"],
      })) {
        scenarios.push([
          "banking/" +
            pin +
            "/transaction/api/platform!" +
            view +
            "/" +
            pin +
            "/",
          "bk",
          "Commercial Banking",
          facts,
        ]);
      }
    }
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(base + "/");
      await page.reload();
      await page.waitForSelector(".ex-canvas");
      const result = await page.evaluate(
        async ({ scenarios, catalog }) => {
          const failures = new Set();
          let count = 0;
          const $ = (s) => document.querySelector(s);
          for (const [path, kind, expected, facts, bpKey] of scenarios) {
            const hash = "#" + path;
            if (location.hash !== hash)
              await new Promise((done) => {
                addEventListener("hashchange", () => setTimeout(done, 0), {
                  once: true,
                });
                location.hash = hash;
              });
            const area = path.includes("!roadmap/") || path.includes("!blueprint/consumers/") ? ".ex-canvas" : {
              ex: ".ex-canvas",
              oc: ".oc-main",
              bk: ".bk-main",
              wf: ".wf-main",
            }[kind];
            const panel = $(area);
            const fail = (msg) => failures.add(path + " " + msg);
            if (!panel) {
              fail("missing diagram");
              break;
            }
            if(path.includes("!roadmap/")) {
              for(let i=0;i<50&&!$(".lc-item");i++)await new Promise(r=>setTimeout(r,20));
            }
            const txt = panel.innerText;
            if (kind === "bk" && !path.includes("!roadmap/") && panel.querySelector(":scope > .bk-kicker, h2"))
              fail("duplicate platform heading");
            if (kind === "oc") {
              const [section, tab, stage, blueprint, , mode] = path
                .split("!")[1]
                .split("/");
              if (
                $(
                  ".perspectives a[aria-current=page]",
                )?.textContent.toLowerCase() !== tab
              )
                fail("inactive tab");
              if (
                section === "blueprint"
                  ? $(".variant-picker select")?.value !==
                      catalog[blueprint].id ||
                    $(".pin-picker select")?.value !==
                      catalog[blueprint].version
                  : $(".pin-picker select")?.value !==
                    "p" +
                      ([
                        "current",
                        "hybrid",
                        "target",
                        "alternative",
                        "proposal",
                      ].indexOf(stage) +
                        1)
              )
                fail("wrong selection");
              if (
                mode &&
                $(
                  ".oc-switch [aria-current=true]",
                )?.textContent.toLowerCase() !== mode
              )
                fail("inactive mode");
            }
            if (
              kind === "bk" &&
              $(".pin-picker select")?.value !==
                path.split("!")[1].split("/")[1]
            )
              fail("incorrect banking snapshot");
            if (
              kind === "ex" &&
              (bpKey
                ? $(".variant-picker select")?.value !== catalog[bpKey].id ||
                  $(".pin-picker select")?.value !== catalog[bpKey].version
                : $(".pin-picker select")?.value !== path.split("/")[1])
            )
              fail("incorrect platform snapshot");
            if (
              innerWidth >= 1024 &&
              !(path.includes("!roadmap/")
                ? $(".rm-side h2")?.innerText.trim() && $(".rm-side p")?.innerText.trim()
                : $(".oc-inspector pre,.bk-inspect pre,.ex-side pre,.wf-inspector pre")?.innerText.trim())
            )
              fail("missing inspector");
            const title = $(
              {
                ex: ".ex-title h1",
                oc: ".ex-title h1",
                bk: ".ex-title h1",
                wf: ".ex-title h1",
              }[kind],
            );
            if (!title || !title.innerText.includes(expected))
              fail("heading " + title?.innerText + " expected " + expected);
            for (const fact of facts)
              if (!txt.includes(fact)) fail("missing " + fact);
            if (
              /undefined|\bNaN\b|\[object Object\]/.test(
                document.body.innerText,
              )
            )
              fail("invalid text");
            for (const el of [
              document.documentElement,
              panel,
              ...document.querySelectorAll(
                ".oc-inspector,.ex-side,.bk-inspect,.io-view",
              ),
            ]) {
              if (el.scrollWidth > el.clientWidth + 2)
                fail(
                  "overflow " +
                    el.className +
                    " " +
                    (el.scrollWidth - el.clientWidth),
                );
            }
            count++;
          }
          return { failures: [...failures], count };
        },
        { scenarios, catalog: data.catalog },
      );
      console.log(
        width + "px",
        result.count,
        "routes",
        result.failures.length,
        "issues",
      );
      for (const msg of result.failures) errors.add(width + " " + msg);
    }
    console.log("Unique issues", errors.size);
    if (errors.size) {
      console.error([...errors].slice(0, 40).join("\n"));
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
