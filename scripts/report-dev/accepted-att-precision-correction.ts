import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import { loadPwqe51SourcePackage } from "../../lib/question-engine/pwqe51-source.ts";
import { digest, plain, rows } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import { annotationRulesDigest } from "../../lib/server/reports/pwrp71-source-annotation.ts";
import { acceptedLayerBindings, type AcceptedSourceLayers } from "../../lib/server/reports/pwrp71-source-layers.ts";
import { buildPwrp71AuthoredQuestionContext } from "../../lib/server/reports/pwrp71-question-context.ts";
import { buildSourceAnswerRecord } from "../../lib/server/reports/pwrp71-source-record.ts";
import { sourceStagePrompt } from "../../lib/server/reports/pwrp71-source-prompts.ts";
import {
  issueSourcePrecisionCorrectionSeed,
  V121_ATT_PRECISION_BASELINE_MANIFEST,
  V121_ATT_PRECISION_BASELINE_MANUSCRIPT,
  type SourcePrecisionCorrectionSeed,
} from "../../lib/server/reports/pwrp71-source-precision-correction.ts";
import { loadPwrp71SourcePackage, type Pwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";
import type { Pwrp71StructuralReviewReceipt } from "../../lib/server/reports/pwrp71-review.ts";
import { validatePwrp71ReportDraft, type Pwrp71ReportArtifact } from "../../lib/server/reports/pwrp71-validation.ts";

type Row = Record<string, any>;
interface FilePin { readonly path: string; readonly sha256: string }
const V121_ACCEPTANCE: FilePin = {
  path: ".codex-temp/v121-att-acceptance.json",
  sha256: "4d09501e3fd5cf4cd626482a0a642871d3ac9096689807a3f5ae4f7b9c25785b",
};
const V119_TERMINAL: FilePin = {
  path: ".codex-temp/v119-root-terminal-disposition.json",
  sha256: "609c7469b8ccf34586bebaee21ba24ebc93f7f4e9eb100df324f4176f4bbc8a2",
};
const CURRENT_MANIFEST = "c25e6003c8a80d25fe31fd9053cca42134abd6def5c89bda78e4b7ef29ad6026";
const V121_OUTPUT_DIRECTORY = ".report-dev/ellis-att-reconstruction-v121-20261210";
const V119_REPORT_DIRECTORY = ".report-dev/ellis-report-suite-v119-20261208/reports/ATT";
const V119_ATT_SOURCE_INPUT = `${V119_REPORT_DIRECTORY}/source-input.json`;
const V119_ATT_SOURCE_INPUT_SHA256 = "750a7925f5ababd81158861d5963dca5292863704c97c662cdbfe36adb11323a";
const rawSha = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
const same = (actual: unknown, expected: unknown, message: string) => assert.equal(digest(actual), digest(expected), message);

/**
 * Fixed V121 ATT diagnostic only. It verifies this exact historical acceptance and
 * current draft compatibility; it creates no new report acceptance or native admission.
 */
export async function loadAcceptedAttPrecisionCorrection(input: {
  readonly episodeId: string;
  readonly source: Pwrp71SourcePackage;
  readonly packet: JsonObject;
  readonly sourceRecord: JsonObject;
  readonly canonicalSource: JsonObject;
  readonly acceptedLayers: AcceptedSourceLayers;
  readonly workspaceRoot?: string;
}): Promise<{ seed: SourcePrecisionCorrectionSeed; compatibility: JsonObject }> {
  const root = await realpath(input.workspaceRoot ?? process.cwd());
  const checkedFiles: Record<string, string> = {};
  async function checkedBytes(pin: FilePin): Promise<Buffer> {
    assert.match(pin.sha256, /^[a-f0-9]{64}$/u, "Historical file needs its qualified immutable digest.");
    const file = path.resolve(root, pin.path), resolved = await realpath(file), relative = path.relative(root, resolved);
    assert.ok(relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative), "Historical evidence must remain within the selected workspace.");
    const bytes = await readFile(resolved);
    assert.equal(rawSha(bytes), pin.sha256, `Immutable evidence changed: ${file}`);
    checkedFiles[file] = pin.sha256;
    return bytes;
  }
  const json = async (pin: FilePin): Promise<Row> => JSON.parse((await checkedBytes(pin)).toString("utf8")) as Row;
  function boundPin(file: string, bindings: Row): FilePin {
    const absolute = path.resolve(root, file);
    const matches = Object.entries(bindings).filter(([key]) => path.resolve(root, key) === absolute);
    assert.equal(matches.length, 1, `Historical closure must identify exactly one ${absolute}`);
    const expected = matches[0][1];
    assert.equal(typeof expected, "string", `Historical closure omits the digest for ${absolute}`);
    return { path: absolute, sha256: expected };
  }
  const v121 = (name: string) => `${V121_OUTPUT_DIRECTORY}/${name}`;
  const v119 = (name: string) => `${V119_REPORT_DIRECTORY}/${name}`;

  const acceptance = await json(V121_ACCEPTANCE);
  assert.equal(acceptance.schema, "v121-att-reconstruction-root-acceptance/1");
  assert.equal(acceptance.status, "ACCEPTED_SCOPED"); assert.equal(acceptance.rootReviewed, true);
  assert.equal(acceptance.ordinaryApplicationAccepted, true); assert.equal(acceptance.pdfDelivered, true);
  assert.equal(acceptance.nativeCalls, 0); assert.equal(acceptance.newNativeHistoryRows, 0);
  assert.equal(acceptance.publicResponseReplays, 3); assert.equal(acceptance.originalAttBoundaryStatus, "failed");
  assert.equal(acceptance.historicalExclusivityAndSkippedTaskContextProof, "UNPROVED");
  assert.equal(acceptance.synthesisAdmitted, false); assert.equal(acceptance.productionActivation, false);

  const basis = await json(acceptance.basis);
  const independent = await json(acceptance.independentReview);
  const reconstruction = await json(acceptance.reconstructionReceipt);
  assert.equal(basis.schema, "v121-att-reconstruction-basis/1");
  assert.equal(basis.scope, "EXACT_QUALIFIED_PUBLIC_RESPONSE_RECONSTRUCTION_AND_PDF_DELIVERY");
  assert.equal(independent.schema, "v121-att-reconstruction-independent/1");
  assert.equal(independent.status, "ACCEPT_SCOPED"); assert.equal(independent.nonblockingF01Preserved, true);
  assert.equal(independent.ordinaryAcceptanceRecomputed, true);
  same(independent.basis, acceptance.basis, "Independent V121 review must bind this exact basis.");
  assert.equal(independent.artifactSha256, acceptance.artifact.sha256);
  assert.equal(independent.reviewSha256, acceptance.review.sha256);
  assert.equal(independent.manuscriptSha256, acceptance.manuscript.sha256);
  assert.equal(independent.pdfSha256, acceptance.pdf.sha256);
  assert.equal(reconstruction.schema, "v121-exact-att-reconstruction/1");
  assert.equal(reconstruction.nativeCalls, 0); assert.equal(reconstruction.newNativeCompletions, 0);
  assert.equal(reconstruction.replayedPublicResponses, 3); assert.equal(reconstruction.originalAttBoundaryStatus, "failed");
  assert.equal(reconstruction.originalPostflightExclusivityAndTaskContextUnproved, true);
  assert.equal(reconstruction.applicationAccepted, true); assert.equal(reconstruction.independentlyAccepted, false);
  assert.equal(reconstruction.freshReportGeneration, false); assert.equal(reconstruction.synthesisAdmitted, false);
  assert.equal(reconstruction.sourceManifestSha256, V121_ATT_PRECISION_BASELINE_MANIFEST);
  assert.equal(reconstruction.manuscriptSha256, V121_ATT_PRECISION_BASELINE_MANUSCRIPT);
  assert.equal(reconstruction.inputBindingsSha256, basis.outputBindings[path.resolve(root, v121("input-bindings.json"))]);
  assert.equal(basis.reconstructionReceiptSha256, acceptance.reconstructionReceipt.sha256);
  assert.equal(basis.nativeCalls, 0); assert.equal(basis.historicalResponsesReplayed, 3);
  assert.equal(basis.originalBoundaryStatus, "failed");
  assert.equal(basis.historicalExclusivityAndSkippedTaskContextProof, "UNPROVED");
  assert.equal(basis.currentApplicationAccepted, true); assert.equal(basis.independentlyAccepted, false);

  const outputs = plain(basis.outputBindings);
  const artifacts = [
    "artifact.json", "compiled-annotation-artifact.json", "delivery-start.json", "delivery-stored-validation.json",
    "event-001.json", "event-002.json", "event-003.json", "event-004.json", "event-005.json",
    "final-review-receipt.json", "historical-public-output-01.json", "historical-public-output-02.json",
    "historical-public-output-03.json", "input-bindings.json", "manuscript.md", "outcome.json",
    "pdf-extracted.txt", "pdf-verification.json", "provider-callback-001.json", "provider-callback-002.json",
    "provider-callback-003.json", "reconstruction-receipt.json", "replay-01.json", "replay-02.json",
    "replay-03.json", "report.md", "report.pdf", "report.unverified.pdf", "review.json", "source-input.json",
    "start.json", "stored-validation.json",
  ];
  const storedV121 = (name: string) => json(boundPin(v121(name), outputs));
  for (const name of artifacts) await checkedBytes(boundPin(v121(name), outputs));
  const artifact = await storedV121("artifact.json") as Pwrp71ReportArtifact;
  assert.ok(artifact.source_annotation !== null && typeof artifact.source_annotation === "object" && !Array.isArray(artifact.source_annotation),
    "The pinned ATT artifact must contain an object source annotation.");
  const sourceAnnotation = artifact.source_annotation;
  assert.ok(sourceAnnotation.binding !== null && typeof sourceAnnotation.binding === "object" && !Array.isArray(sourceAnnotation.binding),
    "The pinned ATT source annotation must contain an object binding.");
  const annotationBinding = sourceAnnotation.binding;
  const receipt = await storedV121("final-review-receipt.json") as Pwrp71StructuralReviewReceipt;
  const review = await storedV121("review.json");
  const manuscript = await checkedBytes(boundPin(v121("manuscript.md"), outputs));
  const sourceInput = await storedV121("source-input.json");
  const reviewEvent = await storedV121("event-005.json");
  const replay = await storedV121("replay-03.json");
  const callbacks = await Promise.all([1, 2, 3].map(n => storedV121(`provider-callback-${String(n).padStart(3, "0")}.json`)));
  const inputBindings = await storedV121("input-bindings.json");
  assert.equal(Object.keys(inputBindings).length, 2181);
  same(inputBindings, basis.inputBindings, "Reconstructed input-binding inventory differs from the accepted basis.");
  assert.equal(digest(artifact), "14e381d9a38e85528e1dc6a93806ed16da71b8212dc0b7dad10e6c78a019aa12");
  assert.equal(digest(receipt), "49d70f38b633535f5353683e2c999d60e110e4b26cd95bd3131e984a062382d5");
  assert.equal(digest(review), "235f97f47b48b7073614ffb65c7e274946ad103f78b969c3ce6653af55d5828e");
  assert.equal(digest(review.issues), "44d1a73005c6066627189c8847b555f0714a6f97ffd4c3fab1b2e2bc05220207");
  assert.equal(rawSha(manuscript), V121_ATT_PRECISION_BASELINE_MANUSCRIPT);
  assert.equal(artifact.report_type, "ATT"); assert.equal(artifact.source_manifest_sha256, V121_ATT_PRECISION_BASELINE_MANIFEST);
  assert.equal(artifact.draft.manuscript, manuscript.toString("utf8"));
  assert.equal(receipt.receipt_type, "pwrp71_structural_review_receipt");
  assert.equal(receipt.verdict, "accept"); assert.equal(review.verdict, "accept"); assert.equal(review.revision_target, "none");
  assert.deepEqual(review.quality_assessment, { source_fidelity: "adequate", richness: "adequate", prose: "adequate" });
  assert.equal(rows(review.issues).length, 1); assert.equal(rows(review.issues)[0].id, "F01");
  assert.equal(rows(review.issues)[0].disposition, "precision_note");
  same(receipt.review, review, "The V121 full acceptance receipt must retain the complete review and original F01 wording.");
  assert.equal(receipt.review_sha256, "235f97f47b48b7073614ffb65c7e274946ad103f78b969c3ce6653af55d5828e");
  assert.equal(receipt.reviewed_draft_sha256, "5abffd81b407c15bc501caa14092d90fdf047f79c8dd31b0d936eea153920d3b");
  assert.equal(receipt.reviewed_manuscript_sha256, V121_ATT_PRECISION_BASELINE_MANUSCRIPT);
  assert.equal(receipt.reviewed_source_annotation_sha256, "544d7c61165355070b6e7ad5f9c58391e4a50009b925a609a5aec0cad636abed");
  assert.equal(receipt.reviewed_evidence_sha256, sourceInput.packet.content_sha256);
  assert.equal(receipt.accepted_layers_sha256, digest({}));
  assert.equal(reviewEvent.type, "review_receipt"); assert.equal(reviewEvent.reportType, "ATT");
  same(reviewEvent.receipt, receipt, "V121 ordinary review event must retain the exact acceptance receipt.");
  assert.equal(replay.ordinal, 3); assert.equal(replay.kind, "qualified_historical_public_response");
  assert.equal(replay.originalStatus, "failed"); assert.equal(replay.newNativeInference, false);
  assert.equal(reviewEvent.attemptId, replay.applicationRequestIdentity);
  assert.equal(callbacks[2].request.idempotencyKey, reviewEvent.attemptId);
  assert.equal(callbacks[2].phase, "review");
  const thirdPublicReview = JSON.parse((await checkedBytes(boundPin(v121("historical-public-output-03.json"), outputs))).toString("utf8")) as Row;
  assert.equal(replay.outputSha256, outputs[path.resolve(root, v121("historical-public-output-03.json"))]);
  same(thirdPublicReview, { verdict: review.verdict, revision_target: review.revision_target, issues: review.issues,
    quality_assessment: review.quality_assessment, summary: review.summary },
  "The V121 ordinary review must retain the exact third qualified public response.");
  assert.equal(acceptance.artifact.sha256, outputs[path.resolve(root, v121("artifact.json"))]);
  assert.equal(acceptance.review.sha256, outputs[path.resolve(root, v121("review.json"))]);
  assert.equal(acceptance.sourceInput.sha256, outputs[path.resolve(root, v121("source-input.json"))]);
  assert.equal(acceptance.manuscript.sha256, outputs[path.resolve(root, v121("manuscript.md"))]);
  assert.equal(acceptance.pdf.sha256, outputs[path.resolve(root, v121("report.pdf"))]);

  const v119Terminal = await json(V119_TERMINAL);
  assert.equal(v119Terminal.schema, "v119-root-terminal-disposition/1");
  assert.equal(v119Terminal.actualOutcome, "SUITE_COMPLETED_WITH_FAILURES_NO_RETRY");
  assert.equal(v119Terminal.originalFailurePreserved, true);
  assert.equal(v119Terminal.attRawAcceptIsNotApplicationAcceptance, true);
  assert.equal(v119Terminal.sourceManifestSha256, V121_ATT_PRECISION_BASELINE_MANIFEST);
  const terminalBasis = await json(v119Terminal.terminalEvidence);
  const terminalIndependent = await json(v119Terminal.independentReview);
  const v119Run = await json(v119Terminal.runReceipt);
  assert.equal(terminalIndependent.status, "ACCEPT_QUALIFIED_TERMINAL_WITH_FAILURE");
  same(terminalIndependent.terminalBasis, v119Terminal.terminalEvidence, "Original failed-terminal review must bind its exact V119 basis.");
  assert.equal(terminalIndependent.failedCall.label, "ATT-03");
  assert.equal(terminalIndependent.failedCall.providerBoundaryStatus, "failed");
  assert.equal(terminalIndependent.failedCall.applicationConsumedReview, false);
  assert.equal(terminalIndependent.failedCall.acceptedArtifact, false);
  assert.equal(rows(v119Terminal.actualRequestRows).find(row => row.reportType === "ATT" && row.ordinal === 3)?.status, "failed");
  assert.equal(rows(v119Run.reports).find(row => row.reportType === "ATT")?.applicationAccepted, false);
  const preparedPin = { path: terminalBasis.preparedPath, sha256: terminalBasis.preparedSha256 };
  const prepared = await json(preparedPin);
  assert.equal(prepared.schema, "v119-report-suite-prepared/1");
  assert.equal(prepared.gitHead, "829a4159e5c6928b5c647c57fdbf6d51acb5c452");
  assert.equal(prepared.sourceManifestSha256, V121_ATT_PRECISION_BASELINE_MANIFEST);
  const historicalOutputs = plain(terminalBasis.outputBindings);
  const storedV119 = (name: string) => json(boundPin(v119(name), historicalOutputs));
  const historicalSourceInput = await storedV119("source-input.json");
  const historicalRequests = await Promise.all([1, 2, 3].map(n => storedV119(`calls/${String(n).padStart(2, "0")}/request.json`)));
  assert.equal(boundPin(V119_ATT_SOURCE_INPUT, basis.inputBindings).sha256, V119_ATT_SOURCE_INPUT_SHA256);
  same(historicalSourceInput, sourceInput, "V121 source input differs from the original V119 ATT factual source.");
  const originalRunReports = rows(v119Run.reports);
  assert.equal(originalRunReports.find(row => row.reportType === "ATT")?.applicationAccepted, false);
  assert.equal(Object.keys(input.acceptedLayers).length, 0);
  same(acceptedLayerBindings(input.acceptedLayers), annotationBinding.accepted_layer_bindings,
    "ATT must preserve its exact empty accepted-layer binding.");
  same(input.packet, sourceInput.packet, "Current packet differs from the V121 accepted factual source.");
  same(input.sourceRecord, sourceInput.record, "Current answer record differs from the V121 accepted factual source.");
  const requestData = (request: Row): Row => {
    assert.equal(typeof request.prompt, "string");
    return JSON.parse(request.prompt.slice(request.prompt.lastIndexOf("\n\n") + 2)) as Row;
  };
  same(input.canonicalSource, requestData(historicalRequests[1]).source,
    "Correction source differs from the actual historical ATT annotation input.");
  same(input.canonicalSource, callbacks[1].assessmentData.source,
    "Correction source differs from the exact V121 ordinary annotation input.");
  same(requestData(historicalRequests[2]).source, input.canonicalSource,
    "Original ATT review must have received the same source as its annotation stage.");
  same(requestData(historicalRequests[0]).source_record, sourceInput.record,
    "Original ATT author must have received the complete answer record.");

  const questionSource = await loadPwqe51SourcePackage(root);
  const context = buildPwrp71AuthoredQuestionContext(input.packet, questionSource);
  same(context, sourceInput.context, "Current authored questions differ from the V121 factual source.");
  same(buildSourceAnswerRecord(input.packet, context), sourceInput.record,
    "Current source construction differs from the V121 complete answer record.");
  const loaded = await loadPwrp71SourcePackage(root);
  same(input.source, loaded, "Caller source differs from the verified current PWRP 7.1 package.");
  assert.equal(loaded.manifestSha256, CURRENT_MANIFEST);
  const selectedPrompts: JsonObject = {};
  for (const [index, stage] of (["manuscript", "annotation", "source_review"] as const).entries()) {
    const selected = sourceStagePrompt(loaded, "ATT", stage);
    assert.equal(historicalRequests[index].system, selected, `Historical ATT ${stage} request differs from the current ATT prompt selection.`);
    assert.equal(callbacks[index].request.system, selected, `V121 ATT ${stage} request differs from the current ATT prompt selection.`);
    selectedPrompts[stage] = { historical_request_sha256: boundPin(v119(`calls/${String(index + 1).padStart(2, "0")}/request.json`), historicalOutputs).sha256,
      v121_callback_sha256: boundPin(v121(`provider-callback-${String(index + 1).padStart(3, "0")}.json`), outputs).sha256,
      selected_prompt_sha256: rawSha(selected), historical_exact_match: true, v121_exact_match: true };
  }
  const annotationSha = annotationRulesDigest(loaded, "ATT");
  assert.equal(annotationBinding.annotation_rules_sha256, annotationSha);

  const oldBindings = plain(prepared.currentBindings), reportingRoot = path.resolve(root, "reporting");
  const historicalResources = (prepared.sourceFiles as string[]).map(file => path.resolve(root, file))
    .filter(file => file.startsWith(reportingRoot + path.sep) && file !== path.join(reportingRoot, "contracts/report_release_manifest.json"))
    .map(file => path.relative(reportingRoot, file).replaceAll("\\", "/")).sort();
  assert.deepEqual(Object.keys(loaded.manifest.files).sort(), [...historicalResources, "prompts/17_SOURCE_REPAIR_PROMPT.md"].sort(),
    "Current reporting resources must be the historical source population plus its single declared sourceRepair resource.");
  for (const resource of historicalResources) {
    const historical = boundPin(path.join("reporting", resource), oldBindings);
    if (resource === "prompts/16_SOURCE_REVIEW_PROMPT.md") {
      assert.equal(historical.sha256, "fb3440ec6b83dd058a29796503831061a64ab25c9285f714ff66835725d7253d");
      continue;
    }
    assert.equal(loaded.manifest.files[resource], historical.sha256, `Historical reporting resource changed: ${resource}`);
    await checkedBytes(historical);
  }
  const seams = new Set(["generator.ts", "pwrp71-source.ts", "pwrp71-source-prompts.ts", "pwrp71-source-pipeline.ts"]);
  const semanticFiles = (prepared.sourceFiles as string[]).filter(file => {
    const normalized = file.replaceAll("\\", "/");
    return (normalized.startsWith("lib/server/reports/") && !seams.has(path.basename(file)))
      || normalized.startsWith("lib/question-engine/") || normalized.startsWith("lib/report-contracts/")
      || normalized.startsWith("specs/patternwork/question-engine-v5.1/") || normalized === "scripts/report-dev/source.ts";
  });
  for (const file of semanticFiles) await checkedBytes(boundPin(file, oldBindings));

  const compatibility: JsonObject = {
    kind: "qualified_v121_att_source_compatible",
    historical_acceptance: { path: path.resolve(root, V121_ACCEPTANCE.path), sha256: V121_ACCEPTANCE.sha256 },
    historical_basis: acceptance.basis, historical_independent_review: acceptance.independentReview,
    historical_reconstruction: acceptance.reconstructionReceipt, original_v119_terminal: { path: path.resolve(root, V119_TERMINAL.path), sha256: V119_TERMINAL.sha256 },
    historical_source_manifest_sha256: V121_ATT_PRECISION_BASELINE_MANIFEST,
    current_manifest_sha256: loaded.manifestSha256,
    baseline_manuscript_sha256: V121_ATT_PRECISION_BASELINE_MANUSCRIPT,
    baseline_artifact_sha256: digest(artifact), baseline_receipt_sha256: digest(receipt), issue_array_sha256: digest(review.issues),
    accepted_layer_bindings: {}, selected_prompt_comparisons: selectedPrompts, annotation_rules_sha256: annotationSha,
    semantic_files_checked: semanticFiles.length,
    declared_delta: "Dedicated sourceRepair resource/dispatch and precision-entry routing; source-review resource revision marker/SYNTHESIS-only change. Actual ATT author/annotation/review selected prompts, reporting schemas, and bound compiler/factual-source semantics are unchanged.",
    historical_acceptance_relabelled: false, historical_att_failure_preserved: true,
    current_baseline_acceptance_created: false, current_draft_compatible: true, current_wrapper_retained: false,
    checked_files: checkedFiles,
  };
  const compatible = validatePwrp71ReportDraft({ value: artifact.draft, reportType: "ATT", packet: input.packet,
    source: loaded, snapshotId: String(input.packet.snapshot_id), acceptedLayers: input.acceptedLayers });
  assert.ok(compatible.ok, `Historical V121 ATT draft is not currently compatible: ${JSON.stringify(compatible.issues)}`);
  const seed = issueSourcePrecisionCorrectionSeed({ ...input, reportType: "ATT", baselineArtifact: artifact, baselineReceipt: receipt,
    baselineReviewAttemptId: reviewEvent.attemptId, baselineRunBindingSha256: acceptance.basis.sha256, compatibility });
  return { seed, compatibility };
}
