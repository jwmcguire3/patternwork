import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import { digest } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import { validatePwrp71Review } from "../../lib/server/reports/pwrp71-review.ts";
import { structuralReviewFixture } from "../../lib/server/reports/qualification/review-fixture.ts";
import { sourceArtifactFixture, sourceWorkflowFixture, type Row } from "./helpers/v105-source-fixtures.ts";

async function acceptedInputs() {
  const fixture = await sourceWorkflowFixture("MAP");
  const source = fixture.reportSource;
  const packet = fixture.packet;
  const artifact = sourceArtifactFixture({ source, packet });
  const review = structuralReviewFixture({ source, packet, artifact });
  return { source, packet, artifact, review };
}

test("returns a structural receipt bound to the exact manuscript, annotation, draft, and packet", async () => {
  const input = await acceptedInputs();
  const result = validatePwrp71Review({ ...input, value: input.review });
  assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.issues));
  if (!result.ok) return;
  assert.equal(result.value.receipt_type, "pwrp71_structural_review_receipt");
  assert.equal(result.value.report_id, input.artifact.report_id);
  assert.equal(result.value.reviewed_draft_sha256, digest(input.artifact.draft));
  assert.equal(result.value.reviewed_manuscript_sha256, createHash("sha256").update(String(input.artifact.draft.manuscript)).digest("hex"));
  assert.equal(result.value.reviewed_source_annotation_sha256, input.artifact.draft.source_annotation_sha256);
  assert.equal(result.value.verdict, "accept");
});

test("rejects a review after manuscript or annotation repair changes its exact binding", async () => {
  const input = await acceptedInputs();
  for (const repaired of [
    sourceArtifactFixture({ ...input, manuscript: String(input.artifact.draft.manuscript) + "\nA revised passage.\n" }),
    sourceArtifactFixture({ ...input, authored: { ...(input.artifact.source_annotation as Row).authored,
      claims: (input.artifact.source_annotation as Row).authored.claims.map((claim: Row) => ({ ...claim, rationale: "A repaired private attribution." })) } }),
  ]) {
    const result = validatePwrp71Review({ ...input, artifact: repaired, value: input.review });
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(result.issues.some(entry => entry.code === "review_binding"), JSON.stringify(result.issues));
  }
});

test("rejects mismatched source, packet, and forged reviewer references", async () => {
  const input = await acceptedInputs();
  const forged = structuredClone(input.review);
  forged.issues = [{ id: "issue-1", disposition: "blocking", category: "fidelity", owner: "manuscript", anchor_ids: ["not-an-anchor"], evidence_ids: ["not-observation"],
    problem: "The reported response has changed.", reader_impact: "The reader receives an unsupported account.", requested_change: "Restore the reported response." }];
  forged.verdict = "revise";
  forged.revision_target = "manuscript";
  const refs = validatePwrp71Review({ ...input, value: forged });
  assert.equal(refs.ok, false);
  if (!refs.ok) assert.ok(refs.issues.some(entry => entry.code === "review_reference"), JSON.stringify(refs.issues));

  const otherPacket = structuredClone(input.packet);
  otherPacket.snapshot_id = "snapshot-b";
  delete otherPacket.content_sha256;
  otherPacket.content_sha256 = digest(otherPacket);
  assert.equal(validatePwrp71Review({ ...input, packet: otherPacket as JsonObject, value: input.review }).ok, false);
  const wrongSource = { ...input.source, manifestSha256: "0".repeat(64) as typeof input.source.manifestSha256 };
  assert.equal(validatePwrp71Review({ ...input, source: wrongSource, value: input.review }).ok, false);
});
