import { structuralReviewFixture } from "../../lib/server/reports/qualification/review-fixture.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { loadPwqe51SourcePackage } from "../../lib/question-engine/pwqe51-source.ts";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import { UNQUALIFIED_MOCK_MODEL_POLICY } from "../../lib/server/openrouter/policy.ts";
import type { OpenRouterGenerationRequest, OpenRouterTransport, OpenRouterUsage, ProviderPrivacyIdentityContext } from "../../lib/server/openrouter/types.ts";
import { preparePwrp71Request } from "../../lib/server/reports/pwrp71-adapter.ts";
import { generateCanonicalReport, type GenerateCanonicalReportOptions } from "../../lib/server/reports/generator.ts";
import { reviewAuthoringSchema, validatePwrp71Review } from "../../lib/server/reports/pwrp71-review.ts";
import { derivePwrp71Citations } from "../../lib/server/reports/pwrp71-citation-derivation.ts";
import { loadPwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";
import type { Pwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";
import { FileQualificationAttemptStore, JournaledPwrp71Transport } from "../../lib/server/reports/qualification/attempt-store.ts";
import { maximumQuotedCallCostMicros } from "../../lib/server/openrouter/qualification-budget.ts";
import { REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT } from "../../lib/server/openrouter/privacy-boundary.ts";

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(",")}}`;
}

function hash(value: unknown): string {
  return createHash("sha256").update(typeof value === "string" ? value : canonical(value), "utf8").digest("hex");
}

const usage: OpenRouterUsage = {
  generationId: "pwrp71-test-generation", inputTokens: 1, outputTokens: 1, reasoningTokens: 0,
  totalTokens: 2, costMicros: 0, currency: "USD", model: "offline/mock",
};

async function fixture(reportType: "MAP" | "IFS" = "MAP") {
  const questionSource = await loadPwqe51SourcePackage();
  const reportSource = await loadPwrp71SourcePackage();
  const question = questionSource.questionBank.items.find((item) => item.id === "D65")!;
  const option = question.options[0];
  const responseId = "response-1";
  const occurrenceId = "occurrence-1";
  const observationId = `O${hash([responseId, option.id]).slice(0, 20)}`;
  const observation = {
    id: observationId, response_id: responseId, administration_id: "admin-1", item_id: question.id,
    option_id: option.id, variant: "base", text: option.text, displayed_text: option.text,
    reported_value: option.reported_value, capture: "self_stance", occurrence_id: occurrenceId,
    step_id: "first", basis: "actual_recalled", mode: "single", dependence_group: occurrenceId,
    selection_reason: "server-selected authored question", source_version: question.version,
    person_id: null, signals: option.candidate_signals ?? [],
  };
  const packet: Record<string, unknown> = {
    format: "patternwork-router-evidence-v1", release_id: questionSource.manifest.source_binding.question_release,
    snapshot_id: "snapshot-1", packet_id: "packet-1", source_binding: { ...questionSource.manifest.source_binding },
    superseded_response_ids: [], invalidated_response_ids: [],
    assessment_scope: {
      recall_window: "Per-question respondent recall.", report_language: "en", phase: "deepening",
      interpretation_authority: "Retrospective self-report.", evidence_basis: "Respondent-selected authored options.", completion_reason: null,
      readiness: {
        mapping_coverage_complete: false, normal_mapping_ready: true, applicable_pending_items: [], offered_mapping_items: [],
        actual_occurrence_ids: [occurrenceId], sampled_contexts: ["work"], closed_coverage: {}, usable_actual_occurrences: 1,
        unresolved_bindings: 0, administrations: 1, mapping_administrations: 0, decisions: 1, controls: 0,
        interpretive_quota: null, report_readiness: "scoped_evidence_available",
      },
    },
    observations: [observation],
    episodes: [{ id: occurrenceId, family: "work", context: "work", root_item_id: "M01", basis: "actual_recalled", status: "actual_recalled", recall_window: "recent", person_id: null, role: null, topic: null, linked_from: null, distinct_from: [], outside_window: false }],
    steps: [{ id: "step-row-1", occurrence_id: occurrenceId, step_id: "first", observation_ids: [observationId] }],
    sequence_edges: [], target_resolutions: [], structural_evidence_summaries: [], supported_alternatives: [],
    counterexamples: [], secure_capacity_examples: [], missingness: [], corrections: [], unresolved_bindings: [],
    referent_scopes: [], context_comparisons: [], reported_context_controls: [], interpretation_disputes: [], open_questions: [],
    administration_provenance: [{ id: "admin-1", item_id: question.id, variant: "base", occurrence_id: occurrenceId, phase: "deepening", selection_reason: "server-selected authored question", option_order: [option.id], live_response_id: responseId }],
  };
  packet.content_sha256 = hash(packet);
  const prepared = preparePwrp71Request({ packet: packet as JsonObject, reportType, questionSource, reportSource });
  if (prepared.ok === false) throw new Error(JSON.stringify(prepared.issues));
  const draft: JsonObject = {
    report_release: reportSource.policy.release,
    release_id: String(packet.release_id),
    snapshot_id: String(packet.snapshot_id),
    evidence_sha256: String(packet.content_sha256),
    report_type: reportType,
    title: "A reported moment",
    title_claim_ids: [],
    content_status: "complete",
    sections: [{ id: "section-1", heading: "One moment", text: "The response was noticed.", claim_ids: ["claim-1"] }],
    claims: [{
      id: "claim-1", text: "The response was noticed.", kind: "reported", constructs: [],
      scope: { level: "occurrence", occurrence_ids: [occurrenceId], person_ids: [], description: "One recalled moment." },
      evidence_ids: [observationId], counterevidence_ids: [], sequence_edge_ids: [], depends_on_claim_ids: [],
      support_basis: ["direct_report"], rationale: "Direct observation.", remaining_uncertainty: [],
    }],
    name_registry: [], relationships: [], reflection_questions: [],
  };
  return { questionSource, reportSource, packet: packet as JsonObject, request: prepared.value, draft };
}

// Deterministic fixtures exercise dispatch and binding contracts, not semantic quality.
type Row = Record<string, any>;
type Fixture = Awaited<ReturnType<typeof fixture>>;
const requestData = (request: OpenRouterGenerationRequest): Row => JSON.parse(request.prompt.slice(request.prompt.lastIndexOf("\n\n") + 2));
function formulation(value: Fixture): JsonObject {
  const claim = structuredClone((value.draft.claims as JsonObject[])[0]) as Row;
  claim.direct_evidence_ids = claim.evidence_ids;
  claim.direct_counterevidence_ids = claim.counterevidence_ids;
  delete claim.evidence_ids; delete claim.counterevidence_ids;
  delete claim.scope.occurrence_ids; delete claim.scope.person_ids;
  return { claims: [claim], name_registry: [], relationships: [],
    units: [{ id: "U1", kind: "pattern", statement: "A response was noticed in a recalled moment.",
      applicability: "In the recalled work situation.", claim_ids: ["claim-1"], entity_ids: [], importance: "core", delivery: "develop" }],
    central_tensions: [], selected_unit_ids: ["U1"], exile_assessments: [], alternatives: [], layer_references: [] };
}
function narrative(text = "The response was noticed."): JsonObject {
  return { title: "A reported moment", title_unit_ids: ["U1"], formulation_requests: [],
    sections: [{ id: "section-1", heading: "One moment", paragraphs: [{ text, unit_ids: ["U1"] }] }] };
}
function review(value: Fixture, data: Row, verdict: "accept" | "revise" = "accept"): JsonObject {
  const output = structuralReviewFixture({draft: data.draft, packet: value.packet, source: value.reportSource, verdict,
    issues: verdict === "accept" ? [] : [{ id: "issue-1", category: "voice", claim_ids: [], section_ids: ["section-1"],
      name_ids: [], relationship_ids: [], evidence_ids: [], reason: "The central meaning needs development.",
      requested_change: "Develop the supplied distinction within its reported scope.", repair_owner: "narrative",
      material_state: "available_in_writer_view", unit_ids: ["U1"], editorial_dimensions: ["psychological_development"],
      reader_impact: "The reader cannot understand the approved mechanism from the undeveloped paragraph." }] }) as Row;
  output.reviewed_formulation_sha256 = data.reviewed_formulation_sha256;
  output.revision_target = verdict === "accept" ? "none" : "narrative";
  output.narrative_tasks = verdict === "accept" ? [] : [{ issue_ids: ["issue-1"], action: "develop_logic", section_ids: ["section-1"],
    unit_ids: ["U1"], passages: [{anchor_id: "s1:p1"}], problem: "The supplied meaning is not developed.",
    edit_instruction: "Develop noticing the response within the recalled situation.",
    meaning_basis: [{unit_id: "U1", field: "statement"}, {unit_id: "U1", field: "applicability"}] }];
  const dimensions = ["recognizable_opening", "distinctive_throughline", "human_names", "psychological_development", "emotional_specificity", "cumulative_structure", "plain_language", "nonrepetition", "grounded_possibility"];
  output.editorial_assessment = Object.fromEntries(dimensions.map(dimension => [dimension, {
    status: dimension === "human_names" ? "not_applicable" : "pass", repair_owner: "none",
    anchors: [{anchor_id: "s1:p1"}], rationale: "Deterministic contract fixture." }]));
  if (verdict === "revise") output.editorial_assessment.psychological_development = {
    ...output.editorial_assessment.psychological_development, status: "revise", repair_owner: "narrative" };
  return output as JsonObject;
}
function respond(value: Fixture, request: OpenRouterGenerationRequest): JsonObject {
  const data = requestData(request);
  if (request.schemaName.endsWith("_formulation_7")) return formulation(value);
  if (request.schemaName.endsWith("_boundary_1")) return { inspected_input_sha256: data.inspected_input_sha256, verdict: "accept",
    coverage: data.inventory.map((item: Row) => ({...item, status: item.path.startsWith("$/presentation_brief/") ? "editorial_guidance" : "reader_meaning"})), issues: [] };
  if (request.schemaName.endsWith("_presentation_2")) return {
    portrait_account: {text: "A response was noticed within the recalled work situation.", unit_ids: ["U1"]},
    movements: [{reader_gain: "Recognize the reported response.", approach: "Develop the reported awareness within that situation.", unit_ids: ["U1"]}], formulation_requests: [] };
  if (request.schemaName.endsWith("_narrative_4")) return narrative();
  assert.equal(request.schemaName, "patternwork_map_pwrp71_review_candidate_9");
  return review(value, data);
}
function provider(value: Fixture, override?: (request: OpenRouterGenerationRequest) => JsonObject | undefined,
  onCall?: (request: OpenRouterGenerationRequest, identity?: ProviderPrivacyIdentityContext) => void,
  chargedUsage = usage, finishReason = "stop"): OpenRouterTransport {
  return { async generate(request, identity) {
    onCall?.(request, identity);
    return {ok: true, output: override?.(request) ?? respond(value, request), usage: chargedUsage, finishReason};
  } };
}
function options(value: Fixture, transport: OpenRouterTransport, extra: Partial<GenerateCanonicalReportOptions> = {}): GenerateCanonicalReportOptions {
  return {reportType: value.request.binding.report_type, input: {}, packets: [value.packet], provider: transport,
    invocationKey: "pwrp71-current-contract-test", spentMicros: 0, costCapMicros: 1_000_000,
    modelPolicy: UNQUALIFIED_MOCK_MODEL_POLICY, contractVersion: "v7.1",
    pwrp71: {request: value.request, packet: value.packet, source: value.reportSource, questionSource: value.questionSource}, ...extra};
}
const stageNames = ["formulation_7", "boundary_1", "presentation_2", "boundary_1", "narrative_4", "review_candidate_9"];
function assertStages(requests: readonly OpenRouterGenerationRequest[], names = stageNames): void {
  assert.deepEqual(requests.map(request => request.schemaName.replace("patternwork_map_pwrp71_", "")), names);
}

test("PWRP 7.1 dispatches the current source-bound stages and preserves local-only identity context", async () => {
  const value = await fixture();
  const requests: OpenRouterGenerationRequest[] = [];
  const identities: Array<ProviderPrivacyIdentityContext | undefined> = [];
  const identity: ProviderPrivacyIdentityContext = {identityInventoryReviewed: true, accountIds: ["local-account-123"], emails: ["local@example.test"]};
  const generated = await generateCanonicalReport(options(value, provider(value, undefined, (request, context) => {
    requests.push(request); identities.push(context);
  }), {privacyIdentityContext: identity, workspaceRoot: path.join(process.cwd(), ".codex-temp", "not-a-question-source-root")}));
  assert.equal(generated.ok, true, JSON.stringify(generated));
  if (!generated.ok) return;
  assert.equal(generated.value.artifact.artifact_type, "pwrp71_report");
  assertStages(requests);
  assert.deepEqual(identities, requests.map(() => identity));
  assert.doesNotMatch(JSON.stringify(requests), /local-account-123|local@example\.test/u);
  const analyst = requestData(requests[0]);
  assert.equal(analyst.source.authored_question_context.context_version, "pwrp71-authored-question-context-v7");
  const question = value.questionSource.questionBank.items.find(item => item.id === "D65")!;
  assert.ok(JSON.stringify(analyst).includes(JSON.stringify(question.prompt)));
  assert.ok(requests[0].system.includes(value.reportSource.prompts.formulation));
  assert.ok(requests[5].system.includes(value.reportSource.prompts.reviewer));
  const reviewSchema = value.reportSource.schemas.reportReview;
  assert.equal(typeof reviewSchema, "object");
  if (typeof reviewSchema !== "object") throw new Error("Expected a review object schema.");
  assert.deepEqual(requests[5].schema, reviewAuthoringSchema(reviewSchema));
  assert.ok((requests[5].schema.required as string[]).includes("editorial_assessment"));
  assert.ok((requests[0].schema.required as string[]).includes("units"));
  assert.ok((requests[4].schema.required as string[]).includes("sections"));
  assert.ok(requests.every(request => request.schemaName !== "patternwork_map_pwrp71_candidate_1"));
});

test("PWRP 7.1 fails closed on a length finish reason without attempting repair", async () => {
  const value = await fixture(); let calls = 0;
  const result = await generateCanonicalReport(options(value, provider(value, undefined, () => {calls++;}, usage, "length")));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.failure.code, "incomplete_or_failed_formulation");
  assert.equal(calls, 1);
});

test("PWRP 7.1 rejects unresolved authored question context before transport", async () => {
  const value = await fixture(); let calls = 0;
  const result = await generateCanonicalReport(options(value, provider(value, undefined, () => {calls++;}), {
    pwrp71: {request: value.request, packet: value.packet, source: value.reportSource,
      questionSource: {...value.questionSource, sourceManifestSha256: "0".repeat(64)} as typeof value.questionSource} }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.failure.code, "pwrp71_question_context_binding");
  assert.equal(calls, 0);
});

test("PWRP 7.1 formulation correction uses current source and bounded validator feedback before fresh gates", async () => {
  const value = await fixture(); const requests: OpenRouterGenerationRequest[] = []; let forms = 0;
  const result = await generateCanonicalReport(options(value, provider(value, request => {
    if (request.schemaName.endsWith("_formulation_7") && ++forms === 1) return {};
  }, request => {requests.push(request);} )));
  assert.equal(result.ok, true, JSON.stringify(result));
  assertStages(requests, ["formulation_7", ...stageNames]);
  const repair = requestData(requests[1]);
  assert.ok(repair.validator_feedback.length);
  assert.deepEqual(repair.source, requestData(requests[0]).source);
  assert.ok(requests[1].idempotencyKey.includes(":repair:"));
  assert.equal(requests.filter(request => request.schemaName.endsWith("_formulation_7")).length, 2);
});

test("PWRP 7.1 reviewer revise gates one replacement narrative and freshly reviews the exact replacement", async () => {
  const value = await fixture(); const requests: OpenRouterGenerationRequest[] = []; const validations: Row[] = [];
  let reviews = 0, narratives = 0;
  const result = await generateCanonicalReport(options(value, provider(value, request => {
    if (request.schemaName.endsWith("_narrative_4")) return narrative(++narratives === 1 ? "The response was noticed." : "The respondent reported noticing a reaction.");
    if (request.schemaName.endsWith("review_candidate_9")) return review(value, requestData(request), ++reviews === 1 ? "revise" : "accept");
  }, request => {requests.push(request);}), {onPwrp71Event: event => {if (event.type === "draft_validation") validations.push(event);}}));
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;
  assertStages(requests, [...stageNames, "boundary_1", "presentation_2", "boundary_1", "narrative_4", "review_candidate_9"]);
  const draft = (result.value.artifact as Row).draft;
  assert.equal(draft.sections[0].text, "The respondent reported noticing a reaction.");
  assert.deepEqual(validations.map(event => event.ok), [true, true]);
  assert.equal(requestData(requests.at(-1)!).reviewed_draft_sha256, hash(draft));
  const repair = requestData(requests[9]);
  assert.ok(repair.editorial_feedback);
  assert.ok(requests[9].idempotencyKey.includes(":repair:"));
  assert.ok(requests[10].idempotencyKey.includes(":review_after_repair:"));
});

test("PWRP 7.1 rejects a sealed stale review receipt against the repaired narrative", async () => {
  const value = await fixture(); const requests: OpenRouterGenerationRequest[] = [];
  const receipts: JsonObject[] = []; let narratives = 0, reviews = 0;
  const result = await generateCanonicalReport(options(value, provider(value, request => {
    if (request.schemaName.endsWith("_narrative_4")) return narrative(++narratives === 1 ? "The response was noticed." : "Replacement wording bound to a new draft hash.");
    if (request.schemaName.endsWith("review_candidate_9")) return review(value, requestData(request), ++reviews === 1 ? "revise" : "accept");
  }, request => {requests.push(request);}), {onPwrp71Event: event => {
    if (event.type === "review_receipt") receipts.push(event.receipt);
  }}));
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;
  assertStages(requests, [...stageNames, "boundary_1", "presentation_2", "boundary_1", "narrative_4", "review_candidate_9"]);
  assert.equal(receipts.length, 2);
  const stale = validatePwrp71Review({value: (receipts[0] as Row).review, artifact: result.value.artifact as any,
    packet: value.packet, source: value.reportSource});
  assert.equal(stale.ok, false);
  if (!stale.ok) assert.ok(stale.issues.some(issue => issue.code === "review_binding"));
  assert.notEqual((receipts[0] as Row).reviewed_draft_sha256, (receipts[1] as Row).reviewed_draft_sha256);
});

function legacyContinuation(value: Fixture) {
  const previousReview = structuralReviewFixture({draft: value.draft, packet: value.packet, source: value.reportSource, verdict: "revise"});
  return {previousDraft: value.draft, previousReview, sourceRunBindingSha256: "a".repeat(64),
    sourceDraftSha256: hash(value.draft), sourceReviewSha256: hash(previousReview), sourceDraftAttemptId: "saved-draft", sourceReviewAttemptId: "saved-review"};
}
async function assertRecoveryBlocked(value: Fixture, extra: Partial<GenerateCanonicalReportOptions>) {
  let calls = 0;
  const result = await generateCanonicalReport(options(value, provider(value, undefined, () => {calls++;}), extra));
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.failure.code, value.request.binding.report_type === "IFS" ? "ifs_fresh_source_required" : "legacy_recovery_requires_migration");
    assert.deepEqual(result.failure.usages, []);
    assert.equal(result.failure.retryable, false);
  }
  assert.equal(calls, 0);
}

test("IFS rejects a historical continuation before dispatching a repair or review", async () => {
  const value = await fixture("IFS");
  await assertRecoveryBlocked(value, {continuation: legacyContinuation(value)});
});
test("IFS rejects even a mismatched historical review seed before transport", async () => {
  const value = await fixture("IFS");
  await assertRecoveryBlocked(value, {continuation: {...legacyContinuation(value), sourceReviewSha256: "b".repeat(64)}});
});
test("formulation-first reports reject combined-writer continuation and review retry seeds", async () => {
  const value = await fixture();
  await assertRecoveryBlocked(value, {continuation: legacyContinuation(value)});
  await assertRecoveryBlocked(value, {reviewRetry: {previousDraft: value.draft, sourceRunBindingSha256: "a".repeat(64),
    sourceDraftSha256: hash(value.draft), sourceDraftAttemptId: "saved-draft", sourceReviewAttemptId: "saved-review", validationIssues: []}});
});
test("IFS structural-correction flags cannot revive historical continuation", async () => {
  const value = await fixture("IFS");
  await assertRecoveryBlocked(value, {continuation: legacyContinuation(value), continuationStructuralRepair: true});
});

test("retired citation-closure drafts cannot derive citations or dispatch recovery reviews", async () => {
  for (const reportType of ["IFS", "MAP"] as const) {
    const value = await fixture(reportType); const raw = structuredClone(value.draft);
    const leaf = (raw.claims as JsonObject[])[0];
    leaf.counterevidence_ids = [...leaf.evidence_ids as string[]];
    (raw.claims as JsonObject[]).push({...structuredClone(leaf), id: "derived", depends_on_claim_ids: [String(leaf.id)], counterevidence_ids: []});
    (raw.sections as JsonObject[])[0].claim_ids = [String(leaf.id), "derived"];
    const saved = structuredClone(raw);
    assert.throws(() => derivePwrp71Citations({value: raw, reportType, snapshotId: "snapshot-1", packet: value.packet, source: value.reportSource}), /Citation closure is unavailable/u);
    assert.deepEqual(raw, saved);
    await assertRecoveryBlocked(value, {citationClosure: {rawDraft: raw, sourceRunBindingSha256: "a".repeat(64), sourceDraftAttemptId: "saved-writer",
      derivation: {normalization_version: "pwrp71-prior-citation-restoration-v1", raw_draft_sha256: hash(raw), normalized_draft_sha256: hash(raw), prior_draft_sha256: hash(raw), replacements: []}}});
  }
});
test("retired prior-citation drafts fail closed without mutation or provider transport", async () => {
  const value = await fixture("IFS"); const prior = structuredClone(value.draft), raw = structuredClone(prior);
  const claim = (raw.claims as JsonObject[])[0]; const correct = (claim.evidence_ids as string[])[0];
  claim.evidence_ids = [correct.slice(0, 5) + correct.slice(6)];
  const saved = structuredClone(raw);
  assert.throws(() => derivePwrp71Citations({value: raw, previousDraft: prior, reportType: "IFS", snapshotId: "snapshot-1", packet: value.packet, source: value.reportSource}), /Prior citation restoration is unavailable/u);
  assert.deepEqual(raw, saved);
  await assertRecoveryBlocked(value, {citationClosure: {rawDraft: raw, sourceRunBindingSha256: "a".repeat(64), sourceDraftAttemptId: "saved-writer",
    derivation: {normalization_version: "pwrp71-prior-citation-restoration-v1", raw_draft_sha256: hash(raw), normalized_draft_sha256: hash(prior), prior_draft_sha256: hash(prior), replacements: []}}});
});

test("PWRP 7.1 rejects mismatched source or packet bindings before provider call", async () => {
  const value = await fixture(); let calls = 0;
  const transport = provider(value, undefined, () => {calls++;});
  for (const pwrp71 of [
    {request: {...value.request, binding: {...value.request.binding, evidence_sha256: "f".repeat(64)}}, packet: value.packet, source: value.reportSource},
    {request: value.request, packet: value.packet, source: {...value.reportSource, manifestSha256: "0".repeat(64)} as Pwrp71SourcePackage},
  ]) {
    const result = await generateCanonicalReport(options(value, transport, {pwrp71}));
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.failure.code, "pwrp71_generation_binding");
  }
  assert.equal(calls, 0);
});

async function withBudget(value: Fixture, slots: number, override: (request: OpenRouterGenerationRequest) => JsonObject | undefined,
  check: (generated: Awaited<ReturnType<typeof generateCanonicalReport>>, requests: OpenRouterGenerationRequest[], records: Awaited<ReturnType<FileQualificationAttemptStore["list"]>>, quote: number) => void) {
  const quote = maximumQuotedCallCostMicros({model: UNQUALIFIED_MOCK_MODEL_POLICY.MAP.model, reasoningEffort: UNQUALIFIED_MOCK_MODEL_POLICY.MAP.reasoningEffort,
    system: value.request.system, prompt: "budget bound sample", schemaName: "budget_test", schema: value.request.response_schema,
    maxOutputTokens: UNQUALIFIED_MOCK_MODEL_POLICY.MAP.maxOutputTokens, idempotencyKey: "budget-bound-sample"});
  const requests: OpenRouterGenerationRequest[] = [];
  const scratch = path.join(process.cwd(), ".codex-temp", "test-runs");
  await mkdir(scratch, {recursive: true});
  const runDirectory = await mkdtemp(path.join(scratch, "pwrp71-budget-generator-"));
  try {
    const store = new FileQualificationAttemptStore(runDirectory);
    const journal = new JournaledPwrp71Transport({store,
      transport: provider(value, override, request => {requests.push(request);}, {...usage, model: UNQUALIFIED_MOCK_MODEL_POLICY.MAP.model, costMicros: quote}),
      maxCallCostMicros: quote, aggregateCostCapMicros: quote * slots, usageStatus: "reported", privacyIdentityContext: REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT});
    const generated = await generateCanonicalReport(options(value, journal, {costCapMicros: quote * slots}));
    check(generated, requests, await store.list(), quote);
  } finally { await rm(runDirectory, {recursive: true, force: true}); }
}

test("journal budgets every current stage and blocks the unaffordable post-repair review before dispatch", async () => {
  const value = await fixture(); let narratives = 0;
  await withBudget(value, 10, request => {
    if (request.schemaName.endsWith("_narrative_4")) return narrative(++narratives === 1 ? "The response was noticed." : "A bounded reaction was reported in the work situation.");
    if (request.schemaName.endsWith("review_candidate_9")) return review(value, requestData(request), "revise");
  }, (generated, requests, records, quote) => {
    assert.equal(generated.ok, false);
    if (!generated.ok) assert.equal(generated.failure.code, "cost_cap_exceeded");
    assertStages(requests, [...stageNames, "boundary_1", "presentation_2", "boundary_1", "narrative_4"]);
    assert.equal(records.length, 10);
    assert.ok(records.every(record => record.status === "completed"));
    assert.equal(new Set(records.map(record => record.wirePayloadSha256)).size, 10);
    assert.equal(records.reduce((sum, record) => sum + (record.usage?.costMicros ?? 0), 0), quote * 10);
    assert.equal(requests.some(request => request.idempotencyKey.includes(":review_after_repair:")), false);
  });
});
test("aggregate budget blocks a formulation correction after the preceding stage consumed its allowance", async () => {
  const value = await fixture();
  await withBudget(value, 1, request => request.schemaName.endsWith("_formulation_7") ? {} : undefined,
    (generated, requests, records) => {
      assert.equal(generated.ok, false);
      if (!generated.ok) assert.equal(generated.failure.code, "cost_cap_exceeded");
      assertStages(requests, ["formulation_7"]);
      assert.equal(records.length, 1);
      assert.equal(records[0].status, "completed");
      assert.ok(records.every(record => !record.attemptId.includes(":repair:") && !record.attemptId.includes(":escalation:")));
    });
});
