// Run only for the reviewed production worker release. Never migrate previews or local databases.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PrismaClient } from "@prisma/client";

const worker = "20261216023000_report_worker";
const predecessors = [
  "20260902150000_patternwork_v31_persistence",
  "20260902180000_report_delivery_remediation",
  "20260903120000_snapshot_completion_boundary",
  "20260903130000_snapshot_completion_boundary_not_null",
  "20261007090000_debug_report_runs",
  "20261018120000_encrypted_report_provider_ledger",
];
const reviewedHash = "c57f05c7d57550e13ae3492967c0036b77be6e733f799ba11f5f275f2dc2ccd8";
const directory = new URL("../prisma/migrations/", import.meta.url);
const migrations = readdirSync(directory, { withFileTypes: true }).filter(item => item.isDirectory()).map(item => item.name).sort();
const known = [...predecessors, worker];

export function checkTarget(env) {
  const url = env.NEXT_PUBLIC_APP_URL || env.PATTERNWORK_APP_URL;
  if (env.VERCEL_ENV !== "production" || !env.DATABASE_URL || !/^https:\/\/patternwork\.io\/?$/.test(url ?? "")) {
    throw new Error("Unconfirmed Patternwork production target");
  }
}

export function pendingWorkerMigration(history, tables, sqlHash = reviewedHash, names = migrations) {
  const applied = new Set(history.map(row => row.migration_name));
  if (names.length !== known.length || known.some(name => !names.includes(name)) ||
      applied.size !== history.length || history.some(row => !known.includes(row.migration_name) || !row.finished_at) ||
      predecessors.some(name => !applied.has(name)) || applied.has(worker) !== Boolean(tables.worker) ||
      applied.has(worker) !== Boolean(tables.workerIndex)) {
    throw new Error("Unexpected migration history or worker schema");
  }
  if (!tables.history || !tables.sessions || !tables.attempts || !tables.debug || !tables.ledger) {
    throw new Error("Required Patternwork tables are missing");
  }
  const pending = known.filter(name => !applied.has(name));
  if (pending.some(name => name !== worker) || (pending.includes(worker) && sqlHash !== reviewedHash)) {
    throw new Error("Unexpected pending migration or unreviewed worker migration");
  }
  return pending;
}

async function release() {
  let stage = "confirming production origin";
  let db;
  try {
    checkTarget(process.env);
    const sql = readFileSync(new URL(`${worker}/migration.sql`, directory));
    const sqlHash = createHash("sha256").update(sql).digest("hex");
    if (sqlHash !== reviewedHash) throw new Error("Unreviewed worker migration contents");
    stage = "connecting to the production database";
    db = new PrismaClient();
    await db.$connect();
    const readTables = () => db.$queryRaw`
      SELECT to_regclass('"_prisma_migrations"') IS NOT NULL AS history,
             to_regclass('"PatternworkV31AssessmentSession"') IS NOT NULL AS sessions,
             to_regclass('"PatternworkV31ReportWorkflowAttempt"') IS NOT NULL AS attempts,
             to_regclass('"PatternworkDebugReportRun"') IS NOT NULL AS debug,
             to_regclass('"PatternworkV31ReportProviderLedger"') IS NOT NULL AS ledger,
             EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
               AND table_name = 'PatternworkV31ReportWorkflowAttempt' AND column_name = 'workerReadyAt') AS worker,
             EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = current_schema()
               AND indexname = 'PatternworkV31ReportWorkflowAttempt_workerReadyAt_idx') AS "workerIndex"`;
    const history = () => db.$queryRaw`SELECT migration_name, finished_at FROM "_prisma_migrations" WHERE rolled_back_at IS NULL`;
    stage = "checking Patternwork production migration history";
    const tables = (await readTables())[0];
    let pending = pendingWorkerMigration(await history(), tables, sqlHash);
    if (pending.length) {
      stage = "applying the reviewed worker migration";
      await db.$disconnect();
      const require = createRequire(import.meta.url);
      const prisma = resolve(dirname(require.resolve("prisma/package.json")), require("prisma/package.json").bin.prisma);
      execFileSync(process.execPath, [prisma, "migrate", "deploy"], { stdio: "pipe" });
    }
    stage = "verifying the worker migration";
    const after = (await readTables())[0];
    pending = pendingWorkerMigration(await history(), after, sqlHash);
    if (pending.length || !after.worker) throw new Error("Worker migration verification failed");
    await db.$queryRaw`SELECT "workerReadyAt", "workerLeaseId", "workerDeliveryTries" FROM "PatternworkV31ReportWorkflowAttempt" LIMIT 0`;
    console.log("Patternwork report worker migration verified.");
  } catch (error) {
    const code = [error.code, error.errorCode, error.stderr?.toString().match(/\bP\d{4}\b/)?.[0]].find(value => /^P\d{4}$/.test(value));
    console.error(`Worker release stopped while ${stage}.`, code ?? "");
    process.exitCode = 1;
  } finally {
    await db?.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await release();
