// Scenes for the T-101 prototype. "real" is a snapshot of Tasks and recorded sessions on 2026-12-29.
// Every other scene is synthetic. Times in synthetic scenes are relative to one fixed moment.
const REAL = {
 "now": "2026-12-29T23:12:03+00:00",
 "days": 7,
 "work": {
  "readAt": "2026-12-29T23:12:03+00:00",
  "open": 25,
  "states": {
   "Not started": 14,
   "Waiting": 9,
   "In progress": 1,
   "Blocked": 1
  },
  "completed": 64,
  "needsUser": [
   {
    "id": "T-101",
    "kind": "task",
    "title": "Prototype the dashboard for approval",
    "question": "Approve the dashboard layout, or say what to change.",
    "holding": 4,
    "since": "2026-12-29T23:12:03+00:00"
   },
   {
    "id": "T-92",
    "kind": "task",
    "title": "Measure agents with and without the graph",
    "question": "The user needs to decide whether to simplify, keep or remove the development graph.",
    "holding": 2,
    "since": "2026-12-29T23:07:58.679976964Z"
   }
  ],
  "objectives": [
   {
    "id": "OBJ-107",
    "title": "See project progress, agent activity and usage in one place",
    "status": "In progress",
    "done": 1,
    "total": 9,
    "blocked": []
   },
   {
    "id": "OBJ-53",
    "title": "Work with Atlas agents through chat",
    "status": "In progress",
    "done": 5,
    "total": 8,
    "blocked": []
   },
   {
    "id": "OBJ-97",
    "title": "Build and run the development graph, memory and telemetry",
    "status": "In progress",
    "done": 5,
    "total": 6,
    "blocked": []
   },
   {
    "id": "OBJ-98",
    "title": "Test whether the development graph improves agent work",
    "status": "In progress",
    "done": 1,
    "total": 5,
    "blocked": [
     "T-92"
    ]
   },
   {
    "id": "OBJ-71",
    "title": "Ask about products, applications and change impact in Explorer chat",
    "status": "Backlog",
    "done": 0,
    "total": 3,
    "blocked": []
   },
   {
    "id": "OBJ-83",
    "title": "Clean up and extend the Atlas chat after the MVP",
    "status": "Backlog",
    "done": 1,
    "total": 6,
    "blocked": []
   }
  ]
 },
 "sessions": {
  "readAt": "2026-12-29T23:12:03+00:00",
  "withTokens": 69,
  "withTime": 70,
  "inputTokens": 8970324,
  "cachedTokens": 7800981,
  "outputTokens": 88263,
  "seconds": 2597.7,
  "recorded": 71,
  "task": [
   {
    "name": "T-92",
    "sessions": 57,
    "withTokens": 56,
    "withTime": 57,
    "inputTokens": 7169697,
    "cachedTokens": 6400171,
    "outputTokens": 78141,
    "seconds": 2250.6,
    "title": "Measure agents with and without the graph",
    "shared": 0
   },
   {
    "name": "T-90",
    "sessions": 2,
    "withTokens": 2,
    "withTime": 2,
    "inputTokens": 736891,
    "cachedTokens": 602450,
    "outputTokens": 2379,
    "seconds": 65.6,
    "title": "Point every role at the running graph",
    "shared": 0
   },
   {
    "name": "T-93",
    "sessions": 2,
    "withTokens": 2,
    "withTime": 2,
    "inputTokens": 544927,
    "cachedTokens": 488083,
    "outputTokens": 3208,
    "seconds": 198.0,
    "title": "Prove atlas_test picks the right checks",
    "shared": 0
   },
   {
    "name": "T-88",
    "sessions": 3,
    "withTokens": 3,
    "withTime": 3,
    "inputTokens": 365997,
    "cachedTokens": 268135,
    "outputTokens": 554,
    "seconds": 25.2,
    "title": "Keep reviewed lessons in the development graph",
    "shared": 0
   },
   {
    "name": "T-89",
    "sessions": 4,
    "withTokens": 3,
    "withTime": 3,
    "inputTokens": 132879,
    "cachedTokens": 27810,
    "outputTokens": 595,
    "seconds": 18.3,
    "title": "Link agent telemetry to tasks",
    "shared": 0
   },
   {
    "name": null,
    "sessions": 3,
    "withTokens": 3,
    "withTime": 3,
    "inputTokens": 19933,
    "cachedTokens": 14332,
    "outputTokens": 3386,
    "seconds": 40.0
   }
  ],
  "role": [
   {
    "name": "atlas_engineer",
    "sessions": 59,
    "withTokens": 58,
    "withTime": 59,
    "inputTokens": 7906588,
    "cachedTokens": 7002621,
    "outputTokens": 80520,
    "seconds": 2316.2
   },
   {
    "name": "atlas_test",
    "sessions": 8,
    "withTokens": 8,
    "withTime": 8,
    "inputTokens": 1055164,
    "cachedTokens": 795676,
    "outputTokens": 4188,
    "seconds": 245.0
   },
   {
    "name": "atlas_product",
    "sessions": 2,
    "withTokens": 2,
    "withTime": 2,
    "inputTokens": 5448,
    "cachedTokens": 2684,
    "outputTokens": 3368,
    "seconds": 33.5
   },
   {
    "name": "atlas_challenger",
    "sessions": 1,
    "withTokens": 1,
    "withTime": 1,
    "inputTokens": 3124,
    "cachedTokens": 0,
    "outputTokens": 187,
    "seconds": 3.0
   },
   {
    "name": "atlas_orchestrator",
    "sessions": 1,
    "withTokens": 0,
    "withTime": 0,
    "inputTokens": 0,
    "cachedTokens": 0,
    "outputTokens": 0,
    "seconds": 0
   }
  ],
  "client": [
   {
    "name": "codex",
    "sessions": 34,
    "withTokens": 33,
    "withTime": 34,
    "inputTokens": 5093795,
    "cachedTokens": 4542210,
    "outputTokens": 26836,
    "seconds": 1627.6
   },
   {
    "name": "claude",
    "sessions": 37,
    "withTokens": 36,
    "withTime": 36,
    "inputTokens": 3876529,
    "cachedTokens": 3258771,
    "outputTokens": 61427,
    "seconds": 970.1
   }
  ]
 },
 "runs": null,
 "limits": [
  {
   "name": "Claude",
   "windows": []
  },
  {
   "name": "Codex",
   "windows": []
  }
 ]
};

const NOW = "2030-01-15T15:00:00Z";
const ago = (minutes) => new Date(Date.parse(NOW) - minutes * 6e4).toISOString();
const use = (name, title, sessions, withTokens, input, output, seconds, shared = 0) =>
  ({ name, title, sessions, withTokens, withTime: sessions, inputTokens: input, cachedTokens: Math.round(input * 0.7), outputTokens: output, seconds, shared });
const FULL = {
  now: NOW, days: 7,
  work: { readAt: ago(0), open: 14, completed: 9, states: { "In progress": 3, Verification: 1, Blocked: 2, Waiting: 5, "Not started": 3 },
    needsUser: [
      { id: "T-901", kind: "task", title: "Choose a retention period", question: "How long should finished sessions be kept?", holding: 4, since: ago(190) },
      { id: "T-902", kind: "task", title: "Compare two import formats before the shared importer is changed for every team that already depends on it", question: "Approve 24 live model runs, or reduce the number of cases. The results decide which import format every later task uses, so a smaller set would leave one of the two formats less certain.", holding: 1, since: ago(55) },
      { id: "OBJ-90", kind: "objective", title: "Example objective", question: "Is the pilot ready to start?", holding: 0, since: ago(20) } ],
    objectives: [
      { id: "OBJ-90", title: "Example objective", status: "In progress", done: 5, total: 8, blocked: ["T-901"] },
      { id: "OBJ-91", title: "Example objective with a much longer title that has to wrap on a narrow screen without hiding progress", status: "In progress", done: 1, total: 6, blocked: [] },
      { id: "OBJ-92", title: "Later example", status: "Backlog", done: 0, total: 3, blocked: [] } ] },
  limits: [
    { name: "Claude", readAt: ago(3), windows: [{ name: "5-hour", used: 38, resetsAt: ago(-140) }, { name: "7-day", used: 84, resetsAt: ago(-3000) }] },
    { name: "Codex", readAt: ago(6), windows: [{ name: "5-hour", used: 12, resetsAt: ago(-200) }, { name: "7-day", used: 41, resetsAt: ago(-5200) }] } ],
  runs: { readAt: ago(0), connected: true, list: [
    { role: "atlas_engineer", client: "Claude", task: "T-903", title: "Example repair", startedAt: ago(12) },
    { role: "atlas_test", client: "Codex", task: "T-904", title: "Example check", startedAt: ago(4) } ] },
  sessions: { readAt: ago(4), recorded: 24, withTokens: 24, withTime: 24, inputTokens: 4120000, cachedTokens: 2884000, outputTokens: 96000, seconds: 15800,
    task: [use("T-903", "Example repair", 11, 11, 2400000, 51000, 8200, 2), use("T-904", "Example check", 9, 9, 1300000, 33000, 5400, 2), use(null, "", 6, 6, 760000, 18000, 3100)],
    role: [use("atlas_engineer", "", 13, 13, 2600000, 60000, 9000), use("atlas_test", "", 11, 11, 1520000, 36000, 6800)],
    client: [use("claude", "", 14, 14, 2900000, 58000, 9300), use("codex", "", 10, 10, 1220000, 38000, 6500)] } };
const change = (edit) => { const copy = structuredClone(FULL); edit(copy); return copy; };

const DASHBOARD = {
  real: { name: "Real snapshot, Dec 29", note: "Real data. The two requests are shown as if agents already used the needs:user marker.", data: REAL },
  full: { name: "Everything working (synthetic)", note: "Synthetic. Shows limits and running agents once they exist.", data: FULL },
  partial: { name: "Partly missing (synthetic)", note: "Synthetic. Some sessions report no tokens, one client reports no limits and the chat helper is off.", data: change((d) => {
    d.limits[1] = { name: "Codex", readAt: ago(6), windows: [{ name: "5-hour", used: null }, { name: "7-day", used: 41, resetsAt: ago(30) }] };
    d.runs.connected = false;
    Object.assign(d.sessions, { withTokens: 15, inputTokens: 2900000, cachedTokens: 2030000, outputTokens: 58000 });
    d.sessions.task = [use("T-903", "Example repair", 11, 9, 2140000, 40000, 8200, 2), use(null, "", 6, 6, 760000, 18000, 3100), use("T-904", "Example check", 9, 0, 0, 0, 5400, 2)];
    d.sessions.role = [use("atlas_engineer", "", 13, 15 - 4, 2300000, 45000, 9000), use("atlas_test", "", 11, 4, 600000, 13000, 6800)];
    d.sessions.client = [use("claude", "", 14, 14, 2850000, 57000, 9300), use("codex", "", 10, 1, 50000, 1000, 6500)];
  }) },
  stale: { name: "Stale (synthetic)", note: "Synthetic. Limits and usage were last read hours ago.", data: change((d) => { d.limits[0].readAt = ago(95); d.limits[1].readAt = ago(70); d.sessions.readAt = ago(400); }) },
  down: { name: "Usage unavailable (synthetic)", note: "Synthetic. The development graph is off. Tasks still work.", data: change((d) => { d.sessions = null; d.limits = [{ name: "Claude", windows: [] }, { name: "Codex", windows: [] }]; }) },
  empty: { name: "New project (synthetic)", note: "Synthetic. Nothing recorded yet.", data: change((d) => {
    Object.assign(d.work, { open: 0, completed: 0, states: {}, needsUser: [], objectives: [] }); d.runs.list = [];
    Object.assign(d.sessions, { recorded: 0, withTokens: 0, withTime: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0, seconds: 0, task: [], role: [], client: [] }); }) },
};
