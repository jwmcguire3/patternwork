import assert from "node:assert/strict";
import test from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import { sourceReviewAuthoringSchema, sourceReviewCorrectionIssues } from "../../lib/server/reports/pwrp71-source-review.ts";
import { sourceAcceptance } from "./helpers/pwrp71-source-fixture.ts";

test("the optional proposed manuscript is the last required review property", () => {
  for (const type of ["MAP", "IFS", "PV", "ATT", "SYNTHESIS"] as const) for (const comparison of [false, true]) {
    const schema = sourceReviewAuthoringSchema(type, comparison) as Record<string, any>;
    assert.equal(Object.keys(schema.properties).at(-1), "proposed_manuscript");
    assert.equal(schema.required.at(-1), "proposed_manuscript");
    assert.equal(schema.additionalProperties, false);
    const validate = new Ajv2020({ strict: false }).compile(schema);
    const review: JsonObject = { ...sourceAcceptance, ...(comparison ? { preferred_version: "revision" } : {}) };
    assert.equal(validate(review), true, JSON.stringify(validate.errors));
    assert.equal(validate({ ...review, proposed_manuscript: "# A proposal" }), true, JSON.stringify(validate.errors));
    const { proposed_manuscript: _removed, ...missing } = review;
    assert.equal(validate(missing), false);
    assert.equal(validate({ ...review, proposed_manuscript: { text: "A proposal" } }), false);
    assert.equal(validate({ ...review, passage_edit: null }), false);
  }
});

test("review format correction preserves the proposal exactly", () => {
  const proposal = "# A proposal\n\n## A moment\n\nA different account.\n";
  const withProposal = { ...sourceAcceptance, proposed_manuscript: proposal };
  assert.deepEqual(sourceReviewCorrectionIssues(sourceAcceptance, sourceAcceptance), []);
  assert.deepEqual(sourceReviewCorrectionIssues(withProposal, withProposal), []);
  for (const changed of [null, proposal + "Changed."]) {
    assert.ok(sourceReviewCorrectionIssues(withProposal, { ...withProposal, proposed_manuscript: changed }).length);
  }
  assert.ok(sourceReviewCorrectionIssues(sourceAcceptance, withProposal).length);
  const rejection = { ...sourceAcceptance, verdict: "revise", revision_target: "manuscript" };
  assert.deepEqual(sourceReviewCorrectionIssues(rejection, rejection), []);
  assert.ok(sourceReviewCorrectionIssues(rejection, { ...rejection, proposed_manuscript: proposal }).length);
});
