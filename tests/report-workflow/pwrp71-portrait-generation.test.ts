import { compileFormulation } from '../../lib/server/reports/pwrp71-formulation-compiler.ts';
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { JsonObject, ReportType } from "../../lib/question-engine/types.ts";
import { loadPwqe51SourcePackage } from "../../lib/question-engine/pwqe51-source.ts";
import type { OpenRouterGenerationRequest, OpenRouterTransport, OpenRouterUsage } from "../../lib/server/openrouter/types.ts";
import { UNQUALIFIED_MOCK_MODEL_POLICY } from "../../lib/server/openrouter/policy.ts";
import { REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT } from "../../lib/server/openrouter/privacy-boundary.ts";
import { preparePwrp71Request } from "../../lib/server/reports/pwrp71-adapter.ts";
import { generateCanonicalReport } from "../../lib/server/reports/generator.ts";
import { loadPwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";
import { structuralReviewFixture } from "../../lib/server/reports/qualification/review-fixture.ts";
import { sealFormulation } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import type { BoundaryRequest } from "../../lib/server/reports/pwrp71-boundary.ts";

const usage: OpenRouterUsage = { generationId: "portrait-test", inputTokens: 1, outputTokens: 1, reasoningTokens: 0,
  totalTokens: 2, costMicros: 0, currency: "USD", model: "offline/mock" };
const canonical = (value: unknown): string => value === null || typeof value !== "object" ? JSON.stringify(value)
  : Array.isArray(value) ? `[${value.map(canonical).join(",")}]`
    : `{${Object.keys(value as Record<string, unknown>).sort().map(k => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(",")}}`;
const sha = (value: unknown): string => createHash("sha256").update(canonical(value), "utf8").digest("hex");
type Row = Record<string, any>;
let generationOrdinal = 0;
let invocationOrdinal = 0;
const requestData = (request: OpenRouterGenerationRequest): Row => JSON.parse(request.prompt.slice(request.prompt.lastIndexOf("\n\n") + 2)) as Row;

async function fixture(reportType: ReportType = "MAP") {
  const questionSource = await loadPwqe51SourcePackage();
  const reportSource = await loadPwrp71SourcePackage();
  const question = questionSource.questionBank.items.find(item => item.id === "D65")!;
  const option = question.options[0]!;
  const observationId = `O${sha(["portrait-response", option.id]).slice(0, 20)}`;
  const occurrenceId = "portrait-occurrence";
  const observation = { id: observationId, response_id: "portrait-response", administration_id: "portrait-admin",
    item_id: question.id, option_id: option.id, variant: "base", text: option.text, displayed_text: option.text,
    reported_value: option.reported_value, capture: "self_stance", occurrence_id: occurrenceId, step_id: "first",
    basis: "actual_recalled", mode: "single", dependence_group: occurrenceId,
    selection_reason: "server-selected authored question", source_version: question.version, person_id: null,
    signals: option.candidate_signals ?? [] };
  const packet: Row = {
    format: "patternwork-router-evidence-v1", release_id: questionSource.manifest.source_binding.question_release,
    snapshot_id: "snapshot-1", packet_id: "packet-1", source_binding: { ...questionSource.manifest.source_binding },
    superseded_response_ids: [], invalidated_response_ids: [], assessment_scope: {
      recall_window: "Per-question respondent recall.", report_language: "en", phase: "deepening",
      interpretation_authority: "Retrospective self-report.", evidence_basis: "Respondent-selected authored options.", completion_reason: null,
      readiness: { mapping_coverage_complete: false, normal_mapping_ready: true, applicable_pending_items: [], offered_mapping_items: [],
        actual_occurrence_ids: [occurrenceId], sampled_contexts: ["work"], closed_coverage: {}, usable_actual_occurrences: 1,
        unresolved_bindings: 0, administrations: 1, mapping_administrations: 0, decisions: 1, controls: 0,
        interpretive_quota: null, report_readiness: "scoped_evidence_available" } },
    observations: [observation], episodes: [{ id: occurrenceId, family: "work", context: "work", root_item_id: "M01",
      basis: "actual_recalled", status: "actual_recalled", recall_window: "recent", person_id: null, role: null,
      topic: null, linked_from: null, distinct_from: [], outside_window: false }],
    steps: [{ id: "portrait-step", occurrence_id: occurrenceId, step_id: "first", observation_ids: [observationId] }],
    sequence_edges: [], target_resolutions: [], structural_evidence_summaries: [], supported_alternatives: [], counterexamples: [],
    secure_capacity_examples: [], missingness: [], corrections: [], unresolved_bindings: [], referent_scopes: [],
    context_comparisons: [], reported_context_controls: [], interpretation_disputes: [], open_questions: [],
    administration_provenance: [{ id: "portrait-admin", item_id: question.id, variant: "base", occurrence_id: occurrenceId,
      phase: "deepening", selection_reason: "server-selected authored question", option_order: [option.id], live_response_id: "portrait-response" }],
  };
  packet.content_sha256 = sha(packet);
  const layerDraft = (type: "IFS" | "PV" | "ATT"): JsonObject => ({
    report_release: reportSource.policy.release, release_id: packet.release_id, snapshot_id: packet.snapshot_id,
    evidence_sha256: packet.content_sha256, report_type: type,
    ...(type === "IFS" ? {manuscript: `# IFS layer\n\n## A response\n\nA response was noticed.\n`, source_annotation_sha256: "c".repeat(64)} : {formulation_sha256: sha([type, observationId]), presentation_sha256: "a".repeat(64), writer_admission_sha256: "b".repeat(64)}),
    title: `${type} layer`, title_claim_ids: [], content_status: "complete",
    sections: [{ id: type === "IFS" ? "section-1" : `${type}-section`, heading: "A response", text: "A response was noticed.", claim_ids: [`${type}-claim`] }],
    claims: [{ id: `${type}-claim`, text: "A response was noticed.", kind: "reported", constructs: [],
      scope: { level: "occurrence", occurrence_ids: [occurrenceId], person_ids: [], description: "One recalled moment." },
      evidence_ids: [observationId], counterevidence_ids: [], sequence_edge_ids: [], depends_on_claim_ids: [],
      support_basis: ["direct_report"], rationale: "Direct observation.", remaining_uncertainty: [] }],
    name_registry: [], relationships: [], reflection_questions: [] });
  const acceptedLayers = reportType === "SYNTHESIS" ? { IFS: layerDraft("IFS"), PV: layerDraft("PV"), ATT: layerDraft("ATT") } : undefined;
  const prepared = preparePwrp71Request({ packet: packet as JsonObject, reportType, questionSource, reportSource,
    ...(acceptedLayers ? { acceptedLayers } : {}) });
  if (!prepared.ok) throw new Error(JSON.stringify(prepared.issues));
  const form: Row = { report_release: reportSource.policy.release, release_id: packet.release_id, snapshot_id: packet.snapshot_id,
    evidence_sha256: packet.content_sha256, report_type: reportType, formulation_contract: "PWRP-FORMULATION-7",
    claims: [{ id: "C1", text: "The respondent noticed a reaction.", kind: "reported", constructs: [],
      scope: { level: "occurrence", description: "One recalled moment." },
      evidence_ids: [observationId], counterevidence_ids: [], sequence_edge_ids: [], depends_on_claim_ids: [],
      support_basis: ["direct_report"], rationale: "Direct observation.", remaining_uncertainty: [] }],
    name_registry: [], relationships: [],
    units: [{ id: "U1", kind: "pattern", statement: "A reaction is noticed while responsibility remains active.",
      applicability: "When a demand is present.", claim_ids: ["C1"], entity_ids: [], importance: "core", delivery: "develop" },
    { id: "G1", kind: "context", statement: "Do not infer intent from reduced words.", applicability: "When words are harder to reach.",
      claim_ids: ["C1"], entity_ids: [], importance: "supporting", delivery: "guardrail" }],
    central_tensions: [{ id: "T1", statement: "Noticing a response does not put responsibility down.", unit_ids: ["U1"] }],
    selected_unit_ids: ["U1"], exile_assessments: [], alternatives: [],
    layer_references: reportType === "SYNTHESIS" ? ["IFS", "PV", "ATT"].map(type => ({ report_type: type, claim_ids: [`${type}-claim`] })) : [] };
  const narrative = (): Row => ({ title: "A reaction under demand", title_unit_ids: ["U1"], formulation_requests: [],
    sections: [{ id: "S1", heading: "What remains active", paragraphs: [{ text: "A reaction can be noticed while responsibility remains active.", unit_ids: ["U1"] }] }] });
  const presentation = (): Row => ({ portrait_account: { text: "A reaction is noticed while responsibility remains active.", unit_ids: ["U1"] },
    movements: [{ reader_gain: "Distinguish awareness from relief of responsibility.", approach: "Develop the distinction through the reported demand condition.", unit_ids: ["U1"] }], formulation_requests: [] });
  return { questionSource, reportSource, packet: packet as JsonObject, request: prepared.value, form, narrative, presentation, acceptedLayers, observationId };
}

function editorialAssessment(draft: Row): Row {
  const dims = ["recognizable_opening", "distinctive_throughline", "human_names", "psychological_development", "emotional_specificity", "cumulative_structure", "plain_language", "nonrepetition", "grounded_possibility"];
  return Object.fromEntries(dims.map(d => [d, { status: d === "human_names" && !draft.name_registry?.length ? "not_applicable" : "pass",
    repair_owner: "none", anchors: draft.sections.map((_: Row, i: number) => ({ anchor_id: `s${i + 1}:p1` })), rationale: "Deterministic contract fixture." }]));
}
function reviewer(value: Awaited<ReturnType<typeof fixture>>, draft: Row, data: Row, verdict: "accept" | "revise" = "accept", route: "narrative" | "formulation" = "narrative"): JsonObject {
  const review = structuralReviewFixture({ source: value.reportSource, packet: value.packet, draft: draft as JsonObject,
    verdict, issues: verdict === "revise" ? [{ id: "I1", category: "voice", claim_ids: [], section_ids: ["S1"], name_ids: [], relationship_ids: [], evidence_ids: [], reason: "Needs development.", requested_change: "Develop the supplied meaning.", repair_owner: route, material_state: route === "narrative" ? "available_in_writer_view" : "missing_from_writer_view", unit_ids: route === "narrative" ? ["U1"] : [], editorial_dimensions: ["psychological_development"], reader_impact: "The central distinction between noticing a response and relief of responsibility is absent, so the reader cannot understand the approved mechanism." }] : [] }) as Row;
  review.reviewed_formulation_sha256 = data.reviewed_formulation_sha256;
  review.selection_assessment = { status: "adequate", rationale: "Deterministic contract fixture." };
  review.revision_target = verdict === "accept" ? "none" : route;
  review.narrative_tasks = verdict === "revise" && route === "narrative" ? [{ issue_ids: ["I1"], action: "develop_logic", section_ids: ["S1"], unit_ids: ["U1"],
    passages: [{ anchor_id: "s1:p1" }],
    problem: "The paragraph states that responsibility remains active but does not develop the distinction.",
    edit_instruction: "Explain that noticing a response and putting responsibility down are distinct, while keeping the demand condition local.",
    meaning_basis: [{ unit_id: "U1", field: "statement" }, { unit_id: "U1", field: "applicability" }]
  }] : [];
  review.editorial_assessment = editorialAssessment(draft);
  if (verdict === "revise") {
    review.quality_assessment.narrative_quality = { status: "revise", rationale: "Needs development." };
    review.editorial_assessment.psychological_development = { ...review.editorial_assessment.psychological_development,
      status: "revise", repair_owner: route, rationale: "The fixture's central distinction is not developed." };
  }
  return review as JsonObject;
}
function transport(outputs: (request: OpenRouterGenerationRequest) => JsonObject, onRequest?: (request: OpenRouterGenerationRequest) => void): OpenRouterTransport {
  return { async generate(request) { onRequest?.(request); generationOrdinal += 1;
    return { ok: true, output: outputs(request), finishReason: "stop", usage: { ...usage, generationId: `portrait-${generationOrdinal}` } }; } };
}
function acceptedBoundary(request: BoundaryRequest): JsonObject {
  return { inspected_input_sha256: request.inspected_input_sha256, verdict: "accept",
    coverage: request.inventory.map(item => ({ ...item, status: item.path.startsWith("$/presentation_brief/") ? "editorial_guidance" : "reader_meaning" })), issues: [] } as unknown as JsonObject;
}
function respond(value: Awaited<ReturnType<typeof fixture>>, request: OpenRouterGenerationRequest, outputForm?: Row): JsonObject {
  const data = requestData(request);
  if (request.schemaName.endsWith("_formulation_7")) return authoringOf(outputForm ?? value.form) as JsonObject;
  if (request.schemaName.endsWith("_boundary_1")) return acceptedBoundary(data as unknown as BoundaryRequest);
  if (request.schemaName.endsWith("_presentation_2")) return value.presentation() as JsonObject;
  if (request.schemaName.endsWith("_narrative_4")) return value.narrative() as JsonObject;
  assert.equal(request.schemaName, `patternwork_${String(value.form.report_type).toLowerCase()}_pwrp71_review_candidate_9`,
    `Unexpected generator stage schema: ${request.schemaName}`);
  return reviewer(value, data.draft, data) as JsonObject;
}
function opts(value: Awaited<ReturnType<typeof fixture>>, provider: OpenRouterTransport, reportType: ReportType) {
  invocationOrdinal += 1;
  return { reportType, input: {}, packets: [value.packet], provider, invocationKey: `portrait-${reportType}-${invocationOrdinal}`,
    spentMicros: 0, costCapMicros: 1_000_000, modelPolicy: UNQUALIFIED_MOCK_MODEL_POLICY,
    privacyIdentityContext: REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT, contractVersion: "v7.1" as const,
    pwrp71: { request: value.request, packet: value.packet, source: value.reportSource, questionSource: value.questionSource,
      ...(value.acceptedLayers ? { acceptedLayers: value.acceptedLayers } : {}) } };
}

test("shared generator retains formulation-first contracts for the other four report types", async () => {
  for (const type of ["MAP", "PV", "ATT", "SYNTHESIS"] as const) {
    const value = await fixture(type);
    const provider = transport(request => respond(value, request));
    const result = await generateCanonicalReport(opts(value, provider, type));
    assert.equal(result.ok, true, result.ok ? undefined : `${type}: ${JSON.stringify(result.failure)}`);
  }
});

test("IFS generator authors from answers, annotates unchanged prose, and independently reviews", async () => {
  const value = await fixture('IFS');
  const requests: OpenRouterGenerationRequest[] = [];
  const observation = (value.packet.observations as Row[])[0];
  const manuscript = `# A response\n\n${observation.text}\n`;
  const annotation = {
    claims: [{id: 'C1', text: observation.text, kind: 'reported', constructs: [],
      scope: {level: 'occurrence', description: 'The recalled situation.'},
      direct_evidence_ids: [value.observationId], direct_counterevidence_ids: [], sequence_edge_ids: [], depends_on_claim_ids: [],
      support_basis: ['direct_report'], rationale: 'The selected answer.', remaining_uncertainty: []}],
    name_registry: [], relationships: [], exile_assessments: [], passage_links: [{anchor_id: 'paragraph-1', claim_ids: ['C1']}],
  };
  let saved: Row | undefined;
  const result = await generateCanonicalReport({...opts(value, transport(request => {
    requests.push(request);
    if (request.schemaName.endsWith('_manuscript_1')) return {manuscript};
    if (request.schemaName.endsWith('_annotation_1')) return annotation as JsonObject;
    assert.equal(request.schemaName, 'patternwork_ifs_pwrp71_source_review_1');
    const data = requestData(request);
    assert.equal(data.manuscript, manuscript);
    assert.equal(data.source.authored_question_context.observations[0].option_text, observation.text);
    return {verdict: 'accept', revision_target: 'none', issues: [], summary: 'Contract fixture; not a literary assessment.',
      quality_assessment: {source_fidelity: 'adequate', richness: 'adequate', prose: 'adequate'}};
  }), 'IFS'), onPwrp71SourceAnnotation: artifact => {saved = artifact;}});
  assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.failure));
  assert.equal(requests.length, 3);
  const authorData = requestData(requests[0]);
  assert.deepEqual(Object.keys(authorData), ['source_record']);
  const sourceQuestion = value.questionSource.questionBank.items.find(item => item.id === observation.item_id)!;
  assert.ok(JSON.stringify(authorData.source_record).includes(sourceQuestion.prompt));
  assert.ok(JSON.stringify(authorData.source_record).includes(observation.text));
  assert.doesNotMatch(requests[0].prompt, /writer_view|presentation_brief|exile_assessments|evidence_ids|rationale/u);
  assert.equal(requests[0].system, value.reportSource.prompts.ifsAuthor);
  assert.equal(saved?.draft.manuscript, manuscript);
  if (result.ok) {
    const artifact = result.value.artifact as Row;
    assert.equal(artifact.draft.manuscript, manuscript);
    assert.equal('formulation' in result.value.artifact, false);
    assert.equal('presentation' in result.value.artifact, false);
    assert.equal('composition_admission' in result.value.artifact, false);
    assert.ok(artifact.report_markdown.startsWith(manuscript));
  }
});

test("writer system and payload isolate analyst instructions and keep guardrails out of reportable units", async () => {
  const value = await fixture("MAP"); const seen: OpenRouterGenerationRequest[] = [];
  const result = await generateCanonicalReport(opts(value, transport(request => {
    seen.push(request); const data = requestData(request);
    return respond(value, request);
  }, request => seen.push(request)), "MAP"));
  assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.failure));
  const writer = seen.find(request => request.schemaName.endsWith("_narrative_4"))!;
  assert.equal(writer.system.includes(value.reportSource.prompts.shared), false);
  assert.equal(writer.system.includes(value.reportSource.prompts.mapping), false);
  assert.match(writer.system, /## FIDELITY/u);
  assert.match(writer.system, /## MAP/u);
  const promptPayload = JSON.stringify(requestData(writer));
  assert.match(promptPayload, /presentation_brief/u);
  const payload = requestData(writer);
  assert.doesNotMatch(JSON.stringify(payload.writer_view?.units ?? []), /Do not infer intent/u);
  assert.doesNotMatch(JSON.stringify(payload), /exile_assessments|rationale|evidence_ids/u);
});

test("presentation expansion retries formulation once and stops if requested again", async () => {
  for (const repeat of [false, true]) {
    const value = await fixture("MAP"); const calls: OpenRouterGenerationRequest[] = []; let presentations = 0; let formulations = 0;
    const result = await generateCanonicalReport(opts(value, transport(request => {
      calls.push(request);
      if (request.schemaName.endsWith("_formulation_7")) { formulations++; return respond(value, request); }
      if (request.schemaName.endsWith("_presentation_2")) { presentations++; const p = value.presentation();
        if (presentations === 1 || repeat) p.formulation_requests = [{ unit_ids: ["U1"], aspect: "missing_logic", detail: "Clarify what noticing the response changes while responsibility stays active." }];
        return p as JsonObject; }
      return respond(value, request);
    }), "MAP"));
    assert.equal(formulations, 2);
    if (repeat) {
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.failure.code, "formulation_expansion_limit");
      assert.equal(calls.some(request => request.schemaName.endsWith("review_candidate_9")), false);
    }
    else {
      assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.failure));
      assert.equal(presentations, 2);
      const narrativesSeen = calls.filter(request => request.schemaName.endsWith("_narrative_4"));
      assert.equal(narrativesSeen.length, 1);
    }
  }
});

test("narrative expansion drops old prose, retries once, and stops if requested again", async () => {
  const oldProse = "Prior prose supplied only to prove it is dropped on formulation expansion.";
  for (const repeat of [false, true]) {
    const value = await fixture("MAP"); const calls: OpenRouterGenerationRequest[] = [];
    let formulations = 0; let narratives = 0;
    const result = await generateCanonicalReport(opts(value, transport(request => {
      calls.push(request);
      if (request.schemaName.endsWith("_formulation_7")) { formulations++; return respond(value, request); }
      if (request.schemaName.endsWith("_narrative_4")) {
        narratives++; const draft = value.narrative();
        if (narratives === 1 || repeat) {
          draft.title = oldProse;
          draft.formulation_requests = [{ unit_ids: ["U1"], aspect: "missing_logic", detail: "Clarify what noticing the response changes while responsibility stays active." }];
        }
        return draft as JsonObject;
      }
      return respond(value, request);
    }), "MAP"));
    assert.equal(formulations, 2);
    assert.equal(narratives, 2);
    if (repeat) {
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.failure.code, "formulation_expansion_limit");
      assert.equal(calls.some(request => request.schemaName.endsWith("review_candidate_9")), false);
    } else {
      assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.failure));
      const writers = calls.filter(request => request.schemaName.endsWith("_narrative_4"));
      assert.equal(writers.length, 2);
      const retryPayload = requestData(writers[1]!);
      assert.equal("previous_narrative" in retryPayload, false);
      assert.equal(JSON.stringify(retryPayload).includes(oldProse), false);
      const formulationCalls = calls.filter(request => request.schemaName.endsWith("_formulation_7"));
      assert.equal(formulationCalls.length, 2);
      assert.equal(requestData(formulationCalls[1]!).feedback.narrator_requests[0].detail,
        "Clarify what noticing the response changes while responsibility stays active.");
    }
  }
});

test("review repair routes to narrative or formulation and uses the current contract schema names", async () => {
  for (const route of ["narrative", "formulation"] as const) {
    const value = await fixture("MAP"); const requests: OpenRouterGenerationRequest[] = []; let reviews = 0;
    const result = await generateCanonicalReport(opts(value, transport(request => {
      requests.push(request); const data = requestData(request);
      if (!request.schemaName.endsWith("review_candidate_9")) return respond(value, request);
      reviews++; return reviewer(value, data.draft, data, reviews === 1 ? "revise" : "accept", route);
    }), "MAP"));
    assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.failure));
    assert.ok(requests.some(request => request.schemaName === "patternwork_map_pwrp71_formulation_7"));
    assert.ok(requests.some(request => request.schemaName === "patternwork_map_pwrp71_presentation_2"));
    assert.ok(requests.some(request => request.schemaName === "patternwork_map_pwrp71_boundary_1"));
    assert.ok(requests.some(request => request.schemaName === "patternwork_map_pwrp71_narrative_4"));
    assert.ok(requests.some(request => request.schemaName === "patternwork_map_pwrp71_review_candidate_9"));
    if (route === "formulation") {
      const narratives = requests.filter(request => request.schemaName.endsWith("_narrative_4"));
      assert.equal(narratives.length, 2);
      assert.equal("previous_narrative" in requestData(narratives[1]!), false);
    }
  }
});

test("a saved formulation with stale analysis binding is rejected before provider dispatch", async () => {
  const value = await fixture("MAP"); let calls = 0;
  const binding = { report_type: "MAP", report_release: value.reportSource.policy.release, release_id: String(value.packet.release_id),
    snapshot_id: String(value.packet.snapshot_id), evidence_sha256: String(value.packet.content_sha256), analysis_sha256: "f".repeat(64) };
  const seed = sealFormulation(compileFormulation(authoringOf(value.form), value.packet, binding), binding, value.reportSource.manifestSha256);
  const options = { ...opts(value, transport(() => { calls++; return {} as JsonObject; }), "MAP"), formulationSeed: seed } as any;
  const result = await generateCanonicalReport(options);
  assert.equal(result.ok, false); assert.equal(calls, 0);
});

test("a prepared request with source-drifted system text fails binding before provider dispatch", async () => {
  const value = await fixture("MAP"); let calls = 0;
  const stale = { ...value.request, system: `${value.request.system}\nchanged` };
  const result = await generateCanonicalReport({ ...opts(value, transport(() => { calls++; return {} as JsonObject; }), "MAP"),
    pwrp71: { request: stale, packet: value.packet, source: value.reportSource, questionSource: value.questionSource } });
  assert.equal(result.ok, false); assert.equal(calls, 0);
  if (!result.ok) assert.equal(result.failure.code, "pwrp71_generation_binding");
});


test("an invalid review corrects bookkeeping once without abandoning its criticism", async () => {
  const value = await fixture("MAP"); const requests: OpenRouterGenerationRequest[] = []; let reviews = 0;
  const result = await generateCanonicalReport(opts(value, transport(request => {
    requests.push(request); const data = requestData(request);
    if (!request.schemaName.endsWith("review_candidate_9")) return respond(value, request);
    reviews++;
    if (reviews === 1) { const r = reviewer(value, data.draft, data, "revise") as Row;
      r.editorial_assessment.recognizable_opening.anchors = [{ anchor_id: "unknown-anchor" }]; return r as JsonObject; }
    if (data.review_correction) {
      assert.match(request.idempotencyKey, /:review_retry:/u);
      assert.equal(data.review_correction.previous_review.issues[0].reason, "Needs development.");
      assert.equal(data.review_correction.reviewed_draft_sha256, sha(data.draft));
      return reviewer(value, data.draft, data, "revise");
    }
    return reviewer(value, data.draft, data);
  }), "MAP"));
  assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.failure));
  assert.equal(reviews, 3);
  assert.equal(requests.filter(request => request.schemaName.endsWith("review_candidate_9")).length, reviews);
});

function authoringOf(form:Row):Row {
 const value=structuredClone(form);
 for (const key of ["report_release", "release_id", "snapshot_id", "evidence_sha256", "report_type", "formulation_contract"]) delete value[key];
 for(const c of value.claims){c.direct_evidence_ids=c.evidence_ids;c.direct_counterevidence_ids=c.counterevidence_ids;delete c.evidence_ids;delete c.counterevidence_ids;delete c.scope.occurrence_ids;delete c.scope.person_ids;}
 return value;
}


test("actual generator returns schema and safe graph errors together before its only correction", async () => {
  const value = await fixture("MAP"); const requests: OpenRouterGenerationRequest[]=[]; const events: Row[]=[]; let forms=0;
  const result=await generateCanonicalReport({...opts(value,transport(request=>{
    requests.push(request); const data=requestData(request);
    if(request.schemaName.endsWith("_formulation_7")){
      forms++; const output=authoringOf(value.form);
      if(forms===1){delete output.units[0].delivery;output.claims[0].constructs=["manager"];}
      else {
        assert.ok(data.validator_feedback.some((i:Row)=>i.code==="stage_schema"));
        assert.ok(data.validator_feedback.some((i:Row)=>i.code==="modeled_role_as_report"));
        assert.ok(data.repair_diagnostics.groups.grounding.some((i:Row)=>i.code==="modeled_role_as_report"));
        assert.ok("direct_evidence_ids" in data.rejected_output.claims[0]);
        assert.equal("evidence_ids" in data.rejected_output.claims[0],false);
      }
      return output as JsonObject;
    }
    if(request.schemaName.endsWith("_boundary_1"))return acceptedBoundary(data as unknown as BoundaryRequest);
    if(request.schemaName.endsWith("_presentation_2"))return value.presentation() as JsonObject;
    if(request.schemaName.endsWith("_narrative_4"))return value.narrative() as JsonObject;
    assert.equal(data.reference_derivation.compiler_version,"pwrp71-reference-compiler-2");
    return reviewer(value,data.draft,data);
  }),"MAP"), onPwrp71Event:(event)=>{events.push(event as unknown as Row);}});
  assert.equal(result.ok,true,result.ok?undefined:JSON.stringify(result.failure));
  assert.equal(requests.filter(request=>request.schemaName.endsWith("_formulation_7")).length,2);assert.equal(forms,2);
  assert.ok(events.some(e=>e.type==="formulation_diagnostics"&&e.diagnostics.issues.some((i:Row)=>i.code==="modeled_role_as_report")));
});
