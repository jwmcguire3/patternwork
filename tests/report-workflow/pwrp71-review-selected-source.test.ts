import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { preparePwrp71PendingReviewPackage, validatePwrp71ApprovalAndBuildManifest, writePwrp71PendingReviewPackage } from "../../lib/server/reports/qualification/approval.ts";
import { runPwrp71Qualification } from "../../lib/server/reports/qualification/runner.ts";

async function withRoots(run: (outputRoot: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(os.tmpdir(), "pwrp71-review-selected-source-"));
  try { await run(path.join(root, "runs")); }
  finally { await rm(root, { recursive: true, force: true }); }
}

test("a representative replay reconstructs each layer without claiming full qualification or human approval", async () => {
  await withRoots(async outputRoot => {
    const settings = {
      mode: "offline", representative: true, fixtureSet: "route-replays-v5", profileIds: ["C01"],
      reportTypes: ["MAP", "IFS", "PV", "ATT", "SYNTHESIS"], costCapMicros: 1_000_000, outputRoot,
    } as const;
    for (const change of [{ reportTypes: ["IFS"] }, { profileIds: ["C01", "C02"] }, { fixtureRoot: outputRoot }, { fixtureSet: "legacy-v1" }] as const) {
      await assert.rejects(runPwrp71Qualification({ ...settings, ...change }), /Representative review requires/u);
    }
    const run = await runPwrp71Qualification(settings);
    const input = { outputRoot, runId: run.runId };
    const { reviewPackage: review, semanticEvidenceTemplateFile } = await writePwrp71PendingReviewPackage(input);
    const template = JSON.parse(await readFile(semanticEvidenceTemplateFile, "utf8"));
    assert.equal(template.reviewedBy, "");
    assert.equal(template.reviewedAt, "");
    assert.deepEqual(template.cases, ["CQ01", "CQ03"].map(id => ({
      id, verdict: "fail", notes: "",
      reportRefs: run.results.map(({ profileId, reportType, artifactSha256 }) => ({ profileId, reportType, artifactSha256 })),
    })));
    assert.equal(review.scope, "representative_replay");
    assert.equal(run.routeParity, "representative_replay");
    assert.equal(run.routingEvidenceFile, undefined);
    assert.equal(review.approvalEligible, false);
    assert.deepEqual(review.profileCoverage.required, ["C01"]);
    assert.deepEqual(review.unresolvedCases.map(c => c.id), ["CQ01", "CQ03"]);
    assert.ok(review.unresolvedCases.every(c => c.requiredPlanIds.join() === "C01"));
    assert.equal(review.outputs.filter(output => output.status === "accepted").length, 5);
    assert.ok(review.blockers.every(b => /Offline structural|offline_complete/u.test(b)), JSON.stringify(review.blockers));
    await assert.rejects(validatePwrp71ApprovalAndBuildManifest({ ...input, approval: {} as never, semanticEvidence: {} as never }), /completed live run/u);
    const file = path.join(outputRoot, run.runId, "run.json");
    await writeFile(file, JSON.stringify({ ...run, sourcePins: { ...run.sourcePins, routingQualificationSha256: "0".repeat(64) } }));
    const altered = await preparePwrp71PendingReviewPackage(input);
    assert.ok(altered.blockers.some(b => /Representative route replay differs/u.test(b)));
  });
});

test("qualification persists its limits before the first call and resumes blocked outputs only once", async () => {
  await withRoots(async outputRoot => {
    const settings = {
      runId: "checkpoint", mode: "offline", fixtureSet: "route-replays-v5", profileIds: ["C01"],
      reportTypes: ["MAP", "SYNTHESIS"], maxCallCostMicros: 500_000, aggregateCostCapMicros: 1_000_000, outputRoot,
    } as const;
    const folder = path.join(outputRoot, settings.runId);
    const runFile = path.join(folder, "run.json");
    let sawCheckpoint = false;
    const run = await runPwrp71Qualification({ ...settings, now() {
      if (existsSync(runFile) && !existsSync(path.join(folder, "attempts.json"))) {
        const checkpoint = JSON.parse(readFileSync(runFile, "utf8"));
        assert.equal(checkpoint.status, "running");
        assert.equal(checkpoint.maxCallCostMicros, settings.maxCallCostMicros);
        assert.equal(checkpoint.aggregateCostCapMicros, settings.aggregateCostCapMicros);
        assert.deepEqual(checkpoint.results, []);
        sawCheckpoint = true;
      }
      return new Date();
    } });
    assert.equal(sawCheckpoint, true);
    assert.deepEqual(run.results.map(r => r.status), ["accepted", "blocked"]);
    const saved = path.join(folder, run.results[0].artifactFile!);
    const original = await readFile(saved, "utf8");
    const altered = JSON.parse(original);
    altered.draft = { text: "changed after review" };
    await writeFile(saved, JSON.stringify(altered));
    let sawRestart = false;
    const resumed = await runPwrp71Qualification({ ...settings, now() {
      const checkpoint = JSON.parse(readFileSync(runFile, "utf8"));
      assert.equal(checkpoint.status, "running");
      assert.equal(checkpoint.qualificationRunSha256, undefined);
      assert.equal(checkpoint.runFingerprint, run.runFingerprint);
      assert.equal(checkpoint.results.length, 2);
      sawRestart = true;
      return new Date();
    } });
    assert.equal(sawRestart, true);
    assert.match(resumed.qualificationRunSha256!, /^[a-f0-9]{64}$/u);
    assert.deepEqual(resumed.results.map(r => r.status), ["accepted", "blocked"]);
    assert.equal(await readFile(saved, "utf8"), original);
    await assert.rejects(runPwrp71Qualification({ ...settings, maxCallCostMicros: 600_000 }), /different source, fixture, report, model, or cost-cap pins/u);
  });
});

test("review preparation rebinds route-replays-v5 C01 outputs to their selected source packets", async () => {
  await withRoots(async (outputRoot) => {
    const run = await runPwrp71Qualification({
      runId: "offline-v5-c01-review-source",
      mode: "offline",
      fixtureSet: "route-replays-v5",
      profileIds: ["C01"],
      reportTypes: ["MAP", "IFS", "PV", "ATT", "SYNTHESIS"],
      costCapMicros: 1_000_000,
      outputRoot,
      workspaceRoot: process.cwd(),
    });
    const pending = await preparePwrp71PendingReviewPackage({ runId: run.runId, outputRoot, workspaceRoot: process.cwd() });

    assert.equal(run.fixtureSet, "route-replays-v5");
    assert.deepEqual(run.selectedReports, ["MAP", "IFS", "PV", "ATT", "SYNTHESIS"]);
    assert.match(run.sourcePins.fixtureSetSha256, /^[a-f0-9]{64}$/u);
    assert.equal(pending.fixtureSetSha256, run.sourcePins.fixtureSetSha256);
    assert.equal(pending.semanticCaseSetSha256, run.sourcePins.semanticCaseSetSha256);
    assert.ok(!pending.blockers.some((blocker) => /selected source packet is unavailable|packet digest differs from the completed run|no longer binds to its exact current source packet/u.test(blocker)), JSON.stringify(pending.blockers));
    assert.equal(pending.status, "not_eligible_for_review", "offline runs must never become human-review eligible");
    assert.equal(pending.approvalEligible, false);
    assert.ok(pending.semanticChecklist.every((item) => item.status === "pending"));
    assert.equal("reviewedBy" in pending, false);
    assert.equal("reviewedAt" in pending, false);

    const runFile = path.join(outputRoot, run.runId, "run.json");
    const original = await readFile(runFile, "utf8");
    const altered = JSON.parse(original) as { sourcePins: Record<string, unknown> };
    altered.sourcePins.fixtureSetSha256 = "f".repeat(64);
    await writeFile(runFile, `${JSON.stringify(altered, null, 2)}\n`, "utf8");
    const tampered = await preparePwrp71PendingReviewPackage({ runId: run.runId, outputRoot, workspaceRoot: process.cwd() });
    assert.ok(tampered.blockers.some((blocker) => /Selected fixture or semantic-case bindings differ/u.test(blocker)), JSON.stringify(tampered.blockers));
    assert.equal(tampered.approvalEligible, false);
  });
});
