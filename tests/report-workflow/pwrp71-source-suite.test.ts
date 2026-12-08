import assert from "node:assert/strict";
import test from "node:test";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import type { OpenRouterGenerationRequest } from "../../lib/server/openrouter/types.ts";
import { generateCanonicalReport } from "../../lib/server/reports/generator.ts";
import { validateCurrentPwrp71Artifact } from "../../lib/server/reports/pwrp71-artifact.ts";
import { annotationRulesDigest, compileSourceAnnotation } from "../../lib/server/reports/pwrp71-source-annotation.ts";
import { acceptedLayerBindings, qualifiedLayerEntity } from "../../lib/server/reports/pwrp71-source-layers.ts";
import { prepareSourceReview, sourceReviewCorrectionIssues, validateSourceReview } from "../../lib/server/reports/pwrp71-source-review.ts";
import type { Pwrp71ReportArtifact } from "../../lib/server/reports/pwrp71-validation.ts";
import { acceptedSourceLayers, manuscript, requestData, sourceAcceptance, sourceAnnotation, sourceFixture, sourceOptions, sourceProvider, type Row } from "./helpers/pwrp71-source-fixture.ts";

test("Synthesis authors from complete accepted prose and answers while private graphs retain qualified provenance", async () => {
  const layers = await acceptedSourceLayers(); const saved = structuredClone(layers);
  const value = await sourceFixture("SYNTHESIS", layers); const requests: OpenRouterGenerationRequest[] = [];
  const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, undefined, request => {requests.push(request);} )));
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;
  assert.deepEqual(layers, saved);
  const author = requestData(requests[0]);
  assert.equal(author.source_record.situations[0].answers.length, 1);
  assert.deepEqual(Object.keys(author.accepted_layer_manuscripts).sort(), ["ATT", "IFS", "PV"]);
  for (const layer of ["IFS", "PV", "ATT"]) {
    assert.equal(author.accepted_layer_manuscripts[layer].manuscript, layers[layer].manuscript);
    assert.deepEqual(Object.keys(author.accepted_layer_manuscripts[layer]).sort(), ["entities", "manuscript"]);
    assert.equal(author.accepted_layer_manuscripts[layer].entities[0].label, "Pause");
    assert.equal(author.accepted_layer_manuscripts[layer].entities[0].name_id, undefined);
    for (const request of requests.slice(1)) {
      const record = requestData(request).accepted_layer_sources[layer];
      assert.equal(record.manuscript, layers[layer].manuscript);
      assert.equal(record.graph.label_registry[0].name_id, qualifiedLayerEntity(layer, "N1"));
      assert.equal(record.binding.draft_sha256, (acceptedLayerBindings(layers)[layer] as JsonObject).draft_sha256);
    }
  }
  assert.equal(author.accepted_layer_sources, undefined);
  const artifact = result.value.artifact as Pwrp71ReportArtifact;
  const graph = (artifact.source_annotation as Row).graph;
  assert.deepEqual(graph.layer_references, [{report_type:"IFS",claim_ids:["C1"]}], "no citation quota forces three mechanical references");
  assert.equal(graph.name_registry[0].name_id, qualifiedLayerEntity("IFS", "N1"));
  assert.equal(artifact.report_markdown.startsWith(manuscript), true);
});

test("a changed accepted draft or annotation invalidates stored Synthesis and its receipt", async () => {
  const layers = await acceptedSourceLayers(); const value = await sourceFixture("SYNTHESIS", layers);
  const generated = await generateCanonicalReport(sourceOptions(value, sourceProvider(value)));
  assert.equal(generated.ok, true, JSON.stringify(generated)); if (!generated.ok) return;
  const artifact = generated.value.artifact as Pwrp71ReportArtifact;
  const review = prepareSourceReview(sourceAcceptance, artifact, value.packet, value.reportSource);
  assert.equal(validateSourceReview({value:review,artifact,packet:value.packet,source:value.reportSource,acceptedLayers:layers}).ok, true);
  for (const change of ["manuscript", "source_annotation_sha256"]) {
    const altered = structuredClone(layers);
    altered.PV[change] = change === "manuscript" ? String(altered.PV.manuscript) + "\n" : "a".repeat(64);
    const checked = validateCurrentPwrp71Artifact({value:artifact,reportType:"SYNTHESIS",packet:value.packet,source:value.reportSource,snapshotId:String(value.packet.snapshot_id),acceptedLayers:altered});
    assert.equal(checked.ok, false);
    assert.equal(validateSourceReview({value:review,artifact,packet:value.packet,source:value.reportSource,acceptedLayers:altered}).ok, false);
  }
});

test("non-Synthesis artifact and review validation reject unexpected accepted layer input", async () => {
  const layers = await acceptedSourceLayers(); const value = await sourceFixture("PV");
  const result = await generateCanonicalReport(sourceOptions(value,sourceProvider(value)));
  assert.equal(result.ok,true); if(!result.ok) return;
  const artifact = result.value.artifact as Pwrp71ReportArtifact;
  const review = prepareSourceReview(sourceAcceptance,artifact,value.packet,value.reportSource);
  const checked = validateCurrentPwrp71Artifact({value:artifact,reportType:"PV",snapshotId:String(value.packet.snapshot_id),packet:value.packet,source:value.reportSource,acceptedLayers:layers});
  assert.equal(checked.ok,false);
  assert.ok(checked.issues.some(issue => issue.code === "accepted_layers_scope"));
  assert.equal(validateSourceReview({value:review,artifact,packet:value.packet,source:value.reportSource,acceptedLayers:layers}).ok,false);
});

test("Synthesis rejects renamed, reclassified, fresh and ambiguous inherited entities", async () => {
  const layers = await acceptedSourceLayers(); const value = await sourceFixture("SYNTHESIS", layers);
  const authored = sourceAnnotation(value, qualifiedLayerEntity("IFS", "N1"));
  const compile = (next: JsonObject) => compileSourceAnnotation({reportType:"SYNTHESIS",manuscript,authored:next,attemptId:"annotation-1",authorAttemptId:"author-1",packet:value.packet,source:value.reportSource,
    annotationRulesSha256:annotationRulesDigest(value.reportSource,"SYNTHESIS"),acceptedLayers:layers});
  assert.equal(compile(authored).ok, true);
  for (const changed of [
    {...(authored.name_registry as JsonObject[])[0],name:"Other Pause"},
    {...(authored.name_registry as JsonObject[])[0],role:"context_dependent"},
    {...(authored.name_registry as JsonObject[])[0],name_id:"fresh-part"},
  ]) assert.equal(compile({...authored,name_registry:[changed]}).ok, false);
  const nonIfs = {...(authored.name_registry as JsonObject[])[0],name_id:qualifiedLayerEntity("PV","N1"),entity_kind:"state_pattern",role:"descriptive_pattern"};
  assert.equal(compile({...authored,name_registry:[...(authored.name_registry as JsonObject[]),nonIfs]}).ok, false, "equal labels cannot silently merge entities inside one report");
  const wrongClaim = {...authored,layer_references:[{report_type:"PV",claim_ids:["missing"]}]};
  assert.equal(compile(wrongClaim).ok, false);
});

test("an unmapped inherited source defect stops Synthesis upstream and survives format correction", async () => {
  const layers = await acceptedSourceLayers(); const value = await sourceFixture("SYNTHESIS", layers); let calls = 0;
  const issue = {id:"layer-defect",category:"source_invalid",owner:"source",anchor_ids:[],evidence_ids:[value.observationId],
    problem:"The inherited article makes a consequential unsupported assertion.",reader_impact:"The combined report would inherit a false central explanation.",requested_change:"Resolve this meaning in IFS first.",
    layer_references:[{report_type:"IFS",claim_ids:[]}]};
  const rejected: JsonObject = {...sourceAcceptance,verdict:"invalid_input",revision_target:"source",issues:[issue]};
  const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, request => request.schemaName.includes("_source_review_") ? rejected : undefined, () => {calls++;})));
  assert.equal(result.ok, false); if (!result.ok) assert.equal(result.failure.code,"source_invalid");
  assert.equal(calls,3);
  assert.deepEqual(sourceReviewCorrectionIssues(rejected,rejected),[]);
  assert.ok(sourceReviewCorrectionIssues(rejected,{...rejected,issues:[{...issue,layer_references:[]}]}).length);
  const bad = {...rejected,issues:[{...issue,layer_references:[{report_type:"IFS",claim_ids:["missing"]}]}]};
  let artifact: Pwrp71ReportArtifact | undefined;
  await generateCanonicalReport(sourceOptions(value,sourceProvider(value),{onPwrp71SourceAnnotation: current => {artifact=current;}}));
  assert.ok(artifact);
  assert.equal(validateSourceReview({value:prepareSourceReview(bad,artifact,value.packet,value.reportSource),artifact,packet:value.packet,source:value.reportSource,acceptedLayers:layers}).ok,false);
});
