import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import type { OpenRouterGenerationRequest } from "../../lib/server/openrouter/types.ts";
import { generateCanonicalReport, type Pwrp71GenerationEvent, type Pwrp71PrecisionCorrectionEvent } from "../../lib/server/reports/generator.ts";
import { validateCurrentPwrp71Artifact } from "../../lib/server/reports/pwrp71-artifact.ts";
import { digest } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import { issueSourcePrecisionCorrectionSeed, type SourcePrecisionCorrectionSeed } from "../../lib/server/reports/pwrp71-source-precision-correction.ts";
import { sourceStagePrompt } from "../../lib/server/reports/pwrp71-source-prompts.ts";
import { validateSourceReview } from "../../lib/server/reports/pwrp71-source-review.ts";
import { loadPwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";
import type { Pwrp71StructuralReviewReceipt } from "../../lib/server/reports/pwrp71-review.ts";
import type { Pwrp71ReportArtifact } from "../../lib/server/reports/pwrp71-validation.ts";
import { loadAcceptedPrecisionCorrection } from "../../scripts/report-dev/accepted-precision-correction.ts";
import { acceptedSourceLayers, manuscript, requestData, sourceAcceptance, sourceFixture, sourceOptions, sourceProvider, type Row } from "./helpers/pwrp71-source-fixture.ts";

let episode = 0;
const corrected = manuscript.replace("the response Pause.", "the response Pause, allowing a little room to choose.");
const HISTORICAL_BASELINE_MANIFEST: string = "c25e6003c8a80d25fe31fd9053cca42134abd6def5c89bda78e4b7ef29ad6026";
const layersPromise = acceptedSourceLayers();
async function baseline(reportType: "SYNTHESIS" | "PV" | "ATT" = "SYNTHESIS") {
  const layers = reportType === "SYNTHESIS" ? await layersPromise : {}, value = await sourceFixture(reportType, layers);
  const noteIds = reportType === "SYNTHESIS" ? ["SYN-01", "SYN-02", "SYN-03", "SYN-04", "SYN-05"] : reportType === "PV" ? ["PV-01", "PV-02"] : ["F01"];
  const notes = noteIds.map((id, i) => ({ id, disposition: "precision_note", category: "fidelity", owner: "manuscript",
    anchor_ids: ["paragraph-1"], evidence_ids: [value.observationId],
    ...(reportType === "SYNTHESIS" ? { layer_references: i === 3 ? [{ report_type: "IFS", claim_ids: ["C1"] }] : [] } : {}),
    problem: `Original located concern ${i + 1}.`, reader_impact: `Original reader meaning ${i + 1}.`, requested_change: `Original correction ${i + 1}.` }));
  const requests: OpenRouterGenerationRequest[] = [], events: (Pwrp71GenerationEvent | Pwrp71PrecisionCorrectionEvent)[] = [];
  const outcome = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, request =>
    request.schemaName.includes("_source_review_") ? { ...sourceAcceptance, issues: notes } : undefined,
  request => { requests.push(request); }), { onPwrp71Event: event => { events.push(event); } }));
  assert.equal(outcome.ok, true, JSON.stringify(outcome)); if (!outcome.ok) throw new Error("Baseline fixture failed.");
  const reviewEvent = events.find(event => event.type === "review_receipt");
  assert.ok(reviewEvent?.type === "review_receipt");
  const artifact = outcome.value.artifact as Pwrp71ReportArtifact, receipt = reviewEvent.receipt as Pwrp71StructuralReviewReceipt;
  const context = { reportType, packet: value.packet, source: value.reportSource, acceptedLayers: layers,
    sourceRecord: requestData(requests[0]).source_record as JsonObject, canonicalSource: requestData(requests[1]).source as JsonObject };
  const seed = () => issueSourcePrecisionCorrectionSeed({ ...context, episodeId: `precision-fixture-${++episode}`, baselineArtifact: artifact,
    baselineReceipt: receipt, baselineReviewAttemptId: reviewEvent.attemptId, baselineRunBindingSha256: digest({ fixture: "accepted" }),
    compatibility: { kind: "current_validated_fixture" } });
  return { value, layers, notes, requests, events, artifact, receipt, seed, context, reviewEvent };
}
const baselinePromise = baseline();

test("ordinary acceptance with all five precision notes still stops at three calls", async () => {
  const base = await baselinePromise;
  assert.equal(base.requests.length, 3);
  assert.deepEqual(base.receipt.review.issues, base.notes);
  assert.equal(base.receipt.verdict, "accept"); assert.equal(base.receipt.review.revision_target, "none");
  assert.equal(base.events.some(event => event.type.startsWith("source_precision_correction")), false);
  assert.equal(base.events.some(event => event.type === "repair_decision"), false);
});

async function runCorrection(base: Awaited<typeof baselinePromise>, seed: SourcePrecisionCorrectionSeed,
  override?: (request: OpenRouterGenerationRequest) => JsonObject | undefined) {
  const requests: OpenRouterGenerationRequest[] = [], events: (Pwrp71GenerationEvent | Pwrp71PrecisionCorrectionEvent)[] = [];
  const result = await generateCanonicalReport(sourceOptions(base.value, sourceProvider(base.value, request => override?.(request)
    ?? (request.schemaName.includes("_manuscript_") ? { manuscript: corrected } : undefined), request => { requests.push(request); }), {
    invocationKey: `new-correction-${++episode}`, sourcePrecisionCorrection: seed, onPwrp71Event: event => { events.push(event); },
    onPwrp71PrecisionCorrectionEvent: event => { events.push(event); },
  }));
  return { result, requests, events };
}

for (const reportType of ["SYNTHESIS", "PV", "ATT"] as const) test(`${reportType} declared correction uses only repair, fresh annotation and fresh review with all original concerns`, async () => {
  const base = reportType === "SYNTHESIS" ? await baselinePromise : await baseline(reportType), seed = base.seed();
  const saved = structuredClone({ artifact: base.artifact, receipt: base.receipt, layers: base.layers, seed });
  const { result, requests, events } = await runCorrection(base, seed);
  assert.equal(result.ok, true, JSON.stringify(result)); if (!result.ok) return;
  assert.equal(requests.length, 3);
  assert.equal(requests[0].system, sourceStagePrompt(base.value.reportSource, reportType, "manuscript_repair"));
  assert.match(requests[0].idempotencyKey, /:repair:/u); assert.match(requests[2].idempotencyKey, /:review_after_repair:/u);
  const repair = requestData(requests[0]);
  assert.equal(repair.previous_manuscript, manuscript);
  assert.deepEqual(repair.source_record, requestData(base.requests[0]).source_record);
  assert.deepEqual(repair.accepted_layer_manuscripts, requestData(base.requests[0]).accepted_layer_manuscripts);
  assert.deepEqual(repair.repair.problems.map((row: Row) => [row.problem, row.reader_impact, row.requested_change]),
    base.notes.map(row => [row.problem, row.reader_impact, row.requested_change]));
  for (const key of ["compatibility", "baselineReceipt", "issueArraySha256", "baselineRunBindingSha256"]) assert.equal(repair[key], undefined);
  assert.equal(events.filter(event => event.type === "source_precision_correction_started").length, 1);
  assert.equal(events.some(event => event.type === "repair_decision"), false, "an accepted baseline never fabricates review_revise");
  const completed = events.find(event => event.type === "source_precision_correction_result");
  assert.ok(completed?.type === "source_precision_correction_result");
  assert.equal(completed.correction.status, "candidate_accepted"); assert.equal(completed.correction.correction_assessment, "pending");
  const artifact = result.value.artifact as Pwrp71ReportArtifact;
  assert.equal(artifact.draft.manuscript, corrected);
  assert.equal((artifact.source_annotation as Row).author_attempt_id, requests[0].idempotencyKey);
  assert.equal((artifact.source_annotation as Row).annotation_attempt_id, requests[1].idempotencyKey);
  assert.equal(artifact.source_manifest_sha256, base.value.reportSource.manifestSha256);
  const checked = validateCurrentPwrp71Artifact({ value: artifact, reportType, packet: base.value.packet,
    source: base.value.reportSource, snapshotId: String(base.value.packet.snapshot_id), acceptedLayers: base.layers });
  assert.equal(checked.ok, true, JSON.stringify(checked.issues));
  const reviewed = events.find(event => event.type === "review_receipt"); assert.ok(reviewed?.type === "review_receipt");
  assert.equal(validateSourceReview({ value: reviewed.receipt.review, artifact, packet: base.value.packet,
    source: base.value.reportSource, acceptedLayers: base.layers }).ok, true);
  assert.deepEqual({ artifact: base.artifact, receipt: base.receipt, layers: base.layers, seed }, saved);
  assert.equal(base.requests.length, 3, "ordinary precision-only acceptance does not trigger correction");
  assert.deepEqual(base.receipt.review.issues, base.notes);
  if (reportType !== "SYNTHESIS") {
    assert.equal(repair.accepted_layer_manuscripts, undefined);
    assert.equal(requestData(requests[1]).accepted_layer_sources, undefined);
    assert.equal(requestData(requests[2]).accepted_layer_sources, undefined);
    assert.ok(base.notes.every(note => !Object.hasOwn(note, "layer_references")));
  }
});

test("copied, tampered, stale and reused seeds stop before a correction provider call", async () => {
  const base = await baselinePromise;
  for (const change of [
    (seed: SourcePrecisionCorrectionSeed) => structuredClone(seed),
    (seed: SourcePrecisionCorrectionSeed) => { (seed.baselineReceipt.review.issues as Row[])[0].problem = "Different criticism."; return seed; },
    (seed: SourcePrecisionCorrectionSeed) => { (seed.baselineArtifact.draft as Row).manuscript += "\nChanged."; return seed; },
    (seed: SourcePrecisionCorrectionSeed) => { (seed.compatibility as Row).kind = "caller_claim"; return seed; },
  ]) {
    const run = await runCorrection(base, change(base.seed())); assert.equal(run.result.ok, false); assert.equal(run.requests.length, 0);
  }
  const seed = base.seed(), first = await runCorrection(base, seed);
  assert.equal(first.result.ok, true); const second = await runCorrection(base, seed);
  assert.equal(second.result.ok, false); assert.equal(second.requests.length, 0);
  let calls = 0;
  const factualRequest = structuredClone(base.value.request); (factualRequest.user_data as Row).observations = [];
  const factualResult = await generateCanonicalReport(sourceOptions({ ...base.value, request: factualRequest }, sourceProvider(base.value, undefined, () => { calls++; }), {
    invocationKey: "stale-correction-facts", sourcePrecisionCorrection: base.seed(),
  }));
  assert.equal(factualResult.ok, false); assert.equal(calls, 0);
});

test("a declared correction cannot use another contract, lens, historical invocation or recovery entry", async () => {
  const base = await baselinePromise;
  for (const extra of [ { contractVersion: "v6" as const }, { reportType: "MAP" as const },
    { invocationKey: "pwrp71-source-contract-test" }, { continuation: {} as never } ]) {
    let calls = 0;
    const result = await generateCanonicalReport(sourceOptions(base.value, sourceProvider(base.value, undefined, () => { calls++; }), {
      invocationKey: "scope-negative", sourcePrecisionCorrection: base.seed(), ...extra,
    }));
    assert.equal(result.ok, false); assert.equal(calls, 0);
  }
});

for (const reportType of ["PV", "ATT"] as const) test(`${reportType} correction rejects a different lens, missing notes, inherited layers and changed annotation rules before dispatch`, async () => {
  const base = await baseline(reportType);
  const issueSeed = (extra: Row) => issueSourcePrecisionCorrectionSeed({ ...base.context, episodeId: `${reportType}-negative-${++episode}`,
    baselineArtifact: base.artifact, baselineReceipt: base.receipt, baselineReviewAttemptId: base.reviewEvent.attemptId,
    baselineRunBindingSha256: digest({ fixture: "accepted" }), compatibility: { kind: "current_validated_fixture" }, ...extra });
  assert.throws(() => issueSeed({ reportType: "SYNTHESIS" }), /matching the requested report type/u);
  const missing = structuredClone(base.receipt);
  (missing.review.issues as Row[]).pop();
  (missing as Row).review_sha256 = digest(missing.review);
  assert.throws(() => issueSeed({ baselineReceipt: missing }), /every original precision note/u);
  const layers = await layersPromise;
  assert.throws(() => issueSeed({ acceptedLayers: layers }), /Only Synthesis/u);
  const changedSource = { ...base.value.reportSource, prompts: { ...base.value.reportSource.prompts,
    sourceAnnotation: base.value.reportSource.prompts.sourceAnnotation.replace("## SHARED", "## SHARED\n\nChanged annotation rule.") } };
  assert.throws(() => issueSeed({ source: changedSource }), /annotation rules/u);
  const wrongLens = await generateCanonicalReport(sourceOptions((await baselinePromise).value,
    sourceProvider((await baselinePromise).value, () => { throw new Error("Mismatched seed must not dispatch."); }), {
      invocationKey: `${reportType}-seed-wrong-lens`, sourcePrecisionCorrection: base.seed(),
    }));
  assert.equal(wrongLens.ok, false);
});

for (const reportType of ["PV", "ATT"] as const) test(`${reportType} precision correction stops after its fresh review even when concerns remain or it is rejected`, async () => {
  const base = await baseline(reportType), original = structuredClone(base.receipt);
  for (const blocking of [false, true]) {
    const judgment = blocking
      ? { ...sourceAcceptance, verdict: "revise", revision_target: "manuscript",
          quality_assessment: { source_fidelity: "revise", richness: "adequate", prose: "adequate" },
          issues: [{ ...base.notes[0], disposition: "blocking" }] }
      : { ...sourceAcceptance, issues: base.notes };
    const run = await runCorrection(base, base.seed(), request => request.schemaName.includes("_source_review_") ? judgment : undefined);
    assert.equal(run.result.ok, !blocking, JSON.stringify(run.result));
    assert.equal(run.requests.length, 3);
    assert.equal(run.requests.filter(request => request.schemaName.includes("_manuscript_")).length, 1);
    assert.deepEqual(base.receipt, original);
  }
});

test("unchanged output stops after one write and preserves the accepted baseline", async () => {
  const base = await baselinePromise, saved = structuredClone(base.receipt);
  const run = await runCorrection(base, base.seed(), request => request.schemaName.includes("_manuscript_") ? { manuscript } : undefined);
  assert.equal(run.result.ok, false); if (!run.result.ok) assert.equal(run.result.failure.code, "manuscript_unchanged");
  assert.equal(run.requests.length, 1); assert.deepEqual(base.receipt, saved);
});

test("fresh rejection, residual notes and new precision notes never cause another semantic write", async () => {
  const base = await baselinePromise;
  const blocking = { ...base.notes[0], disposition: "blocking" };
  const sourceInvalid = { ...blocking, category: "source_invalid", owner: "source", anchor_ids: [] };
  const judgments: JsonObject[] = [
    { ...sourceAcceptance, verdict: "revise", revision_target: "manuscript", issues: [blocking], quality_assessment: { source_fidelity: "revise", richness: "adequate", prose: "adequate" } },
    { ...sourceAcceptance, verdict: "invalid_input", revision_target: "source", issues: [sourceInvalid] },
    { ...sourceAcceptance, issues: base.notes },
    { ...sourceAcceptance, issues: [{ ...base.notes[0], id: "new-precision", problem: "Another source precision concern." }] },
  ];
  for (const [i, judgment] of judgments.entries()) {
    const run = await runCorrection(base, base.seed(), request => request.schemaName.includes("_source_review_") ? judgment : undefined);
    assert.equal(run.requests.length, 3, JSON.stringify(run.result)); assert.equal(run.result.ok, i >= 2);
    assert.equal(run.requests.filter(request => request.schemaName.includes("_manuscript_")).length, 1);
    const final = run.events.find(event => event.type === "source_precision_correction_result"); assert.ok(final?.type === "source_precision_correction_result");
    assert.equal(final.correction.correction_assessment, "pending");
    assert.equal(final.correction.historical_baseline_preserved, true);
    if (i >= 2) assert.deepEqual(final.correction.precision_notes, judgment.issues);
  }
});

test("the single correction retains the existing one format correction per stage", async () => {
  const base = await baselinePromise; let writes = 0, annotations = 0, reviews = 0;
  const run = await runCorrection(base, base.seed(), (request): JsonObject | undefined => {
    if (request.schemaName.includes("_manuscript_") && ++writes === 1) return { manuscript: corrected, extra: true };
    if (request.schemaName.includes("_annotation_") && ++annotations === 1) return {};
    if (request.schemaName.includes("_source_review_") && ++reviews === 1) return { ...sourceAcceptance, extra: true };
  });
  assert.equal(run.result.ok, true, JSON.stringify(run.result)); assert.equal(run.requests.length, 6);
  assert.equal(writes, 2); assert.equal(annotations, 2); assert.equal(reviews, 2);
  assert.deepEqual(requestData(run.requests[1]).format_correction.previous_output, { manuscript: corrected, extra: true });
});

test("V124 correction requires its qualified current manifest and preserves the full historical checks", {
  skip: !existsSync(".codex-temp/v124-root-terminal-disposition.json"),
}, async () => {
  const directory = ".report-dev/ellis-synthesis-v124-20261210/reports/SYNTHESIS";
  const json = async (file: string): Promise<Row> => JSON.parse(await readFile(file, "utf8")) as Row;
  const originalInput = await json(`${directory}/source-input.json`), originalRequest = await json(`${directory}/calls/02/request.json`);
  const originalData = requestData(originalRequest as OpenRouterGenerationRequest);
  const origins = await json(".report-dev/ellis-synthesis-v124-20261210/inputs/accepted-layer-origins.json");
  const layers: Record<string, JsonObject> = {};
  for (const type of ["IFS", "PV", "ATT"]) layers[type] = (await json(origins[type].artifact.path)).draft;
  const source = await loadPwrp71SourcePackage();
  const input = { episodeId: `actual-v124-offline-${++episode}`, source, packet: originalInput.packet,
    sourceRecord: originalInput.record, canonicalSource: originalData.source, acceptedLayers: layers };
  if (input.source.manifestSha256 !== HISTORICAL_BASELINE_MANIFEST) {
    await assert.rejects(loadAcceptedPrecisionCorrection(input),
      (error: unknown) => error instanceof assert.AssertionError
        && error.actual === input.source.manifestSha256
        && error.expected === HISTORICAL_BASELINE_MANIFEST
        && error.operator === "strictEqual",
      "Historical V124 evidence must fail specifically at its current-manifest qualification.");
    return;
  }
  const { seed, compatibility } = await loadAcceptedPrecisionCorrection(input);
  assert.deepEqual(seed.baselineReceipt.review.issues, (await json(`${directory}/review.json`)).issues);
  assert.equal(seed.baselineReceipt.verdict, "accept"); assert.equal(seed.baselineReceipt.review.revision_target, "none");
  assert.equal(compatibility.current_baseline_acceptance_created, false);
  assert.equal(compatibility.current_layer_wrappers_retained, false);
  assert.ok(Object.keys(compatibility.checked_files as JsonObject).includes(path.resolve(`${directory}/artifact.json`)));
  await assert.rejects(loadAcceptedPrecisionCorrection({ ...input, packet: { ...input.packet, snapshot_id: "changed" } }), /historically accepted evidence/u);
  const altered = structuredClone(layers); altered.ATT.manuscript += "\nChanged.";
  await assert.rejects(loadAcceptedPrecisionCorrection({ ...input, acceptedLayers: altered }), /historically accepted draft/u);
});
