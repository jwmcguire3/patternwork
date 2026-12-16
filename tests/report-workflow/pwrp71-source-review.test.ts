import assert from "node:assert/strict";
import test from "node:test";
import { PWQE51_RELEASE_IDENTITY } from "../../lib/question-engine/pwqe51-source.ts";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import { digest } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import { preparePwrp71Review, validatePwrp71Review } from "../../lib/server/reports/pwrp71-review.ts";
import { annotationRulesDigest, compileSourceAnnotation } from "../../lib/server/reports/pwrp71-source-annotation.ts";
import { sourceRepairBrief, sourceReviewCorrectionIssues } from "../../lib/server/reports/pwrp71-source-review.ts";
import { loadPwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";

const manuscript = "# A moment at work\n\n## Time to pause\n\nYou called this the Pause.\n";
const evidenceId = "obs-1";

function rawPacket(): JsonObject {
  const body: JsonObject = {
    format: "patternwork-router-evidence-v1", release_id: PWQE51_RELEASE_IDENTITY.questionRelease,
    snapshot_id: "snapshot-a", packet_id: "packet-a",
    source_binding: { question_release: PWQE51_RELEASE_IDENTITY.questionRelease, runtime_version: PWQE51_RELEASE_IDENTITY.routerVersion, source_sha256: PWQE51_RELEASE_IDENTITY.sourceSha256 },
    superseded_response_ids: [], invalidated_response_ids: [],
    observations: [{ id: evidenceId, response_id: "response-1", item_id: "D65", option_id: "D65.a", occurrence_id: "occ-1", step_id: "step-1", basis: "remembered_expectation", person_id: null }],
    episodes: [{ id: "occ-1", basis: "actual_recalled", context: "work", distinct_from: [] }],
    steps: [{ id: "step-row-1", occurrence_id: "occ-1", step_id: "step-1", observation_ids: [evidenceId] }],
    sequence_edges: [], target_resolutions: [], structural_evidence_summaries: [], missingness: [{ status: "unanswered" }], corrections: [],
    referent_scopes: [], administration_provenance: [{ id: "admin-1", live_response_id: "response-1" }],
  };
  return { ...body, content_sha256: digest(body) };
}

function annotation(label = true): JsonObject {
  return {
    claims: [{ id: "claim-1", text: "There was room for a pause.", kind: "reported", constructs: [],
      scope: { level: "occurrence", description: "In this work situation." },
      direct_evidence_ids: [evidenceId], direct_counterevidence_ids: [], sequence_edge_ids: [], depends_on_claim_ids: [],
      support_basis: ["direct_report"], rationale: "A direct answer about that moment.", remaining_uncertainty: [] }],
    name_registry: label ? [{ name_id: "label-1", name: "Pause", entity_kind: "ifs_part", role: "protective_part", author_generated: true, supporting_claim_ids: ["claim-1"] }] : [],
    relationships: [], exile_assessments: [], passage_links: [{ anchor_id: "paragraph-1", claim_ids: ["claim-1"] }],
  };
}

const quality = { source_fidelity: "adequate", richness: "adequate", prose: "adequate" };
const acceptance = { proposed_manuscript: null, verdict: "accept", revision_target: "none", issues: [], summary: "The manuscript carries the reported experience.", quality_assessment: quality };
const criticism = { id: "concern-1", disposition: "blocking", category: "fidelity", owner: "manuscript", anchor_ids: ["paragraph-1"], evidence_ids: [evidenceId],
  problem: "The portrait suggests the person coined the label.", reader_impact: "A reader could attribute the wording to the person.", requested_change: "Present the label as a portrait device." };
const revision = { ...acceptance, verdict: "revise", revision_target: "manuscript", issues: [criticism], quality_assessment: { ...quality, source_fidelity: "revise" } };

async function fixture() {
  const source = await loadPwrp71SourcePackage();
  const packet = rawPacket();
  const canonicalSource: JsonObject = { ...packet, authored_question_context: { observations: [{ evidence_id: evidenceId, occurrence_id: "occ-1", capture: "expectation", prompt: "What did you expect at the time?", option_text: "I expected room to pause." }] } };
  const sourceRecord: JsonObject = { situations: [{ answers: [{ question: "What did you expect at the time?", answer: "I expected room to pause." }] }] };
  return { source, packet, canonicalSource, sourceRecord };
}

function compile(input: Awaited<ReturnType<typeof fixture>>, authored = annotation(), attemptId = "annotator-1", text = manuscript) {
  const result = compileSourceAnnotation({ reportType: "IFS", ...input, manuscript: text, authored, attemptId, authorAttemptId: "writer-1", annotationRulesSha256: annotationRulesDigest(input.source, "IFS") });
  assert.equal(result.ok, true, JSON.stringify(result.issues));
  if (!result.ok) throw new Error("Invalid annotation fixture.");
  return result.value;
}

test("IFS review receipt binds to the exact manuscript, draft, annotation and evidence", async () => {
  const input = await fixture();
  const artifact = compile(input);
  const value = preparePwrp71Review(acceptance, artifact, input.packet, input.source);
  const reviewed = validatePwrp71Review({ ...input, artifact, value });
  assert.equal(reviewed.ok, true, JSON.stringify(reviewed.issues));
  if (!reviewed.ok) return;
  assert.equal(reviewed.value.reviewed_draft_sha256, digest(artifact.draft));
  assert.equal(reviewed.value.reviewed_source_annotation_sha256, (artifact.source_annotation as JsonObject).content_sha256);
  assert.equal(reviewed.value.reviewed_manuscript_sha256, (artifact.source_annotation as JsonObject).manuscript_sha256);
  for (const newer of [compile(input, annotation(), "annotator-2"), compile(input, annotation(), "annotator-3", `${manuscript}\n`)]) {
    const result = validatePwrp71Review({ ...input, artifact: newer, value });
    assert.equal(result.ok, false);
    assert.ok(result.issues.some(row => row.code === "review_binding"));
  }
  const forged = structuredClone(artifact);
  (forged.source_annotation as JsonObject).manuscript_sha256 = "0".repeat(64);
  assert.equal(validatePwrp71Review({ ...input, artifact: forged, value }).ok, false);
});

test("only the grades may change when reconciling an explicit acceptance with corrections", async () => {
  const finding = { ...criticism, disposition: "correction" };
  const after = { ...acceptance, issues: [finding], proposed_manuscript: "Exact edition" };
  const before = { ...after, quality_assessment: revision.quality_assessment };
  const input = await fixture();
  const artifact = compile(input);
  const check = (raw: JsonObject) => validatePwrp71Review({ ...input, artifact, value: preparePwrp71Review(raw, artifact, input.packet, input.source) });
  assert.equal(check(before).ok, false);
  assert.equal(check(after).ok, true);
  assert.deepEqual(sourceReviewCorrectionIssues(before, after), []);
  for (const changed of [
    { ...after, issues: [] }, { ...after, issues: [{ ...finding, evidence_ids: [] }] },
    { ...after, issues: [{ ...finding, problem: "Different." }] },
    { ...after, summary: "Different." }, { ...after, proposed_manuscript: "Different." },
    { ...after, issues: [{ ...finding, disposition: "precision_note" }] },
  ]) assert.ok(sourceReviewCorrectionIssues(before, changed).some(row => row.code === "review_correction_cannot_accept"));
  assert.ok(sourceReviewCorrectionIssues(revision, after).some(row => row.code === "review_correction_cannot_accept"));
  assert.ok(sourceReviewCorrectionIssues({ ...before, issues: [] }, { ...after, issues: [] }).length);
});

test("review requires real locations and preserves criticism through formatting correction", async () => {
  const input = await fixture();
  const artifact = compile(input);
  const check = (raw: JsonObject) => validatePwrp71Review({ ...input, artifact, value: preparePwrp71Review(raw, artifact, input.packet, input.source) });
  const badReferences = { ...revision, issues: [{ ...criticism, anchor_ids: ["unknown-passage"], evidence_ids: ["unknown-answer"] }] };
  assert.equal(check(badReferences).ok, false);
  assert.equal(check(revision).ok, true);
  assert.deepEqual(sourceReviewCorrectionIssues(badReferences, revision), []);
  assert.ok(sourceReviewCorrectionIssues(badReferences, acceptance).some(row => row.code === "review_correction_cannot_accept"));
  const sameIdDifferentCriticism = { ...revision, issues: [{ ...criticism, problem: "A different objection." }] };
  assert.ok(sourceReviewCorrectionIssues(badReferences, sameIdDifferentCriticism).some(row => row.code === "review_criticism_lost"));
  const omitted = { ...revision, issues: [{ ...criticism, category: "omission", anchor_ids: [] }] };
  assert.equal(check(omitted).ok, true);
  assert.equal(check({ ...omitted, issues: [{ ...omitted.issues[0], evidence_ids: [] }] }).ok, false);
});

test("writer brief projects exact prose and answer meaning without annotation details", async () => {
  const input = await fixture();
  const artifact = compile(input);
  const brief = sourceRepairBrief(revision, artifact, input.canonicalSource);
  assert.deepEqual(brief, { problems: [{ passages: ["You called this the Pause."], problem: criticism.problem, reader_impact: criticism.reader_impact, requested_change: criticism.requested_change,
    answer_excerpts: [{ question: "What did you expect at the time?", answer: "I expected room to pause.", context: "work", basis: "remembered_expectation", kind: "expectation" }] }] });
});
