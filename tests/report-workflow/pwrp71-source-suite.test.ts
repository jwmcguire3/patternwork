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
import { validatePwrp71ReportDraft } from "../../lib/server/reports/pwrp71-validation.ts";
import { CLAIM_GRAPH_VERSION } from "../../lib/server/reports/pwrp71-claim-graph.ts";
import { FORMULATION_COMPILER } from "../../lib/server/reports/pwrp71-formulation-compiler.ts";
import { digest } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import { sourceStagePrompt } from "../../lib/server/reports/pwrp71-source-prompts.ts";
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

test("Synthesis rejects renamed, reclassified, fresh and unresolved inherited entities", async () => {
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
  assert.equal(compile({...authored,name_registry:[...(authored.name_registry as JsonObject[]),nonIfs]}).ok, true, "exact inherited cross-layer labels retain their separate qualified identities");
  const wrongClaim = {...authored,layer_references:[{report_type:"PV",claim_ids:["missing"]}]};
  assert.equal(compile(wrongClaim).ok, false);
});

test("identical name records reach review once and remain intact in the authored annotation", async () => {
  const layers = await acceptedSourceLayers();
  const value = await sourceFixture("SYNTHESIS", layers);
  const authored = sourceAnnotation(value, qualifiedLayerEntity("IFS","N1"));
  const name = (authored.name_registry as JsonObject[])[0];
  const reordered = Object.fromEntries(Object.entries(name).reverse());
  authored.name_registry = Array.from({length:22}, (_, i) => structuredClone(i % 2 ? reordered : name));
  const original = structuredClone(authored);
  const requests: OpenRouterGenerationRequest[] = [];
  const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, request =>
    request.schemaName.includes("_annotation_") ? authored : undefined, request => requests.push(request))));
  assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.failure));
  if (!result.ok) return;
  assert.equal(requests.length, 3, "no extra annotation or rewrite");
  const reviewed = requestData(requests[2]);
  assert.equal(reviewed.annotation.label_registry.length, 1);
  assert.equal(reviewed.annotation.label_registry[0].name_id, name.name_id);
  assert.equal(reviewed.manuscript, manuscript);
  assert.deepEqual(authored, original);
  const artifact = result.value.artifact as Pwrp71ReportArtifact;
  const annotation = artifact.source_annotation as Row;
  assert.deepEqual(annotation.authored.name_registry, original.name_registry);
  assert.deepEqual(annotation.graph.name_registry, [name]);
  assert.deepEqual(artifact.draft.name_registry, [name]);
  const validate = (input: Pwrp71ReportArtifact) => validateCurrentPwrp71Artifact({
    value:input, reportType:"SYNTHESIS", packet:value.packet, source:value.reportSource,
    snapshotId:String(value.packet.snapshot_id), acceptedLayers:layers,
  });
  const replay = validate(artifact);
  assert.equal(replay.ok, true, JSON.stringify(replay.issues));
  if (replay.ok) assert.deepEqual(replay.value, artifact);
  const tampered = structuredClone(artifact);
  (tampered.source_annotation as Row).authored.name_registry.pop();
  assert.equal(validate(tampered).ok, false, "every authored occurrence is still bound");
});

test("a repeated name ID with different supporting claims is still a conflict", async () => {
  const value = await sourceFixture("IFS");
  const authored = sourceAnnotation(value);
  const claims = authored.claims as JsonObject[];
  claims.push({...structuredClone(claims[0]), id:"C2"});
  const names = authored.name_registry as JsonObject[];
  names.push(structuredClone(names[0]), {...structuredClone(names[0]), supporting_claim_ids:["C2"]});
  const checked = compileSourceAnnotation({reportType:"IFS", manuscript, authored,
    attemptId:"annotate", authorAttemptId:"write", packet:value.packet, source:value.reportSource,
    annotationRulesSha256:annotationRulesDigest(value.reportSource,"IFS")});
  assert.equal(checked.ok, false);
  assert.ok(checked.issues.some(issue => issue.code === "duplicate_identity"));
});

test("exact inherited cross-layer label collisions reach review and reproduce the current artifact", async () => {
  const layers = await acceptedSourceLayers(); const saved = structuredClone(layers);
  const value = await sourceFixture("SYNTHESIS",layers);
  const article = "# The two meanings of Pause\n\n## Distinct accounts\n\nThe IFS portrait uses Pause for its protective concern.\n\nThe capacity portrait uses the same label, Pause, for its separate state pattern.\n";
  const authored = sourceAnnotation(value,qualifiedLayerEntity("IFS","N1"));
  const first = (authored.claims as JsonObject[])[0];
  authored.claims = [first,{...structuredClone(first),id:"C2"}];
  const ifsName = (authored.name_registry as JsonObject[])[0];
  const pvParent = (layers.PV.name_registry as JsonObject[])[0];
  authored.name_registry = [ifsName,{...pvParent,name_id:qualifiedLayerEntity("PV",String(pvParent.name_id)),supporting_claim_ids:["C2"]}];
  authored.passage_links = [{anchor_id:"paragraph-1",claim_ids:["C1"]},{anchor_id:"paragraph-2",claim_ids:["C2"]}];
  authored.layer_references = [{report_type:"IFS",claim_ids:["C1"]},{report_type:"PV",claim_ids:["C1"]}];
  const requests: OpenRouterGenerationRequest[] = [];
  const result = await generateCanonicalReport(sourceOptions(value,sourceProvider(value,(request): JsonObject | undefined => {
    if(request.schemaName.includes("_manuscript_")) return {manuscript:article};
    if(request.schemaName.includes("_annotation_")) return authored;
  },request => {requests.push(request);} )));
  assert.equal(result.ok,true,JSON.stringify(result)); if(!result.ok) return;
  assert.deepEqual(layers,saved,"accepted source drafts stay byte-identical");
  assert.equal(requests.length,3);
  const reviewed = requestData(requests[2]);
  assert.equal(reviewed.manuscript,article);
  assert.deepEqual(reviewed.annotation.label_registry.map((name:Row) => [name.name_id,name.label]),[
    [qualifiedLayerEntity("IFS","N1"),"Pause"],[qualifiedLayerEntity("PV","N1"),"Pause"],
  ]);
  const artifact = result.value.artifact as Pwrp71ReportArtifact;
  const current = validateCurrentPwrp71Artifact({value:artifact,reportType:"SYNTHESIS",packet:value.packet,source:value.reportSource,snapshotId:String(value.packet.snapshot_id),acceptedLayers:layers});
  assert.equal(current.ok,true,JSON.stringify(current.issues));
  if(current.ok) assert.deepEqual(current.value,artifact);
  const review = prepareSourceReview(sourceAcceptance,artifact,value.packet,value.reportSource);
  assert.equal(validateSourceReview({value:review,artifact,packet:value.packet,source:value.reportSource,acceptedLayers:layers}).ok,true);
  const draftInput = {value:artifact.draft,reportType:"SYNTHESIS" as const,packet:value.packet,source:value.reportSource,snapshotId:String(value.packet.snapshot_id)};
  assert.equal(validatePwrp71ReportDraft({...draftInput,acceptedLayers:layers}).ok,true);
  assert.ok(validatePwrp71ReportDraft(draftInput).issues.some(issue => issue.code === "name_label_conflict"),"a qualified spelling alone grants no exception");

  const invalidDraft = (change:(names:JsonObject[]) => void,context:Record<string,JsonObject> = layers) => {
    const draft = structuredClone(artifact.draft); change(draft.name_registry as JsonObject[]);
    return validatePwrp71ReportDraft({...draftInput,value:draft,acceptedLayers:context});
  };
  assert.ok(invalidDraft(names => {names[1].name_id=qualifiedLayerEntity("PV","unknown");}).issues.some(issue => issue.code === "name_label_conflict"));
  for(const [field,changed] of [["name","pause"],["role","context_dependent"],["entity_kind","relational_pattern"]]) {
    assert.ok(invalidDraft(names => {names[1][field]=changed;}).issues.some(issue => issue.code === "name_label_conflict"),"eligibility requires exact inherited metadata");
  }
  assert.ok(invalidDraft(names => {names.push({...names[1],name_id:"fresh-local-pattern"});}).issues.some(issue => issue.code === "name_label_conflict"));
  assert.ok(invalidDraft(names => {names[1].name_id=names[0].name_id;}).issues.some(issue => issue.code === "duplicate_identity"));
  const sameLayer = structuredClone(layers);
  (sameLayer.IFS.name_registry as JsonObject[]).push({...structuredClone(ifsName),name_id:"N2"});
  assert.ok(invalidDraft(names => {names.push({...ifsName,name_id:qualifiedLayerEntity("IFS","N2")});},sameLayer).issues.some(issue => issue.code === "name_label_conflict"),"all members must have distinct origins, including nonadjacent members");
  const nonSynthesis = {...structuredClone(artifact.draft),report_type:"PV"};
  assert.ok(validatePwrp71ReportDraft({...draftInput,value:nonSynthesis,reportType:"PV"}).issues.some(issue => issue.code === "name_label_conflict"));
  assert.ok(validatePwrp71ReportDraft({...draftInput,value:nonSynthesis,reportType:"PV",acceptedLayers:layers}).issues.some(issue => issue.code === "accepted_layers_scope"));

  const oldRules = digest({contract:"PWRP-SOURCE-ANNOTATION-2",compiler:FORMULATION_COMPILER,
    claim_graph:"pwrp71-claim-graph-formulation-2-total-diagnostics",projection:"relationship-premise-closure-1",report_type:"SYNTHESIS",
    prompt:sourceStagePrompt(value.reportSource,"SYNTHESIS","annotation"),schema:value.reportSource.schemas.reportFormulation});
  assert.notEqual(oldRules,annotationRulesDigest(value.reportSource,"SYNTHESIS"));
  assert.equal(CLAIM_GRAPH_VERSION,"pwrp71-claim-graph-source-6-reported-construct-exclusion");
  const old = structuredClone(artifact) as Row;
  old.source_annotation.binding.annotation_rules_sha256=oldRules;
  const {content_sha256: _prior,...annotationPayload} = old.source_annotation;
  old.source_annotation.content_sha256=digest(annotationPayload);
  old.draft.source_annotation_sha256=old.source_annotation.content_sha256;
  old.report_id="pwrp71_"+digest({report_release:old.draft.report_release,release_id:old.draft.release_id,snapshot_id:old.draft.snapshot_id,
    report_type:old.draft.report_type,evidence_sha256:old.draft.evidence_sha256,draft:old.draft}).slice(0,28);
  const {digests: _oldDigests,...artifactPayload} = old;
  old.digests={...old.digests,artifact_sha256:digest(artifactPayload)};
  assert.ok(validateCurrentPwrp71Artifact({...draftInput,value:old,acceptedLayers:layers}).issues.some(issue => issue.code === "annotation_rules_binding"),"rehashing an old rules receipt cannot acquire new semantics");
  const stale = structuredClone(layers); stale.PV.source_annotation_sha256="a".repeat(64);
  assert.equal(validateCurrentPwrp71Artifact({...draftInput,value:artifact,acceptedLayers:stale}).ok,false);
});

test("reader ambiguity in inherited repeated labels can still trigger the bounded manuscript repair", async () => {
  const layers = await acceptedSourceLayers(); const value = await sourceFixture("SYNTHESIS",layers);
  const base = sourceAnnotation(value,qualifiedLayerEntity("IFS","N1"));
  const pvParent = (layers.PV.name_registry as JsonObject[])[0];
  base.name_registry = [...base.name_registry as JsonObject[],{...pvParent,name_id:qualifiedLayerEntity("PV","N1")}];
  const unclear = manuscript.replace("This portrait calls the response Pause.","Pause changes what Pause makes possible.");
  const clear = manuscript.replace("This portrait calls the response Pause.","Pause names the IFS concern; the capacity account uses Pause for a distinct pattern.");
  let authors=0,reviews=0; const requests:OpenRouterGenerationRequest[]=[];
  const result = await generateCanonicalReport(sourceOptions(value,sourceProvider(value,(request):JsonObject|undefined => {
    if(request.schemaName.includes("_manuscript_")) return {manuscript:++authors===1?unclear:clear};
    if(request.schemaName.includes("_annotation_")) return base;
    if(request.schemaName.includes("_source_review_")&&++reviews===1) return {...sourceAcceptance,verdict:"revise",revision_target:"manuscript",
      quality_assessment:{source_fidelity:"adequate",richness:"adequate",prose:"revise"},issues:[{id:"label-context",disposition:"blocking",category:"prose",owner:"manuscript",anchor_ids:["paragraph-1"],evidence_ids:[],layer_references:[],
        problem:"The two uses of Pause are not distinguished here.",reader_impact:"The reader cannot tell which distinct pattern the sentence describes.",requested_change:"Clarify the two meanings in this passage."}]};
  },request => {requests.push(request);} )));
  assert.equal(result.ok,true,JSON.stringify(result)); if(!result.ok) return;
  assert.equal(requests.length,6); assert.equal(reviews,2);
  assert.equal(requestData(requests[2]).annotation.label_registry.length,2);
  assert.equal(requestData(requests[3]).repair.problems[0].problem,"The two uses of Pause are not distinguished here.");
  assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript,clear);
});

test("a repairable inherited fidelity error reaches ordinary manuscript repair with provenance intact", async () => {
  for (const claimIds of [[], ["C1"]]) {
    const layers = await acceptedSourceLayers(); const saved = structuredClone(layers);
    const value = await sourceFixture("SYNTHESIS", layers);
    const unsupported = manuscript.replace("This portrait calls the response Pause.", "Pause proves that someone else made the response possible.");
    const issue = {id:"inherited-meaning",disposition:"blocking",category:"fidelity",owner:"manuscript",anchor_ids:["paragraph-1"],evidence_ids:[value.observationId],
      problem:"The inherited interpretation attributes the response to someone else, beyond the original answer.",
      reader_impact:"The reader would understand another person's action as the cause of the response.",
      requested_change:"Correct the attribution from the original answer while preserving the supported portrait.",
      layer_references:[{report_type:"IFS",claim_ids:claimIds}]};
    const criticism: JsonObject = {...sourceAcceptance,verdict:"revise",revision_target:"manuscript",
      quality_assessment:{source_fidelity:"revise",richness:"adequate",prose:"adequate"},issues:[issue]};
    let authors=0,reviews=0; const requests:OpenRouterGenerationRequest[]=[]; const recorded:JsonObject[]=[];
    const result = await generateCanonicalReport(sourceOptions(value,sourceProvider(value,request => {
      if(request.schemaName.includes("_manuscript_")) return {manuscript:++authors===1?unsupported:manuscript};
      if(request.schemaName.includes("_source_review_")&&++reviews===1) return criticism;
    },request => {requests.push(request);}), {onPwrp71Event: event => {
      if(event.type === "review_receipt") recorded.push(event.receipt.review as JsonObject);
    }}));
    assert.equal(result.ok,true,JSON.stringify(result)); if(!result.ok) continue;
    assert.equal(requests.length,6); assert.equal(authors,2); assert.equal(reviews,2);
    assert.deepEqual(recorded[0].issues,[issue],"the blocking finding and layer provenance remain in the review record");
    const repair = requestData(requests[3]);
    assert.equal(repair.previous_manuscript,unsupported);
    assert.equal(repair.repair.problems[0].problem,issue.problem);
    assert.equal(repair.repair.problems[0].requested_change,issue.requested_change);
    assert.deepEqual(repair.repair.problems[0].passages,["Pause proves that someone else made the response possible."]);
    assert.deepEqual(repair.source_record,requestData(requests[0]).source_record,"repair retains the complete original source");
    assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript,manuscript);
    assert.deepEqual(layers,saved,"correcting Synthesis never mutates the accepted layer drafts");
    assert.deepEqual(sourceReviewCorrectionIssues(criticism,criticism),[]);
    assert.ok(sourceReviewCorrectionIssues(criticism,{...criticism,issues:[{...issue,layer_references:[]}]}).length);
  }
});

test("a reviewer-declared unusable source still stops Synthesis and preserves inherited provenance", async () => {
  const layers = await acceptedSourceLayers(); const value = await sourceFixture("SYNTHESIS", layers); let calls = 0;
  const issue = {id:"layer-defect",disposition:"blocking",category:"source_invalid",owner:"source",anchor_ids:[],evidence_ids:[value.observationId],
    problem:"The layer's central account has an unresolved occurrence identity, and the original answers cannot establish which experience it describes.",reader_impact:"Correcting the combined account would require guessing which experience belongs to this layer meaning.",requested_change:"Resolve the input identity before generating a combined account.",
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
