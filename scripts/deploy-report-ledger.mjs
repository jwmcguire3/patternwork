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
    stage = "checking Patternwork migration history";
    db = new PrismaClient();
    const history = () => db.$queryRaw`SELECT migration_name, finished_at FROM "_prisma_migrations" WHERE rolled_back_at IS NULL`;
    const pending = needsLedger(await history());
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
  } catch {
    // Keep connection details and database error payloads out of shared build logs.
    console.error(`Report release stopped while ${stage}.`);
    process.exitCode = 1;
  } finally {
    await db?.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await release();
