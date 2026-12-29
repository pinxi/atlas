// Synthetic work items and chat references. Catalog names follow api/explorer/decision_seed.yaml.
(() => {
  const task = (id, title, team, owner, priority, status, extra = {}) => ({
    id, version: 1, title, team, owner: owner && "atlas_" + owner, priority, status,
    description: "", criteria: "", evidence: "", nextAction: "", blocker: "",
    refs: [], dependsOn: [], links: [], ...extra,
  });
  const tasks = [
    task("T-201", "Record the Atlas Foundation release boundary check", "Development", "walkthrough", "High", "Done", {
      refs: ["Contract/atlas-foundation/1", "Application/atlas#api"], evidence: "Synthetic result. Preview left current selections unchanged.",
      criteria: "Preview, Build and Validate leave current selections unchanged." }),
    task("T-202", "Show unknown credential lifetime on the Risk API", "Development", "engineer", "Normal", "Ready", {
      refs: ["Application/risk#api"] }),
    task("T-203", "Rebuild the Relationship Graph from the Catalog Journal", "Development", "engineer", "High", "Blocked", {
      refs: ["Application/atlas#graph", "Application/atlas#journal"],
      blocker: "Needs a disposable stack with an empty projection.",
      criteria: "Rebuilding an empty projection reproduces every current relationship and its properties." }),
    task("T-204", "Record the simulation benchmark baseline", "Architecture", "discovery", "High", "In progress", {
      version: 2, refs: ["Application/risk#simulation"],
      criteria: "Name the market snapshot, the baseline results and the run time used for comparison.",
      evidence: "Criteria located in the demo catalog. No benchmark measurement is recorded.",
      nextAction: "Ask the Market Risk owner for a fixed market snapshot." }),
    task("T-205", "Compare the GPU and high-memory simulation proposals", "Architecture", "migration", "Normal", "Ready", {
      refs: ["Contract/market-risk-gpu/1", "Contract/market-risk-memory/1"], dependsOn: ["T-204"],
      criteria: "List the conditions of both proposals against the same selection. State what stays unverified." }),
    task("T-206", "Confirm the signed container image for the Risk API cluster", "Architecture", "modeler", "High", "Blocked", {
      refs: ["Application/risk#api"], blocker: "No image assessment is recorded." }),
    task("T-207", "Keep keyboard focus when the chat overlay closes", "Development", "frontend", "High", "Blocked", {
      blocker: "Waiting for the chat design to be agreed." }),
    task("T-208", "Label the catalog sequence on every answer", "Development", "frontend", "Low", "Backlog"),
    task("T-209", "List callers of the Risk API", "Architecture", "discovery", "Normal", "Done", {
      refs: ["Application/risk#api", "Application/trading#api", "Application/sales#api"],
      evidence: "Trading API and Sales API require invoke access.", criteria: "Confirmed callers and unknowns." }),
    task("T-210", "Check the answer links against the demo catalog", "Development", "walkthrough", "Normal", "Verification"),
    task("T-211", "Describe recovery for the Catalog Journal", "Architecture", "", "Low", "Backlog", {
      refs: ["Application/atlas#journal"] }),
    task("T-212", "Stop a run without leaving a process behind, including when the command-line tool is waiting on a long tool call", "Development", "engineer", "High", "Blocked", {
      blocker: "The local helper does not exist yet, so there is no process to observe." }),
    task("T-213", "Retry a failed task request without creating a duplicate", "Development", "engineer", "Normal", "Blocked", {
      blocker: "Needs a request ID on the chat record." }),
    task("T-214", "Agree which chat records a task keeps", "Development", "product", "High", "Ready"),
    task("T-215", "Review the evidence wording for unknown coverage", "Architecture", "challenger", "Normal", "Verification", {
      refs: ["Application/atlas#web"] }),
    task("T-216", "Name an owner for the Monte Carlo comparison", "Architecture", "product", "High", "Backlog", {
      refs: ["Application/risk#simulation"] }),
  ];
  const objective = (id, title, team, priority, status, ids, extra = {}) => ({
    ...task(id, title, team, "orchestrator", priority, status, extra),
    links: ids.map((taskId) => ({ taskId, version: tasks.find((t) => t.id === taskId).version })),
  });
  const objectives = [
    objective("OBJ-21", "Decide how the Monte Carlo Simulation is hosted", "Architecture", "High", "In progress", ["T-204", "T-205", "T-206"], {
      criteria: "Both proposals are compared against one selection, and performance parity is either measured or stated as unknown.",
      nextAction: "Finish the baseline in T-204.", refs: ["Application/risk#simulation"] }),
    objective("OBJ-22", "Keep Atlas catalog recovery provable", "Development", "Normal", "Ready", ["T-201", "T-203"], {
      criteria: "The graph can be rebuilt from the journal and the result compared.", nextAction: "Unblock T-203." }),
    objective("OBJ-23", "Trace who depends on the Risk API", "Architecture", "Low", "Done", ["T-209"], {
      criteria: "Callers and unknowns are recorded.", evidence: "T-209 lists two callers." }),
  ];

  const risk = "#entities/Platforms/risk/current/inventory";
  window.DATA = {
    sequence: 17,
    work: { objectives, tasks, activity: [] },
    // References only. A short result and a link, never a transcript.
    createdFrom: {
      "T-204": { label: "Atlas chat on Market Risk", client: "Claude", href: risk },
      "T-205": { label: "Codex chat", client: "Codex", ref: "codex session demo-7f3a" },
    },
    workedOn: {
      "T-204": [
        { label: "Atlas chat on T-204", client: "Claude", day: "28 Dec", state: "Finished",
          result: "Found the parity criteria: within 20 minutes and within 0.1 percent of the baseline. No measurement is recorded." },
        { label: "Claude Code chat", client: "Claude", day: "29 Dec", state: "Stopped",
          result: "Stopped before saving new evidence.", ref: "claude session demo-21c9" },
      ],
    },
    notes: {
      "OBJ-21": {
        Decisions: [
          { text: "Compare both proposals against the same selection.", from: "T-204 v2",
            was: "Compare each proposal against its own baseline." },
        ],
        Results: [{ text: "The parity criterion is 20 minutes and 0.1 percent. It has not been measured.", from: "T-204 v2" }],
        "Open questions": [
          { text: "Who supplies the fixed market snapshot?", from: "T-204 v2" },
          { text: "Is there a signed container image for the cluster?", from: "T-206 v1" },
        ],
      },
    },
    platforms: {
      "enterprise-architecture": { name: "Enterprise Architecture", icon: "layers", apps: ["Application/atlas"] },
      risk: { name: "Market Risk", icon: "chart-no-axes-combined", apps: ["Application/risk"] },
      banking: { name: "Commercial Banking", icon: "landmark" },
      ecommerce: { name: "Ecommerce", icon: "shopping-bag" },
      erp: { name: "Corporate ERP", icon: "users" },
    },
    records: {
      "Application/atlas": { name: "Atlas", kind: "Application", facts: "Explore the architecture catalog, compare Contracts with current selections and trace the impact of changes.",
        components: ["Application/atlas#api", "Application/atlas#graph", "Application/atlas#journal", "Application/atlas#web"] },
      "Application/atlas#api": { name: "Atlas API", kind: "Component", facts: "Requires read-write access to the Relationship Graph and the Catalog Journal. Selected Blueprint: Container Service 1.0.0." },
      "Application/atlas#graph": { name: "Relationship Graph", kind: "Component", facts: "Holds a projection of the architecture catalog. Selected Blueprint: Graph Projection 1.0.0." },
      "Application/atlas#journal": { name: "Catalog Journal", kind: "Component", facts: "Keeps the authoritative history of catalog records. Selected Blueprint: Decision Journal 1.0.0." },
      "Application/atlas#web": { name: "Enterprise Explorer", kind: "Component", facts: "Requires the Atlas API. Selected Blueprint: Web Gateway 1.0.0." },
      "Application/risk": { name: "Risk Engine", kind: "Application", facts: "Included in the Market Risk platform.",
        components: ["Application/risk#api", "Application/risk#intake", "Application/risk#profiles", "Application/risk#simulation", "Application/risk#snapshot"] },
      "Application/risk#api": { name: "Risk API", kind: "Component", facts: "Reads Risk Profiles. Credential lifetime is Unknown for the current selection." },
      "Application/risk#intake": { name: "Market File Transfer", kind: "Component", facts: "Produces the Market Close File and Portfolio Positions." },
      "Application/risk#profiles": { name: "Risk Profiles", kind: "Component", facts: "Manages the Risk Profile." },
      "Application/risk#simulation": { name: "Monte Carlo Simulation", kind: "Component", facts: "Selected Blueprint: Bare Metal Simulation 1.0.0. Must finish within 20 minutes with results within 0.1 percent of the baseline." },
      "Application/risk#snapshot": { name: "Market Snapshot", kind: "Component", facts: "Requires invoke access to the Trading API and the Sales API." },
      "Application/trading#api": { name: "Trading API", kind: "Component", facts: "Requires invoke access to the Risk API." },
      "Application/sales#api": { name: "Sales API", kind: "Component", facts: "Requires invoke access to the Risk API." },
      "Contract/atlas-foundation/1": { name: "Atlas Foundation · v1", kind: "Contract", facts: "Released. Requires a release boundary test and a graph rebuild comparison." },
      "Contract/market-risk-gpu/1": { name: "Market Risk GPU Simulation · v1", kind: "Contract", facts: "In Assess. Not selected." },
      "Contract/market-risk-memory/1": { name: "Market Risk High Memory Simulation · v1", kind: "Contract", facts: "In Assess. Not selected." },
    },
  };
})();
