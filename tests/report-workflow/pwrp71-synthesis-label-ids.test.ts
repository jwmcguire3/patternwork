import assert from "node:assert/strict";
import test from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import { projectOpenRouterStrictSchemaObject } from "../../lib/server/openrouter/schema-projection.ts";
import type { OpenRouterGenerationRequest } from "../../lib/server/openrouter/types.ts";
import { generateCanonicalReport } from "../../lib/server/reports/generator.ts";
import { validateCurrentPwrp71Artifact } from "../../lib/server/reports/pwrp71-artifact.ts";
import { annotationRulesDigest, compileSourceAnnotation, sourceAnnotationAuthoringSchema } from "../../lib/server/reports/pwrp71-source-annotation.ts";
import { qualifiedLayerEntity, sourceGraphLensIssues } from "../../lib/server/reports/pwrp71-source-layers.ts";
import type { Pwrp71ReportArtifact } from "../../lib/server/reports/pwrp71-validation.ts";
import { prepareSourceReview, validateSourceReview } from "../../lib/server/reports/pwrp71-source-review.ts";
import { acceptedSourceLayers, requestData, sourceAcceptance, sourceAnnotation, sourceFixture, sourceOptions, sourceProvider, type Row, type SourceFixture } from "./helpers/pwrp71-source-fixture.ts";

const article = "# A useful comparison\n\n## Common Ground\n\nThis report calls the noticed response Common Ground.\n";

function descriptiveAnnotation(value: SourceFixture, id = "local-comparison"): JsonObject {
  const authored = sourceAnnotation(value, id, "Common Ground");
  const name = (authored.name_registry as Row[])[0];
  name.entity_kind = "descriptive_pattern";
  name.role = "descriptive_pattern";
  return authored;
}

test("Synthesis local and provider schemas expose inherited IDs and the existing local descriptive namespace", async () => {
  const layers = await acceptedSourceLayers();
  const value = await sourceFixture("SYNTHESIS", layers);
  const schema = sourceAnnotationAuthoringSchema(value.reportSource.schemas.reportFormulation as JsonObject, value.packet, "SYNTHESIS", undefined, layers);
  const checks = [schema, projectOpenRouterStrictSchemaObject(schema)]
    .map(shape => new Ajv2020({ strict: false, allErrors: true }).compile(shape));
  const validIds = ["local-comparison", "N1", "local[comparison]"];
  const invalidIds = ["", "[", qualifiedLayerEntity("SYNTHESIS", "N01"), qualifiedLayerEntity("IFS", "missing"), qualifiedLayerEntity("OTHER", "N1"), '["IFS", "N1"]'];
  for (const id of validIds) for (const check of checks) {
    assert.equal(check(descriptiveAnnotation(value, id)), true, id + ": " + JSON.stringify(check.errors));
  }
  for (const id of invalidIds) for (const check of checks) {
    assert.equal(check(descriptiveAnnotation(value, id)), false, id);
  }
  for (const [layer, draft] of Object.entries(layers)) {
    const parent = (draft.name_registry as Row[])[0];
    const id = qualifiedLayerEntity(layer, parent.name_id);
    const inherited = { ...parent, name_id: id, supporting_claim_ids: ["C1"] };
    const local = (descriptiveAnnotation(value).name_registry as Row[])[0];
    const candidate = (...names: Row[]) => ({ ...descriptiveAnnotation(value), name_registry: names });
    for (const check of checks) {
      assert.equal(check(candidate(inherited, local)), true, JSON.stringify(check.errors));
      assert.equal(check(candidate(inherited, { ...local, name_id: id })), false, "a local title cannot borrow an inherited ID");
      for (const change of [{ name: "New name" }, { entity_kind: "descriptive_pattern" }, { role: "manager" }]) {
        assert.equal(check(candidate({ ...inherited, ...change })), false, "inherited fields cannot be reassigned separately");
      }
      if (layer === "IFS") assert.equal(check(candidate({ ...inherited, name_id: "N1" })), false);
    }
  }
  for (const check of checks) assert.equal(check({ ...descriptiveAnnotation(value), name_registry: [] }), true);

  // Inspection without accepted layers must still produce a valid schema, not an empty enum.
  const empty = sourceAnnotationAuthoringSchema(value.reportSource.schemas.reportFormulation as JsonObject, value.packet, "SYNTHESIS");
  for (const shape of [empty, projectOpenRouterStrictSchemaObject(empty)]) {
    const check = new Ajv2020({ strict: false }).compile(shape);
    assert.equal(check({ ...descriptiveAnnotation(value), layer_references: [] }), true);
    assert.equal(check({ ...descriptiveAnnotation(value, qualifiedLayerEntity("IFS", "N1")), layer_references: [] }), false);
  }
});

test("a new descriptive Synthesis label reaches review and stored validation with unchanged manuscript and source layers", async () => {
  const layers = await acceptedSourceLayers();
  const savedLayers = structuredClone(layers);
  const value = await sourceFixture("SYNTHESIS", layers);
  const authored = descriptiveAnnotation(value);
  const savedAuthored = structuredClone(authored);
  const requests: OpenRouterGenerationRequest[] = [];
  const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, request => {
    if (request.schemaName.includes("_manuscript_")) return { manuscript: article };
    if (request.schemaName.includes("_annotation_")) return authored;
  }, request => { requests.push(request); })));
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;
  assert.equal(requests.length, 3, "no annotation correction is needed for the supported local identity");
  const wireCheck = new Ajv2020({ strict: false }).compile(projectOpenRouterStrictSchemaObject(requests[1].schema));
  assert.equal(wireCheck(authored), true);
  assert.equal(wireCheck(descriptiveAnnotation(value, qualifiedLayerEntity("SYNTHESIS", "N01"))), false, "actual provider schema rejects the observed self-qualified form");
  assert.equal(requestData(requests[2]).manuscript, article);
  assert.equal(requestData(requests[2]).annotation.label_registry[0].name_id, "local-comparison");
  const artifact = result.value.artifact as Pwrp71ReportArtifact;
  assert.equal(artifact.draft.manuscript, article);
  const checked = validateCurrentPwrp71Artifact({ value: artifact, reportType: "SYNTHESIS", packet: value.packet,
    source: value.reportSource, snapshotId: String(value.packet.snapshot_id), acceptedLayers: layers });
  assert.equal(checked.ok, true, JSON.stringify(checked.issues));
  assert.deepEqual(layers, savedLayers);
  assert.deepEqual(authored, savedAuthored, "no identity normalization or dropped label");
});

test("unknown qualified descriptive IDs have an identity diagnostic while new IFS parts remain prohibited", async () => {
  const layers = await acceptedSourceLayers();
  const value = await sourceFixture("SYNTHESIS", layers);
  const compile = (authored: JsonObject) => compileSourceAnnotation({ reportType: "SYNTHESIS", manuscript: article, authored,
    attemptId: "synthesis-label-annotation", authorAttemptId: "synthesis-label-author", packet: value.packet,
    source: value.reportSource, acceptedLayers: layers, annotationRulesSha256: annotationRulesDigest(value.reportSource, "SYNTHESIS") });
  assert.equal(sourceGraphLensIssues(descriptiveAnnotation(value), "SYNTHESIS", layers).length, 0);
  assert.equal(compile(descriptiveAnnotation(value)).ok, true);
  for (const id of [qualifiedLayerEntity("SYNTHESIS", "N01"), qualifiedLayerEntity("PV", "missing"), "["]) {
    const authored = descriptiveAnnotation(value, id);
    const issues = sourceGraphLensIssues(authored, "SYNTHESIS", layers);
    assert.ok(issues.some(issue => issue.code === "layer_identity_conflict" && issue.path.endsWith(".name_id")));
    assert.ok(!issues.some(issue => issue.code === "new_synthesis_part"), "a descriptive label is not an invented IFS part");
    assert.equal(compile(authored).ok, false);
  }
  const newPart = sourceAnnotation(value, "new-part", "Common Ground");
  assert.ok(sourceGraphLensIssues(newPart, "SYNTHESIS", layers).some(issue => issue.code === "new_synthesis_part"));
  assert.ok(compile(newPart).issues.some(issue => issue.code === "new_synthesis_part"));
});

test("the local descriptive namespace does not turn an open possibility into a settled named identity", async () => {
  const layers = await acceptedSourceLayers();
  const value = await sourceFixture("SYNTHESIS", layers);
  const authored = descriptiveAnnotation(value);
  const claim = (authored.claims as Row[])[0];
  claim.kind = "open_question";
  claim.text = "Could this response leave room for something else?";
  const checked = compileSourceAnnotation({ reportType: "SYNTHESIS", manuscript: article, authored,
    attemptId: "synthesis-open-annotation", authorAttemptId: "synthesis-open-author", packet: value.packet,
    source: value.reportSource, acceptedLayers: layers, annotationRulesSha256: annotationRulesDigest(value.reportSource, "SYNTHESIS") });
  assert.equal(checked.ok, false);
  assert.ok(checked.issues.some(issue => issue.code === "annotation_name_warrant"), JSON.stringify(checked.issues));
});

test("apostrophe variants preserve exact inherited identities and cannot create fresh Synthesis labels", async () => {
  const layers: Record<string, JsonObject> = {};
  for (const [layer, label] of [["IFS", "Don't Rush"], ["PV", "Don’t Rush"], ["ATT", "Give ’Em Space"]] as const) {
    const value = await sourceFixture(layer);
    const authored = sourceAnnotation(value, "N1", label);
    const checked = compileSourceAnnotation({ reportType:layer, manuscript:article.replace("Common Ground", label), authored,
      attemptId:`${layer}-annotation`, authorAttemptId:`${layer}-author`, packet:value.packet,
      source:value.reportSource, annotationRulesSha256:annotationRulesDigest(value.reportSource, layer) });
    assert.equal(checked.ok, true, `${layer}: ${JSON.stringify(checked.issues)}`);
    if (!checked.ok) return;
    layers[layer] = checked.value.draft;
  }
  const savedLayers = structuredClone(layers);
  const value = await sourceFixture("SYNTHESIS", layers);
  const names = ["IFS", "PV"].map(layer => {
    const parent = (layers[layer].name_registry as Row[])[0];
    return { ...parent, name_id:qualifiedLayerEntity(layer, parent.name_id), supporting_claim_ids:["C1"] };
  });
  const authored = descriptiveAnnotation(value);
  authored.name_registry = names;
  const text = article.replace("Common Ground", "Don’t Rush and Give ’Em Space");
  const compile = (candidate: JsonObject) => compileSourceAnnotation({ reportType:"SYNTHESIS", manuscript:text, authored:candidate,
    attemptId:"synthesis-annotation", authorAttemptId:"synthesis-author", packet:value.packet, source:value.reportSource,
    acceptedLayers:layers, annotationRulesSha256:annotationRulesDigest(value.reportSource, "SYNTHESIS") });
  const accepted = compile(authored);
  assert.equal(accepted.ok, true, JSON.stringify(accepted.issues));
  if (accepted.ok) {
    assert.deepEqual(accepted.value.draft.name_registry, names, "qualified IDs, labels, kinds and roles remain exact");
    const checked = validateCurrentPwrp71Artifact({value:accepted.value, reportType:"SYNTHESIS", packet:value.packet,
      source:value.reportSource, snapshotId:String(value.packet.snapshot_id), acceptedLayers:layers});
    assert.equal(checked.ok, true, JSON.stringify(checked.issues));
  }
  for (const [parentIndex, changedLabel] of [[0, "Don’t Rush"], [1, "Don't Rush"]] as const) {
    const changed = structuredClone(authored);
    (changed.name_registry as Row[])[parentIndex].name = changedLabel;
    const checked = compile(changed);
    assert.equal(checked.ok, false);
    assert.ok(checked.issues.some(issue => issue.code === "layer_identity_conflict"), JSON.stringify(checked.issues));
  }
  for (const label of ["Don't Rush", "Don’t Rush", "Give 'Em Space"]) {
    const fresh = descriptiveAnnotation(value, "new-local-id");
    (fresh.name_registry as Row[])[0].name = label;
    const checked = compile(fresh);
    assert.equal(checked.ok, false);
    assert.ok(checked.issues.some(issue => issue.code === "layer_identity_conflict"), JSON.stringify(checked.issues));
  }
  const reclassified = structuredClone(authored);
  (reclassified.name_registry as Row[])[0].role = "descriptive_pattern";
  (reclassified.name_registry as Row[])[0].entity_kind = "descriptive_pattern";
  const rejected = compile(reclassified);
  assert.equal(rejected.ok, false);
  assert.ok(rejected.issues.some(issue => issue.code === "layer_identity_conflict"), JSON.stringify(rejected.issues));
  assert.deepEqual(layers, savedLayers, "accepted layers retain their original bytes and metadata");
});

async function projectionFixture() {
  const layers = await acceptedSourceLayers();
  const value = await sourceFixture("SYNTHESIS", layers);
  const authored = descriptiveAnnotation(value);
  const inherited = (layer: string) => {
    const parent = (layers[layer].name_registry as Row[])[0];
    return { ...parent, name_id: qualifiedLayerEntity(layer, parent.name_id), supporting_claim_ids: ["C1"] };
  };
  (authored.name_registry as Row[]).push(inherited("PV"), inherited("ATT"));
  authored.layer_references = ["IFS", "PV", "ATT"].map(report_type => ({ report_type, claim_ids: ["C1"] }));
  const compile = (candidate: JsonObject, manuscript = article) => compileSourceAnnotation({
    reportType: "SYNTHESIS", manuscript, authored: candidate, attemptId: "projection-annotation",
    authorAttemptId: "projection-author", packet: value.packet, source: value.reportSource, acceptedLayers: layers,
    annotationRulesSha256: annotationRulesDigest(value.reportSource, "SYNTHESIS"),
  });
  return { layers, value, authored, inherited, compile };
}

test("unprinted layer descriptions stay in the receipt without entering the current manuscript registry", async () => {
  const { layers, value, authored, compile } = await projectionFixture();
  const saved = structuredClone({ layers, authored });
  const requests: OpenRouterGenerationRequest[] = [];
  const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, request => {
    if (request.schemaName.includes("_manuscript_")) return { manuscript: article };
    if (request.schemaName.includes("_annotation_")) return authored;
  }, request => { requests.push(request); })));
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;
  assert.equal(requests.length, 3, "no annotation repair");
  const reviewed = requestData(requests[2]);
  const retained = (authored.name_registry as Row[])[0];
  assert.equal(reviewed.manuscript, article);
  assert.deepEqual(reviewed.annotation.label_registry.map((entry: Row) => entry.name_id), [retained.name_id]);
  const artifact = result.value.artifact as Pwrp71ReportArtifact;
  const annotation = artifact.source_annotation as Row;
  assert.deepEqual(annotation.authored, saved.authored);
  assert.deepEqual(annotation.graph.name_registry, [retained]);
  assert.deepEqual(artifact.draft.name_registry, [retained]);
  assert.deepEqual(annotation.graph.claims.map((claim: Row) => claim.id), ["C1"]);
  for (const field of ["passage_links", "layer_references"]) assert.deepEqual(annotation.graph[field], authored[field]);
  assert.deepEqual({ layers, authored }, saved);

  const bindings = { packet: value.packet, source: value.reportSource, acceptedLayers: layers };
  const validate = (candidate: Pwrp71ReportArtifact) => validateCurrentPwrp71Artifact({
    ...bindings, value: candidate, reportType: "SYNTHESIS", snapshotId: String(value.packet.snapshot_id),
  });
  const review = prepareSourceReview(sourceAcceptance, artifact, value.packet, value.reportSource);
  const checkReview = (candidate: Pwrp71ReportArtifact) => validateSourceReview({ ...bindings, value: review, artifact: candidate });
  const replay = validate(artifact);
  assert.equal(replay.ok, true, JSON.stringify(replay.issues));
  if (replay.ok) assert.deepEqual(replay.value, artifact);
  assert.equal(checkReview(artifact).ok, true);
  for (const mutate of [
    (copy: Row) => { copy.authored.name_registry.pop(); },
    (copy: Row) => { copy.graph.name_registry.push(copy.authored.name_registry[1]); },
  ]) {
    const changed = structuredClone(artifact);
    mutate(changed.source_annotation as Row);
    assert.equal(validate(changed).ok, false);
    assert.equal(checkReview(changed).ok, false);
  }

  const printed = compile(authored, article + "\nBoth layers call this **Pause**.\n");
  assert.equal(printed.ok, true, JSON.stringify(printed.issues));
  if (printed.ok) assert.deepEqual(printed.value.draft.name_registry, authored.name_registry);
});

test("omitting descriptions cannot conceal invalid names, conflicting definitions or unsupported claims", async () => {
  const { authored, inherited, compile } = await projectionFixture();
  for (const change of [
    { name: "Other Capacity" }, { entity_kind: "relational_pattern" }, { role: "context_dependent" },
    { author_generated: false }, { name_id: qualifiedLayerEntity("PV", "missing") },
    { supporting_claim_ids: ["C1", "missing"] }, { supporting_claim_ids: [] },
  ]) {
    const candidate = structuredClone(authored);
    Object.assign((candidate.name_registry as Row[])[1], change);
    assert.equal(compile(candidate).ok, false, JSON.stringify(change));
  }
  for (const kind of ["reported", "open_question"]) {
    const candidate = structuredClone(authored);
    const claims = candidate.claims as Row[];
    claims.push({ ...structuredClone(claims[0]), id: "C2", kind });
    (candidate.passage_links as Row[])[0].claim_ids.push("C2");
    const names = candidate.name_registry as Row[];
    if (kind === "reported") names.push({ ...names[1], supporting_claim_ids: ["C2"] });
    else names[1].supporting_claim_ids = ["C2"];
    const checked = compile(candidate);
    const expected = kind === "reported" ? "duplicate_identity" : "annotation_name_warrant";
    assert.ok(checked.issues.some(issue => issue.code === expected), JSON.stringify(checked.issues));
  }
  for (const name of [inherited("IFS"), { ...inherited("PV"), name_id: "local", name: "Local Window" }]) {
    const candidate = structuredClone(authored);
    (candidate.name_registry as Row[]).push(name);
    assert.ok(compile(candidate).issues.some(issue => issue.code === "annotation_label"));
  }
});

test("relationship and exile references prevent omission of inherited descriptive labels", async () => {
  const { authored, compile } = await projectionFixture();
  const id = (authored.name_registry as Row[])[1].name_id;
  const localId = (authored.name_registry as Row[])[0].name_id;
  const relationship = structuredClone(authored);
  const claims = relationship.claims as Row[];
  claims.push({ ...structuredClone(claims[0]), id: "C2", text: "The pause can support preparation.",
    kind: "supported_interpretation", constructs: ["part_relationship"], support_basis: ["model_formulation"],
    direct_evidence_ids: [], depends_on_claim_ids: ["C1"] });
  (relationship.passage_links as Row[])[0].claim_ids.push("C2");
  relationship.relationships = [{ id: "R1", from_name_id: id, to_name_id: localId, relation: "reinforces", claim_ids: ["C2"] }];
  for (const candidate of [
    relationship,
    ...["name", "protector"].map(reference => ({
      ...structuredClone(authored),
      exile_assessments: [{ candidate_id: "candidate", decision: "vulnerable_part",
        name_id: reference === "name" ? id : null, protector_name_ids: reference === "protector" ? [id] : [],
        affect_claim_ids: [], exclusion_claim_ids: [], relationship_claim_ids: [],
        alternative_account: "A need without an earned Exile.", rationale: "The evidence is limited." }],
    })),
  ]) {
    const checked = compile(candidate);
    assert.equal(checked.ok, false);
    assert.ok(checked.issues.some(issue => issue.code === "annotation_label"), JSON.stringify(checked.issues));
  }
});

test("ordinary reports still require every registered label in the manuscript", async () => {
  const value = await sourceFixture("PV");
  const authored = sourceAnnotation(value, "N1", "Capacity Window");
  const checked = compileSourceAnnotation({ reportType: "PV", manuscript: article, authored,
    attemptId: "pv-annotation", authorAttemptId: "pv-author", packet: value.packet, source: value.reportSource,
    annotationRulesSha256: annotationRulesDigest(value.reportSource, "PV") });
  assert.equal(checked.ok, false);
  assert.ok(checked.issues.some(issue => issue.code === "annotation_label"), JSON.stringify(checked.issues));
});
