// @ts-nocheck Node's built-in test runner strips TypeScript directly.
import test from "node:test";
import assert from "node:assert/strict";
import { changes } from "./data.ts";
test("compare stable instance keys independently of insertion order", () => {
  const rows = changes(
    { api: { max: 6 }, web: { enabled: false }, old: 0 },
    { web: { enabled: false }, api: { max: 10 }, new: 0 },
  );
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.key, r.status])), {
    "api.max": "Changed",
    "web.enabled": "Unchanged",
    old: "Removed",
    new: "Added",
  });
  assert.equal(rows.find((r) => r.key === "api.max").after, "10");
});
