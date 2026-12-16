import assert from "node:assert/strict";
import test from "node:test";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import type { OpenRouterGenerationRequest } from "../../lib/server/openrouter/types.ts";
import { generateCanonicalReport } from "../../lib/server/reports/generator.ts";
import { SOURCE_MANUSCRIPT_SCHEMA } from "../../lib/server/reports/pwrp71-source-annotation.ts";
import { qualifiedLayerEntity, sourceGraphLensIssues } from "../../lib/server/reports/pwrp71-source-layers.ts";
import { sourceStagePrompt } from "../../lib/server/reports/pwrp71-source-prompts.ts";
import { buildPwrp71AuthoredQuestionContext } from "../../lib/server/reports/pwrp71-question-context.ts";
import { buildSourceAnswerRecord } from "../../lib/server/reports/pwrp71-source-record.ts";
import { sourceWorkflowFixture, sourceTransport, sourceStageOutput, sourceGenerationOptions,
  acceptedSourceReview, requestData, type Row } from "./helpers/v105-source-fixtures.ts";

const schemas = (type: string) => ["manuscript", "annotation", "source_review"].map(stage => `patternwork_${type.toLowerCase()}_pwrp71_${stage}_2`);
function revision(value: Awaited<ReturnType<typeof sourceWorkflowFixture>>, owner: "manuscript" | "annotation", changes: Row = {}): JsonObject {
  return { ...acceptedSourceReview(), verdict: "revise", revision_target: owner,
    issues: [{ id: "issue-1", disposition: "blocking", category: owner === "annotation" ? "annotation" : "fidelity", owner,
      anchor_ids: ["paragraph-1"], evidence_ids: [value.observationId],
      problem: "The fixture does not distinguish a reported response from its possible effect.",
      reader_impact: "A possible benefit could be read as an established outcome.",
      requested_change: "Keep the effect conditional on the recalled situation.", ...changes }],
    quality_assessment: { source_fidelity: owner === "manuscript" ? "revise" : "adequate", richness: "adequate", prose: "adequate" },
  };
}

test("all five lenses author from answers, annotate exact prose, and independently review", async () => {
  for (const type of ["MAP", "IFS", "PV", "ATT", "SYNTHESIS"] as const) {
    const value = await sourceWorkflowFixture(type);
    const requests: OpenRouterGenerationRequest[] = [];
    let saved: Row | undefined;
    const result = await generateCanonicalReport({ ...sourceGenerationOptions(value, sourceTransport(request => {
      requests.push(request);
      return sourceStageOutput(value, request);
    })), onPwrp71SourceAnnotation: artifact => { saved = artifact; } });
    assert.equal(result.ok, true, result.ok ? undefined : `${type}: ${JSON.stringify(result.failure)}`);
    assert.deepEqual(requests.map(request => request.schemaName), schemas(type));
    assert.deepEqual(requests[0].schema, SOURCE_MANUSCRIPT_SCHEMA);
    assert.equal(requests[0].system, sourceStagePrompt(value.reportSource, type, "manuscript"));
    assert.equal(requests[1].system, sourceStagePrompt(value.reportSource, type, "annotation"));
    assert.equal(requests[2].system, sourceStagePrompt(value.reportSource, type, "source_review"));
    const authorData = requestData(requests[0]);
    const observation = (value.packet.observations as Row[])[0];
    const sourceQuestion = value.questionSource.questionBank.items.find(item => item.id === observation.item_id)!;
    if (type === "MAP") {
      assert.equal(authorData.source_record.situations[0].account, "The last time I had time to myself with nothing urgent to do, I let myself rest.");
      assert.equal(authorData.source_record.situations[0].answers, undefined);
    } else {
      // The isolated D65 fixture has no situation opener, so retain its full question.
      assert.equal(authorData.source_record.situations[0].answers[0].question, sourceQuestion.prompt);
    }
    assert.ok(JSON.stringify(authorData.source_record).includes(observation.text));
    assert.deepEqual(Object.keys(authorData).sort(), type === "SYNTHESIS" ? ["accepted_layer_manuscripts", "source_record"] : ["source_record"]);
    assert.doesNotMatch(JSON.stringify(authorData), /writer_view|presentation_brief|exile_assessments|evidence_ids|rationale|source_annotation_sha256/u);
    assert.equal(requestData(requests[1]).manuscript, value.manuscript);
    assert.equal(requestData(requests[2]).manuscript, value.manuscript);
    assert.equal(requestData(requests[2]).source.authored_question_context.observations[0].option_text, observation.text);
    assert.equal(requestData(requests[2]).source.authored_question_context.observations[0].prompt, sourceQuestion.prompt);
    assert.deepEqual(Object.keys(requestData(requests[2])), [
      "source", ...(type === "SYNTHESIS" ? ["accepted_layer_sources"] : []), "anchors", "annotation", "manuscript",
    ]);
    assert.ok(requestData(requests[2]).anchors.some((anchor: Row) => anchor.anchor_id === "paragraph-1"));
    assert.ok(requestData(requests[2]).annotation.claims.length);
    assert.match(requests[2].system, /Start issues with the useful prose edits/u);
    assert.match(requests[2].system, /Then check the manuscript/u);
    assert.ok(requests[2].system.indexOf("Start issues with the useful prose edits") < requests[2].system.indexOf("Then check the manuscript"));
    assert.match(requests[2].system, /needs no evidence IDs/u);
    assert.match(requests[2].system, /Choose original for a tie/u);
    const reviewFields = requests[2].schema.properties as Row;
    assert.deepEqual(Object.keys(reviewFields), ["summary", "issues", "quality_assessment", "revision_target", "verdict", "proposed_manuscript"]);
    assert.match(requests[2].system, /proposed_manuscript/u);
    assert.match(requests[2].system, /complete edited article/u);
    const finding = Object.keys(reviewFields.issues.items.properties);
    assert.ok(finding.indexOf("reader_impact") < finding.indexOf("disposition"));
    assert.equal(saved?.draft.manuscript, value.manuscript);
    assert.ok(saved?.source_annotation.content_sha256);
    if (result.ok) {
      const artifact = result.value.artifact as Row;
      assert.equal(artifact.draft.manuscript, value.manuscript);
      assert.ok(artifact.report_markdown.startsWith(value.manuscript));
      for (const removed of ["formulation", "presentation", "composition_admission"]) assert.equal(removed in artifact, false);
    }
  }
});

test("Synthesis reads exact layer manuscripts while annotation and review receive private layer graphs", async () => {
  const value = await sourceWorkflowFixture("SYNTHESIS");
  const before = structuredClone(value.acceptedLayers);
  const requests: OpenRouterGenerationRequest[] = [];
  const result = await generateCanonicalReport(sourceGenerationOptions(value, sourceTransport(request => {
    requests.push(request); return sourceStageOutput(value, request);
  })));
  assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.failure));
  const author = requestData(requests[0]);
  assert.deepEqual(Object.keys(author.accepted_layer_manuscripts).sort(), ["ATT", "IFS", "PV"]);
  for (const layer of ["IFS", "PV", "ATT"]) {
    assert.equal(author.accepted_layer_manuscripts[layer].manuscript, value.acceptedLayers![layer].manuscript);
    assert.deepEqual(Object.keys(author.accepted_layer_manuscripts[layer]).sort(), ["entities", "manuscript"]);
    for (const request of requests.slice(1)) {
      const source = requestData(request).accepted_layer_sources[layer];
      assert.equal(source.manuscript, value.acceptedLayers![layer].manuscript);
      assert.deepEqual(source.graph.claims, value.acceptedLayers![layer].claims);
      assert.equal(source.binding.source_annotation_sha256, value.acceptedLayers![layer].source_annotation_sha256);
      assert.equal(source.graph.label_registry[0].name_id, qualifiedLayerEntity(layer, "local-label"));
      assert.equal(source.graph.label_registry[0].label, (value.acceptedLayers![layer].name_registry as Row[])[0].name);
    }
  }
  assert.deepEqual(value.acceptedLayers, before, "provider projection must not rename or mutate saved layer drafts");
  assert.equal(new Set(Object.values(value.acceptedLayers!).map(draft => (draft.name_registry as Row[])[0].name_id)).size, 1,
    "the fixture exercises colliding local entity IDs across three layer namespaces");
  assert.deepEqual(value.annotation.layer_references, [], "sparse layer references impose no per-lens citation quota");
});

test("manuscript repair gets a reader brief and triggers fresh annotation and review", async () => {
  const value = await sourceWorkflowFixture("MAP");
  const repaired = value.manuscript.replace("The selected response", "The response in its setting");
  const requests: OpenRouterGenerationRequest[] = [];
  const events: Row[] = [];
  let authors = 0, reviews = 0;
  const result = await generateCanonicalReport({ ...sourceGenerationOptions(value, sourceTransport(request => {
    requests.push(request);
    if (request.schemaName.endsWith("_manuscript_2")) {
      authors++;
      if (authors === 2) {
        const data = requestData(request);
        assert.equal(request.system, value.reportSource.prompts.sourceRepair);
        assert.equal(data.previous_manuscript, value.manuscript);
        assert.equal(data.repair.problems[0].passages[0], (value.packet.observations as Row[])[0].text);
        assert.ok(data.repair.problems[0].answer_excerpts.length);
        assert.doesNotMatch(JSON.stringify(data.repair), /annotation|claim_ids|rationale/u);
      }
      return { manuscript: authors === 1 ? value.manuscript : repaired };
    }
    if (request.schemaName.endsWith("_source_review_2")) return ++reviews === 1 ? revision(value, "manuscript") : acceptedSourceReview();
    assert.equal(requestData(request).manuscript, authors === 1 ? value.manuscript : repaired);
    return sourceStageOutput(value, request);
  })), onPwrp71Event: event => { events.push(event as unknown as Row); } });
  assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.failure));
  assert.deepEqual(requests.map(request => request.schemaName), [...schemas("MAP"), ...schemas("MAP")]);
  assert.equal(events.filter(event => event.type === "source_annotation_saved").length, 2);
  assert.equal(events.filter(event => event.type === "review_receipt").length, 2);
  if (result.ok) assert.equal((result.value.artifact as Row).draft.manuscript, repaired);
});

test("every lens keeps the repair brief separate from first authorship through format correction", async () => {
  for (const type of ["MAP", "IFS", "PV", "ATT", "SYNTHESIS"] as const) {
    const value = await sourceWorkflowFixture(type);
    const repaired = value.manuscript.replace("The selected response", "The response in its setting");
    const authors: OpenRouterGenerationRequest[] = [];
    let reviews = 0;
    const result = await generateCanonicalReport(sourceGenerationOptions(value, sourceTransport(request => {
      if (request.schemaName.endsWith("_manuscript_2")) {
        authors.push(request);
        const manuscript = authors.length <= 2 ? value.manuscript : repaired;
        return authors.length % 2 === 1 ? { manuscript, extra: "invalid wrapper" } : { manuscript };
      }
      if (request.schemaName.endsWith("_source_review_2")) return ++reviews === 1
        ? revision(value, "manuscript", type === "SYNTHESIS" ? { layer_references: [] } : {}) : acceptedSourceReview();
      return sourceStageOutput(value, request);
    })));
    assert.equal(result.ok, true, result.ok ? undefined : `${type}: ${JSON.stringify(result.failure)}`);
    assert.equal(authors.length, 4);
    const initial = sourceStagePrompt(value.reportSource, type, "manuscript");
    const repair = value.reportSource.prompts.sourceRepair;
    assert.notEqual(initial, repair);
    assert.doesNotMatch(initial, /previous_manuscript/u);
    assert.match(repair, /previous_manuscript/u);
    assert.match(repair, /source record is the factual authority/iu);
    assert.deepEqual(authors.map(request => request.system), [initial, initial, repair, repair]);
    assert.equal(sourceStagePrompt(value.reportSource, type, "manuscript_repair"), repair);
    assert.equal("repair" in requestData(authors[0]), false);
    assert.equal("repair" in requestData(authors[1]), false);
    for (const request of authors.slice(2)) {
      assert.equal(requestData(request).previous_manuscript,value.manuscript);
      assert.equal(requestData(request).repair.problems.length,1);
    }
    assert.deepEqual(requestData(authors[3]).repair, requestData(authors[2]).repair);
    assert.ok(requestData(authors[3]).format_correction);
    assert.deepEqual(requestData(authors[1]).source_record, requestData(authors[0]).source_record);
    const exact = buildSourceAnswerRecord(value.packet, buildPwrp71AuthoredQuestionContext(value.packet, value.questionSource));
    for (const request of authors.slice(2)) assert.deepEqual(requestData(request).source_record, exact);
    if (result.ok) assert.equal((result.value.artifact as Row).draft.manuscript, repaired);
  }
});

test("annotation repair keeps the manuscript and requires a fresh full-source review", async () => {
  const value = await sourceWorkflowFixture("PV");
  const requests: OpenRouterGenerationRequest[] = [];
  let annotations = 0, reviews = 0;
  const result = await generateCanonicalReport(sourceGenerationOptions(value, sourceTransport(request => {
    requests.push(request);
    if (request.schemaName.endsWith("_annotation_2")) {
      const output = structuredClone(value.annotation) as Row;
      if (++annotations === 2) {
        const data = requestData(request);
        assert.equal(data.manuscript, value.manuscript);
        assert.ok(data.repair.previous_annotation.claims);
        output.claims[0].rationale = "Corrected private attribution of the same selected answer.";
      }
      return output as JsonObject;
    }
    if (request.schemaName.endsWith("_source_review_2")) return ++reviews === 1 ? revision(value, "annotation") : acceptedSourceReview();
    return sourceStageOutput(value, request);
  })));
  assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.failure));
  assert.deepEqual(requests.map(request => request.schemaName), [...schemas("PV"), ...schemas("PV").slice(1)]);
  assert.equal(requestData(requests[4]).manuscript, value.manuscript);
  if (result.ok) assert.equal((result.value.artifact as Row).draft.manuscript, value.manuscript);
});

test("format correction cannot rewrite a structurally valid manuscript", async () => {
  const value = await sourceWorkflowFixture("ATT");
  const requests: OpenRouterGenerationRequest[] = [];
  const result = await generateCanonicalReport(sourceGenerationOptions(value, sourceTransport((request): JsonObject => {
    requests.push(request);
    assert.equal(request.schemaName, schemas("ATT")[0]);
    if (requests.length === 1) return { manuscript: value.manuscript, extra: "invalid wrapper" };
    assert.equal(requestData(request).format_correction.previous_output.manuscript, value.manuscript);
    return { manuscript: value.manuscript.replace("The selected response", "Changed prose") };
  })));
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.failure.issues.some(issue => issue.code === "manuscript_format_changed_prose"));
  assert.equal(requests.length, 2);
});

test("an annotation gets one schema correction before review", async () => {
  const value = await sourceWorkflowFixture("MAP");
  let annotations = 0;
  const events: Row[] = [];
  const result = await generateCanonicalReport({ ...sourceGenerationOptions(value, sourceTransport(request => {
    if (request.schemaName.endsWith("_annotation_2")) {
      const output = structuredClone(value.annotation) as Row;
      if (++annotations === 1) delete output.passage_links;
      else {
        const data = requestData(request);
        assert.ok(data.format_correction.validation_issues.some((issue: Row) => issue.code === "annotation_schema"));
        assert.equal(data.manuscript, value.manuscript);
        assert.ok("direct_evidence_ids" in data.format_correction.previous_output.claims[0]);
        assert.equal("evidence_ids" in data.format_correction.previous_output.claims[0], false);
      }
      return output as JsonObject;
    }
    return sourceStageOutput(value, request);
  })), onPwrp71Event: event => { events.push(event as unknown as Row); } });
  assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.failure));
  assert.equal(annotations, 2);
  assert.ok(events.some(event => event.type === "source_stage_validation" && event.issues.some((issue: Row) => issue.code === "annotation_schema")));
});

test("review format correction preserves the located criticism and repair ownership", async () => {
  const value = await sourceWorkflowFixture("MAP");
  let reviews = 0, authors = 0;
  const result = await generateCanonicalReport(sourceGenerationOptions(value, sourceTransport(request => {
    if (request.schemaName.endsWith("_manuscript_2")) return { manuscript: ++authors === 1 ? value.manuscript : value.manuscript + "\r\nA possibility remains conditional.\r\n" };
    if (request.schemaName.endsWith("_source_review_2")) {
      reviews++;
      if (reviews === 1) return revision(value, "manuscript", { anchor_ids: ["unknown-anchor"] });
      if (reviews === 2) {
        const data = requestData(request);
        assert.deepEqual(Object.keys(data), ["source", "anchors", "annotation", "manuscript", "format_correction"]);
        assert.equal(data.manuscript, value.manuscript);
        const correction = data.format_correction;
        assert.ok(correction.validation_issues.some((issue: Row) => issue.code === "review_reference"));
        assert.equal(correction.previous_output.issues[0].reader_impact, (revision(value, "manuscript").issues as Row[])[0].reader_impact);
        return revision(value, "manuscript");
      }
      return acceptedSourceReview();
    }
    return sourceStageOutput(value, request);
  })));
  assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.failure));
  assert.equal(reviews, 3);
  assert.equal(authors, 2);
});

test("a descriptive theme can cite a need and carry a label without creating IFS parts", async () => {
  const theme = {
    candidate_id: "need", decision: "theme", name_id: null, affect_claim_ids: ["claim-1"], exclusion_claim_ids: ["claim-1"],
    protector_name_ids: [], relationship_claim_ids: [], alternative_account: "Time may have been short.",
    rationale: "There is a need here without enough evidence to name a part.",
  };
  for (const reportType of ["MAP", "PV", "ATT"] as const) {
    for (const decision of ["theme", "omit"]) {
      assert.deepEqual(sourceGraphLensIssues({ exile_assessments: [{ ...theme, decision }] }, reportType, {}), []);
    }
    const title = { name_id: "title", name: "Room to Pause", entity_kind: "descriptive_pattern", role: "descriptive_pattern" };
    const namedTheme = { exile_assessments: [{ ...theme, name_id: title.name_id }] };
    assert.deepEqual(sourceGraphLensIssues({ ...namedTheme, name_registry: [title] }, reportType, {}), []);
    for (const change of [{ role: "vulnerable_part" }, { entity_kind: "ifs_part" }]) {
      const issues = sourceGraphLensIssues({ ...namedTheme, name_registry: [{ ...title, ...change }] }, reportType, {});
      assert.deepEqual(issues.map(row => row.code), ["lens_conflation"]);
    }
    for (const change of [{ name_id: "named" }, { decision: "earned_exile" }, { decision: "vulnerable_part" },
      { protector_name_ids: ["named"] }, { relationship_claim_ids: ["claim-1"] }]) {
      const issues = sourceGraphLensIssues({ exile_assessments: [{ ...theme, ...change }] }, reportType, {});
      assert.deepEqual(issues.map(row => row.code), ["lens_conflation"]);
    }
  }
  const value = await sourceWorkflowFixture("PV");
  for (const claimId of ["claim-1", "missing"]) {
    let reviews = 0;
    const result = await generateCanonicalReport(sourceGenerationOptions(value, sourceTransport(request => {
      if (request.schemaName.endsWith("_annotation_2")) {
        return { ...value.annotation, exile_assessments: [{ ...theme, affect_claim_ids: [claimId] }] };
      }
      if (request.schemaName.endsWith("_source_review_2")) reviews++;
      return sourceStageOutput(value, request);
    })));
    assert.equal(result.ok, claimId === "claim-1");
    assert.equal(reviews, result.ok ? 1 : 0);
    if (result.ok) {
      assert.equal((result.value.artifact.draft as JsonObject).manuscript, value.manuscript);
      assert.doesNotMatch(String(result.value.artifact.report_markdown), /Time may have been short/u);
    }
  }
});

test("non-IFS annotation cannot manufacture an IFS cast", async () => {
  const value = await sourceWorkflowFixture("PV");
  let reviews = 0, annotations = 0;
  const result = await generateCanonicalReport(sourceGenerationOptions(value, sourceTransport(request => {
    if (request.schemaName.endsWith("_manuscript_2")) return { manuscript: value.manuscript + "\r\nThe Watcher is a portrait label.\r\n" };
    if (request.schemaName.endsWith("_annotation_2")) {
      annotations++;
      return { ...value.annotation, name_registry: [{ name_id: "watcher", name: "Watcher", entity_kind: "ifs_part", role: "protective_part", author_generated: true, supporting_claim_ids: ["claim-1"] }] };
    }
    reviews++; return acceptedSourceReview();
  })));
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.failure.code, "annotation_validation_failed");
    for (const field of ["entity_kind", "role"]) {
      assert.ok(result.failure.issues.some(issue => issue.code === "annotation_schema" && issue.path.endsWith(`/${field}`)), JSON.stringify(result.failure));
    }
  }
  assert.equal(annotations, 2);
  assert.equal(reviews, 0);
});

test("historical formulation seeds and source-drifted requests fail before dispatch", async () => {
  const value = await sourceWorkflowFixture("MAP");
  let calls = 0;
  const provider = sourceTransport(() => { calls++; return {}; });
  const seed = await generateCanonicalReport({ ...sourceGenerationOptions(value, provider), formulationSeed: {} as never });
  assert.equal(seed.ok, false);
  if (!seed.ok) assert.equal(seed.failure.code, "fresh_source_required");
  const options = sourceGenerationOptions(value, provider);
  const drift = await generateCanonicalReport({ ...options, pwrp71: { ...options.pwrp71, request: { ...value.request, system: value.request.system + "\nchanged" } } });
  assert.equal(drift.ok, false);
  if (!drift.ok) assert.equal(drift.failure.code, "pwrp71_generation_binding");
  assert.equal(calls, 0);
});
