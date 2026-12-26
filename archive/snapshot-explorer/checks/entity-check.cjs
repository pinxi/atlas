const { chromium, expect } = require("@playwright/test");
(async () => {
  const b = await chromium.launch();
  try {
    const errors = [];
    for (const width of [1440, 1024, 390]) {
      const p = await b.newPage({ viewport: { width, height: 900 } });
      p.setDefaultTimeout(5500);
      p.on("pageerror", (e) => errors.push(e.message));
      const capture = async (name) => {
        if (process.env.CAPTURE) await p.screenshot({path:"/reviews/"+name+width+".png"});
      };
      await p.goto("http://web/#entities/Technical%20capabilities");
      await p.getByLabel("Filter by bucket").selectOption("Networking");
      await expect(p.locator(".stream-list a")).toHaveCount(3);
      await capture("networking");
      if (width === 1440) {
        const records = await (await p.request.get("http://web/api/entities")).json();
        const caps = records.filter(r => r.kind === "Capability");
        expect(caps).toHaveLength(47);
        for (const cap of caps) {
          expect(cap.metadata.description).toBeTruthy();
          expect(cap.metadata.description).not.toContain("Example enterprise capability");
          await p.goto("http://web/#records/Capability/"+cap.id+"/"+cap.version+"/Specification");
          await expect(p.locator("h1")).toHaveText(cap.name);
          await expect(p.locator(".bp-record")).toContainText("no authored specification");
        }
        for (const key of ["Product/amazon-aurora/1.0.0","Application/billing/1.0.0","Blueprint/private-api/1.0.0"]) {
          await p.goto("http://web/#records/"+key+"/Dependencies");
          await expect(p.locator(".bp-record h2").first()).toHaveText("Dependencies");
          await expect(p.locator(".bp-record")).not.toContainText(/PROVIDES|DERIVED_FROM|COMPRISES/);
        }
        await p.goto("http://web/#records/Blueprint/compute/1.0.0");
        const overview = p.locator(".bp-record dl").first();
        await expect(overview).toContainText("Engineering");
        await expect(overview).toContainText("Compute");
        await expect(overview).not.toContainText("Predictive Scaling");
        await overview
          .locator('a[href^="#records/Capability/auto-scaling/"]')
          .click();
        await expect(p.locator("h1")).toHaveText("Auto Scaling");
        await p.getByRole("button", { name: "Edit metadata" }).click();
        await expect(
          p.getByRole("combobox", { name: "Stream", exact: true }),
        ).toHaveValue("Engineering");
        await expect(
          p.getByRole("combobox", { name: "Bucket", exact: true }),
        ).toHaveValue("Compute");
        await p
          .getByRole("combobox", { name: "Stream", exact: true })
          .selectOption("Core · POSING");
        await expect(
          p.getByRole("combobox", { name: "Bucket", exact: true }),
        ).toHaveValue("");
      }
      await p.goto("http://web/#records/Product/amazon-ec2-auto-scaling/1.0.0");
      await expect(p.locator(".bp-record dl").first()).toContainText(
        "Predictive Scaling",
      );
      await capture("product");
      const blueprint = "http://web/#records/Blueprint/private-api/";
      await p.goto(
        "http://web/#ecommerce/p3/orders/api/blueprint/overview/private",
      );
      const inspector = p.getByRole("button", {name:"Toggle inspector"});
      if (await inspector.getAttribute("aria-expanded") === "false") await inspector.click();
      await p.locator(".ex-ins-tabs").getByText("Record").click();
      await expect(p.locator(".ins-record pre")).toContainText("kind: Blueprint");
      await p.locator(".ins-record a").click();
      await expect(p.locator(".bp-record")).toContainText(
        "Hosts an internal API",
      );
      await capture("after");
      const tabs = p.locator(".perspectives a");
      for (const name of await tabs.allTextContents()) {
        await tabs.getByText(name, { exact: true }).click();
        await expect(p.locator(".bp-record section").first()).toBeVisible();
        expect(
          await p.evaluate(
            () =>
              document.documentElement.scrollWidth <= window.innerWidth &&
              document.querySelector(".ex-canvas").scrollWidth <=
                document.querySelector(".ex-canvas").clientWidth + 1,
          ),
        ).toBeTruthy();
      }
      await p.goto(blueprint + "1.0.0/Governance");
      await expect(p.locator(".bp-record")).toContainText("DEMO-ASG");
      await p
        .locator(".bp-record a[href='#records/Blueprint/compute/1.0.0']")
        .first()
        .click();
      await expect(p.locator("h1")).toContainText("Compute");
      await p.goBack();
      await expect(p.locator(".bp-record")).toContainText("DEMO-ASG");
      await p.reload();
      await expect(p.locator(".bp-record")).toContainText("DEMO-ASG");
      if (width === 390) await p.getByLabel("Toggle inspector").click();
      const sidebar = p.locator(".ex-side");
      for (const [tab, term] of Object.entries({
        Definition: "specializes",
        Effective: "encrypted",
        Record: "governance",
        Relationships: "SPECIALIZES",
      })) {
        await sidebar.getByRole("button", { name: tab, exact: true }).click();
        await expect(sidebar).toContainText(term);
      }
      await sidebar.getByLabel("Close inspector").click();
      await p.goto(blueprint + "1.1.0/Specification");
      await p.getByText("Edit draft").click();
      const editor = p.getByLabel("Draft YAML");
      const spec = await editor.inputValue();
      await editor.fill("broken: [");
      await p.getByText("Validate and preview").click();
      await expect(p.getByRole("alert")).toBeVisible();
      await editor.fill(spec);
      await p.getByText("Validate and preview").click();
      await expect(p.getByText("Save draft")).toBeVisible();
      if (width === 1440 && process.env.ISOLATED_RECORD_TEST === "1") {
        const save = async (name) =>
          Promise.all([
            p.waitForEvent("load"),
            p.getByRole("button", { name, exact: true }).click(),
          ]);
        await editor.fill(spec.replace("max: 10", "max: 11"));
        await p.getByText("Validate and preview").click();
        await save("Save draft");
        await expect(p.locator(".bp-record")).toContainText("max: 11");
        await p.goto(blueprint + "1.1.0/Overview");
        await p.getByText("Edit metadata").click();
        await p
          .getByRole("textbox", { name: "Purpose", exact: true })
          .fill("Isolated draft example");
        await save("Save metadata");
        await expect(p.locator(".bp-record")).toContainText(
          "Isolated draft example",
        );
        await p.goto(blueprint + "1.1.0/Governance");
        await p.getByText("Add evidence").click();
        await p
          .getByLabel("Reviewer", { exact: true })
          .fill("Example architecture board");
        await p.getByLabel("Evidence reference").fill("EXAMPLE-UI-1");
        await p.getByLabel("Decision notes").fill("Reviewed capacity");
        await save("Append evidence");
        await expect(p.locator(".bp-record")).toContainText("EXAMPLE-UI-1");
      }
      await p.close();
    }
    expect(errors).toEqual([]);
    console.log(
      "Record perspectives, evidence, deep links, inspector and draft preview passed",
    );
  } finally {
    await b.close();
  }
})();
