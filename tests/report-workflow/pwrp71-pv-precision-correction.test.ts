import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { digest } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import { beginSourcePrecisionCorrection, issueSourcePrecisionCorrectionSeed } from "../../lib/server/reports/pwrp71-source-precision-correction.ts";
import { loadPwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";
import { validatePwrp71ReportDraft } from "../../lib/server/reports/pwrp71-validation.ts";
import { loadAcceptedPvPrecisionCorrection } from "../../scripts/report-dev/accepted-pv-precision-correction.ts";
import { sourceFixture, type Row } from "./helpers/pwrp71-source-fixture.ts";

const HISTORICAL_BASELINE_MANIFEST: string = "c25e6003c8a80d25fe31fd9053cca42134abd6def5c89bda78e4b7ef29ad6026";

test("ordinary validation still rejects a source package with a historical manifest", async () => {
  const value = await sourceFixture("PV");
  const historicalSource = { ...value.reportSource, manifestSha256: "fec24d7b0be779359aaccb18d63fac52c5553bbcacfd03513ee54867ed49da48" };
  const checked = validatePwrp71ReportDraft({ value: {}, reportType: "PV", snapshotId: String(value.packet.snapshot_id), packet: value.packet,
    source: historicalSource as typeof value.reportSource });
  assert.equal(checked.ok, false);
  assert.ok(checked.issues.some(issue => issue.code === "report_source_binding"));
});

// This archive qualification is intentionally separate from portable fixture coverage.
// The ordinary contract tests exercise PV correction without local run artifacts.
test("V119 PV correction requires its qualified current manifest and preserves the full historical checks", {
  skip: !existsSync(".codex-temp/v119-root-terminal-disposition.json"),
}, async () => {
  const directory = ".report-dev/ellis-report-suite-v119-20261208/reports/PV";
  const json = async (name: string): Promise<Row> => JSON.parse(await readFile(`${directory}/${name}`, "utf8"));
  const sourceInput = await json("source-input.json"), annotationRequest = await json("calls/02/request.json");
  const originalData = JSON.parse(annotationRequest.prompt.slice(annotationRequest.prompt.lastIndexOf("\n\n") + 2));
  const source = await loadPwrp71SourcePackage();
  const input = { episodeId: "actual-v119-pv-offline-validation", source, packet: sourceInput.packet,
    sourceRecord: sourceInput.record, canonicalSource: originalData.source, acceptedLayers: {} };
  if (input.source.manifestSha256 !== HISTORICAL_BASELINE_MANIFEST) {
    await assert.rejects(loadAcceptedPvPrecisionCorrection(input),
      (error: unknown) => error instanceof assert.AssertionError
        && error.actual === input.source.manifestSha256
        && error.expected === HISTORICAL_BASELINE_MANIFEST
        && error.operator === "strictEqual",
      "Historical V119 evidence must fail specifically at its current-manifest qualification.");
    return;
  }
  const { seed, compatibility } = await loadAcceptedPvPrecisionCorrection(input);
  assert.deepEqual(seed.baselineReceipt, await json("final-review-receipt.json"));
  assert.deepEqual(seed.baselineArtifact, await json("artifact.json"));
  assert.deepEqual(seed.baselineReceipt.review.issues, (await json("review.json")).issues);
  assert.equal(compatibility.current_baseline_acceptance_created, false);
  assert.equal(compatibility.historical_att_failure_preserved, true);
  assert.equal(compatibility.current_wrapper_retained, false);
  assert.equal(seed.baselineArtifact.source_manifest_sha256, "fec24d7b0be779359aaccb18d63fac52c5553bbcacfd03513ee54867ed49da48");
  const context = { ...input, reportType: "PV" as const };
  assert.equal(beginSourcePrecisionCorrection(seed, context).ok, true);
  assert.equal(beginSourcePrecisionCorrection(seed, context).ok, false, "an episode cannot be consumed twice");

  await assert.rejects(loadAcceptedPvPrecisionCorrection({ ...input, packet: { ...input.packet, snapshot_id: "changed" } }), /historically accepted evidence/u);
  await assert.rejects(loadAcceptedPvPrecisionCorrection({ ...input, sourceRecord: { ...input.sourceRecord, situations: [] } }), /complete answers/u);
  await assert.rejects(loadAcceptedPvPrecisionCorrection({ ...input, acceptedLayers: { IFS: {} } }));

  for (const remove of [false, true]) {
    const forged = structuredClone(seed.baselineReceipt);
    if (remove) (forged.review.issues as Row[]).pop();
    else (forged.review.issues as Row[])[0].requested_change = "Different criticism with self-consistent hashes.";
    (forged as Row).review_sha256 = digest(forged.review);
    assert.throws(() => issueSourcePrecisionCorrectionSeed({ ...context, episodeId: `forged-pv-${remove}`,
      baselineArtifact: seed.baselineArtifact, baselineReceipt: forged, baselineReviewAttemptId: seed.baselineReviewAttemptId,
      baselineRunBindingSha256: seed.baselineRunBindingSha256, compatibility }),
    remove ? /every original precision note/u : /exact qualified acceptance/u);
  }
});
