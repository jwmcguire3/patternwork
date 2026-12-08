import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { REPORT_DEV_EXPERIMENTAL_CANDIDATE_V1 } from "../../lib/server/openrouter/policy.ts";
import { loadPwqe51SourcePackage } from "../../lib/question-engine/pwqe51-source.ts";
import { loadPwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";
import { runAssessmentPlan } from "../../scripts/report-dev/assessment.ts";
import { runReportBatch, type RunReportBatchOptions } from "../../scripts/report-dev/workflow.ts";

async function inputs() {
  const [questionSource, reportSource] = await Promise.all([loadPwqe51SourcePackage(), loadPwrp71SourcePackage()]);
  const assessment = runAssessmentPlan(JSON.parse(await readFile("scripts/report-dev/cases/ellis.json", "utf8")), questionSource);
  return { assessment, questionSource, reportSource };
}

test("retired recovery modes reject before inspecting sources or seeds, dispatching, or creating artifacts", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pw-retired-recovery-"));
  let calls = 0;
  // Reading these would prove that a retired mode crossed the migration guard.
  const unreadable = new Proxy({}, { get() { throw new Error("Retired route inspected a source or seed."); } });
  try {
    for (const mode of ["continue", "review-retry", "review-closure"] as const) {
      await assert.rejects(runReportBatch({ mode, directory: path.join(root, mode), types: ["IFS"],
        assessment: unreadable, questionSource: unreadable, reportSource: unreadable,
        continuation: unreadable, reviewRetry: unreadable, citationClosure: unreadable,
        recoverySource: { sourceRunDirectory: path.join(root, "missing-source"), outputRoot: root },
        transport: { async generate() { calls++; throw new Error("Retired route reached transport."); } },
      } as unknown as RunReportBatchOptions), /Legacy recovery modes are read-only under source authorship.*Generate afresh from the current saved assessment/u);
    }
    assert.equal(calls, 0);
    assert.deepEqual(await readdir(root), []);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("supported modes reject legacy recovery seeds and profiles before dispatch or artifact writes", async () => {
  const input = await inputs();
  const root = await mkdtemp(path.join(os.tmpdir(), "pw-recovery-seeds-"));
  let calls = 0;
  const retiredInputs = [
    { options: { continuation: {} }, error: /other modes reject continuation seeds/u },
    { options: { reviewRetry: {} }, error: /other modes reject review-retry seeds/u },
    { options: { citationClosure: {} }, error: /Citation review requires exactly one source-bound derivation seed/u },
    { options: { recoveryProfileId: "report-dev-luna-high-128k-bounded-structure-v1" }, error: /Recovery profile requires continue mode/u },
  ];
  try {
    for (const mode of ["prepare", "generate"] as const) {
      for (const [index, retired] of retiredInputs.entries()) {
        await assert.rejects(runReportBatch({ ...input, mode, directory: path.join(root, `${mode}-${index}`), types: ["IFS"],
          testTransport: true, ...retired.options,
          transport: { async generate() { calls++; throw new Error("Legacy seed reached transport."); } },
        } as unknown as RunReportBatchOptions), retired.error);
      }
    }
    assert.equal(calls, 0);
    assert.deepEqual(await readdir(root), []);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("historical 20k candidates cannot dispatch fresh generation, including deterministic transports", async () => {
  const input = await inputs();
  const root = await mkdtemp(path.join(os.tmpdir(), "pw-historical-block-"));
  let calls = 0;
  try {
    await assert.rejects(runReportBatch({ ...input, directory: path.join(root, "generate"), types: ["IFS"], mode: "generate",
      candidateId: REPORT_DEV_EXPERIMENTAL_CANDIDATE_V1.id, testTransport: true, aggregateMicros: 500_000, perCallMicros: 500_000,
      transport: { async generate() { calls++; throw new Error("Historical candidate reached transport."); } },
    }), /Historical 20k candidates cannot make new calls/u);
    assert.equal(calls, 0);
    assert.deepEqual(await readdir(root), []);
  } finally { await rm(root, { recursive: true, force: true }); }
});
