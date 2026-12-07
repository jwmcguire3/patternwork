import { syntheticCompiledBindings } from "./helpers/pwrp71-lowlevel-bindings.ts";
import { structuralReviewFixture } from "../../lib/server/reports/qualification/review-fixture.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { loadPwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";
import { validatePwrp71Review } from "../../lib/server/reports/pwrp71-review.ts";
import { validatePwrp71ReportDraft } from "../../lib/server/reports/pwrp71-validation.ts";
import { PWQE51_RELEASE_IDENTITY } from "../../lib/question-engine/pwqe51-source.ts";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import { attachFormulation, digest, providerBoundaryFormulation, sealFormulation, writerView, type Binding, type Row } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import { compileFormulation } from "../../lib/server/reports/pwrp71-formulation-compiler.ts";
import { createStageChecker, presentationRulesDigest } from "../../lib/server/reports/pwrp71-formulation-integration.ts";
import { boundaryRulesDigest, createBoundaryRequest, sealBoundaryAdmission, type Crossing } from "../../lib/server/reports/pwrp71-boundary.ts";
import { preparePresentation, sealPresentation } from "../../lib/server/reports/pwrp71-presentation.ts";
import type { Pwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`).join(",")}}`;
}

function hash(value: unknown): string {
  return createHash("sha256").update(typeof value === "string" ? value : canonical(value)).digest("hex");
}

function packet(): JsonObject {
  const body: Record<string, unknown> = {
    format: "patternwork-router-evidence-v1", release_id: PWQE51_RELEASE_IDENTITY.questionRelease,
    snapshot_id: "snapshot-a", packet_id: "packet-a",
    source_binding: { question_release: PWQE51_RELEASE_IDENTITY.questionRelease, runtime_version: PWQE51_RELEASE_IDENTITY.routerVersion, source_sha256: PWQE51_RELEASE_IDENTITY.sourceSha256 },
    superseded_response_ids: [], invalidated_response_ids: [],
    observations: [{ id: "obs-1", response_id: "response-1", item_id: "D65", option_id: "D65.a", occurrence_id: "occ-1", step_id: "step-1", basis: "actual_recalled", person_id: null }],
    episodes: [{ id: "occ-1", basis: "actual_recalled", context: "work", distinct_from: [] }],
    steps: [{ id: "step-row-1", occurrence_id: "occ-1", step_id: "step-1", observation_ids: ["obs-1"] }],
    sequence_edges: [], target_resolutions: [], structural_evidence_summaries: [], missingness: [], corrections: [],
    referent_scopes: [], administration_provenance: [{ id: "admin-1", live_response_id: "response-1" }],
  };
  return { ...body, content_sha256: hash(body) } as JsonObject;
}

function draft(sourceRelease: string, packetValue: JsonObject, text = "A reported moment."): Record<string, unknown> {
  const p = packetValue as Record<string, unknown>;
  return {
    ...syntheticCompiledBindings,
    report_release: sourceRelease, release_id: p.release_id, snapshot_id: p.snapshot_id,
    evidence_sha256: p.content_sha256, report_type: "MAP", title: "A reported moment", title_claim_ids: [], content_status: "complete",
    sections: [{ id: "section-1", heading: "One moment", text, claim_ids: ["claim-1"] }],
    claims: [{ id: "claim-1", text, kind: "reported", constructs: [], scope: { level: "occurrence", occurrence_ids: ["occ-1"], person_ids: [], description: "One moment." },
      evidence_ids: ["obs-1"], counterevidence_ids: [], sequence_edge_ids: [], depends_on_claim_ids: [], support_basis: ["direct_report"], rationale: "Direct report.", remaining_uncertainty: [] }],
    name_registry: [], relationships: [], reflection_questions: [],
  };
}

const sourcePromise = loadPwrp71SourcePackage();

// This full transport fixture uses deterministic judgments, not semantic approval.
// Review validates the complete saved formulation and composition receipts.
function compiledFixture(source: Pwrp71SourcePackage, packetValue: JsonObject, text = "A reported moment.") {
  const value = draft(source.policy.release, packetValue, text);
  const binding: Binding = { report_type: "MAP", report_release: source.policy.release,
    release_id: String(value.release_id), snapshot_id: String(value.snapshot_id),
    evidence_sha256: String(value.evidence_sha256), analysis_sha256: digest("synthetic-review-analysis") };
  const claims = (value.claims as Row[]).map(({ evidence_ids, counterevidence_ids, scope, ...claim }) => ({
    ...claim, direct_evidence_ids: evidence_ids, direct_counterevidence_ids: counterevidence_ids,
    scope: { level: scope.level, description: scope.description },
  }));
  const authored = { claims, name_registry: [], relationships: [], exile_assessments: [], alternatives: [], layer_references: [],
    units: [{ id: "U1", kind: "mechanism", statement: text, applicability: "One reported moment.", claim_ids: ["claim-1"], entity_ids: [], importance: "core", delivery: "develop" }],
    selected_unit_ids: ["U1"], central_tensions: [] };
  const envelope = sealFormulation(compileFormulation(authored, packetValue, binding), binding, source.manifestSha256);
  const check = createStageChecker(source, packetValue);
  assert.deepEqual(check("formulation", envelope.authored_formulation, "authored"), []);
  assert.deepEqual(check("formulation", envelope.formulation), []);
  const view = writerView(envelope.formulation);
  const privateForm = providerBoundaryFormulation(envelope);
  function admission(crossing: Crossing, candidate: Row) {
    const request = createBoundaryRequest({ crossing, source_sha256: digest(packetValue),
      evidence_sha256: binding.evidence_sha256, analysis_sha256: binding.analysis_sha256,
      formulation_sha256: digest(privateForm), rules_sha256: boundaryRulesDigest() }, packetValue, privateForm, candidate);
    return sealBoundaryAdmission(request, { inspected_input_sha256: request.inspected_input_sha256, verdict: "accept",
      coverage: request.inventory.map(item => ({ ...item, status: "reader_meaning" })), issues: [] }, `synthetic-review-${crossing}`);
  }
  const planner = admission("planner", { writer_view: view });
  const plan = preparePresentation({ portrait_account: { text: "Describe one reported moment.", unit_ids: ["U1"] },
    movements: [{ reader_gain: "Understand the reported response.", approach: "Describe the moment directly.", unit_ids: ["U1"] }], formulation_requests: [] });
  const presentation = sealPresentation(plan, { formulation_sha256: envelope.content_sha256, writer_view_sha256: digest(view),
    input_sha256: planner.candidate_sha256, presentation_rules_sha256: presentationRulesDigest(source, "MAP"), planner_admission_sha256: planner.content_sha256 });
  const writer = admission("writer", { writer_view: view, presentation_brief: plan });
  Object.assign(value, { formulation_sha256: envelope.content_sha256, presentation_sha256: presentation.content_sha256, writer_admission_sha256: writer.content_sha256 });
  const result = validatePwrp71ReportDraft({ value, reportType: "MAP", snapshotId: "snapshot-a", packet: packetValue, source });
  assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.issues));
  if (!result.ok) throw new Error("Test fixture report draft failed structural validation.");
  return attachFormulation(result.value, envelope, presentation, { planner, writer });
}

async function acceptedInputs() {
  const source = await sourcePromise;
  const currentPacket = packet();
  const artifact = compiledFixture(source, currentPacket);
  const review = structuralReviewFixture({source,packet:currentPacket,draft:artifact.draft});

  return { source, packet: currentPacket, artifact, review };
}

test("returns a structural receipt bound to the exact draft artifact and packet", async () => {
  const input = await acceptedInputs();
  const result = validatePwrp71Review({ ...input, value: input.review });
  assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.issues));
  if (!result.ok) return;
  assert.equal(result.value.receipt_type, "pwrp71_structural_review_receipt");
  assert.equal(result.value.report_id, input.artifact.report_id);
  assert.equal(result.value.reviewed_draft_sha256, hash(input.artifact.draft));
  assert.equal(result.value.verdict, "accept");
});

test("rejects a review after draft repair changes the canonical draft digest", async () => {
  const input = await acceptedInputs();
  const repaired = compiledFixture(input.source, input.packet, "The revised report moment.");
  const result = validatePwrp71Review({ ...input, artifact: repaired, value: input.review });
  assert.equal(result.ok, false);
  if (!result.ok) assert(result.issues.some((entry) => entry.code === "review_binding"));
});

test("rejects mismatched source, packet, and forged reviewer references", async () => {
  const input = await acceptedInputs();
  const forged = structuredClone(input.review) as Record<string, unknown>;
  forged.issues = [{ id: "issue-1", category: "overreach", claim_ids: ["not-a-claim"], section_ids: [], name_ids: [], relationship_ids: [], evidence_ids: ["not-observation"], reason: "Fixture.", requested_change: "Revise.",
    repair_owner: "formulation", material_state: "incorrect_formulation", unit_ids: [], editorial_dimensions: [], reader_impact: "" }];
  forged.verdict = "revise";
  forged.revision_target = "formulation";
  const refs = validatePwrp71Review({ ...input, value: forged });
  assert.equal(refs.ok, false);
  if (!refs.ok) assert(refs.issues.some((entry) => entry.code === "review_reference"), JSON.stringify(refs.issues));

  const otherPacket = structuredClone(input.packet) as Record<string, unknown>;
  otherPacket.snapshot_id = "snapshot-b";
  delete otherPacket.content_sha256;
  otherPacket.content_sha256 = hash(otherPacket);
  const packetResult = validatePwrp71Review({ ...input, packet: otherPacket as JsonObject, value: input.review });
  assert.equal(packetResult.ok, false);

  const wrongSource = { ...input.source, manifestSha256: "0".repeat(64) as typeof input.source.manifestSha256 };
  const sourceResult = validatePwrp71Review({ ...input, source: wrongSource, value: input.review });
  assert.equal(sourceResult.ok, false);
});
