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
import { acceptedSourceLayers, requestData, sourceAnnotation, sourceFixture, sourceOptions, sourceProvider, type Row, type SourceFixture } from "./helpers/pwrp71-source-fixture.ts";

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
  const validIds = ["local-comparison", "N1", "local[comparison]", ...["IFS", "PV", "ATT"].map(layer => qualifiedLayerEntity(layer, "N1"))];
  const invalidIds = ["", "[", qualifiedLayerEntity("SYNTHESIS", "N01"), qualifiedLayerEntity("IFS", "missing"), qualifiedLayerEntity("OTHER", "N1"), '["IFS", "N1"]'];
  for (const id of validIds) for (const check of checks) {
    assert.equal(check(descriptiveAnnotation(value, id)), true, id + ": " + JSON.stringify(check.errors));
  }
  for (const id of invalidIds) for (const check of checks) {
    assert.equal(check(descriptiveAnnotation(value, id)), false, id);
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
