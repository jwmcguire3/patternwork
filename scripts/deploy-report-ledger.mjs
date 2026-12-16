// Run explicitly after a successful production build for the provider ledger release.
// A normal build or preview must never run a database migration.
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PrismaClient } from "@prisma/client";

const ledger = "20261018120000_encrypted_report_provider_ledger";
const migrations = readdirSync(new URL("../prisma/migrations/", import.meta.url), { withFileTypes: true })
  .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();

export function checkTarget(env) {
  const url = env.NEXT_PUBLIC_APP_URL || env.PATTERNWORK_APP_URL;
  if (env.VERCEL_ENV !== "production" || !env.DATABASE_URL ||
      !/^https:\/\/patternwork\.io\/?$/.test(url ?? "")) {
    throw new Error("Unconfirmed Patternwork production target");
  }
}

export function needsLedger(history) {
  const applied = new Set(history.map(row => row.migration_name));
  if (migrations.at(-1) !== ledger || history.some(row => !row.finished_at) ||
      applied.size !== history.length || history.some(row => !migrations.includes(row.migration_name)) ||
      migrations.some(name => name !== ledger && !applied.has(name))) {
    throw new Error("Unexpected migration history");
  }
  return !applied.has(ledger);
}

async function release() {
  let stage = "confirming production origin";
  let db;
  try {
    checkTarget(process.env);
    stage = "connecting to the production database";
    db = new PrismaClient();
    await db.$connect();
    stage = "checking Patternwork tables";
    const [tables] = await db.$queryRaw`
      SELECT to_regclass('"_prisma_migrations"') IS NOT NULL AS history,
             to_regclass('"PatternworkV31AssessmentSession"') IS NOT NULL AS sessions,
             to_regclass('"PatternworkV31ReportWorkflowAttempt"') IS NOT NULL AS attempts,
             to_regclass('"PatternworkDebugReportRun"') IS NOT NULL AS debug,
             to_regclass('"PatternworkV31ReportProviderLedger"') IS NOT NULL AS ledger`;
    console.log("Release table checks", JSON.stringify(tables));
    stage = "reading Patternwork migration history";
    const history = () => db.$queryRaw`SELECT migration_name, finished_at FROM "_prisma_migrations" WHERE rolled_back_at IS NULL`;
    const rows = await history();
    stage = "comparing Patternwork migration history";
    const applied = new Set(rows.map(row => row.migration_name));
    console.log("Release history checks", JSON.stringify({
      missing: migrations.filter(name => !applied.has(name)),
      unexpected: rows.some(row => !migrations.includes(row.migration_name)),
      duplicate: applied.size !== rows.length,
      unfinished: rows.some(row => !row.finished_at),
    }));
    const pending = needsLedger(rows);
    if (!tables.sessions || !tables.attempts || !tables.debug || pending === tables.ledger) {
      throw new Error("Tables and recorded migrations disagree");
    }
    if (pending) {
      stage = "applying the report ledger migration";
      const require = createRequire(import.meta.url);
      const prisma = resolve(dirname(require.resolve("prisma/package.json")), require("prisma/package.json").bin.prisma);
      execFileSync(process.execPath, [prisma, "migrate", "deploy"], { stdio: "pipe" });
    }
    stage = "verifying the ledger and migration record";
    if (needsLedger(await history())) throw new Error("Ledger migration still pending");
    await db.$queryRaw`SELECT "assessmentSessionId", "revision", "ledgerCiphertext", "ledgerNonce",
      "encryptionKeyVersion", "updatedAt" FROM "PatternworkV31ReportProviderLedger" LIMIT 0`;
    console.log(pending ? "Report ledger applied and verified." : "Report ledger already current and verified.");
  } catch (error) {
    // Keep connection details and database error payloads out of shared build logs.
    const code = [error.code, error.errorCode, error.stderr?.toString().match(/\bP\d{4}\b/)?.[0]]
      .find(value => /^P\d{4}$/.test(value));
    console.error(`Report release stopped while ${stage}.`, code ?? "");
    process.exitCode = 1;
  } finally {
    await db?.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await release();
