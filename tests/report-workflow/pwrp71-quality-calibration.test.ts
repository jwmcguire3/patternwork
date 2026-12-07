import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import { REVIEW_DIMENSIONS, validatePwrp71ReviewQuality } from "../../lib/server/reports/pwrp71-review-quality.ts";

// These supplied judgments calibrate the current non-IFS receipt checks.
// They do not test a model's ability to discover the illustrated meanings.
// Retired exact-coverage/explanatory ledgers are not current release requirements.
const cases = [
  {
    name: "restricted choice across sampled contexts", status: "realized",
    evidence: ["At work I did not feel free to refuse because the deadline was mine.", "With my friend I did not feel free to refuse because they needed a lift."],
    account: "In these situations, refusal did not feel available, for different practical reasons.",
    rationale: "The shared reported condition organizes limited choice; it establishes neither coercion, a common cause, nor a shared part.",
  },
  {
    name: "different preventive and relief aims", status: "realized",
    evidence: ["I checked ahead so the problem would not happen.", "I wanted help but kept managing alone.", "I finished the task but did not feel better."],
    account: "Prevention, getting through the task, and feeling relief are different aims here; managing alone coexists with wanting help.",
    rationale: "The contrast explains the portrait without asserting that every action serves one hidden motive.",
  },
  {
    name: "held-out practical route planning", status: "no_material_opportunity",
    evidence: ["I checked the route because the bridge was closed."],
    account: "You checked the route to find a way around the closure.",
    rationale: "This narrow practical explanation supports no distress-protection job, burden, exile, or wider internal relationship.",
  },
  {
    name: "held-out relief sought but not obtained", status: "realized",
    evidence: ["I felt ashamed and wanted to stop feeling it.", "I distracted myself, but it did not make the feeling easier."],
    account: "Distraction sought relief from the shame without achieving the easing you wanted.",
    rationale: "An unsuccessful outcome does not erase the reported relief-seeking function; no excluded self-state or acquisition history is supplied.",
  },
  {
    name: "borderline ordinary expectation", status: "no_material_opportunity",
    evidence: ["I expected the meeting to start late because the train was delayed."],
    account: "You expected a late start given the delay.",
    rationale: "This ordinary contextual expectation does not establish a constraining extreme belief carried by a part.",
  },
] as const;

type Row = Record<string, any>;
function inputs(example: typeof cases[number]) {
  const ids = example.evidence.map((_, i) => `obs-${i}`);
  const packet: JsonObject = {observations: example.evidence.map((text, i) => ({id: ids[i], text}))};
  const draft: JsonObject = {report_type: 'ATT', title: 'A bounded account', title_claim_ids: [], sections: [{id: 's', text: example.account, claim_ids: ['c']}], claims: [{id: 'c', text: example.account, evidence_ids: ids, counterevidence_ids: []}]};
  const review: Row = {verdict: 'accept', revision_target: 'none', issues: [], summary: example.rationale,
    quality_assessment: Object.fromEntries(REVIEW_DIMENSIONS.map(d => [d, {status: 'adequate', rationale: example.rationale}])),
    editorial_assessment: {}, editorial_advice: [], selection_assessment: {status: 'adequate', rationale: example.rationale}};
  return {review, draft, packet};
}
for (const example of cases) test(`current receipt: ${example.name}`, () => {
  const {review, draft, packet} = inputs(example);
  assert.deepEqual(validatePwrp71ReviewQuality(review, draft, packet), []);
});

test('current schema has no retired exact-coverage, explanatory-aspect or synthesis-opportunity ledgers', () => {
  const schema = JSON.parse(readFileSync('reporting/schemas/report_review.schema.json', 'utf8'));
  for (const field of ['evidence_coverage', 'explanatory_assessment', 'synthesis_opportunity']) {
    assert.equal(field in schema.properties, false);
    assert.equal(schema.required.includes(field), false);
  }
});

test('source fidelity cannot be vetoed by a voice preference', () => {
  const {review, draft, packet} = inputs(cases[0]);
  review.verdict = 'revise'; review.quality_assessment.source_fidelity.status = 'revise';
  review.issues = [{category: 'voice', editorial_dimensions: []}];
  assert.ok(validatePwrp71ReviewQuality(review, draft, packet).some(i => i.code === 'review_fidelity_basis'));
  review.issues = [{category: 'overreach', editorial_dimensions: [], reason: 'A common cause is asserted without support.'}];
  assert.deepEqual(validatePwrp71ReviewQuality(review, draft, packet), []);
});

test('material upstream omissions remain blocking without an exact-once coverage partition', () => {
  const {review, draft, packet} = inputs(cases[1]);
  review.verdict = 'revise'; review.revision_target = 'formulation';
  review.quality_assessment.semantic_completeness.status = 'revise';
  review.selection_assessment.status = 'revise';
  review.issues = [{category: 'material_omission', repair_owner: 'formulation', evidence_ids: ['obs-1'], editorial_dimensions: [], reason: 'Wanting help disappears from the account of managing alone.'}];
  assert.deepEqual(validatePwrp71ReviewQuality(review, draft, packet), []);
  review.selection_assessment.status = 'adequate';
  assert.ok(validatePwrp71ReviewQuality(review, draft, packet).some(i => i.code === 'selection_revision_basis'));
  review.selection_assessment.status = 'revise'; review.issues = [];
  const issues = validatePwrp71ReviewQuality(review, draft, packet);
  assert.ok(issues.some(i => i.code === 'review_completeness_basis'));
  assert.ok(issues.some(i => i.code === 'selection_revision_basis'));
});

test('editorial advice cannot veto delivery; a substantive prose defect needs a located reader impact', () => {
  const {review, draft, packet} = inputs(cases[0]);
  review.editorial_advice = [{dimension: 'plain_language', rationale: 'Another phrase may be smoother.'}];
  assert.deepEqual(validatePwrp71ReviewQuality(review, draft, packet), []);
  review.verdict = 'revise'; review.revision_target = 'narrative'; review.quality_assessment.narrative_quality.status = 'revise';
  review.editorial_assessment = {plain_language: {status: 'revise', repair_owner: 'narrative', rationale: 'The passage is not intelligible.', anchors: [{anchor_id: 's1:p1'}]}};
  assert.ok(validatePwrp71ReviewQuality(review, draft, packet).some(i => i.code === 'editorial_blocking_basis'));
  review.issues = [{category: 'voice', section_ids: ['s'], editorial_dimensions: ['plain_language'], reader_impact: 'The reader cannot tell whether refusal was impossible or merely felt unavailable.'}];
  assert.deepEqual(validatePwrp71ReviewQuality(review, draft, packet), []);
  review.issues[0].reader_impact = '';
  assert.ok(validatePwrp71ReviewQuality(review, draft, packet).some(i => i.code === 'editorial_reader_impact'));
});

test('failed quality judgments cannot coexist with acceptance', () => {
  for (const dimension of REVIEW_DIMENSIONS) {
    const {review, draft, packet} = inputs(cases[0]);
    review.quality_assessment[dimension].status = 'revise';
    assert.ok(validatePwrp71ReviewQuality(review, draft, packet).some(i => i.code === 'review_quality_verdict'));
  }
});
