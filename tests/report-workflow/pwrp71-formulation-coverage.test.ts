import assert from "node:assert/strict";
import test from "node:test";
import { validateFormulationMeaning, type Binding, type Row } from "../../lib/server/reports/pwrp71-formulation-core.ts";

const binding: Binding = { report_type: "IFS", report_release: "PWRP_7.1", release_id: "PWQE_5.1",
  snapshot_id: "snapshot", evidence_sha256: "a".repeat(64), analysis_sha256: "b".repeat(64) };

function formulation(field?: string, reference = "support_relationship"): Row {
  return { ...binding, formulation_contract: "PWRP-FORMULATION-7",
    claims: [{ id: "support_relationship", kind: "supported_interpretation", evidence_ids: ["O1"], counterevidence_ids: [], constructs: ["vulnerable_part", "part_relationship"] }],
    units: [{ id: "U1", kind: "need", statement: "Support can matter while asking feels difficult.",
      applicability: "When support is needed.", claim_ids: ["support_relationship"], entity_ids: [],
      importance: "core", delivery: "develop" }],
    central_tensions: [{ id: "T1", statement: "Support matters while asking exposes need.", unit_ids: ["U1"] }],
    selected_unit_ids: ["U1"], name_registry: [], relationships: [], alternatives: [], layer_references: [],
    exile_assessments: field ? [{ candidate_id: "support_candidate", decision: "vulnerable_part", name_id: null,
      affect_claim_ids: [], exclusion_claim_ids: [], relationship_claim_ids: [], protector_name_ids: [],
      alternative_account: "A vulnerable need without an earned Exile claim.", rationale: "The cited meaning does not establish all Exile warrants.", [field]: [reference] }] : [],
  };
}

test("an explicit vulnerability decision accepts its current relationship warrant", () => {
  assert.deepEqual(validateFormulationMeaning(formulation("relationship_claim_ids"), binding, { observations: [{ id: "O1" }] }), []);
});

test("vulnerability decisions retain affect and exclusion reference coverage", () => {
  for (const field of ["affect_claim_ids", "exclusion_claim_ids"]) {
    assert.deepEqual(validateFormulationMeaning(formulation(field), binding, { observations: [{ id: "O1" }] }), []);
  }
});

test("a vulnerable relationship alone does not require an Exile assessment", () => {
  assert.deepEqual(validateFormulationMeaning(formulation(), binding, { observations: [{ id: "O1" }] }), []);
});

test("unknown claim references are rejected in every Exile warrant field", () => {
  for (const field of ["affect_claim_ids", "exclusion_claim_ids", "relationship_claim_ids"]) {
    const issues = validateFormulationMeaning(formulation(field, "missing_claim"), binding, { observations: [{ id: "O1" }] });
    assert.ok(issues.some(issue => issue.code === "exile_reference" && issue.path.endsWith(field)));
  }
});

function earnedExile(): Row {
  const form = formulation();
  form.claims.push(
    { id: "present_affect", kind: "reported", evidence_ids: ["O1"], counterevidence_ids: [], constructs: ["vulnerable_part"] },
    { id: "present_exclusion", kind: "supported_interpretation", evidence_ids: ["O1"], counterevidence_ids: [], constructs: ["internal_exclusion"] },
  );
  form.name_registry = [
    { name_id: "need", name: "The One Who Needs Support", entity_kind: "ifs_part", role: "exile", author_generated: true, supporting_claim_ids: ["present_affect", "present_exclusion"] },
    { name_id: "guard", name: "The Guard", entity_kind: "ifs_part", role: "protective_part", author_generated: true, supporting_claim_ids: ["support_relationship"] },
  ];
  form.units[0].entity_ids = ["need", "guard"];
  form.exile_assessments = [{ candidate_id: "support_candidate", name_id: "need", decision: "earned_exile",
    affect_claim_ids: ["present_affect"], exclusion_claim_ids: ["present_exclusion"],
    relationship_claim_ids: ["support_relationship"], protector_name_ids: ["guard"],
    alternative_account: "A vulnerable need without internal exclusion.", rationale: "Present affect, exclusion, and protection are supported." }];
  return form;
}

test("a registered Exile requires its own earned-Exile decision", () => {
  const form = earnedExile();
  assert.deepEqual(validateFormulationMeaning(form, binding, { observations: [{ id: "O1" }] }), []);
  form.exile_assessments = [];
  assert.ok(validateFormulationMeaning(form, binding, { observations: [{ id: "O1" }] }).some(issue => issue.code === "unexamined_exile"));
});

test("earned Exiles retain all settled warrants, explicit exclusion, and a protector", () => {
  for (const field of ["affect_claim_ids", "exclusion_claim_ids", "relationship_claim_ids"]) {
    for (const mutation of ["missing", "unsettled"]) {
      const form = earnedExile();
      if (mutation === "missing") form.exile_assessments[0][field] = [];
      else form.claims.find((claim: Row) => claim.id === form.exile_assessments[0][field][0]).kind = "open_question";
      assert.ok(validateFormulationMeaning(form, binding, { observations: [{ id: "O1" }] }).some(issue => issue.code === "exile_warrant" && issue.path.endsWith(field)));
    }
  }
  const noExclusion = earnedExile();
  noExclusion.claims.find((claim: Row) => claim.id === "present_exclusion").constructs = [];
  assert.ok(validateFormulationMeaning(noExclusion, binding, { observations: [{ id: "O1" }] }).some(issue => issue.code === "exile_exclusion"));
  const noProtector = earnedExile();
  noProtector.exile_assessments[0].protector_name_ids = [];
  assert.ok(validateFormulationMeaning(noProtector, binding, { observations: [{ id: "O1" }] }).some(issue => issue.code === "exile_protector"));
});
