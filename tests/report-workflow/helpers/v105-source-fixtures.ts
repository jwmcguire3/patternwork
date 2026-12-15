import assert from "node:assert/strict";
import type { JsonObject, ReportType } from "../../../lib/question-engine/types.ts";
import { loadPwqe51SourcePackage } from "../../../lib/question-engine/pwqe51-source.ts";
import type { OpenRouterGenerationRequest, OpenRouterTransport } from "../../../lib/server/openrouter/types.ts";
import { UNQUALIFIED_MOCK_MODEL_POLICY } from "../../../lib/server/openrouter/policy.ts";
import { REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT } from "../../../lib/server/openrouter/privacy-boundary.ts";
import { preparePwrp71Request } from "../../../lib/server/reports/pwrp71-adapter.ts";
import { digest } from "../../../lib/server/reports/pwrp71-formulation-core.ts";
import { annotationRulesDigest, compileSourceAnnotation } from "../../../lib/server/reports/pwrp71-source-annotation.ts";
import { loadPwrp71SourcePackage } from "../../../lib/server/reports/pwrp71-source.ts";
import type { Pwrp71SourcePackage } from "../../../lib/server/reports/pwrp71-source.ts";

export type Row = Record<string, any>;
let invocationOrdinal = 0;
let generationOrdinal = 0;

export const acceptedSourceReview = (): JsonObject => ({
  proposed_manuscript: null, verdict: "accept", revision_target: "none", issues: [],
  quality_assessment: { source_fidelity: "adequate", richness: "adequate", prose: "adequate" },
  summary: "Deterministic transport fixture; not an independent semantic judgment.",
});

export function sourceAnnotationFixture(packet: JsonObject, reportType: ReportType, rationale = "The selected authored answer."): JsonObject {
  const observation = (packet.observations as Row[])[0];
  return {
    claims: [{ id: "claim-1", text: observation.text, kind: "reported", constructs: [],
      scope: { level: "occurrence", description: "The selected recalled response." },
      direct_evidence_ids: [observation.id], direct_counterevidence_ids: [], sequence_edge_ids: [], depends_on_claim_ids: [],
      support_basis: ["direct_report"], rationale, remaining_uncertainty: [] }],
    name_registry: [], relationships: [], exile_assessments: [],
    ...(reportType === "SYNTHESIS" ? { layer_references: [] } : {}),
    passage_links: [{ anchor_id: "paragraph-1", claim_ids: ["claim-1"] }],
  };
}

export function sourceArtifactFixture(input: {
  source: Pwrp71SourcePackage; packet: JsonObject; reportType?: ReportType; manuscript?: string;
  acceptedLayers?: Readonly<Record<string, JsonObject>>; authored?: JsonObject;
}) {
  const { source, packet, reportType = "MAP", acceptedLayers } = input;
  const manuscript = input.manuscript ?? `# A reported moment\n\n## The selected response\n\n${(packet.observations as Row[])[0].text}\n`;
  const checked = compileSourceAnnotation({
    source, packet, reportType, acceptedLayers, manuscript,
    authored: input.authored ?? sourceAnnotationFixture(packet, reportType),
    attemptId: "synthetic-annotation", authorAttemptId: "synthetic-manuscript",
    annotationRulesSha256: annotationRulesDigest(source, reportType),
  });
  assert.equal(checked.ok, true, checked.ok ? undefined : JSON.stringify(checked.issues));
  if (!checked.ok) throw new Error("Source artifact fixture failed validation.");
  return checked.value;
}

/** Authored answers and synthetic transport judgments, never semantic qualification evidence. */
export async function sourceWorkflowFixture(reportType: ReportType = "MAP") {
  const [questionSource, reportSource] = await Promise.all([loadPwqe51SourcePackage(), loadPwrp71SourcePackage()]);
  const question = questionSource.questionBank.items.find(item => item.id === (reportType === "MAP" ? "M01" : "D65"))!;
  const option = question.options[0]!;
  const responseId = "source-workflow-response";
  const occurrenceId = "source-workflow-occurrence";
  const observationId = `O${digest([responseId, option.id]).slice(0, 20)}`;
  const observation = { id: observationId, response_id: responseId, administration_id: "source-workflow-admin",
    item_id: question.id, option_id: option.id, variant: "base", text: option.text, displayed_text: option.text,
    reported_value: option.reported_value ?? option.text, capture: question.captures, occurrence_id: occurrenceId, step_id: question.step_binding,
    basis: "actual_recalled", mode: "single", dependence_group: occurrenceId,
    selection_reason: "server-selected authored question", source_version: question.version, person_id: null,
    signals: option.candidate_signals ?? [] };
  const packet: Row = {
    format: "patternwork-router-evidence-v1", release_id: questionSource.manifest.source_binding.question_release,
    snapshot_id: "snapshot-1", packet_id: "packet-source-workflow", source_binding: { ...questionSource.manifest.source_binding },
    superseded_response_ids: [], invalidated_response_ids: [], assessment_scope: {
      recall_window: "Per-question respondent recall.", report_language: "en", phase: question.stage,
      interpretation_authority: "Retrospective self-report.", evidence_basis: "Respondent-selected authored options.", completion_reason: null,
      readiness: { mapping_coverage_complete: false, normal_mapping_ready: true, applicable_pending_items: [], offered_mapping_items: [],
        actual_occurrence_ids: [occurrenceId], sampled_contexts: [question.context], closed_coverage: {}, usable_actual_occurrences: 1,
        unresolved_bindings: 0, administrations: 1, mapping_administrations: reportType === "MAP" ? 1 : 0, decisions: 1, controls: 0,
        interpretive_quota: null, report_readiness: "scoped_evidence_available" } },
    observations: [observation], episodes: [{ id: occurrenceId, family: question.episode_family, context: question.context, root_item_id: "M01",
      basis: "actual_recalled", status: "actual_recalled", recall_window: "recent", person_id: null, role: null,
      topic: null, linked_from: null, distinct_from: [], outside_window: false }],
    steps: [{ id: "source-workflow-step", occurrence_id: occurrenceId, step_id: question.step_binding, observation_ids: [observationId] }],
    sequence_edges: [], target_resolutions: [], structural_evidence_summaries: [], supported_alternatives: [], counterexamples: [],
    secure_capacity_examples: [], missingness: [], corrections: [], unresolved_bindings: [], referent_scopes: [],
    context_comparisons: [], reported_context_controls: [], interpretation_disputes: [], open_questions: [],
    administration_provenance: [{ id: "source-workflow-admin", item_id: question.id, variant: "base", occurrence_id: occurrenceId,
      phase: question.stage, selection_reason: "server-selected authored question", option_order: [option.id], live_response_id: responseId }],
  };
  packet.content_sha256 = digest(packet);
  const manuscript = `# A reported moment\r\n\r\n## The selected response\r\n\r\n${observation.text}\r\n`;
  const layerLabels = {
    IFS: { name: "Watcher", entity_kind: "ifs_part", role: "protective_part" },
    PV: { name: "Mobilizing", entity_kind: "state_pattern", role: "descriptive_pattern" },
    ATT: { name: "Distance", entity_kind: "relational_pattern", role: "descriptive_pattern" },
  };
  const acceptedLayers = reportType === "SYNTHESIS" ? Object.fromEntries((["IFS", "PV", "ATT"] as const).map(type => {
    const layerName = layerLabels[type];
    return [type, sourceArtifactFixture({ source: reportSource, packet, reportType: type,
      manuscript: manuscript + `\r\n${layerName.name} is a portrait label for this response.\r\n`,
      authored: { ...sourceAnnotationFixture(packet, type), name_registry: [{
        name_id: "local-label", ...layerName, author_generated: true, supporting_claim_ids: ["claim-1"],
      }] },
    }).draft];
  })) : undefined;
  const prepared = preparePwrp71Request({ packet, reportType, questionSource, reportSource, acceptedLayers });
  assert.equal(prepared.ok, true, prepared.ok ? undefined : JSON.stringify(prepared.issues));
  if (!prepared.ok) throw new Error("Source workflow fixture preparation failed.");
  return { questionSource, reportSource, packet: packet as JsonObject, request: prepared.value, acceptedLayers,
    reportType, manuscript, observationId, annotation: sourceAnnotationFixture(packet, reportType) };
}

export const requestData = (request: Pick<OpenRouterGenerationRequest, "prompt">): Row => {
  const start = request.prompt.indexOf("\n\n{");
  assert.ok(start >= 0, "Stage prompt must contain the current input.");
  return JSON.parse(request.prompt.slice(start + 2)) as Row;
};

export function sourceTransport(output: (request: OpenRouterGenerationRequest) => JsonObject): OpenRouterTransport {
  return { async generate(request) {
    return { ok: true, output: output(request), finishReason: "stop", usage: {
      generationId: `source-workflow-${++generationOrdinal}`, inputTokens: 1, outputTokens: 1, reasoningTokens: 0,
      totalTokens: 2, costMicros: 0, currency: "USD", model: "offline/mock",
    } };
  } };
}

export function sourceStageOutput(value: Awaited<ReturnType<typeof sourceWorkflowFixture>>, request: OpenRouterGenerationRequest): JsonObject {
  if (request.schemaName.endsWith("_manuscript_2")) return { manuscript: value.manuscript };
  if (request.schemaName.endsWith("_annotation_2")) return structuredClone(value.annotation);
  assert.equal(request.schemaName, `patternwork_${value.reportType.toLowerCase()}_pwrp71_source_review_2`);
  return acceptedSourceReview();
}

export function sourceGenerationOptions(value: Awaited<ReturnType<typeof sourceWorkflowFixture>>, provider: OpenRouterTransport) {
  return { reportType: value.reportType, input: {}, packets: [value.packet], provider,
    invocationKey: `source-workflow-${value.reportType}-${++invocationOrdinal}`, spentMicros: 0, costCapMicros: 1_000_000,
    modelPolicy: UNQUALIFIED_MOCK_MODEL_POLICY, privacyIdentityContext: REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT,
    contractVersion: "v7.1" as const,
    pwrp71: { request: value.request, packet: value.packet, source: value.reportSource, questionSource: value.questionSource,
      ...(value.acceptedLayers ? { acceptedLayers: value.acceptedLayers } : {}) },
  };
}
