import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { sha256Canonical } from "../../lib/report-contracts/delivery-validator.ts";
import { REPORT_DEV_LUNA_MAX_128K_CANDIDATE_V1, type ReportDevCandidateAdmission } from "../../lib/server/openrouter/policy.ts";
import { REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT } from "../../lib/server/openrouter/privacy-boundary.ts";
import { GPT6_LUNA_QUALIFICATION_PROVIDER_POLICY } from "../../lib/server/openrouter/qualification-budget.ts";
import type { OpenRouterGenerationRequest, OpenRouterGenerationResult } from "../../lib/server/openrouter/types.ts";
import { FileQualificationAttemptStore, JournaledPwrp71Transport } from "../../lib/server/reports/qualification/attempt-store.ts";
import {buildProviderDiagnostics} from '../../scripts/report-dev/diagnostics.ts';

const candidate = REPORT_DEV_LUNA_MAX_128K_CANDIDATE_V1;
const admission: ReportDevCandidateAdmission = {
  scope: "report-dev-experimental-v1",
  candidateId: candidate.id,
  candidateSha256: sha256Canonical(candidate),
  runBindingSha256: "a".repeat(64),
};

function requestFor(phase: string, schemaName: string, ordinal: number): OpenRouterGenerationRequest {
  return {
    model: candidate.model,
    reasoningEffort: candidate.reasoningEffort,
    system: "Return the requested JSON object.",
    prompt: "Use the bound report inputs.",
    schemaName,
    schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false },
    maxOutputTokens: candidate.maxOutputTokens,
    idempotencyKey: `dev:${admission.runBindingSha256}:IFS:${phase}:${candidate.id}:attempt-${ordinal}`,
  };
}

async function withStore(run: (store: FileQualificationAttemptStore) => Promise<void>): Promise<void> {
  const scratch = path.resolve(".codex-temp/test-runs");
  await mkdir(scratch, { recursive: true });
  const directory = await mkdtemp(path.join(scratch, "formulation-admission-"));
  try {
    await run(new FileQualificationAttemptStore(directory));
  } finally {
    assert.equal(path.dirname(directory), scratch);
    await rm(directory, { recursive: true, force: true });
  }
}

function harness(store: FileQualificationAttemptStore, perCall = 500_000, aggregate = 2_000_000, cost = 30) {
  const requests: OpenRouterGenerationRequest[] = [];
  const transport = new JournaledPwrp71Transport({
    store,
    candidateAdmission: admission,
    maxCallCostMicros: perCall,
    aggregateCostCapMicros: aggregate,
    privacyIdentityContext: REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT,
    transport: { generate: async (request): Promise<OpenRouterGenerationResult> => {
      requests.push(request);
      return {
        ok: true, output: { ok: true }, finishReason: "stop",
        usage: { generationId: `offline-admission-${requests.length}`, inputTokens: 12, outputTokens: 4,
          reasoningTokens: 1, totalTokens: 16, costMicros: cost, currency: "USD", model: candidate.model },
      };
    } },
  });
  return { transport, requests };
}

test("fixed Luna Max candidate admits all current source-first stages through the journal", async () => {
  await withStore(async (store) => {
    const { transport, requests } = harness(store);
    const stages = [
      ["initial", "patternwork_ifs_pwrp71_manuscript_1"],
      ["repair", "patternwork_ifs_pwrp71_manuscript_1"],
      ["initial", "patternwork_ifs_pwrp71_annotation_1"],
      ["repair", "patternwork_ifs_pwrp71_annotation_1"],
      ["review", "patternwork_ifs_pwrp71_source_review_1"],
      ["review_after_repair", "patternwork_ifs_pwrp71_source_review_1"],
      ["review_retry", "patternwork_ifs_pwrp71_source_review_1"],
    ];
    for (const [index, [phase, schema]] of stages.entries()) await transport.generate(requestFor(phase, schema, index + 1));
    assert.equal(requests.length, stages.length);
    for (const wire of requests) {
      assert.equal(wire.model, "openai/gpt-6-luna");
      assert.equal(wire.reasoningEffort, "max");
      assert.equal(wire.maxOutputTokens, 128_000);
      assert.equal(wire.includeUsage, true);
      assert.deepEqual(wire.providerPolicy, GPT6_LUNA_QUALIFICATION_PROVIDER_POLICY);
    }
    const attempts = await store.list();
    assert.equal(attempts.length, stages.length);
    assert.ok(attempts.every(row => row.status === "completed" && row.maximumCallCostMicros === 500_000 && row.aggregateCostCapMicros === 2_000_000));
  });
});

test("source stage diagnostics persist without a false repair decision or private compact messages", async () => {
  await withStore(async store => {
    const { transport } = harness(store);
    const request = requestFor("initial", "patternwork_ifs_pwrp71_annotation_1", 1);
    await transport.generate(request);
    const issues = [{ code: "source_reference_invalid", path: "$/claims/0", message: "PRIVATE INSPECTION REASON" }];
    await store.recordGenerationEvent({ type: "source_stage_validation", attemptId: request.idempotencyKey,
      reportType: "IFS", stage: "annotation", issues });
    const rows = await store.list();
    assert.deepEqual(rows[0].sourceStageDiagnostics, [{ stage: "annotation", issues }]);
    assert.equal(rows[0].repairDecisions, undefined);
    const compact = buildProviderDiagnostics(rows);
    assert.deepEqual(compact.attempts[0].sourceValidation, [{ stage: "annotation", issues: [{ code: "source_reference_invalid", path: "$/claims/0" }] }]);
    assert.doesNotMatch(JSON.stringify(compact), /PRIVATE INSPECTION REASON/u);
  });
});

test("a restart reuses paid calls and logs only changes to their validation or repair decisions", async () => {
  await withStore(async store => {
    const { transport, requests } = harness(store);
    const request = requestFor("review", "patternwork_ifs_pwrp71_source_review_1", 1);
    const validation = { type: "source_stage_validation", attemptId: request.idempotencyKey, reportType: "IFS", stage: "source_review" } as const;
    const decision = { type: "repair_decision", triggerAttemptId: request.idempotencyKey, reportType: "IFS", reason: "review_revise" } as const;
    const issues = [{code: "review_accept_with_criticism", path: "$.quality_assessment", message: "Contradiction."}];
    for (let i = 0; i < 2; i++) {
      await transport.generate(request);
      await store.recordGenerationEvent({ ...validation, issues });
      await store.recordGenerationEvent({ ...decision, issueCount: 2 });
    }
    await store.recordGenerationEvent({ ...validation, issues: [] });
    await store.recordGenerationEvent({ ...decision, issueCount: 1 });
    const rows = await store.list();
    assert.equal(requests.length, 1);
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].sourceStageDiagnostics?.map(row => row.issues), [issues, []]);
    assert.deepEqual(rows[0].repairDecisions?.map(row => row.issueCount), [2, 1]);
  });
});

test("restart preserves paid annotation correction routing and checks the exact request", async () => {
  await withStore(async store => {
    const schema = "patternwork_ifs_pwrp71_annotation_1";
    const first = requestFor("initial", schema, 2);
    const correction = requestFor("repair", schema, 3);
    const issues = [{ code: "lens_conflation", path: "$.name_registry", message: "Correct the annotation." }];
    const previous = harness(store);
    await previous.transport.generate(first);
    await store.recordGenerationEvent({ type: "source_stage_validation", attemptId: first.idempotencyKey,
      reportType: "IFS", stage: "annotation", issues });
    const interrupted = harness(store);
    await interrupted.transport.generate(first);
    assert.equal(interrupted.transport.recordedAnnotationCorrection(first.idempotencyKey), undefined);
    await previous.transport.generate(correction);
    await store.recordGenerationEvent({ type: "source_stage_validation", attemptId: first.idempotencyKey,
      reportType: "IFS", stage: "annotation", issues: [] });
    const restart = harness(store);
    await restart.transport.generate(first);
    assert.deepEqual(restart.transport.recordedAnnotationCorrection(first.idempotencyKey), issues);
    await restart.transport.generate(correction);
    await assert.rejects(restart.transport.generate({ ...correction, prompt: "Different correction." }), /no longer matches/u);
    assert.equal(restart.requests.length, 0);
    assert.equal((await store.list()).length, 2);
  });
});

test("candidate stage admission rejects retired schemas/phases and altered model or run pins before dispatch", async () => {
  await withStore(async (store) => {
    const { transport, requests } = harness(store);
    const current = requestFor("initial", "patternwork_ifs_pwrp71_manuscript_1", 1);
    const invalid: OpenRouterGenerationRequest[] = [
      requestFor("initial", "patternwork_ifs_pwrp71_formulation_7", 1),
      requestFor("initial", "patternwork_ifs_pwrp71_presentation_2", 1),
      requestFor("initial", "patternwork_ifs_pwrp71_boundary_1", 1),
      requestFor("initial", "patternwork_ifs_pwrp71_narrative_4", 1),
      requestFor("review", "patternwork_ifs_pwrp71_review_candidate_9", 1),
      requestFor("initial", "patternwork_ifs_pwrp71_source_review_1", 1),
      requestFor("review", "patternwork_ifs_pwrp71_manuscript_1", 1),
      requestFor("review_retry", "patternwork_ifs_pwrp71_annotation_1", 1),
      requestFor("escalation", "patternwork_ifs_pwrp71_manuscript_1", 1),
      { ...current, schemaName: "patternwork_ifs_pwrp71_candidate_1" },
      { ...current, schemaName: "patternwork_ifs_pwrp71_boundary_2" },
      { ...current, schemaName: "patternwork_ifs_pwrp71_formulation_6" },
      { ...current, schemaName: "patternwork_ifs_pwrp71_narrative_3" },
      requestFor("review", "patternwork_ifs_pwrp71_boundary_1", 1),
      { ...current, schemaName: "patternwork_ifs_pwrp71_formulation_1" },
      { ...current, schemaName: "patternwork_ifs_pwrp71_formulation_2" },
      { ...current, schemaName: "patternwork_ifs_pwrp71_narrative_1" },
      requestFor("review", "patternwork_ifs_pwrp71_review_candidate_4", 1),
      requestFor("review", "patternwork_ifs_pwrp71_review_candidate_3", 1),
      requestFor("review", "patternwork_ifs_pwrp71_formulation_7", 1),
      requestFor("initial", "patternwork_ifs_pwrp71_review_candidate_9", 1),
      requestFor("review_retry", "patternwork_ifs_pwrp71_review_candidate_5", 1),
      requestFor("initial", "patternwork_ifs_pwrp71_formulation_3", 1),
      requestFor("initial", "patternwork_ifs_pwrp71_formulation_4", 1),
      requestFor("initial", "patternwork_ifs_pwrp71_narrative_2", 1),
      requestFor("escalation", "patternwork_ifs_pwrp71_formulation_7", 1),
      { ...current, model: "openai/other-model" },
      { ...current, reasoningEffort: "high" },
      { ...current, maxOutputTokens: 64_000 },
      { ...current, idempotencyKey: current.idempotencyKey.replace(":IFS:", ":PV:") },
      { ...current, idempotencyKey: current.idempotencyKey.replace(admission.runBindingSha256, "b".repeat(64)) },
    ];
    for (const request of invalid) await assert.rejects(transport.generate(request));
    assert.equal(requests.length, 0);
    assert.deepEqual(await store.list(), []);
  });
});

test("saving an annotation records provenance without a false repair decision", async () => {
  await withStore(async (store) => {
    const { transport } = harness(store);
    const request = requestFor("initial", "patternwork_ifs_pwrp71_annotation_1", 1);
    await transport.generate(request);
    const annotationSha256 = "c".repeat(64);
    await store.recordGenerationEvent({ type: "source_annotation_saved", attemptId: request.idempotencyKey,
      reportType: "IFS", annotationSha256 });
    const record = await store.get(request.idempotencyKey);
    assert.deepEqual(record?.sourceAnnotationReceipt, { annotationSha256 });
    assert.equal(record?.repairDecisions, undefined);
    assert.deepEqual(buildProviderDiagnostics(await store.list()).attempts[0].sourceAnnotation, { annotationSha256 });
  });
});

test("source-first candidate cannot bypass per-call or aggregate budget admission", async () => {
  await withStore(async (store) => {
    const { transport, requests } = harness(store, 100_000);
    await assert.rejects(transport.generate(requestFor("initial", "patternwork_ifs_pwrp71_manuscript_1", 1)), /Per-call ceiling blocked/u);
    assert.equal(requests.length, 0);
    assert.deepEqual(await store.list(), []);
  });
  await withStore(async (store) => {
    const { transport, requests } = harness(store, 500_000, 200_000, 100_000);
    await transport.generate(requestFor("initial", "patternwork_ifs_pwrp71_manuscript_1", 1));
    await assert.rejects(transport.generate(requestFor("initial", "patternwork_ifs_pwrp71_annotation_1", 2)), /aggregate budget blocked/u);
    assert.equal(requests.length, 1);
    assert.equal((await store.list()).length, 1);
  });
});
