import { createHash } from "node:crypto";
import { loadPwqe51SourcePackage } from "../../../lib/question-engine/pwqe51-source.ts";
import type { JsonObject, ReportType } from "../../../lib/question-engine/types.ts";
import { UNQUALIFIED_MOCK_MODEL_POLICY } from "../../../lib/server/openrouter/policy.ts";
import type { OpenRouterGenerationRequest, OpenRouterTransport, OpenRouterUsage, ProviderPrivacyIdentityContext } from "../../../lib/server/openrouter/types.ts";
import { preparePwrp71Request } from "../../../lib/server/reports/pwrp71-adapter.ts";
import { generateCanonicalReport, type GenerateCanonicalReportOptions } from "../../../lib/server/reports/generator.ts";
import { loadPwrp71SourcePackage } from "../../../lib/server/reports/pwrp71-source.ts";
import type { Pwrp71ReportArtifact } from "../../../lib/server/reports/pwrp71-validation.ts";

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonical(record[key])}`).join(",")}}`;
}
function hash(value: unknown): string {
  return createHash("sha256").update(typeof value === "string" ? value : canonical(value), "utf8").digest("hex");
}
export const sourceUsage: OpenRouterUsage = {
  generationId: "source-test-generation", inputTokens: 1, outputTokens: 1, reasoningTokens: 0,
  totalTokens: 2, costMicros: 0, currency: "USD", model: "offline/mock",
};
export const manuscript = "# A reported moment\n\n## Room to pause\n\nThis portrait calls the response Pause.\n";
export const sourceAcceptance: JsonObject = { proposed_manuscript: null, verdict: "accept", revision_target: "none", issues: [], summary: "A deterministic source contract fixture.",
  quality_assessment: { source_fidelity: "adequate", richness: "adequate", prose: "adequate" } };
export type SourceFixture = Awaited<ReturnType<typeof sourceFixture>>;
export type Row = Record<string, any>;
export const requestData = (request: OpenRouterGenerationRequest): Row => JSON.parse(request.prompt.slice(request.prompt.lastIndexOf("\n\n") + 2));
export async function sourceFixture(reportType: ReportType = "MAP", acceptedLayers?: Record<string, JsonObject>) {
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
  const prepared = preparePwrp71Request({ packet: packet as JsonObject, reportType, questionSource, reportSource, acceptedLayers });
  if (prepared.ok === false) throw new Error(JSON.stringify(prepared.issues));
  return { questionSource, reportSource, packet: packet as JsonObject, request: prepared.value, observationId };
}

export function sourceAnnotation(value: SourceFixture, nameId = "N1", label = "Pause"): JsonObject {
  const type = value.request.binding.report_type;
  return {
    claims: [{ id: "C1", text: "The response was noticed.", kind: "reported", constructs: [],
      scope: { level: "occurrence", description: "One recalled work moment." },
      direct_evidence_ids: [value.observationId], direct_counterevidence_ids: [], sequence_edge_ids: [], depends_on_claim_ids: [],
      support_basis: ["direct_report"], rationale: "Direct answer.", remaining_uncertainty: [] }],
    name_registry: [{name_id: nameId, name: label, entity_kind: type === "IFS" || type === "SYNTHESIS" ? "ifs_part" : type === "PV" ? "state_pattern" : type === "ATT" ? "relational_pattern" : "descriptive_pattern",
      role: type === "IFS" || type === "SYNTHESIS" ? "protective_part" : "descriptive_pattern", author_generated: true, supporting_claim_ids: ["C1"]}],
    relationships: [], exile_assessments: [], passage_links: [{anchor_id: "paragraph-1", claim_ids: ["C1"]}],
    ...(type === "SYNTHESIS" ? {layer_references: [{report_type: "IFS", claim_ids: ["C1"]}]} : {}),
  };
}
export function sourceResponse(value: SourceFixture, request: OpenRouterGenerationRequest): JsonObject {
  if (request.schemaName.includes("_manuscript_")) return {manuscript};
  if (request.schemaName.includes("_annotation_")) return sourceAnnotation(value, value.request.binding.report_type === "SYNTHESIS" ? JSON.stringify(["IFS", "N1"]) : "N1");
  return sourceAcceptance;
}
export function sourceProvider(value: SourceFixture, override?: (request: OpenRouterGenerationRequest) => JsonObject | undefined,
  onCall?: (request: OpenRouterGenerationRequest, identity?: ProviderPrivacyIdentityContext) => void,
  usage = sourceUsage, finishReason = "stop"): OpenRouterTransport {
  return { async generate(request, identity) {
    onCall?.(request, identity);
    return {ok: true, output: override?.(request) ?? sourceResponse(value, request), usage, finishReason};
  } };
}
export function sourceOptions(value: SourceFixture, provider: OpenRouterTransport, extra: Partial<GenerateCanonicalReportOptions> = {}): GenerateCanonicalReportOptions {
  return {reportType: value.request.binding.report_type, input: {}, packets: [value.packet], provider,
    invocationKey: "pwrp71-source-contract-test", spentMicros: 0, costCapMicros: 1000000,
    modelPolicy: UNQUALIFIED_MOCK_MODEL_POLICY, contractVersion: "v7.1",
    pwrp71: {request: value.request, packet: value.packet, source: value.reportSource, questionSource: value.questionSource}, ...extra};
}
export async function acceptedSourceLayers(): Promise<Record<string, JsonObject>> {
  const layers: Record<string, JsonObject> = {};
  for (const type of ["IFS", "PV", "ATT"] as const) {
    const value = await sourceFixture(type);
    const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value)));
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    layers[type] = (result.value.artifact as Pwrp71ReportArtifact).draft;
  }
  return layers;
}
