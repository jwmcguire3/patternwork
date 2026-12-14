import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { digest } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import { beginSourcePrecisionCorrection, issueSourcePrecisionCorrectionSeed } from "../../lib/server/reports/pwrp71-source-precision-correction.ts";
import { loadPwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";
import { loadAcceptedAttPrecisionCorrection } from "../../scripts/report-dev/accepted-att-precision-correction.ts";
import type { Row } from "./helpers/pwrp71-source-fixture.ts";

const HISTORICAL_BASELINE_MANIFEST: string = "c25e6003c8a80d25fe31fd9053cca42134abd6def5c89bda78e4b7ef29ad6026";

// Portable route coverage lives in pwrp71-source-precision-correction.test.ts.
// This check additionally qualifies the exact locally retained historical baseline.
test("V121 ATT correction requires its qualified current manifest and preserves the full historical checks", {
  skip: !existsSync(".codex-temp/v121-att-acceptance.json"),
}, async () => {
  const directory = ".report-dev/ellis-att-reconstruction-v121-20261210";
  const json = async (name: string): Promise<Row> => JSON.parse(await readFile(`${directory}/${name}`, "utf8"));
  const sourceInput = await json("source-input.json"), reconstruction = await json("reconstruction-receipt.json");
  const request = JSON.parse(await readFile(".report-dev/ellis-report-suite-v119-20261208/reports/ATT/calls/02/request.json", "utf8"));
  const data = JSON.parse(request.prompt.slice(request.prompt.lastIndexOf("\n\n") + 2));
  const input = { episodeId: "actual-v121-att-offline-validation", source: await loadPwrp71SourcePackage(),
    packet: sourceInput.packet, sourceRecord: sourceInput.record, canonicalSource: data.source, acceptedLayers: {} };
  if (input.source.manifestSha256 !== HISTORICAL_BASELINE_MANIFEST) {
    await assert.rejects(loadAcceptedAttPrecisionCorrection(input),
      (error: unknown) => error instanceof assert.AssertionError
        && error.actual === input.source.manifestSha256
        && error.expected === HISTORICAL_BASELINE_MANIFEST
        && error.operator === "strictEqual",
      "Historical V121 evidence must fail specifically at its current-manifest qualification.");
    return;
  }
  const { seed, compatibility } = await loadAcceptedAttPrecisionCorrection(input);
  assert.deepEqual(seed.baselineArtifact, await json("artifact.json"));
  assert.deepEqual(seed.baselineReceipt, await json("final-review-receipt.json"));
  assert.deepEqual(seed.baselineReceipt.review.issues, (await json("review.json")).issues);
  assert.equal(seed.baselineReviewAttemptId, `${reconstruction.invocation}:ATT:review:codex-cli-sol-xhigh:attempt-3`);
  assert.equal(seed.baselineArtifact.source_manifest_sha256, "fec24d7b0be779359aaccb18d63fac52c5553bbcacfd03513ee54867ed49da48");
  assert.equal(reconstruction.originalAttBoundaryStatus, "failed");
  assert.equal(compatibility.kind, "qualified_v121_att_source_compatible");
  assert.equal(compatibility.historical_att_failure_preserved, true);
  assert.equal(compatibility.current_baseline_acceptance_created, false);
  assert.equal(compatibility.current_wrapper_retained, false);
  const context = { ...input, reportType: "ATT" as const };
  assert.equal(beginSourcePrecisionCorrection(structuredClone(seed), context).ok, false);
  assert.equal(beginSourcePrecisionCorrection(seed, context).ok, true);
  assert.equal(beginSourcePrecisionCorrection(seed, context).ok, false);

  await assert.rejects(loadAcceptedAttPrecisionCorrection({ ...input, packet: { ...input.packet, snapshot_id: "changed" } }));
  await assert.rejects(loadAcceptedAttPrecisionCorrection({ ...input, sourceRecord: { ...input.sourceRecord, situations: [] } }));
  await assert.rejects(loadAcceptedAttPrecisionCorrection({ ...input, canonicalSource: {} }));
  await assert.rejects(loadAcceptedAttPrecisionCorrection({ ...input, acceptedLayers: { IFS: {} } }));
  for (const remove of [false, true]) {
    const forged = structuredClone(seed.baselineReceipt);
    if (remove) (forged.review.issues as Row[]).pop();
    else (forged.review.issues as Row[])[0].requested_change = "Different criticism with self-consistent hashes.";
    (forged as Row).review_sha256 = digest(forged.review);
    assert.throws(() => issueSourcePrecisionCorrectionSeed({ ...context, episodeId: `forged-att-${remove}`,
      baselineArtifact: seed.baselineArtifact, baselineReceipt: forged, baselineReviewAttemptId: seed.baselineReviewAttemptId,
      baselineRunBindingSha256: seed.baselineRunBindingSha256, compatibility }),
    remove ? /every original precision note/u : /exact qualified acceptance/u);
  }
});
