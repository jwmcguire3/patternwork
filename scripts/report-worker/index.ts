import { setTimeout as sleep } from "node:timers/promises";
import { prisma } from "../../lib/prisma.ts";
import { claimNextReportJob, runClaimedReportJob } from "../../lib/server/reports/background-worker.ts";
import { runReportPreflight, reportGenerationReadiness } from "../../lib/server/reports/preflight.ts";
import { assertPwrp71ReportActivationReady } from "../../lib/server/reports/pwrp71-readiness.ts";

const shutdown = new AbortController();
function stop() { shutdown.abort(); }
process.once("SIGTERM", stop);
process.once("SIGINT", stop);

async function ready() {
  const check = await runReportPreflight();
  const blocked = reportGenerationReadiness(check).checks.filter(c => !c.ok);
  const activated = await assertPwrp71ReportActivationReady().then(() => true, () => false);
  console.log(JSON.stringify({ worker: "readiness", activated, missing: check.checks.filter(c => !c.ok).map(c => c.name) }));
  return !blocked.length && activated;
}

async function main() {
  if (process.argv.includes("--check")) {
    if (!await ready()) process.exitCode = 1;
    return;
  }
  let available = false;
  let lastCheck = 0;
  while (!shutdown.signal.aborted) {
    let delay = 15_000;
    try {
      if (Date.now() - lastCheck > 300_000) {
        available = await ready();
        lastCheck = Date.now();
      }
      if (available && !shutdown.signal.aborted) {
        const job = await claimNextReportJob();
        if (job) {
          const result = await runClaimedReportJob(job);
          console.log(JSON.stringify({ worker: "finished", result, pass: job.input.completedPass }));
          delay = 0;
        }
      }
    } catch {
      console.error("Report worker could not process the queue. Retrying after backoff.");
      delay = 30_000;
    }
    if (delay) await sleep(delay, undefined, { signal: shutdown.signal }).catch(() => undefined);
  }
}

main().catch(() => { console.error("Report worker stopped unexpectedly."); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
