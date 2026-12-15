import assert from "node:assert/strict";
import test from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import type { OpenRouterGenerationRequest } from "../../lib/server/openrouter/types.ts";
import { generateCanonicalReport, type Pwrp71GenerationEvent } from "../../lib/server/reports/generator.ts";
import { prepareSourceReview, sourceRepairBrief, sourceReviewAuthoringSchema, sourceReviewCorrectionIssues, validateSourceReview } from "../../lib/server/reports/pwrp71-source-review.ts";
import type { Pwrp71ReportArtifact } from "../../lib/server/reports/pwrp71-validation.ts";
import { acceptedSourceLayers, requestData, sourceAcceptance, sourceFixture, sourceOptions, sourceProvider, type Row } from "./helpers/pwrp71-source-fixture.ts";

const original = "# A reported moment\n\n## Room to pause\n\nYou call this response Pause, and you take a moment before you answer.\n";
const alternative = "Before you answer, there is a moment of space. Here that space is called Pause.";
const revision = "Pause is a name for the space you take before answering.";
const gain = "The portrait supplies the name while keeping the pause in the person's experience.";
const edit = { anchor_ids: ["paragraph-1"], alternative, reader_gain: gain };

function finding(id: string, disposition: "correction" | "precision_note" | "blocking", evidenceId: string, synthesis = false): JsonObject {
  return { id, disposition, category: "fidelity", owner: "manuscript", anchor_ids: ["paragraph-1"], evidence_ids: [evidenceId],
    problem: `The ${id} wording needs clarification.`, reader_impact: "The attribution could be unclear.",
    requested_change: "Clarify who supplied the name.", ...(synthesis ? { layer_references: [] } : {}) };
}

test("passage edit is the first required strict review property for every lens and comparison", () => {
  for (const type of ["MAP", "IFS", "PV", "ATT", "SYNTHESIS"] as const) for (const comparison of [false, true]) {
    const schema = sourceReviewAuthoringSchema(type, comparison) as Row;
    assert.equal(Object.keys(schema.properties)[0], "passage_edit");
    assert.equal(schema.required[0], "passage_edit");
    assert.equal(schema.additionalProperties, false);
    const validate = new Ajv2020({ strict: false }).compile(schema);
    const review: JsonObject = { ...sourceAcceptance, ...(comparison ? { preferred_version: "revision" } : {}) };
    assert.equal(validate(review), true, JSON.stringify(validate.errors));
    assert.equal(validate({ ...review, passage_edit: edit }), true, JSON.stringify(validate.errors));
    const { passage_edit: _removed, ...missing } = review;
    assert.equal(validate(missing), false);
    for (const malformed of [{ anchor_ids: ["paragraph-1"], alternative }, { ...edit, extra: true }, { ...edit, anchor_ids: "paragraph-1" }]) {
      assert.equal(validate({ ...review, passage_edit: malformed }), false);
    }
  }
});

test("edit locations bind to the selected manuscript and format correction preserves the example and gain", async () => {
  const value = await sourceFixture("IFS");
  let artifact: Pwrp71ReportArtifact | undefined;
  const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value), {
    onPwrp71SourceAnnotation: current => { artifact = current; },
  }));
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.ok(artifact);
  const check = (passage_edit: unknown) => validateSourceReview({ artifact: artifact!, packet: value.packet, source: value.reportSource,
    value: prepareSourceReview({ ...sourceAcceptance, passage_edit }, artifact!, value.packet, value.reportSource) });
  assert.equal(check(edit).ok, true);
  for (const malformed of [
    { ...edit, anchor_ids: ["paragraph-99"] }, { ...edit, anchor_ids: [] },
    { ...edit, alternative: " " }, { ...edit, reader_gain: " " },
  ]) assert.equal(check(malformed).ok, false, JSON.stringify(malformed));
  const invalid = { ...sourceAcceptance, passage_edit: { ...edit, anchor_ids: ["unknown"] } };
  const corrected = { ...sourceAcceptance, passage_edit: edit };
  assert.deepEqual(sourceReviewCorrectionIssues(invalid, corrected), [], "a broken anchor can be repaired");
  for (const changed of [null, { ...edit, alternative: "A different example." }, { ...edit, reader_gain: "A different benefit." }]) {
    assert.ok(sourceReviewCorrectionIssues(invalid, { ...sourceAcceptance, passage_edit: changed }).length,
      "format correction cannot erase or change the example or its gain");
  }
  assert.deepEqual(sourceReviewCorrectionIssues(sourceAcceptance, { ...sourceAcceptance }), [], "null stays null");
  assert.ok(sourceReviewCorrectionIssues(sourceAcceptance, corrected).length, "format correction cannot invent an example");
  const revisionReview: JsonObject = { ...sourceAcceptance, verdict: "revise", revision_target: "manuscript" };
  assert.deepEqual(sourceReviewCorrectionIssues(revisionReview, revisionReview), [], "a revision keeps its null edit");
  assert.ok(sourceReviewCorrectionIssues(revisionReview, { ...revisionReview, passage_edit: edit }).length);
});

test("bounded review correction can repair an anchor without losing or changing the example", async () => {
  const value = await sourceFixture("IFS");
  for (const corrected of [edit, null, { ...edit, reader_gain: "A different benefit." }]) {
    const requests: OpenRouterGenerationRequest[] = [];
    let reviews = 0, authors = 0;
    const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, (request): JsonObject | undefined => {
      if (request.schemaName.includes("_manuscript_")) {
        return { manuscript: ++authors === 1 ? original : original.replace("You call this response Pause, and you take a moment before you answer.", revision) };
      }
      if (request.schemaName.includes("_source_review_")) {
        reviews++;
        if (reviews === 1) return { ...sourceAcceptance, passage_edit: { ...edit, anchor_ids: ["unknown"] } };
        if (reviews === 2) {
          assert.deepEqual(requestData(request).format_correction.previous_output.passage_edit.alternative, alternative);
          return { ...sourceAcceptance, passage_edit: corrected };
        }
        return { ...sourceAcceptance, preferred_version: "revision" };
      }
      return undefined;
    }, request => { requests.push(request); })));
    assert.equal(result.ok, corrected === edit, JSON.stringify(result));
    assert.equal(requests.length, corrected === edit ? 7 : 4);
    assert.equal(reviews, corrected === edit ? 3 : 2);
  }
});

test("accepted edit brief leads with the prose example and includes only ordinary corrections", async () => {
  const value = await sourceFixture("IFS");
  let artifact: Pwrp71ReportArtifact | undefined;
  const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value), {
    onPwrp71SourceAnnotation: current => { artifact = current; },
  }));
  assert.equal(result.ok, true);
  assert.ok(artifact);
  const current = artifact!;
  const source = { ...value.packet, authored_question_context: { observations: [] } };
  const correction = finding("correction", "correction", value.observationId);
  const note = finding("note", "precision_note", value.observationId);
  const blocker = finding("blocker", "blocking", value.observationId);
  const accepted = { ...sourceAcceptance, passage_edit: edit, issues: [note, correction] };
  const brief = sourceRepairBrief(accepted, current, source) as Row;
  assert.deepEqual(brief.problems[0], { passages: ["This portrait calls the response Pause."], alternative, reader_gain: gain });
  assert.equal(brief.problems.length, 2);
  assert.equal(brief.problems[1].problem, correction.problem);
  const required = sourceRepairBrief({ ...sourceAcceptance, verdict: "revise", revision_target: "manuscript", issues: [note, correction, blocker] }, current, source) as Row;
  assert.deepEqual(required.problems.map((p: Row) => p.problem), [note.problem, correction.problem, blocker.problem]);
});

for (const type of ["MAP", "IFS", "PV", "ATT", "SYNTHESIS"] as const) {
  test(`${type} uses an edit-only acceptance for one writer revision and one advisory comparison`, async () => {
    const layers = type === "SYNTHESIS" ? await acceptedSourceLayers() : undefined;
    const value = await sourceFixture(type, layers);
    const requests: OpenRouterGenerationRequest[] = [], events: Pwrp71GenerationEvent[] = [];
    let authors = 0, reviews = 0;
    const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, (request): JsonObject | undefined => {
      if (request.schemaName.includes("_manuscript_")) {
        return { manuscript: ++authors === 1 ? original : original.replace("You call this response Pause, and you take a moment before you answer.", revision) };
      }
      if (request.schemaName.includes("_source_review_")) {
        // A further suggestion in the comparison is advisory and cannot start another repair.
        return ++reviews === 1 ? { ...sourceAcceptance, passage_edit: edit }
          : { ...sourceAcceptance, passage_edit: { ...edit, alternative: "A further possible sentence." }, preferred_version: "revision" };
      }
      return undefined;
    }, request => { requests.push(request); }), { onPwrp71Event: event => { events.push(event); } }));
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(requests.length, 6);
    assert.equal(authors, 2);
    assert.equal(reviews, 2);
    const repair = requestData(requests[3]);
    assert.equal(repair.previous_manuscript, original);
    assert.deepEqual(repair.repair.problems, [{ passages: ["You call this response Pause, and you take a moment before you answer."], alternative, reader_gain: gain }]);
    assert.deepEqual(requestData(requests[5]).comparison.problems, repair.repair.problems);
    const decisions = events.filter(event => event.type === "repair_decision");
    assert.equal(decisions.length, 1);
    assert.equal(decisions[0].reason, "accepted_correction");
    assert.equal(decisions[0].issueCount, 1);
    const manuscript = (result.value.artifact as Pwrp71ReportArtifact).draft.manuscript;
    assert.equal(typeof manuscript, "string");
    if (typeof manuscript !== "string") return;
    assert.ok(manuscript.includes(revision));
    assert.ok(!manuscript.includes(alternative), "the writer can choose its own wording");
    assert.ok(requests.every(request => !request.system.includes(alternative)), "the example stays in the review data");
  });
}
