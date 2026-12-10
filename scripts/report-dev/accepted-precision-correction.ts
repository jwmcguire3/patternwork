import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import { loadPwqe51SourcePackage } from "../../lib/question-engine/pwqe51-source.ts";
import { digest, plain, rows } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import { acceptedLayerBindings, type AcceptedSourceLayers } from "../../lib/server/reports/pwrp71-source-layers.ts";
import { buildPwrp71AuthoredQuestionContext } from "../../lib/server/reports/pwrp71-question-context.ts";
import { buildSourceAnswerRecord } from "../../lib/server/reports/pwrp71-source-record.ts";
import { issueSourcePrecisionCorrectionSeed, V124_PRECISION_BASELINE_MANIFEST, V124_PRECISION_BASELINE_MANUSCRIPT,
  type SourcePrecisionCorrectionSeed } from "../../lib/server/reports/pwrp71-source-precision-correction.ts";
import { loadPwrp71SourcePackage, type Pwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";
import type { Pwrp71StructuralReviewReceipt } from "../../lib/server/reports/pwrp71-review.ts";
import { validatePwrp71ReportDraft, type Pwrp71ReportArtifact } from "../../lib/server/reports/pwrp71-validation.ts";

type Row = Record<string, any>;
interface FilePin { readonly path: string; readonly sha256: string }
const TERMINAL = { path: ".codex-temp/v124-root-terminal-disposition.json", sha256: "970baab0102b8a57a4e56b44ca2d556f9437d8f64b02fadf0f7512d8b91233d2" };
const CURRENT_MANIFEST = "c25e6003c8a80d25fe31fd9053cca42134abd6def5c89bda78e4b7ef29ad6026";
const rawSha = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
const same = (actual: unknown, expected: unknown, message: string) => assert.equal(digest(actual), digest(expected), message);

/**
 * Fixed diagnostic loader for the qualified V124 acceptance. This verifies historical
 * evidence and current source compatibility; it supplies neither native admission nor
 * a new acceptance judgment for any historical report. The returned seed is process-local.
 */
export async function loadAcceptedPrecisionCorrection(input: {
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
    const absolute = path.resolve(root, file), expected = bindings[absolute];
    assert.equal(typeof expected, "string", `Historical closure omits ${absolute}`);
    return { path: absolute, sha256: expected };
  }

  const terminal = await json(TERMINAL);
  assert.equal(terminal.schema, "v124-root-terminal-disposition/1");
  assert.equal(terminal.qualified, true); assert.equal(terminal.independentReviewConsumed, true);
  assert.equal(terminal.applicationAccepted, true); assert.equal(terminal.semanticRepairs, 0); assert.equal(terminal.precisionNotes, 5);
  assert.equal(terminal.sourceManifestSha256, V124_PRECISION_BASELINE_MANIFEST);
  const basis = await json(terminal.terminalEvidence), independent = await json(terminal.independentReview);
  assert.equal(basis.schema, "v124-terminal-basis/1"); assert.equal(basis.status, "ROOT_FROZEN");
  assert.equal(independent.status, "ACCEPT_QUALIFIED_TERMINAL_WITH_DELIVERY");
  same(independent.terminalBasis, terminal.terminalEvidence, "Independent acceptance must bind this exact terminal basis.");
  same(independent.runReceipt, terminal.runReceipt, "Independent acceptance must bind the exact completed run.");
  same(independent.preparedBasis, basis.preparedBasis, "Historical preparation acceptance must agree.");
  const preparedBasis = await json(basis.preparedBasis), prepared = await json(basis.prepared), run = await json(terminal.runReceipt);
  same(preparedBasis.prepared, basis.prepared, "Qualified preparation must identify the exact baseline run.");
  assert.equal(prepared.status, "PREPARED_AWAITING_ROOT_ACCEPTANCE");
  assert.equal(prepared.sourceManifestSha256, V124_PRECISION_BASELINE_MANIFEST);
  assert.equal(run.preparedSha256, basis.prepared.sha256); assert.equal(run.sourceManifestSha256, V124_PRECISION_BASELINE_MANIFEST);
  assert.deepEqual(run.finalizationErrors, []);
  same(prepared.product, run.productAcceptance, "The historical run must retain its accepted product identity.");
  const product = prepared.product;
  assert.equal(product.status, "ACCEPTED_SCOPED"); assert.equal(product.rootReviewed, true);
  // The historical product receipts establish historical authority. Their source
  // files are not compared to current generator/pipeline bytes, which this entry changes.
  const productBasis = await json(product.productBasis), productReview = await json(product.independentReview);
  assert.equal(productBasis.sourceManifestSha256 ?? product.sourceManifestSha256, V124_PRECISION_BASELINE_MANIFEST);
  assert.equal(productReview.verdict, "ACCEPT_SCOPED");
  same(productReview.productBasis, product.productBasis, "Historical product acceptance and independent review must bind the same basis.");
  const outputs = plain(basis.outputBindings);
  const reportDirectory = ".report-dev/ellis-synthesis-v124-20261210/reports/SYNTHESIS";
  const stored = (name: string) => json(boundPin(`${reportDirectory}/${name}`, outputs));
  const artifact = await stored("artifact.json") as Pwrp71ReportArtifact;
  const receipt = await stored("final-review-receipt.json") as Pwrp71StructuralReviewReceipt;
  const review = await stored("review.json"), packet = await stored("packet.json"), record = await stored("source-record.json");
  const sourceInput = await stored("source-input.json"), annotation = await stored("source-annotation.json");
  const reportReceipt = await stored("report-receipt.json"), reviewEvent = await stored("event-005.json");
  const oldAnnotationRequest = await stored("calls/02/request.json");
  assert.equal(typeof oldAnnotationRequest.prompt, "string");
  const oldAnnotationData = JSON.parse(oldAnnotationRequest.prompt.slice(oldAnnotationRequest.prompt.lastIndexOf("\n\n") + 2)) as Row;
  const manuscriptBytes = await checkedBytes(boundPin(`${reportDirectory}/manuscript.md`, outputs));
  assert.equal(rawSha(manuscriptBytes), V124_PRECISION_BASELINE_MANUSCRIPT);
  assert.equal(artifact.draft.manuscript, manuscriptBytes.toString("utf8"));
  same(receipt.review, review, "The full acceptance receipt must retain the exact original review.");
  same(artifact.source_annotation, annotation, "The original artifact must retain the original annotation envelope.");
  assert.equal(reviewEvent.type, "review_receipt"); same(reviewEvent.receipt, receipt, "The review attempt event must identify the exact acceptance receipt.");
  assert.equal(reviewEvent.attemptId, `${prepared.invocationKey}:SYNTHESIS:review:codex-cli-sol-xhigh:attempt-3`);
  assert.equal(reportReceipt.applicationAccepted, true); assert.equal(reportReceipt.outcomeOk, true);
  assert.equal(reportReceipt.artifactSha256, outputs[path.resolve(root, `${reportDirectory}/artifact.json`)]);
  assert.equal(reportReceipt.reviewSha256, outputs[path.resolve(root, `${reportDirectory}/review.json`)]);
  same(input.packet, packet, "Correction packet differs from the historically accepted evidence.");
  same(sourceInput.packet, packet, "Historical source-input evidence differs.");
  same(input.sourceRecord, record, "Correction source record differs from the original complete answers.");
  same(sourceInput.record, record, "Historical answer-record identity differs.");
  same(input.canonicalSource, oldAnnotationData.source, "Correction canonical source differs from the actual historically supplied source.");
  const questionSource = await loadPwqe51SourcePackage(root);
  const context = buildPwrp71AuthoredQuestionContext(input.packet, questionSource);
  same(context, sourceInput.context, "Current authored questions differ from the historical factual source.");
  same(buildSourceAnswerRecord(input.packet, context), record, "Current source construction differs from the historical answer record.");

  const origins = await json(boundPin(".report-dev/ellis-synthesis-v124-20261210/inputs/accepted-layer-origins.json", outputs));
  const savedBindings = await stored("accepted-layer-bindings.json");
  assert.deepEqual(Object.keys(input.acceptedLayers).sort(), ["ATT", "IFS", "PV"]);
  const layerOrigins: JsonObject = {};
  for (const type of ["IFS", "PV", "ATT"] as const) {
    const origin = origins[type], layerArtifact = await json(origin.artifact), layerReview = await json(origin.review);
    assert.equal(layerArtifact.report_type, type); assert.equal(layerReview.verdict, "accept");
    assert.equal(layerReview.reviewed_draft_sha256, digest(layerArtifact.draft));
    assert.equal(layerReview.reviewed_source_annotation_sha256, layerArtifact.source_annotation.content_sha256);
    assert.equal(layerReview.reviewed_evidence_sha256, packet.content_sha256);
    same(input.acceptedLayers[type], layerArtifact.draft, `${type} must retain its exact historically accepted draft.`);
    assert.equal(rawSha(String(layerArtifact.draft.manuscript)), origin.manuscriptSha256);
    if (type === "ATT") {
      const acceptance = await json(origin.acceptance), attBasis = await json(origin.basis);
      assert.equal(acceptance.status, "ACCEPTED_SCOPED"); assert.equal(acceptance.rootReviewed, true);
      same(acceptance.basis, origin.basis, "Reconstructed Attachment must retain its separate acceptance basis.");
      await json(acceptance.independentReview);
      assert.equal(attBasis.schema, "v121-att-reconstruction-basis/1");
      assert.equal(origin.originalProviderBoundaryStatus, "failed"); assert.equal(origin.historicalPostflightProof, "UNPROVED");
    } else {
      const layerReceipt = await json(origin.reportReceipt);
      assert.equal(layerReceipt.applicationAccepted, true); assert.equal(layerReceipt.artifactSha256, origin.artifact.sha256);
      assert.equal(layerReceipt.reviewSha256, origin.review.sha256);
    }
    const compatible = validatePwrp71ReportDraft({ value: layerArtifact.draft, reportType: type, packet: input.packet,
      source: input.source, snapshotId: String(input.packet.snapshot_id) });
    assert.ok(compatible.ok, `${type} historical draft is not currently compatible: ${JSON.stringify(compatible.issues)}`);
    // Discard the returned current wrapper: this establishes no new layer acceptance.
    layerOrigins[type] = { artifact: origin.artifact, review: origin.review, historical_acceptance_preserved: true,
      current_draft_compatible: true, current_wrapper_retained: false };
  }
  same(acceptedLayerBindings(input.acceptedLayers), savedBindings, "Current layers differ from the exact Synthesis dependencies.");
  same(savedBindings, prepared.acceptedLayerBindings, "Qualified preparation must bind those same accepted layers.");

  const loaded = await loadPwrp71SourcePackage(root);
  same(input.source, loaded, "Current loaded source differs from the verified pinned package.");
  assert.equal(loaded.manifestSha256, CURRENT_MANIFEST);
  const commissionBasis = await json({ path: ".codex-temp/v127-product-basis-g2.json", sha256: "12b525446ddbe7f88dbae6aa12f8d8d4e1cf61e3760c19f5df9cf61b4c586d7a" });
  assert.equal(commissionBasis.scope, "DEDICATED_SOURCE_FIRST_MANUSCRIPT_REPAIR_COMMISSION");
  assert.equal(commissionBasis.currentManifest.sha256, CURRENT_MANIFEST);
  for (const file of ["lib/server/reports/pwrp71-source.ts", "lib/server/reports/pwrp71-source-prompts.ts"]) {
    await checkedBytes(boundPin(file, commissionBasis.bindings));
  }
  const oldBindings = plain(prepared.currentBindings), reportingPrefix = path.resolve(root, "reporting") + path.sep;
  const historicalResources = (prepared.sourceFiles as string[]).map(file => path.resolve(root, file))
    .filter(file => file.startsWith(reportingPrefix) && file !== path.resolve(root, "reporting/contracts/report_release_manifest.json"))
    .map(file => path.relative(path.resolve(root, "reporting"), file).replaceAll("\\", "/")).sort();
  assert.deepEqual(Object.keys(loaded.manifest.files).sort(), [...historicalResources, "prompts/17_SOURCE_REPAIR_PROMPT.md"].sort(), "Only the declared repair resource may be added.");
  for (const resource of historicalResources) {
    const expected = oldBindings[path.resolve(root, "reporting", resource)];
    assert.equal(loaded.manifest.files[resource], expected, `Historical reporting resource changed: ${resource}`);
    await checkedBytes({ path: path.join("reporting", resource), sha256: expected });
  }
  const semanticFiles = (prepared.sourceFiles as string[]).filter(file => file.replaceAll("\\", "/").startsWith("lib/server/reports/")
    && !["generator.ts", "pwrp71-source.ts", "pwrp71-source-prompts.ts", "pwrp71-source-pipeline.ts"].includes(path.basename(file)));
  for (const file of semanticFiles) await checkedBytes(boundPin(file, oldBindings));
  const compatibility: JsonObject = { kind: "qualified_v124_commission_only", historical_terminal: { path: path.resolve(root, TERMINAL.path), sha256: TERMINAL.sha256 },
    historical_manifest_sha256: V124_PRECISION_BASELINE_MANIFEST, current_manifest_sha256: loaded.manifestSha256,
    baseline_manuscript_sha256: V124_PRECISION_BASELINE_MANUSCRIPT, baseline_artifact_sha256: digest(artifact), baseline_receipt_sha256: digest(receipt),
    issue_array_sha256: digest(review.issues), accepted_layer_bindings: savedBindings, layer_origins: layerOrigins,
    declared_delta: "Dedicated sourceRepair resource and manuscript_repair dispatch only; existing reporting resources and compiler/factual-source semantics unchanged.",
    historical_acceptance_relabelled: false, current_baseline_acceptance_created: false, current_layer_wrappers_retained: false,
    checked_files: checkedFiles };
  const seed = issueSourcePrecisionCorrectionSeed({ ...input, reportType: "SYNTHESIS", baselineArtifact: artifact, baselineReceipt: receipt,
    baselineReviewAttemptId: reviewEvent.attemptId, baselineRunBindingSha256: basis.prepared.sha256, compatibility });
  return { seed, compatibility };
}
