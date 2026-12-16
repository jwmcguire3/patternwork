import type { JsonObject, ReportType, ValidationIssue, ValidationResult } from "../../question-engine/types.ts";
import { assertProviderPayloadPrivacy } from "../openrouter/privacy-boundary.ts";
import type { ProviderPrivacyIdentityContext } from "../openrouter/types.ts";
import { digest } from "./pwrp71-formulation-core.ts";
import { annotationRulesDigest, compileSourceAnnotation, parseSourceManuscript } from "./pwrp71-source-annotation.ts";
import { buildSourceAuthorRecord } from "./pwrp71-source-record.ts";
import { sourceRepairBrief, sourceReviewCorrectionIssues, prepareSourceReview, validateSourceReview } from "./pwrp71-source-review.ts";
import type { Pwrp71StructuralReviewReceipt } from "./pwrp71-review.ts";
import type { Pwrp71SourcePackage } from "./pwrp71-source.ts";
import type { Pwrp71ReportArtifact } from "./pwrp71-validation.ts";
import { acceptedLayerManuscripts, acceptedLayerSources, sourceLayerIssues, type AcceptedSourceLayers } from "./pwrp71-source-layers.ts";
import { beginSourcePrecisionCorrection, type SourcePrecisionCorrectionOutcome, type SourcePrecisionCorrectionSeed, type SourcePrecisionCorrectionStart } from "./pwrp71-source-precision-correction.ts";

export type SourceStage = "manuscript" | "annotation" | "source_review";
export type SourceCallMode = "initial" | "format_correction" | "semantic_repair" | "review_after_repair";
export type SourceResponse =
  | { readonly ok: true; readonly output: unknown; readonly finishReason?: string | null; readonly attemptId: string }
  | { readonly ok: false; readonly kind?: string; readonly message: string; readonly finishReason?: string | null; readonly attemptId?: string };

type RepairTarget = "manuscript" | "annotation";
type SideEffect = void | Promise<void>;
export interface AcceptedSourceOriginal {
  readonly artifact: Pwrp71ReportArtifact;
  readonly receipt: Pwrp71StructuralReviewReceipt;
}

export interface SourceAuthoredReportOptions {
  readonly reportType: ReportType;
  readonly packet: JsonObject;
  readonly source: Pwrp71SourcePackage;
  readonly sourceRecord: JsonObject;
  readonly canonicalSource: JsonObject;
  readonly acceptedLayers?: AcceptedSourceLayers;
  /** Explicit diagnostic entry; precision-only acceptance never triggers this automatically. */
  readonly precisionCorrection?: SourcePrecisionCorrectionSeed;
  readonly privacyIdentityContext?: ProviderPrivacyIdentityContext;
  readonly call: (stage: SourceStage, data: JsonObject, mode: SourceCallMode) => Promise<SourceResponse>;
  readonly recordedAnnotationCorrection?: (attemptId: string) => readonly ValidationIssue[] | undefined;
  readonly onAnnotation?: (artifact: Pwrp71ReportArtifact, attemptId: string) => SideEffect;
  readonly onReview?: (receipt: Pwrp71StructuralReviewReceipt, attemptId: string) => SideEffect;
  readonly onAcceptedOriginal?: (original: AcceptedSourceOriginal) => SideEffect;
  readonly onRepair?: (triggerAttemptId: string, target: RepairTarget, issueCount: number, reason?: "accepted_correction") => SideEffect;
  readonly onPrecisionCorrectionStart?: (start: SourcePrecisionCorrectionStart) => SideEffect;
  readonly onPrecisionCorrectionResult?: (result: SourcePrecisionCorrectionOutcome) => SideEffect;
  readonly onDiagnostics?: (stage: SourceStage, attemptId: string, issues: readonly ValidationIssue[]) => SideEffect;
}

interface Failure {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
  readonly issues: readonly ValidationIssue[];
  readonly precisionCorrection?: SourcePrecisionCorrectionOutcome;
}

export type SourceAuthoredReportResult = { readonly ok: true; readonly artifact: Pwrp71ReportArtifact; readonly receipt: Pwrp71StructuralReviewReceipt; readonly precisionCorrection?: SourcePrecisionCorrectionOutcome } | Failure;
type StageSuccess<T> = { readonly ok: true; readonly value: T; readonly attemptId: string };
type StageResult<T> = StageSuccess<T> | (Failure & { readonly manuscriptRepair?: StageOutput });
type StageOutput = { readonly raw: JsonObject; readonly providerSafe: JsonObject; readonly attemptId: string };

function object(value: unknown): JsonObject | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : undefined;
}

function failure(code: string, message: string, issues?: readonly ValidationIssue[]): Failure {
  return { ok: false, code, message, issues: issues ?? [{ code, path: "$", message }] };
}

/** Only the validated root registry has a name exception. Nested input uses labels. */
function providerAnnotation(graph: JsonObject): JsonObject {
  const { name_registry, ...fields } = graph;
  if (!Array.isArray(name_registry)) return fields;
  const labelRegistry = name_registry.map(entry => {
    const row = object(entry);
    if (!row) return entry;
    const { name, ...metadata } = row;
    return typeof name === "string" ? { ...metadata, label: name } : metadata;
  });
  return { ...fields, label_registry: labelRegistry };
}

function manuscriptResult(raw: JsonObject): ValidationResult<string> {
  if (Object.keys(raw).length !== 1 || typeof raw.manuscript !== "string") {
    return { ok: false, issues: [{ code: "manuscript_schema", path: "$.manuscript", message: "Return only the manuscript string." }] };
  }
  const parsed = parseSourceManuscript(raw.manuscript);
  return parsed.ok ? { ok: true, value: raw.manuscript, issues: [] } : parsed;
}

function terminalValidationIssues(issues: readonly ValidationIssue[]): boolean {
  return issues.some(({ code }) => /^(?:artifact_|packet_|report_source_binding|source_manifest|respondent_|privacy|annotation_privacy|annotation_source_|compiler_source_)/u.test(code));
}

function reviewProblems(review: JsonObject, disposition: "blocking" | "correction" = "blocking"): ValidationIssue[] {
  return (Array.isArray(review.issues) ? review.issues : []).flatMap((value, index) => {
    const row = object(value);
    return row?.disposition === disposition && (disposition === "blocking" || row.owner === "manuscript")
      ? [{ code: String(row.category), path: `$.review.issues[${index}]`, message: String(row.problem) }] : [];
  });
}

/** Revision advice has no authority to release a report. Use one intact set of
 * grounded findings, never a proposal or a verdict assembled across attempts. */
function manuscriptFeedback(
  original: StageOutput, issues: readonly ValidationIssue[],
  correction: StageOutput, correctionIssues: readonly ValidationIssue[],
): StageOutput | undefined {
  if (original.raw.verdict !== "accept" || correction.raw.verdict !== "accept") return;
  const gradeConflict = (issue: ValidationIssue) => issue.code === "review_accept_with_criticism";
  if (!correctionIssues.every(gradeConflict)) return;
  if (issues.every(gradeConflict)) {
    return reviewProblems(original.raw, "correction").length ? original : undefined;
  }
  // Only the corrected set can supply evidence when the original cited a
  // missing observation. Require every finding to keep its identity and scope.
  if (!issues.every(issue => gradeConflict(issue) || (issue.code === "review_reference" && issue.path.includes(".evidence_ids[")))) return;
  const scope = (review: JsonObject) => (review.issues as JsonObject[]).map(
    ({ id, owner, category, disposition, anchor_ids, layer_references }) => [id, owner, category, disposition, anchor_ids, layer_references ?? []],
  );
  if (digest(scope(original.raw)) === digest(scope(correction.raw)) && reviewProblems(correction.raw, "correction").length) {
    return correction;
  }
}

/** The calls are journaled by the caller. The runner returns a report only after review. */
export async function runSourceAuthoredReport(options: SourceAuthoredReportOptions): Promise<SourceAuthoredReportResult> {
  const { reportType, packet, source, sourceRecord, canonicalSource, privacyIdentityContext, acceptedLayers } = structuredClone({
    reportType: options.reportType, acceptedLayers: options.acceptedLayers ?? {},
    packet: options.packet, source: options.source, sourceRecord: options.sourceRecord,
    canonicalSource: options.canonicalSource, privacyIdentityContext: options.privacyIdentityContext,
  });
  const attemptIds = new Set<string>();
  let correctionStart: SourcePrecisionCorrectionStart | undefined;
  let correctionSeed: SourcePrecisionCorrectionSeed | undefined;
  if (options.precisionCorrection) {
    const checked = beginSourcePrecisionCorrection(options.precisionCorrection, { reportType, packet, source, sourceRecord, canonicalSource, acceptedLayers });
    if (!checked.ok) return failure("precision_correction_seed", "The declared correction seed does not match its verified baseline and current inputs.", checked.issues);
    correctionStart = checked.value;
    correctionSeed = structuredClone(options.precisionCorrection);
    const annotation = object(correctionSeed.baselineArtifact.source_annotation);
    for (const id of [correctionSeed.baselineReviewAttemptId, annotation?.author_attempt_id, annotation?.annotation_attempt_id]) {
      if (typeof id === "string") attemptIds.add(id);
    }
  }
  const layerIssues = sourceLayerIssues(reportType, acceptedLayers, packet, source);
  if (layerIssues.length) return failure("accepted_layers_invalid", "Current accepted layer sources are required before authoring.", layerIssues);
  const layerInput: JsonObject = reportType === "SYNTHESIS" ? { accepted_layer_sources: acceptedLayerSources(acceptedLayers) } : {};
  const authorLayers: JsonObject = reportType === "SYNTHESIS" ? { accepted_layer_manuscripts: acceptedLayerManuscripts(acceptedLayers) } : {};
  const semanticRevisionLimit = source.policy.source_pipeline?.semantic_revision_limit;
  if (semanticRevisionLimit !== 1 && semanticRevisionLimit !== 2) {
    return failure("source_repair_policy", "The source pipeline requires a pinned semantic repair limit of one or two.");
  }

  async function dispatch(stage: SourceStage, data: JsonObject, mode: SourceCallMode): Promise<StageResult<StageOutput>> {
    try { assertProviderPayloadPrivacy(data, "v7.1", "$", privacyIdentityContext); }
    catch { return failure("respondent_privacy", "Stage input failed the local respondent privacy boundary."); }
    const response = await options.call(stage, structuredClone(data), mode);
    let failed: Failure | undefined;
    if (!response.ok) {
      const code = response.kind === "provider_error" || response.kind === "refusal" || response.kind === "invalid_json" ? response.kind : "provider_error";
      failed = failure(code, `The ${stage} call failed.`);
    } else if (response.finishReason !== "stop") {
      failed = failure(`incomplete_${stage}`, `The ${stage} response did not complete with finish reason 'stop'.`);
    } else if (typeof response.attemptId !== "string" || !response.attemptId.trim() || attemptIds.has(response.attemptId)) {
      failed = failure("stage_attempt_identity", `The ${stage} response needs a distinct recorded attempt ID.`);
    }
    if (failed) {
      if (response.attemptId) await options.onDiagnostics?.(stage, response.attemptId, failed.issues);
      return failed;
    }
    if (!response.ok) throw new Error("A failed provider response reached output validation.");
    const { attemptId } = response;
    attemptIds.add(attemptId);
    try {
      // The root draft exception checks generated labels before any projection can erase fields.
      assertProviderPayloadPrivacy(stage === "annotation" ? { draft: response.output } : response.output, "v7.1", "$", privacyIdentityContext);
    } catch {
      const rejected = failure("respondent_privacy", "Raw stage output failed the local respondent privacy boundary.");
      await options.onDiagnostics?.(stage, attemptId, rejected.issues);
      return rejected;
    }
    const raw = object(structuredClone(response.output));
    if (!raw) {
      const invalid = failure(`${stage}_schema`, `The ${stage} response must be a JSON object.`);
      await options.onDiagnostics?.(stage, attemptId, invalid.issues);
      return invalid;
    }
    const providerSafe = stage === "annotation" ? providerAnnotation(raw) : raw;
    return { ok: true, value: { raw, providerSafe, attemptId }, attemptId };
  }

  async function stage<T>(input: {
    stage: SourceStage;
    data: JsonObject;
    mode: Exclude<SourceCallMode, "format_correction">;
    validate: (output: StageOutput) => ValidationResult<T>;
    preserve?: (previous: StageOutput, corrected: StageOutput) => readonly ValidationIssue[];
  }): Promise<StageResult<T>> {
    const first = await dispatch(input.stage, input.data, input.mode);
    if (!first.ok) return first;
    const checked = input.validate(first.value);
    await options.onDiagnostics?.(input.stage, first.attemptId, structuredClone(checked.issues));
    const recorded = input.stage === "annotation" ? options.recordedAnnotationCorrection?.(first.attemptId) : undefined;
    if (checked.ok && !recorded?.length) return { ok: true, value: checked.value, attemptId: first.attemptId };
    if (input.stage === "source_review" && first.value.raw.verdict === "invalid_input") {
      return failure("source_invalid", "The reviewer found an invalid source.", checked.issues);
    }
    if (terminalValidationIssues(checked.issues)) return failure(`${input.stage}_validation_failed`, `The ${input.stage} could not be validated.`, checked.issues);
    const correction = await dispatch(input.stage, {
      ...input.data,
      format_correction: {
        // Replay the exact original request through the journal fingerprint check.
        // Both outputs still pass through the current privacy and validation rules.
        validation_issues: (recorded ?? checked.issues).map(({ code, path, message }) => ({ code, path, message })),
        previous_output: first.value.providerSafe,
      },
    }, "format_correction");
    if (!correction.ok) return correction;
    const preserved = input.preserve?.(first.value, correction.value) ?? [];
    const corrected = input.validate(correction.value);
    const issues = [...corrected.issues, ...preserved];
    await options.onDiagnostics?.(input.stage, correction.attemptId, structuredClone(issues));
    if (corrected.ok && issues.length === 0) return { ok: true, value: corrected.value, attemptId: correction.attemptId };
    if (input.stage === "source_review" && correction.value.raw.verdict === "invalid_input") {
      return failure("source_invalid", "The reviewer found an invalid source.", issues);
    }
    const failed = failure(`${input.stage}_validation_failed`, `The ${input.stage} failed its bounded format correction.`, issues);
    if (input.stage === "source_review" && !correctionSeed && !("comparison" in input.data)) {
      const manuscriptRepair = manuscriptFeedback(first.value, checked.issues, correction.value, corrected.issues);
      if (manuscriptRepair) return { ...failed, manuscriptRepair };
    }
    return failed;
  }

  function write(data: JsonObject, mode: "initial" | "semantic_repair"): Promise<StageResult<string>> {
    const record = mode === "initial"
      ? buildSourceAuthorRecord(sourceRecord, object(canonicalSource.authored_question_context) ?? {})
      : sourceRecord;
    return stage({
      stage: "manuscript", data: { source_record: record, ...authorLayers, ...data }, mode,
      validate: ({ raw }) => manuscriptResult(raw),
      preserve: ({ raw: previous }, { raw: corrected }) => {
        if (typeof previous.manuscript !== "string" || !parseSourceManuscript(previous.manuscript).ok || previous.manuscript === corrected.manuscript) return [];
        return [{ code: "manuscript_format_changed_prose", path: "$.manuscript", message: "Correct the output fields without changing the structurally valid manuscript." }];
      },
    });
  }

  async function annotate(manuscript: StageSuccess<string>, data: JsonObject, mode: "initial" | "semantic_repair"): Promise<StageResult<Pwrp71ReportArtifact>> {
    const parsed = parseSourceManuscript(manuscript.value);
    if (!parsed.ok) return failure("manuscript_validation_failed", "The manuscript could not be anchored.", parsed.issues);
    const annotated = await stage({
      stage: "annotation", data: { source: canonicalSource, ...layerInput, manuscript: manuscript.value, anchors: parsed.value.anchors, ...data }, mode,
      validate: ({ raw, attemptId }) => compileSourceAnnotation({
        reportType, acceptedLayers,
        manuscript: manuscript.value, authored: raw, attemptId, authorAttemptId: manuscript.attemptId,
        packet, source, annotationRulesSha256: annotationRulesDigest(source, reportType),
      }),
    });
    if (annotated.ok) await options.onAnnotation?.(structuredClone(annotated.value), annotated.attemptId);
    return annotated;
  }

  async function review(artifact: Pwrp71ReportArtifact, mode: "initial" | "review_after_repair", comparison?: JsonObject): Promise<StageResult<Pwrp71StructuralReviewReceipt>> {
    const annotation = object(artifact.source_annotation)!;
    const result = await stage({
      stage: "source_review", data: {
        source: canonicalSource, ...layerInput, anchors: annotation.anchors,
        annotation: providerAnnotation(object(annotation.graph)!),
        ...(comparison ? { comparison } : {}),
        // Finish the reading material with the uninterrupted article under review.
        manuscript: artifact.draft.manuscript,
      }, mode,
      validate: ({ raw }) => validateSourceReview({ value: prepareSourceReview(raw, artifact, packet, source), artifact, packet, source, acceptedLayers, expectedComparison: Boolean(comparison) }),
      preserve: (previous, corrected) => sourceReviewCorrectionIssues(previous.raw, corrected.raw),
    });
    if (result.ok) await options.onReview?.(structuredClone(result.value), result.attemptId);
    return result;
  }

  if (correctionSeed && correctionStart) {
    const seed = correctionSeed;
    await options.onPrecisionCorrectionStart?.(structuredClone(correctionStart));
    const complete = async (status: SourcePrecisionCorrectionOutcome["status"], fields: JsonObject = {}, receipt?: Pwrp71StructuralReviewReceipt) => {
      const result: SourcePrecisionCorrectionOutcome = { episode_id: seed.episodeId, status, correction_assessment: "pending",
        historical_baseline_preserved: true,
        precision_notes: (receipt?.review.issues as JsonObject[] | undefined ?? []).filter(row => row.disposition === "precision_note"), ...fields };
      await options.onPrecisionCorrectionResult?.(structuredClone(result));
      return result;
    };
    const stop = async (failed: Failure): Promise<Failure> => ({ ...failed, precisionCorrection: await complete("failed", { failure_code: failed.code }) });
    const previous = String(seed.baselineArtifact.draft.manuscript);
    const revised = await write({ previous_manuscript: previous,
      repair: sourceRepairBrief(seed.baselineReceipt.review, seed.baselineArtifact, canonicalSource) }, "semantic_repair");
    if (!revised.ok) return stop(revised);
    if (revised.value === previous) return stop(failure("manuscript_unchanged", "The declared correction returned the accepted baseline unchanged."));
    const candidate = await annotate(revised, {}, "initial");
    if (!candidate.ok) return stop(candidate);
    const judged = await review(candidate.value, "review_after_repair");
    if (!judged.ok) return stop(judged);
    const accepted = judged.value.verdict === "accept";
    const precisionCorrection = await complete(accepted ? "candidate_accepted" : "candidate_rejected", {
      candidate_report_id: candidate.value.report_id, candidate_verdict: judged.value.verdict,
      candidate_manuscript_sha256: String(judged.value.reviewed_manuscript_sha256), candidate_review_sha256: judged.value.review_sha256,
    }, judged.value);
    if (accepted) return { ok: true, artifact: candidate.value, receipt: judged.value, precisionCorrection };
    return { ...failure(judged.value.verdict === "invalid_input" ? "source_invalid" : "precision_correction_rejected",
      "The fresh review rejected the single declared correction; the historical accepted baseline is preserved.", reviewProblems(judged.value.review)), precisionCorrection };
  }

  let manuscript = await write({}, "initial");
  if (!manuscript.ok) return manuscript;
  let annotated = await annotate(manuscript, {}, "initial");
  if (!annotated.ok) return annotated;

  for (let repairs = 0; repairs <= semanticRevisionLimit; repairs += 1) {
    const mode = repairs === 0 ? "initial" : "review_after_repair";
    const judged = await review(annotated.value, mode);
    if (judged.ok && judged.value.verdict === "accept") {
      const original = { ok: true, artifact: annotated.value, receipt: judged.value } as const;
      const proposal = judged.value.review.proposed_manuscript;
      if (repairs === semanticRevisionLimit || typeof proposal !== "string" || proposal.trim() === manuscript.value.trim()) return original;
      const parsed = parseSourceManuscript(proposal);
      if (!parsed.ok) {
        await options.onDiagnostics?.("source_review", judged.attemptId, parsed.issues);
        return original;
      }

      // A reviewer can propose prose but can only approve the manuscript it received.
      // The proposal's actual author is this review attempt. Rebuild its annotation
      // and require a separate comparative judgment before it can replace anything.
      const discard = (failed: Failure) => failed.code.endsWith("_validation_failed") && !terminalValidationIssues(failed.issues)
        ? original : failed;
      await options.onAcceptedOriginal?.(structuredClone({ artifact: original.artifact, receipt: original.receipt }));
      const { problems } = sourceRepairBrief(judged.value.review, annotated.value, canonicalSource);
      await options.onRepair?.(judged.attemptId, "manuscript", Math.max(1, problems.length), "accepted_correction");
      const candidate = await annotate({ ok: true, value: proposal, attemptId: judged.attemptId }, {}, "initial");
      if (!candidate.ok) return discard(candidate);
      const compared = await review(candidate.value, "review_after_repair", {
        original_manuscript: manuscript.value, problems,
      });
      if (!compared.ok) return discard(compared);
      if (compared.value.verdict === "invalid_input") return failure("source_invalid", "The reviewer found an invalid source.", reviewProblems(compared.value.review));
      if (compared.value.verdict !== "accept" || compared.value.review.preferred_version !== "revision") return original;
      return { ok: true, artifact: candidate.value, receipt: compared.value };
    }
    if (!judged.ok && (!judged.manuscriptRepair || repairs === semanticRevisionLimit)) {
      return failure(judged.code, judged.message, judged.issues);
    }
    const decision = judged.ok ? judged.value.review : judged.manuscriptRepair!.raw;
    const problems = reviewProblems(decision, judged.ok ? "blocking" : "correction");
    if (decision.verdict === "invalid_input") return failure("source_invalid", "The reviewer found an invalid source.", problems);
    if (repairs === semanticRevisionLimit) return failure("semantic_repair_limit", `The fresh source review still requests changes after ${semanticRevisionLimit} semantic repair${semanticRevisionLimit === 1 ? "" : "s"}.`, problems);

    const target = judged.ok ? decision.revision_target as RepairTarget : "manuscript";
    await options.onRepair?.(judged.ok ? judged.attemptId : judged.manuscriptRepair!.attemptId, target, problems.length);
    if (target === "manuscript") {
      const revised = await write({ previous_manuscript: manuscript.value, repair: sourceRepairBrief(decision, annotated.value, canonicalSource) }, "semantic_repair");
      if (!revised.ok) return revised;
      if (revised.value === manuscript.value) return failure("manuscript_unchanged", "The manuscript repair returned the same text.", problems);
      manuscript = revised;
      annotated = await annotate(manuscript, {}, "initial");
    } else {
      const priorAuthored = object(object(annotated.value.source_annotation)?.authored)!;
      annotated = await annotate(manuscript, {
        repair: { previous_annotation: providerAnnotation(priorAuthored), issues: (decision.issues as JsonObject[])
          .filter(row => row.owner === "annotation" && row.disposition === "blocking") },
      }, "semantic_repair");
      if (annotated.ok && digest(object(annotated.value.source_annotation)?.authored) === digest(priorAuthored)) {
        return failure("annotation_unchanged", "The annotation repair returned the same attribution.", problems);
      }
    }
    if (!annotated.ok) return annotated;
  }
  return failure("semantic_repair_limit", "The source review did not reach acceptance.");
}
