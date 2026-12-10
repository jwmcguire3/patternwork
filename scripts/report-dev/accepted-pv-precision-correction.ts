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
import { issueSourcePrecisionCorrectionSeed, V119_PV_PRECISION_BASELINE_MANIFEST, V119_PV_PRECISION_BASELINE_MANUSCRIPT,
  type SourcePrecisionCorrectionSeed } from "../../lib/server/reports/pwrp71-source-precision-correction.ts";
import { loadPwrp71SourcePackage, type Pwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";
import type { Pwrp71StructuralReviewReceipt } from "../../lib/server/reports/pwrp71-review.ts";
import { validatePwrp71ReportDraft, type Pwrp71ReportArtifact } from "../../lib/server/reports/pwrp71-validation.ts";

type Row = Record<string, any>;
interface FilePin { readonly path: string; readonly sha256: string }
const TERMINAL = { path: ".codex-temp/v119-root-terminal-disposition.json", sha256: "609c7469b8ccf34586bebaee21ba24ebc93f7f4e9eb100df324f4176f4bbc8a2" };
const CURRENT_MANIFEST = "c25e6003c8a80d25fe31fd9053cca42134abd6def5c89bda78e4b7ef29ad6026";
const HISTORICAL_HEAD = "829a4159e5c6928b5c647c57fdbf6d51acb5c452";
const REPORT_DIRECTORY = ".report-dev/ellis-report-suite-v119-20261208/reports/PV";
const rawSha = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
const same = (actual: unknown, expected: unknown, message: string) => assert.equal(digest(actual), digest(expected), message);

/** Fixed V119 PV diagnostic only: proves historical acceptance and current compatibility, not new acceptance or native admission. */
export async function loadAcceptedPvPrecisionCorrection(input: {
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
    // V119 output bindings are relative; its source bindings are absolute.
    const absolute = path.resolve(root, file);
    const matches = Object.entries(bindings).filter(([key]) => path.resolve(root, key) === absolute);
    assert.equal(matches.length, 1, `Historical closure must identify exactly one ${absolute}`);
    const expected = matches[0][1];
    assert.equal(typeof expected, "string", `Historical closure omits the digest for ${absolute}`);
    return { path: absolute, sha256: expected };
  }

  const terminal = await json(TERMINAL);
  assert.equal(terminal.schema, "v119-root-terminal-disposition/1");
  assert.equal(terminal.qualified, true); assert.equal(terminal.independentReviewConsumed, true);
  assert.equal(terminal.actualOutcome, "SUITE_COMPLETED_WITH_FAILURES_NO_RETRY");
  assert.equal(terminal.originalFailurePreserved, true); assert.equal(terminal.attRawAcceptIsNotApplicationAcceptance, true);
  assert.equal(terminal.gitHead, HISTORICAL_HEAD); assert.equal(terminal.sourceManifestSha256, V119_PV_PRECISION_BASELINE_MANIFEST);
  const basis = await json(terminal.terminalEvidence), independent = await json(terminal.independentReview), run = await json(terminal.runReceipt);
  assert.equal(basis.schema, "v119-suite-terminal-basis/1"); assert.equal(basis.sourceAndProfileHeldForTerminalReview, true);
  assert.equal(basis.recordedStatus, terminal.actualOutcome); assert.equal(basis.gitHead, HISTORICAL_HEAD);
  assert.equal(basis.sourceManifestSha256, V119_PV_PRECISION_BASELINE_MANIFEST);
  assert.equal(independent.schema, "v119-terminal-independent/1"); assert.equal(independent.status, "ACCEPT_QUALIFIED_TERMINAL_WITH_FAILURE");
  same(independent.terminalBasis, terminal.terminalEvidence, "Independent qualification must bind this exact terminal basis.");
  assert.equal(independent.receiptSha256, terminal.runReceipt.sha256);
  assert.equal(independent.storedArtifactAndDeliveryBindingsVerified, true);
  assert.equal(independent.failedCall.label, "ATT-03"); assert.equal(independent.failedCall.providerBoundaryStatus, "failed");
  assert.equal(independent.failedCall.applicationConsumedReview, false); assert.equal(independent.failedCall.acceptedArtifact, false);
  assert.equal(path.resolve(root, basis.receiptPath), path.resolve(root, terminal.runReceipt.path));
  assert.equal(basis.receiptSha256, terminal.runReceipt.sha256);
  const preparedPin = { path: basis.preparedPath, sha256: basis.preparedSha256 };
  const prepared = await json(preparedPin), approval = await json({ path: basis.approvalPath, sha256: basis.approvalSha256 });
  const gate = await json(approval.reviewGate);
  assert.equal(prepared.schema, "v119-report-suite-prepared/1"); assert.equal(prepared.status, "PREPARED_AWAITING_ROOT_ACCEPTANCE");
  assert.equal(prepared.gitHead, HISTORICAL_HEAD); assert.equal(prepared.sourceManifestSha256, V119_PV_PRECISION_BASELINE_MANIFEST);
  assert.equal(approval.schema, "v119-report-suite-prepared-acceptance/1"); assert.equal(approval.status, "ACCEPTED"); assert.equal(approval.rootReviewed, true);
  assert.equal(gate.schema, "v119-report-suite-prepared-review/1"); assert.equal(gate.status, "ACCEPTED_SCOPED");
  assert.equal(gate.independentVerdict, "ACCEPT_PREPARED"); assert.equal(gate.rootConsumed, true);
  for (const row of [approval, gate, run]) {
    assert.equal(row.preparedSha256, preparedPin.sha256); assert.equal(row.rootInputsSha256, prepared.rootInputsSha256);
  }
  assert.equal(run.schema, "v119-interrupted-source-report-suite-continuation/1"); assert.equal(run.status, terminal.actualOutcome);
  assert.equal(run.gitHead, HISTORICAL_HEAD); assert.equal(run.sourceManifestSha256, V119_PV_PRECISION_BASELINE_MANIFEST);
  assert.equal(run.acceptanceSha256, basis.approvalSha256); assert.equal(run.reviewGateSha256, approval.reviewGate.sha256);
  assert.deepEqual(run.finalizationErrors, []); assert.deepEqual(basis.finalizationErrors, []);
  same(prepared.product, run.productAcceptance, "The historical run must retain its exact accepted product identity.");
  const product = prepared.product;
  assert.equal(product.schema, "v118-product-root-acceptance/1"); assert.equal(product.status, "ACCEPTED_SCOPED"); assert.equal(product.rootReviewed, true);
  assert.equal(product.gitHead, HISTORICAL_HEAD); assert.equal(product.sourceManifestSha256, V119_PV_PRECISION_BASELINE_MANIFEST);
  const pdfAcceptance = await json(product.pdfAcceptance), pdfReview = await json(product.independentReview);
  const productBasis = await json(pdfAcceptance.basis), reportingAcceptance = await json(product.priorReportingAcceptance);
  assert.equal(pdfAcceptance.schema, "v118-pdf-root-acceptance/1"); assert.equal(pdfAcceptance.status, "ACCEPTED_SCOPED"); assert.equal(pdfAcceptance.rootReviewed, true);
  assert.equal(pdfReview.schema, "v118-pdf-independent/2"); assert.equal(pdfReview.status, "ACCEPT_SCOPED");
  same(pdfReview.basis, pdfAcceptance.basis, "PDF product qualification must identify the same exact basis.");
  same(pdfAcceptance.independentReview, product.independentReview, "Product acceptance must retain its independent PDF review.");
  assert.equal(productBasis.schema, "v118-pdf-review-basis/2"); assert.equal(productBasis.sourceManifestSha256, V119_PV_PRECISION_BASELINE_MANIFEST);
  assert.equal(reportingAcceptance.schema, "v116-product-root-acceptance/1"); assert.equal(reportingAcceptance.status, "ACCEPTED_SCOPED");
  assert.equal(reportingAcceptance.rootReviewed, true); assert.equal(reportingAcceptance.sourceManifestSha256, V119_PV_PRECISION_BASELINE_MANIFEST);
  const reportingReview = await json(reportingAcceptance.independentReview);
  assert.equal(reportingReview.schema, "v116-review-authority-independent-product-review/1"); assert.equal(reportingReview.verdict, "ACCEPT_SCOPED_PRODUCT_CHANGE");

  const outputs = plain(basis.outputBindings);
  const stored = (name: string) => json(boundPin(`${REPORT_DIRECTORY}/${name}`, outputs));
  const artifact = await stored("artifact.json") as Pwrp71ReportArtifact;
  const receipt = await stored("final-review-receipt.json") as Pwrp71StructuralReviewReceipt;
  const review = await stored("review.json"), packet = await stored("packet.json"), record = await stored("source-record.json");
  const sourceInput = await stored("source-input.json"), annotation = await stored("source-annotation.json");
  const reportReceipt = await stored("report-receipt.json"), reviewEvent = await stored("event-005.json");
  assert.equal(digest(artifact), "f451b6072ad254d268101f0468aa233258132a76a1d416cbe743f0ba31203661");
  assert.equal(digest(receipt), "15d9c08f116d16f1d8e85e46ad659e6b466cd656c717c2a51f4f1ce00fc0c6b5");
  assert.equal(digest(review), "d2a0e69a928744449c55d0ab7e175cee6cc3070adece7d743ba0ffa00d6d5460");
  assert.equal(digest(review.issues), "9e86f920de389c2decedd9b704c5076656a1857a73625ea427bc77510a136954");
  assert.deepEqual(rows(review.issues).map(row => row.id), ["PV-01", "PV-02"]);
  assert.equal(artifact.report_type, "PV"); assert.equal(artifact.source_manifest_sha256, V119_PV_PRECISION_BASELINE_MANIFEST);
  assert.equal(receipt.verdict, "accept"); assert.equal(review.verdict, "accept"); assert.equal(review.revision_target, "none");
  assert.deepEqual(review.quality_assessment, { source_fidelity: "adequate", richness: "adequate", prose: "adequate" });
  same(receipt.review, review, "The full acceptance receipt must retain the entire original review.");
  same(artifact.source_annotation, annotation, "The original artifact must retain its exact annotation envelope.");
  const manuscript = await checkedBytes(boundPin(`${REPORT_DIRECTORY}/manuscript.md`, outputs));
  assert.equal(rawSha(manuscript), V119_PV_PRECISION_BASELINE_MANUSCRIPT);
  assert.equal(artifact.draft.manuscript, manuscript.toString("utf8"));
  assert.equal(reviewEvent.type, "review_receipt"); same(reviewEvent.receipt, receipt, "The review event must retain the complete original receipt.");
  assert.equal(reviewEvent.attemptId, `${prepared.invocationKey}:PV:review:codex-cli-sol-xhigh:attempt-3`);
  assert.equal(reportReceipt.schema, "v119-report-receipt/1"); assert.equal(reportReceipt.reportType, "PV");
  assert.equal(reportReceipt.status, "FRESH_REPORT_DELIVERED_UNASSESSED"); assert.equal(reportReceipt.applicationAccepted, true); assert.equal(reportReceipt.outcomeOk, true);
  assert.equal(reportReceipt.preparedSha256, preparedPin.sha256); assert.equal(reportReceipt.sourceManifestSha256, V119_PV_PRECISION_BASELINE_MANIFEST);
  assert.equal(reportReceipt.artifactSha256, boundPin(`${REPORT_DIRECTORY}/artifact.json`, outputs).sha256);
  assert.equal(reportReceipt.reviewSha256, boundPin(`${REPORT_DIRECTORY}/review.json`, outputs).sha256);
  assert.equal(reportReceipt.manuscriptSha256, V119_PV_PRECISION_BASELINE_MANUSCRIPT);
  assert.equal(reportReceipt.semanticRepairDecisions, 0); assert.equal(reportReceipt.providerCallbackEntries, 3);
  same(rows(run.reports).find(row => row.reportType === "PV"), reportReceipt, "The suite receipt must retain the exact accepted PV report receipt.");
  assert.equal(rows(run.reports).find(row => row.reportType === "ATT")?.applicationAccepted, false);
  assert.deepEqual(Object.keys(input.acceptedLayers), []);
  same(acceptedLayerBindings(input.acceptedLayers), plain(annotation.binding).accepted_layer_bindings, "PV must retain its empty accepted-layer binding.");
  same(input.packet, packet, "Correction packet differs from the historically accepted evidence.");
  same(sourceInput.packet, packet, "Historical source-input evidence differs.");
  same(input.sourceRecord, record, "Correction source record differs from the original complete answers.");
  same(sourceInput.record, record, "Historical answer-record identity differs.");
  const requests = await Promise.all([1, 2, 3].map(ordinal => stored(`calls/${String(ordinal).padStart(2, "0")}/request.json`)));
  const requestData = (request: Row): Row => {
    assert.equal(typeof request.prompt, "string");
    return JSON.parse(request.prompt.slice(request.prompt.lastIndexOf("\n\n") + 2)) as Row;
  };
  same(input.canonicalSource, requestData(requests[1]).source, "Correction canonical source differs from the actual historically supplied source.");
  same(requestData(requests[2]).source, input.canonicalSource, "The accepted review must have received the same original source.");
  same(requestData(requests[0]).source_record, record, "The accepted author must have received the complete original record.");
  const questionSource = await loadPwqe51SourcePackage(root), context = buildPwrp71AuthoredQuestionContext(input.packet, questionSource);
  same(context, sourceInput.context, "Current authored questions differ from the historical factual source.");
  same(buildSourceAnswerRecord(input.packet, context), record, "Current source construction differs from the historical answer record.");

  const loaded = await loadPwrp71SourcePackage(root);
  same(input.source, loaded, "Current loaded source differs from the verified pinned package.");
  assert.equal(loaded.manifestSha256, CURRENT_MANIFEST);
  const promptComparisons: JsonObject = {};
  for (const [index, stage] of (["manuscript", "annotation", "source_review"] as const).entries()) {
    const selected = sourceStagePrompt(loaded, "PV", stage);
    assert.equal(requests[index].system, selected, `The actual historical PV ${stage} prompt differs from the current selected prompt.`);
    promptComparisons[stage] = { historical_request: { ...boundPin(`${REPORT_DIRECTORY}/calls/${String(index + 1).padStart(2, "0")}/request.json`, outputs) },
      selected_prompt_sha256: rawSha(selected), exact_match: true };
  }
  assert.equal(plain(annotation.binding).annotation_rules_sha256, annotationRulesDigest(loaded, "PV"));
  const commissionBasis = await json({ path: ".codex-temp/v127-product-basis-g2.json", sha256: "12b525446ddbe7f88dbae6aa12f8d8d4e1cf61e3760c19f5df9cf61b4c586d7a" });
  assert.equal(commissionBasis.scope, "DEDICATED_SOURCE_FIRST_MANUSCRIPT_REPAIR_COMMISSION");
  assert.equal(commissionBasis.currentManifest.sha256, CURRENT_MANIFEST);
  for (const file of ["lib/server/reports/pwrp71-source.ts", "lib/server/reports/pwrp71-source-prompts.ts"]) {
    await checkedBytes(boundPin(file, commissionBasis.bindings));
  }
  const oldBindings = plain(prepared.currentBindings), reportingRoot = path.resolve(root, "reporting");
  const historicalResources = (prepared.sourceFiles as string[]).map(file => path.resolve(root, file))
    .filter(file => file.startsWith(reportingRoot + path.sep) && file !== path.join(reportingRoot, "contracts/report_release_manifest.json"))
    .map(file => path.relative(reportingRoot, file).replaceAll("\\", "/")).sort();
  assert.deepEqual(Object.keys(loaded.manifest.files).sort(), [...historicalResources, "prompts/17_SOURCE_REPAIR_PROMPT.md"].sort(), "Only the declared repair resource may be added.");
  for (const resource of historicalResources) {
    const original = boundPin(path.join("reporting", resource), oldBindings);
    if (resource === "prompts/16_SOURCE_REVIEW_PROMPT.md") {
      assert.equal(original.sha256, "fb3440ec6b83dd058a29796503831061a64ab25c9285f714ff66835725d7253d");
      // The fixed current manifest pins the known revision-marker/SYNTHESIS-only change;
      // the actual SHARED+PV selection is proved byte-identical above, not waived.
      continue;
    }
    assert.equal(loaded.manifest.files[resource], original.sha256, `Historical reporting resource changed: ${resource}`);
    await checkedBytes(original);
  }
  const seams = new Set(["generator.ts", "pwrp71-source.ts", "pwrp71-source-prompts.ts", "pwrp71-source-pipeline.ts"]);
  const semanticFiles = (prepared.sourceFiles as string[]).filter(file => {
    const normalized = file.replaceAll("\\", "/");
    return (normalized.startsWith("lib/server/reports/") && !seams.has(path.basename(file)))
      || normalized.startsWith("lib/question-engine/") || normalized.startsWith("lib/report-contracts/")
      || normalized.startsWith("specs/patternwork/question-engine-v5.1/") || normalized === "scripts/report-dev/source.ts";
  });
  for (const file of semanticFiles) await checkedBytes(boundPin(file, oldBindings));
  const compatibility: JsonObject = { kind: "qualified_v119_pv_source_compatible",
    historical_terminal: { path: path.resolve(root, TERMINAL.path), sha256: TERMINAL.sha256 }, historical_prepared: preparedPin,
    historical_manifest_sha256: V119_PV_PRECISION_BASELINE_MANIFEST, current_manifest_sha256: loaded.manifestSha256,
    baseline_manuscript_sha256: V119_PV_PRECISION_BASELINE_MANUSCRIPT, baseline_artifact_sha256: digest(artifact), baseline_receipt_sha256: digest(receipt),
    issue_array_sha256: digest(review.issues), accepted_layer_bindings: {}, selected_prompt_comparisons: promptComparisons,
    annotation_rules_sha256: annotationRulesDigest(loaded, "PV"),
    declared_delta: "Dedicated sourceRepair resource/dispatch and precision-entry routing; source-review resource revision marker and SYNTHESIS-only ownership change. Actual PV author/annotation/review selected prompts, reporting schemas and bound compiler/factual-source semantics unchanged.",
    historical_acceptance_relabelled: false, historical_att_failure_preserved: true, current_baseline_acceptance_created: false,
    current_draft_compatible: true, current_wrapper_retained: false, checked_files: checkedFiles };
  const compatible = validatePwrp71ReportDraft({ value: artifact.draft, reportType: "PV", packet: input.packet,
    source: loaded, snapshotId: String(input.packet.snapshot_id), acceptedLayers: input.acceptedLayers });
  assert.ok(compatible.ok, `Historical PV draft is not currently compatible: ${JSON.stringify(compatible.issues)}`);
  // Compatibility does not restamp the baseline or create current acceptance.
  const seed = issueSourcePrecisionCorrectionSeed({ ...input, reportType: "PV", baselineArtifact: artifact, baselineReceipt: receipt,
    baselineReviewAttemptId: reviewEvent.attemptId, baselineRunBindingSha256: preparedPin.sha256, compatibility });
  return { seed, compatibility };
}
