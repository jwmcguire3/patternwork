import test from "node:test";
import assert from "node:assert/strict";
import { checkTarget, pendingWorkerMigration } from "../../scripts/deploy-report-worker.mjs";

const names = [
  "20260902150000_patternwork_v31_persistence",
  "20260902180000_report_delivery_remediation",
  "20260903120000_snapshot_completion_boundary",
  "20260903130000_snapshot_completion_boundary_not_null",
  "20261007090000_debug_report_runs",
  "20261018120000_encrypted_report_provider_ledger",
  "20261216023000_report_worker",
];
const history = names.slice(0, 6).map(migration_name => ({ migration_name, finished_at: new Date() }));
const base = { history: true, sessions: true, attempts: true, debug: true, ledger: true, worker: false, workerIndex: false };

test("requires confirmed Patternwork production origin", () => {
  assert.doesNotThrow(() => checkTarget({ VERCEL_ENV: "production", DATABASE_URL: "configured", NEXT_PUBLIC_APP_URL: "https://patternwork.io" }));
  for (const env of [
    { VERCEL_ENV: "preview", DATABASE_URL: "x", NEXT_PUBLIC_APP_URL: "https://patternwork.io" },
    { VERCEL_ENV: "production", DATABASE_URL: "x", NEXT_PUBLIC_APP_URL: "https://evil.example" },
    { VERCEL_ENV: "production", NEXT_PUBLIC_APP_URL: "https://patternwork.io" },
  ]) assert.throws(() => checkTarget(env));
});

test("permits only the reviewed worker migration to be pending and supports reruns", () => {
  assert.deepEqual(pendingWorkerMigration(history, base), ["20261216023000_report_worker"]);
  const applied = names.map(migration_name => ({ migration_name, finished_at: new Date() }));
  assert.deepEqual(pendingWorkerMigration(applied, { ...base, worker: true, workerIndex: true }), []);
});

test("rejects unknown, duplicate, unfinished and unexpected pending history", () => {
  assert.throws(() => pendingWorkerMigration([...history, { migration_name: "unknown", finished_at: new Date() }], base));
  assert.throws(() => pendingWorkerMigration([...history, history[0]], base));
  assert.throws(() => pendingWorkerMigration(history.map((row, i) => i ? row : { ...row, finished_at: null }), base));
  assert.throws(() => pendingWorkerMigration(history.slice(1), base));
  assert.throws(() => pendingWorkerMigration(history, base, "0".repeat(64)));
  assert.throws(() => pendingWorkerMigration(history, base, undefined, names.slice(1)));
});

test("rejects schema and index drift", () => {
  assert.throws(() => pendingWorkerMigration(history, { ...base, attempts: false }));
  assert.throws(() => pendingWorkerMigration(history, { ...base, worker: true }));
  const applied = names.map(migration_name => ({ migration_name, finished_at: new Date() }));
  assert.throws(() => pendingWorkerMigration(applied, { ...base, worker: true, workerIndex: false }));
});
