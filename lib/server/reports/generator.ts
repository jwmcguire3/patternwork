import { type PresentationEnvelope } from './pwrp71-presentation.ts';
import { initialReportStage } from './pwrp71-authoring.ts';
import { buildSourceAnswerRecord } from './pwrp71-source-record.ts';
import { SOURCE_MANUSCRIPT_SCHEMA, sourceAnnotationAuthoringSchema, type SourceManuscriptAnchor } from './pwrp71-source-annotation.ts';
import { sourceReviewAuthoringSchema } from './pwrp71-source-review.ts';
import { sourceStagePrompt } from "./pwrp71-source-prompts.ts";
import { runSourceAuthoredReport, type AcceptedSourceOriginal } from './pwrp71-source-pipeline.ts';
import { supportsSourcePrecisionCorrection, type SourcePrecisionCorrectionOutcome, type SourcePrecisionCorrectionSeed, type SourcePrecisionCorrectionStart } from './pwrp71-source-precision-correction.ts';
import { analystSource, PIPELINE_CALL_LIMIT, type FormulationEnvelope } from "./pwrp71-formulation-core.ts";
import { createHash } from "node:crypto";
import type { JsonObject, ReportType, ValidationIssue } from "../../question-engine/types.ts";
import type { ReportEvidencePacketV3_1, SynthesisBundle } from "../../report-contracts/types.ts";
import {
  QUALIFICATION_MODEL_ORDER,
  type ActivatedReportModelPolicy,
  ReportCostCapError,
  assertCallWithinCostCap,
  totalUsage,
} from "../openrouter/policy.ts";
import {
  OpenRouterTransportError,
  type OpenRouterGenerationRequest,
  type OpenRouterGenerationResult,
  type OpenRouterTransport,
  type OpenRouterUsage,
  type ProviderPrivacyIdentityContext,
} from "../openrouter/types.ts";
import { buildGenerationPrompt, buildRepairPrompt, loadPwqe6ReportPrompt, loadReportPrompt } from "./prompts.ts";
import type { GeneratedCanonicalArtifact, ReportGenerationOutcome } from "./types.ts";
import { validateCanonicalArtifact } from "./validation.ts";
import { validatePwqe6ReportDraft } from "./pwqe6-validation.ts";
import type { Pwqe5SourcePackage } from "./pwqe6-source.ts";
import { PWQE51_RELEASE_IDENTITY, loadPwqe51SourcePackage, type Pwqe51SourcePackage } from "../../question-engine/pwqe51-source.ts";
import { PWRP71_RELEASE_MANIFEST_SHA256, type Pwrp71SourcePackage } from "./pwrp71-source.ts";
import type { Pwrp71PreparedRequest } from "./pwrp71-adapter.ts";
import { validatePwrp71ReportDraft } from "./pwrp71-validation.ts";
import type { Pwrp71ReportArtifact } from "./pwrp71-validation.ts";
import { QualificationAttemptError } from "./qualification/attempt-store.ts";
import { type Pwrp71CitationDerivation } from "./pwrp71-citation-derivation.ts";
import { constrainPwrp71ReferenceSchema } from "./pwrp71-reference-schema.ts";
import { buildPwrp71AuthoredQuestionContext } from "./pwrp71-question-context.ts";

/** Runtime input guidance; recorded separately from the pinned report-source release. */
export const PWRP71_INPUT_GUIDANCE_VERSION = "pwrp71-source-input-v3-all-lenses";
/** Separately versioned construction strategy; historical source guidance remains loadable. */
export const PWRP71_REPAIR_STRATEGY_VERSION = "pwrp71-scoped-repair-brief-v2";
/** Budgeted structural/coverage correction after a fresh generation's semantic revision. */
export const PWRP71_GENERATION_REPAIR_VERSION = "pwrp71-source-generation-v6-reviewed-edition";
export const PWRP71_SCOPE_GUIDANCE_VERSION = "pwrp71-episode-context-guidance-v3";
export const PWRP71_SCOPE_CONSTRUCTION_GUIDANCE = {
  version: PWRP71_SCOPE_GUIDANCE_VERSION,
  scope_authority: "Use packet episodes[].context, also listed in reference_inventory, for the structural scope classification. across_sampled_contexts requires at least two different episode-context values or two cited person referents; generic question context, episode families, or occurrence count alone do not meet that field's requirement. An occurrence-scoped claim can compare multiple cited occurrences within one context. These reference rules do not require a psychological formulation to prove a common part, cause, or actual sequence. Assess its warrant under the shared contract and keep its assertion at the supported scope.",
  evidence_scope_repair: "Code derives scope.occurrence_ids and scope.person_ids from effective evidence; these are incidence lists, not a semantic endorsement. For context_scope or typicality feedback, inspect scope.level and its assertion against the actual cited contexts. Correct direct references or dependencies when the assertion is already accurate; correct or split the assertion and its dependent prose when it conflates experiences. Preserve valid scopes and unaffected prose. Distinct experiences may still support a theme, tension, or relationship through reasoned formulation. Keep routine reference limits internal; surface a qualification only when it materially changes that meaning.",
} as const;


export interface Pwrp71CitationClosureSeed {
  readonly rawDraft: JsonObject;
  readonly sourceRunBindingSha256: string;
  readonly sourceDraftAttemptId: string;
  readonly derivation: Pwrp71CitationDerivation;
  readonly previousDraft?: JsonObject;
  readonly referenceRestoration?: true;
}

export interface Pwrp71ContinuationSeed {
  readonly previousDraft: JsonObject;
  readonly previousReview: JsonObject;
  readonly sourceRunBindingSha256: string;
  readonly sourceDraftSha256: string;
  readonly sourceReviewSha256: string;
  readonly sourceDraftAttemptId: string;
  readonly sourceReviewAttemptId: string;
}

export interface Pwrp71ReviewRetrySeed {
  readonly previousDraft: JsonObject;
  readonly sourceRunBindingSha256: string;
  readonly sourceDraftSha256: string;
  readonly sourceDraftAttemptId: string;
  readonly sourceReviewAttemptId: string;
  readonly validationIssues: readonly Pick<ValidationIssue, "code" | "path">[];
}

export interface GenerateCanonicalReportOptions {
  readonly reportType: ReportType;
  readonly input: JsonObject;
  readonly packets: readonly JsonObject[];
  readonly provider: OpenRouterTransport & {
    recordedAnnotationCorrection?(attemptId: string): readonly ValidationIssue[] | undefined;
  };
  /** Local-only identity values used by the egress guard; never included in request data. */
  readonly privacyIdentityContext?: ProviderPrivacyIdentityContext;
  readonly invocationKey: string;
  readonly spentMicros: number;
  readonly costCapMicros: number;
  readonly workspaceRoot?: string;
  readonly synthesisBundle?: SynthesisBundle | JsonObject;
  readonly modelPolicy: ActivatedReportModelPolicy;
  readonly contractVersion?: "v3.1" | "v6" | "v7.1";
  /** Diagnostic-only request label for correlation IDs; it never selects a model or effort setting. */
  readonly requestIdentityLabel?: string;
  /** Fixed candidate policy: preserve the failed result and stop before another call. */
  readonly stopOnUnsuccessfulProviderResponse?: boolean;
  /** Synchronous privacy guard invoked on every final provider request. */
  readonly beforeProviderRequest?: (input: {
    readonly request: OpenRouterGenerationRequest;
    readonly phase: "initial" | "repair" | "escalation" | "review" | "review_after_repair" | "review_retry";
    readonly assessmentData: JsonObject;
    readonly previousOutput?: JsonObject;
  }) => void;
  readonly source?: Pwqe5SourcePackage;
  readonly qualificationManifestSha256?: string;
  readonly snapshotId?: string;
  readonly pwrp71?: {
    readonly request: Pwrp71PreparedRequest;
    readonly packet: JsonObject;
    readonly source: Pwrp71SourcePackage;
    readonly questionSource?: Pwqe51SourcePackage;
  };
  /** Historical formulation seeds are rejected by current source authorship. */
  readonly formulationSeed?: FormulationEnvelope;
  /** Saved after structural validation, before narrative writing; not semantic approval. */
  readonly onPwrp71Formulation?: (formulation: FormulationEnvelope) => Promise<void> | void;
  readonly onPwrp71Presentation?: (presentation: PresentationEnvelope) => Promise<void> | void;
  /** Exact post-manuscript source annotation, before independent review. */
  readonly onPwrp71SourceAnnotation?: (artifact: Pwrp71ReportArtifact) => Promise<void> | void;
  readonly continuation?: Pwrp71ContinuationSeed;
  /** Explicitly budgeted one-time structural correction after the semantic replacement. */
  readonly continuationStructuralRepair?: boolean;
  /** One explicitly budgeted correction of a structurally invalid review-requested replacement. */
  readonly reviewReplacementStructuralRepair?: boolean;
  /** One review-only retry from a source-bound, structurally validated IFS draft. */
  readonly reviewRetry?: Pwrp71ReviewRetrySeed;
  /** A new review of a separately derived citation-closed draft; raw provider output stays immutable. */
  readonly citationClosure?: Pwrp71CitationClosureSeed;
  /** One separately declared diagnostic correction of an accepted Synthesis baseline. */
  readonly sourcePrecisionCorrection?: SourcePrecisionCorrectionSeed;
  /** Episode-level audit events have no provider attempt and do not enter its journal. */
  readonly onPwrp71PrecisionCorrectionEvent?: (event: Pwrp71PrecisionCorrectionEvent) => Promise<void> | void;
  /** Optional audit sink for qualification/debug tooling; production behavior does not depend on it. */
  readonly onPwrp71Event?: (event: Pwrp71GenerationEvent) => Promise<void> | void;
}

export type Pwrp71PrecisionCorrectionEvent =
  | { readonly type: "source_precision_correction_started"; readonly reportType: ReportType; readonly correction: SourcePrecisionCorrectionStart }
  | { readonly type: "source_precision_correction_result"; readonly reportType: ReportType; readonly correction: SourcePrecisionCorrectionOutcome };

export type Pwrp71GenerationEvent =
  | { readonly type: "source_stage_validation"; readonly stage: string; readonly attemptId: string; readonly reportType: ReportType; readonly issues: readonly ValidationIssue[] }
  | { readonly type: "source_annotation_saved"; readonly attemptId: string; readonly reportType: ReportType; readonly annotationSha256: string }
  | { readonly type: "presentation_validation"; readonly attemptId: string; readonly reportType: ReportType; readonly diagnostics: JsonObject }
  | { readonly type: "presentation_saved"; readonly attemptId: string; readonly reportType: ReportType; readonly presentationSha256: string; readonly formulationSha256: string; readonly writerViewSha256: string; readonly inputSha256: string; readonly presentationRulesSha256: string }
  | { readonly type: "formulation_diagnostics"; readonly attemptId: string; readonly reportType: ReportType; readonly diagnostics: JsonObject }
  | { readonly type: "boundary_admission"; readonly attemptId: string; readonly reportType: ReportType; readonly diagnostics: JsonObject }
  | { readonly type: "formulation_saved"; readonly attemptId: string; readonly reportType: ReportType; readonly formulationSha256: string; readonly analysisSha256: string }
  | { readonly type: "draft_validation"; readonly attemptId: string; readonly reportType: ReportType; readonly ok: boolean; readonly issues: readonly ValidationIssue[]; readonly draftSha256?: string }
  | { readonly type: "review_receipt"; readonly attemptId: string; readonly reportType: ReportType; readonly receipt: JsonObject; readonly verdict: "accept" | "revise" | "invalid_input" }
  | { readonly type: "review_validation"; readonly attemptId: string; readonly reportType: ReportType; readonly ok: false; readonly issues: readonly ValidationIssue[] }
  | { readonly type: "repair_decision"; readonly triggerAttemptId: string; readonly reportType: ReportType; readonly reason: "draft_validation" | "review_revise" | "accepted_correction"; readonly issueCount: number };

function invalidJsonIssue(result: Extract<OpenRouterGenerationResult, { ok: false }>): ValidationIssue {
  return { code: result.kind, path: "$", message: result.message };
}

class StoppedProviderResponse extends Error {
  constructor(readonly result: Extract<OpenRouterGenerationResult, { ok: false }>) {
    super(result.message);
    this.name = "StoppedProviderResponse";
  }
}

function failure(
  reportType: ReportType,
  code: string,
  message: string,
  issues: readonly ValidationIssue[],
  usages: readonly OpenRouterUsage[],
  retryable = false,
): ReportGenerationOutcome {
  return { ok: false, failure: { reportType, code, message, issues, usages, retryable } };
}

export async function generateCanonicalReport(options: GenerateCanonicalReportOptions): Promise<ReportGenerationOutcome & {
  readonly sourcePrecisionCorrection?: SourcePrecisionCorrectionOutcome;
  /** Inspection only. A failed optional attempt still has no deliverable value. */
  readonly acceptedOriginal?: AcceptedSourceOriginal;
}> {
  if (options.sourcePrecisionCorrection && (options.contractVersion !== "v7.1" || !supportsSourcePrecisionCorrection(options.reportType)
    || options.formulationSeed || options.continuation || options.reviewRetry || options.citationClosure)) {
    return failure(options.reportType, "precision_correction_scope", "A declared precision correction requires a supported v7.1 baseline and cannot be combined with another recovery entry.", [], []);
  }
  if (options.sourcePrecisionCorrection && [options.sourcePrecisionCorrection.baselineReviewAttemptId,
    (options.sourcePrecisionCorrection.baselineArtifact?.source_annotation as JsonObject | undefined)?.author_attempt_id,
    (options.sourcePrecisionCorrection.baselineArtifact?.source_annotation as JsonObject | undefined)?.annotation_attempt_id]
    .some(id => typeof id === "string" && id.startsWith(`${options.invocationKey}:`))) {
    return failure(options.reportType, "precision_correction_identity", "The declared correction needs a new invocation identity distinct from its historical baseline.", [], []);
  }
  const pwrp71 = options.contractVersion === "v7.1" ? options.pwrp71 : undefined;
  if (options.contractVersion === "v7.1") {
    const bindingIssues = validatePwrp71GenerationBinding(options.reportType, pwrp71);
    if (bindingIssues.length) return failure(options.reportType, "pwrp71_generation_binding", "PWRP 7.1 source, packet, and prepared request bindings are required.", bindingIssues, []);
  }
  const promptPackage = options.contractVersion === "v7.1"
    ? undefined
    : options.contractVersion === "v6"
      ? await loadPwqe6ReportPrompt(options.reportType, options.workspaceRoot)
      : await loadReportPrompt(options.reportType, options.workspaceRoot);
  const config = options.modelPolicy[options.reportType];
  const escalationTierIndex = config.escalationTier;
  const usages: OpenRouterUsage[] = [];
  let providerInput = pwrp71?.request.user_data ?? options.input;
  if (pwrp71) {
    try {
      const questionSource = pwrp71.questionSource ?? await loadPwqe51SourcePackage(options.workspaceRoot);
      providerInput = {
        ...providerInput,
        authored_question_context: buildPwrp71AuthoredQuestionContext(pwrp71.packet, questionSource),
        ...pwrp71ReferenceInventory(pwrp71.packet),
        scope_construction_guidance: PWRP71_SCOPE_CONSTRUCTION_GUIDANCE,
      };
    } catch {
      return failure(options.reportType, "pwrp71_question_context_binding",
        "Authored question context could not be resolved against the pinned evidence source.",
        [{ code: "pwrp71_question_context_binding", path: "$.pwrp71.packet.observations", message: "Question, variant, and selected option context must resolve before provider dispatch." }], []);
    }
  }
  const providerSystem = pwrp71?.request.system ?? promptPackage!.system;
  const providerSchema = pwrp71?.request.response_schema ?? promptPackage!.schema;
  const providerSchemaName = options.contractVersion === "v7.1"
    ? `patternwork_${options.reportType.toLowerCase()}_pwrp71_candidate_1`
    : promptPackage!.schemaName;
  const promptContract = options.contractVersion === "v7.1" ? "v7.1" : "legacy";
  let currentPrompt = buildGenerationPrompt(options.reportType, providerInput, promptContract);
  let previousOutput: JsonObject | undefined;
  let validationIssues: readonly ValidationIssue[] = [];
  let callOrdinal = 0;
  let lastAttemptId = "";
  let acceptedOriginal: AcceptedSourceOriginal | undefined;
  function generationFailure(code: string, message: string, issues: readonly ValidationIssue[] = [], retryable = false) {
    // A failed improvement must never restart the entire accepted report.
    return { ...failure(options.reportType, code, message, issues, usages, retryable && !acceptedOriginal),
      ...(acceptedOriginal ? { acceptedOriginal } : {}) };
  }

  const call = async (
    tierIndex: number,
    phase: "initial" | "repair" | "escalation" | "review" | "review_after_repair" | "review_retry",
    override?: { readonly system?: string; readonly prompt?: string; readonly schema?: JsonObject; readonly schemaName?: string; readonly assessmentData?: JsonObject },
  ): Promise<OpenRouterGenerationResult> => {
    if(pwrp71&&callOrdinal>=PIPELINE_CALL_LIMIT)throw new Error('PWRP pipeline shared provider-call limit reached before dispatch.');
    const tier = QUALIFICATION_MODEL_ORDER[tierIndex];
    // PWRP 7.1 is gated by the durable journal using the final wire payload,
    // explicit per-call limit, and aggregate reservation. The character-based
    // estimate is retained only for older contract versions.
    if (options.contractVersion !== "v7.1") {
      const spentMicros = options.spentMicros + usages.reduce((sum, usage) => sum + usage.costMicros, 0);
      assertCallWithinCostCap({ capMicros: options.costCapMicros, spentMicros }, tier, currentPrompt, config.maxOutputTokens);
    }
    const attemptOrdinal = options.contractVersion === "v7.1" ? `:attempt-${++callOrdinal}` : "";
    const request = {
      model: tierIndex === config.pinnedTier ? config.model : config.escalationModel,
      reasoningEffort: tierIndex === config.pinnedTier ? config.reasoningEffort : config.escalationReasoningEffort,
      system: override?.system ?? (options.contractVersion === "v7.1" && (phase === "repair" || phase === "escalation")
        ? `${providerSystem}\n\n${pwrp71!.source.prompts.repair}`
        : providerSystem),
      prompt: override?.prompt ?? currentPrompt,
      schemaName: override?.schemaName ?? providerSchemaName,
      schema: override?.schema ?? (pwrp71 ? constrainPwrp71ReferenceSchema(providerSchema, pwrp71.packet) : providerSchema),
      maxOutputTokens: config.maxOutputTokens,
      idempotencyKey: `${options.invocationKey}:${options.reportType}:${phase}:${options.requestIdentityLabel ?? tier.name}${attemptOrdinal}`,
    };
    lastAttemptId = request.idempotencyKey;
    options.beforeProviderRequest?.({ request, phase, assessmentData: override?.assessmentData ?? providerInput, ...(!override?.assessmentData && previousOutput ? { previousOutput } : {}) });
    const result = await options.provider.generate(request, options.privacyIdentityContext);
    usages.push(result.usage);
    if (options.contractVersion === "v7.1" && result.usage.model !== "offline/mock" && result.usage.model !== request.model) {
      throw new OpenRouterTransportError("protocol", `OpenRouter returned model ${result.usage.model}, but the qualification request pinned ${request.model}.`, { retryable: false });
    }
    if (options.spentMicros + usages.reduce((sum, usage) => sum + usage.costMicros, 0) > options.costCapMicros) {
      throw new ReportCostCapError(options.costCapMicros, options.spentMicros, usages.reduce((sum, usage) => sum + usage.costMicros, 0));
    }
    if (options.stopOnUnsuccessfulProviderResponse && !result.ok) throw new StoppedProviderResponse(result);
    return result;
  };

  const validate = async (result: OpenRouterGenerationResult, attemptId: string) => {
    if (!result.ok) return { ok: false as const, issues: [invalidJsonIssue(result)] };
    previousOutput = result.output;
    const validation = options.contractVersion === "v7.1"
      ? pwrp71
        ? validatePwrp71ReportDraft({ value: result.output, reportType: options.reportType, snapshotId: pwrp71.request.binding.snapshot_id, packet: pwrp71.packet, source: pwrp71.source })
        : { ok: false as const, issues: [{ code: "pwrp71_generation_binding", path: "$", message: "PWRP 7.1 source, request, and packet bindings are required." }] }
      : options.contractVersion === "v6"
      ? options.source && options.qualificationManifestSha256 && options.snapshotId && options.packets.length === 1
        ? validatePwqe6ReportDraft({
            value: result.output,
            reportType: options.reportType,
            snapshotId: options.snapshotId,
            packet: options.packets[0],
            source: options.source,
            qualificationManifestSha256: options.qualificationManifestSha256,
          })
        : { ok: false as const, issues: [{ code: "pwqe6_generation_binding", path: "$", message: "PWQE6 source, activation, snapshot, and packet bindings are required." }] }
      : await validateCanonicalArtifact(
          options.reportType,
          result.output,
          options.packets as ReportEvidencePacketV3_1[],
          options.workspaceRoot,
          options.synthesisBundle as SynthesisBundle | undefined,
        );
    await options.onPwrp71Event?.({
      type: "draft_validation",
      attemptId,
      reportType: options.reportType,
      ok: validation.ok,
      issues: validation.ok ? [] : validation.issues,
      ...(validation.ok ? { draftSha256: hashCanonical(validation.value.draft) } : {}),
    });
    return validation.ok
      ? { ok: true as const, artifact: validation.value }
      : { ok: false as const, issues: validation.issues };
  };

  try {
    if (pwrp71) {
      if (options.formulationSeed || options.continuation || options.reviewRetry || options.citationClosure) {
        return failure(options.reportType, 'fresh_source_required', 'Source-authored reports start from the current answer record; prewritten formulations and historical recovery seeds are not inputs.', [], usages);
      }
      const { accepted_layers, ...answerInput } = providerInput;
      const acceptedLayers = accepted_layers as Readonly<Record<string, JsonObject>> | undefined;
      const sourceRecord = buildSourceAnswerRecord(pwrp71.packet, providerInput.authored_question_context as JsonObject);
      const staged = await runSourceAuthoredReport({
        reportType: options.reportType, packet: pwrp71.packet, source: pwrp71.source, sourceRecord, acceptedLayers,
        precisionCorrection: options.sourcePrecisionCorrection,
        privacyIdentityContext: options.privacyIdentityContext,
        canonicalSource: analystSource(answerInput) as JsonObject,
        recordedAnnotationCorrection: id => options.provider.recordedAnnotationCorrection?.(id),
        call: async (stage, data, mode) => {
          const phase = stage === 'source_review'
            ? mode === 'format_correction' ? 'review_retry' : mode === 'review_after_repair' ? 'review_after_repair' : 'review'
            : mode === 'initial' ? 'initial' : 'repair';
          const schema = stage === 'manuscript' ? SOURCE_MANUSCRIPT_SCHEMA
            : stage === 'annotation' ? sourceAnnotationAuthoringSchema(pwrp71.source.schemas.reportFormulation as JsonObject, pwrp71.packet, options.reportType, data.anchors as SourceManuscriptAnchor[], acceptedLayers)
            : sourceReviewAuthoringSchema(options.reportType, Boolean(data.comparison));
          const response = await call(config.pinnedTier, phase, {
            system: sourceStagePrompt(pwrp71.source, options.reportType,
              stage === 'manuscript' && 'repair' in data ? 'manuscript_repair' : stage), schema,
            schemaName: `patternwork_${options.reportType.toLowerCase()}_pwrp71_${stage}_2`,
            prompt: buildGenerationPrompt(options.reportType, data, 'v7.1'), assessmentData: data,
          });
          return response.ok
            ? {ok: true, output: response.output, finishReason: response.finishReason, attemptId: lastAttemptId}
            : {ok: false, kind: response.kind, message: response.message, finishReason: response.finishReason, attemptId: lastAttemptId};
        },
        onAnnotation: async (artifact, attemptId) => {
          await options.onPwrp71SourceAnnotation?.(artifact);
          await options.onPwrp71Event?.({type: 'source_annotation_saved', attemptId, reportType: options.reportType, annotationSha256: String(artifact.draft.source_annotation_sha256)});
        },
        onReview: async (receipt, attemptId) => {
          await options.onPwrp71Event?.({type: 'review_receipt', attemptId, reportType: options.reportType, receipt: receipt as unknown as JsonObject, verdict: receipt.verdict});
        },
        onAcceptedOriginal: original => { acceptedOriginal = original; },
        onRepair: async (triggerAttemptId, _target, issueCount, reason) => {
          await options.onPwrp71Event?.({type: 'repair_decision', triggerAttemptId, reportType: options.reportType, reason: reason ?? 'review_revise', issueCount});
        },
        onPrecisionCorrectionStart: async correction => {
          await options.onPwrp71PrecisionCorrectionEvent?.({ type: 'source_precision_correction_started', reportType: options.reportType, correction });
        },
        onPrecisionCorrectionResult: async correction => {
          await options.onPwrp71PrecisionCorrectionEvent?.({ type: 'source_precision_correction_result', reportType: options.reportType, correction });
        },
        onDiagnostics: async (stage, attemptId, issues) => {
          await options.onPwrp71Event?.({type: 'source_stage_validation', stage, attemptId, reportType: options.reportType, issues});
        },
      });
      if (!staged.ok) return { ...generationFailure(staged.code, staged.message, staged.issues),
        ...(staged.precisionCorrection ? { sourcePrecisionCorrection: staged.precisionCorrection } : {}) };
      return {ok: true, value: {reportType: options.reportType, artifact: staged.artifact, usage: totalUsage(usages)},
        ...(staged.precisionCorrection ? { sourcePrecisionCorrection: staged.precisionCorrection } : {})};
    }
    // Older report contracts retain their original repair/escalation behavior.
    // PWRP 7.1 returned above and cannot enter the retired combined-writer path.
    if (options.continuation || options.reviewRetry || options.citationClosure) {
      return failure(options.reportType, "legacy_recovery_requires_migration", "Historical PWRP recovery seeds cannot be dispatched through an older contract.", [], usages);
    }
    const firstResult = await call(config.pinnedTier, "initial");
    if (!firstResult.ok && firstResult.kind === "provider_error") {
      return failure(options.reportType, "provider_error", firstResult.message, [invalidJsonIssue(firstResult)], usages);
    }
    let checked = await validate(firstResult, lastAttemptId);
    if (checked.ok) return { ok: true, value: { reportType: options.reportType, artifact: checked.artifact, usage: totalUsage(usages) } as GeneratedCanonicalArtifact };
    validationIssues = checked.issues;
    if (firstResult.ok || firstResult.kind === "invalid_json") {
      currentPrompt = buildRepairPrompt(options.reportType, providerInput, validationIssues, previousOutput);
      checked = await validate(await call(config.pinnedTier, "repair"), lastAttemptId);
      if (checked.ok) return { ok: true, value: { reportType: options.reportType, artifact: checked.artifact, usage: totalUsage(usages) } as GeneratedCanonicalArtifact };
      validationIssues = checked.issues;
    }
    currentPrompt = buildRepairPrompt(options.reportType, providerInput, validationIssues, previousOutput);
    checked = await validate(await call(escalationTierIndex, "escalation"), lastAttemptId);
    if (checked.ok) return { ok: true, value: { reportType: options.reportType, artifact: checked.artifact, usage: totalUsage(usages) } as GeneratedCanonicalArtifact };
    return failure(options.reportType, "artifact_validation_failed", "Canonical artifact failed after one repair and one-tier escalation.", checked.issues, usages);
  } catch (error) {
    if (error instanceof StoppedProviderResponse) return generationFailure(error.result.kind, error.message, [invalidJsonIssue(error.result)]);
    if (error instanceof ReportCostCapError) return generationFailure("cost_cap_exceeded", error.message);
    if (error instanceof QualificationAttemptError && error.code === "budget_blocked") return generationFailure("cost_cap_exceeded", error.message);
    if (error instanceof OpenRouterTransportError) return generationFailure(error.kind, error.message, [], error.retryable);
    return generationFailure("generation_error", error instanceof Error ? error.message : String(error));
  }
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(",")}}`;
}

function hashText(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hashCanonical(value: unknown): string {
  return hashText(canonical(value));
}

function jsonRows(value: unknown): JsonObject[] {
  return Array.isArray(value) ? value.filter((row): row is JsonObject => typeof row === "object" && row !== null && !Array.isArray(row)) : [];
}

/** Citation/label facts only; this index makes no materiality or support judgment. */
function pwrp71ReferenceInventory(packet: JsonObject): JsonObject {
  return { reference_inventory: {
    observations: jsonRows(packet.observations).map(row => ({ id: row.id, occurrence_id: row.occurrence_id, person_id: row.person_id ?? null })),
    occurrences: jsonRows(packet.episodes).map(row => ({ id: row.id, context: row.context })),
  } } as JsonObject;
}

function validatePwrp71GenerationBinding(reportType: ReportType, input: GenerateCanonicalReportOptions["pwrp71"]): ValidationIssue[] {
  if (!input) return [{ code: "pwrp71_request_missing", path: "$.pwrp71", message: "Prepared PWRP 7.1 request and packet are required." }];
  const { request, packet, source } = input;
  const issues: ValidationIssue[] = [];
  const packetValue = packet as Record<string, unknown>;
  const userData = request.user_data as Record<string, unknown>;
  const entry = initialReportStage(source, reportType);
  const expectedPrompt = entry.system;
  const { content_sha256: contentDigest, ...contents } = packetValue;
  const canonicalPacketDigest = createHash("sha256").update(canonical(contents), "utf8").digest("hex");
  if (source.manifestSha256 !== PWRP71_RELEASE_MANIFEST_SHA256
    || source.manifest.report_release !== PWQE51_RELEASE_IDENTITY.reportRelease
    || source.policy.release !== PWQE51_RELEASE_IDENTITY.reportRelease
    || source.policy.compatible_question_release !== PWQE51_RELEASE_IDENTITY.questionRelease
    || source.policy.compatible_router_source_sha256 !== PWQE51_RELEASE_IDENTITY.sourceSha256) {
    issues.push({ code: "pwrp71_source_binding", path: "$.pwrp71.source", message: "Loaded PWRP 7.1 source is not bound to PWQE 5.1." });
  }
  if (request.binding.report_release !== source.policy.release || request.binding.report_type !== reportType
    || request.binding.snapshot_id !== packetValue.snapshot_id || request.binding.evidence_sha256 !== contentDigest
    || packetValue.release_id !== PWQE51_RELEASE_IDENTITY.questionRelease
    || packetValue.content_sha256 !== canonicalPacketDigest) {
    issues.push({ code: "pwrp71_packet_binding", path: "$.pwrp71.request.binding", message: "Prepared request binding does not match the current packet and report release." });
  }
  if (userData.report_release !== source.policy.release || userData.report_type !== reportType
    || userData.snapshot_id !== packetValue.snapshot_id || userData.evidence_sha256 !== contentDigest
    || userData.release_id !== packetValue.release_id) {
    issues.push({ code: "pwrp71_user_data_binding", path: "$.pwrp71.request.user_data", message: "Provider user data does not match the packet and report binding." });
  }
  if (request.system !== expectedPrompt || request.binding.prompt_sha256 !== hashText(expectedPrompt)
    || canonical(request.response_schema) !== canonical(entry.schema)) {
    issues.push({ code: "pwrp71_request_source", path: "$.pwrp71.request", message: "Prepared provider prompt or response schema does not match the pinned PWRP 7.1 source." });
  }
  return issues;
}
