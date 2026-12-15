import assert from "node:assert/strict";
import test from "node:test";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import type { OpenRouterGenerationRequest } from "../../lib/server/openrouter/types.ts";
import { generateCanonicalReport } from "../../lib/server/reports/generator.ts";
import { prepareSourceReview, sourceRepairBrief, sourceReviewCorrectionIssues, validateSourceReview } from "../../lib/server/reports/pwrp71-source-review.ts";
import type { Pwrp71ReportArtifact } from "../../lib/server/reports/pwrp71-validation.ts";
import { acceptedSourceLayers, sourceAcceptance, sourceFixture, sourceOptions, sourceProvider } from "./helpers/pwrp71-source-fixture.ts";

function precisionNote(evidenceId: string, category: "fidelity" | "omission" | "richness" = "fidelity"): JsonObject {
  return {id:`precision-${category}`,disposition:"precision_note",category,owner:"manuscript",
    anchor_ids:["paragraph-1"],evidence_ids:[evidenceId],problem:"The local wording narrows the reported alternative.",
    reader_impact:"The particular description is narrower, while the paragraph's central distinction remains supported.",
    requested_change:"Retain both reported alternatives in this reference."};
}

test("all five source pipelines retain fidelity, omission and richness notes without another author call",async()=>{
  const layers=await acceptedSourceLayers();
  for(const type of ["MAP","IFS","PV","ATT","SYNTHESIS"] as const){
    const value=await sourceFixture(type,type==="SYNTHESIS"?layers:undefined);
    const notes=(["fidelity","omission","richness"] as const).map(category=>({
      ...precisionNote(value.observationId,category),...(type==="SYNTHESIS"?{layer_references:[]}: {}),
    }));
    const review={...sourceAcceptance,issues:notes};
    const requests:OpenRouterGenerationRequest[]=[];
    const receipts:JsonObject[]=[];
    const result=await generateCanonicalReport(sourceOptions(value,sourceProvider(value,request=>
      request.schemaName.includes("_source_review_")?review:undefined,request=>{requests.push(request);}),
      {onPwrp71Event:event=>{if(event.type==="review_receipt")receipts.push(event.receipt);}}));
    assert.equal(result.ok,true,`${type}: ${JSON.stringify(result)}`);
    assert.equal(requests.length,3,type);
    assert.equal(requests.filter(request=>request.schemaName.includes("_manuscript_")).length,1,type);
    assert.deepEqual((receipts[0].review as JsonObject).issues,notes,"every note remains bound and visible in the saved review");
  }
});

test("nonblocking source findings retain owner, evidence, passage and verdict requirements",async()=>{
  const value=await sourceFixture("IFS");
  const generated=await generateCanonicalReport(sourceOptions(value,sourceProvider(value)));
  assert.equal(generated.ok,true);if(!generated.ok)return;
  const artifact=generated.value.artifact as Pwrp71ReportArtifact;
  const note=precisionNote(value.observationId);
  const validate=(issue:JsonObject)=>validateSourceReview({artifact,packet:value.packet,source:value.reportSource,
    value:prepareSourceReview({...sourceAcceptance,issues:[issue]},artifact,value.packet,value.reportSource)});
  for(const category of ["fidelity","omission","richness"] as const){
    const current=precisionNote(value.observationId,category);
    assert.equal(validate(current).ok,true);
    assert.ok(validate({...current,evidence_ids:[]}).issues.some(issue=>issue.code==="review_precision_evidence"));
    assert.ok(validate({...current,evidence_ids:["missing"]}).issues.some(issue=>issue.code==="review_reference"));
    if(category==="omission") assert.equal(validate({...current,anchor_ids:[]}).ok,true,"an absent meaning can be located by its neglected source");
    else assert.ok(validate({...current,anchor_ids:[]}).issues.some(issue=>issue.code==="review_passage_required"));
  }
  for(const [category,owner]of [["prose","manuscript"],["annotation","annotation"],["source_invalid","source"],["fidelity","source"]]){
    assert.ok(validate({...note,category,owner}).issues.some(issue=>issue.code==="review_precision_scope"));
  }
  assert.ok(validate({...note,disposition:"blocking"}).issues.some(issue=>issue.code==="review_route"),"a blocking finding cannot accompany acceptance");
  const correction={...note,disposition:"correction"};
  assert.equal(validate(correction).ok,true);
  assert.equal(validate({...correction,category:"prose",evidence_ids:[]}).ok,true,"prose can be judged directly from current passages");
  assert.ok(validate({...correction,anchor_ids:[]}).issues.some(issue=>issue.code==="review_passage_required"));
  assert.ok(validate({...correction,evidence_ids:[]}).issues.some(issue=>issue.code==="review_precision_evidence"));
  const annotation={...correction,category:"annotation",owner:"annotation",problem:"The passage link is imprecise."};
  assert.equal(validate(annotation).ok,true,"a grounded minor annotation correction can accompany acceptance");
  assert.equal(validate({...annotation,anchor_ids:[]}).ok,true,"current evidence can locate an annotation finding");
  assert.ok(validate({...annotation,evidence_ids:[]}).issues.some(issue=>issue.code==="review_precision_evidence"));
  assert.ok(validate({...annotation,evidence_ids:["missing"]}).issues.some(issue=>issue.code==="review_reference"));
  assert.ok(validate({...annotation,anchor_ids:["missing"]}).issues.some(issue=>issue.code==="review_reference"));
  assert.ok(validate({...annotation,owner:"manuscript"}).issues.some(issue=>issue.code==="review_owner"));
  assert.ok(validate({...annotation,category:"fidelity"}).issues.some(issue=>issue.code==="review_owner"));
  assert.ok(validate({...annotation,category:"source_invalid",owner:"source"}).issues.some(issue=>issue.code==="review_correction_scope"),"source corrections cannot become optional");
  assert.ok(validate({...annotation,disposition:"blocking"}).issues.some(issue=>issue.code==="review_route"));
  assert.ok(validate({...annotation,disposition:"precision_note"}).issues.some(issue=>issue.code==="review_precision_scope"));
  const blocked={...sourceAcceptance,verdict:"revise",revision_target:"annotation",issues:[{...annotation,disposition:"blocking"}]};
  assert.equal(validateSourceReview({artifact,packet:value.packet,source:value.reportSource,
    value:prepareSourceReview(blocked,artifact,value.packet,value.reportSource)}).ok,true);
  const comparative=prepareSourceReview({...sourceAcceptance,preferred_version:"revision"},artifact,value.packet,value.reportSource);
  const input={artifact,packet:value.packet,source:value.reportSource,value:comparative};
  assert.equal(validateSourceReview({...input,expectedComparison:false}).ok,false);
  assert.equal(validateSourceReview({...input,expectedComparison:true}).ok,true);
  assert.equal(validateSourceReview(input).ok,true,"a saved comparison can be verified against its own artifact");
  assert.equal(validateSourceReview({...input,expectedComparison:true,value:prepareSourceReview(sourceAcceptance,artifact,value.packet,value.reportSource)}).ok,false);
  const {disposition:_oldContract,...withoutDisposition}=note;
  assert.ok(validate(withoutDisposition).issues.some(issue=>issue.code==="review_schema"),"old findings cannot silently acquire nonblocking authority");
});

test("annotation corrections stay outside manuscript repair briefs and survive stored review validation",async()=>{
  const value=await sourceFixture("IFS");
  const generated=await generateCanonicalReport(sourceOptions(value,sourceProvider(value)));
  assert.equal(generated.ok,true);if(!generated.ok)return;
  const artifact=generated.value.artifact as Pwrp71ReportArtifact;
  const manuscriptFinding={...precisionNote(value.observationId),disposition:"correction"};
  const annotationFinding={...manuscriptFinding,id:"annotation-1",category:"annotation",owner:"annotation",
    problem:"The passage link is imprecise.",requested_change:"Correct the passage link."};
  const review=prepareSourceReview({...sourceAcceptance,issues:[manuscriptFinding,annotationFinding]},artifact,value.packet,value.reportSource);
  const checked=validateSourceReview({value:review,artifact,packet:value.packet,source:value.reportSource});
  assert.equal(checked.ok,true,JSON.stringify(checked.issues));if(!checked.ok)return;
  const stored=checked.value.review;
  assert.deepEqual(stored.issues,[manuscriptFinding,annotationFinding]);
  assert.equal(validateSourceReview({value:stored,artifact,packet:value.packet,source:value.reportSource}).ok,true);
  assert.equal(validateSourceReview({value:{...stored,reviewed_evidence_sha256:"stale"},artifact,packet:value.packet,source:value.reportSource}).ok,false);
  const brief=sourceRepairBrief(stored,artifact,{observations:[{id:value.observationId}],authored_question_context:{observations:[]}});
  assert.equal(brief.problems.length,1);
  assert.equal(brief.problems[0].problem,"The local wording narrows the reported alternative.");
  assert.ok(!JSON.stringify(brief).includes("Correct the passage link."));
});

test("synthesis annotation corrections must resolve supplied layer references",async()=>{
  const layers=await acceptedSourceLayers();
  const value=await sourceFixture("SYNTHESIS",layers);
  const generated=await generateCanonicalReport(sourceOptions(value,sourceProvider(value)));
  assert.equal(generated.ok,true);if(!generated.ok)return;
  const artifact=generated.value.artifact as Pwrp71ReportArtifact;
  const annotation={...precisionNote(value.observationId),disposition:"correction",category:"annotation",owner:"annotation",
    layer_references:[{report_type:"IFS",claim_ids:["C1"]}]};
  const validate=(finding:JsonObject)=>validateSourceReview({artifact,packet:value.packet,source:value.reportSource,acceptedLayers:layers,
    value:prepareSourceReview({...sourceAcceptance,issues:[finding]},artifact,value.packet,value.reportSource)});
  assert.equal(validate(annotation).ok,true);
  assert.ok(validate({...annotation,layer_references:[{report_type:"IFS",claim_ids:["missing"]}]}).issues
    .some(issue=>issue.code==="review_layer_reference"));
  assert.ok(validate({...annotation,layer_references:[{report_type:"MAP",claim_ids:["C1"]}]}).issues
    .some(issue=>issue.code==="review_schema"));
});

test("format correction preserves notes and cannot demote a blocker",()=>{
  const note=precisionNote("observation-1");
  const noteReview={...sourceAcceptance,issues:[note]};
  const repairedReference={...noteReview,issues:[{...note,evidence_ids:["current-observation"]}]};
  assert.deepEqual(sourceReviewCorrectionIssues(noteReview,repairedReference),[]);
  assert.ok(sourceReviewCorrectionIssues(noteReview,sourceAcceptance).some(issue=>issue.code==="review_criticism_lost"));
  assert.ok(sourceReviewCorrectionIssues(noteReview,{...noteReview,issues:[{...note,disposition:"blocking"}]}).some(issue=>issue.path==="$.issues.disposition"));
  const blocking={...noteReview,verdict:"revise",revision_target:"manuscript",issues:[{...note,disposition:"blocking"}]};
  const demoted=sourceReviewCorrectionIssues(blocking,noteReview);
  assert.ok(demoted.some(issue=>issue.path==="$.issues.disposition"));
  assert.ok(demoted.some(issue=>issue.code==="review_correction_cannot_accept"));
  const comparison={...noteReview,issues:[{...note,disposition:"correction"}],preferred_version:"original"};
  assert.deepEqual(sourceReviewCorrectionIssues(comparison,comparison),[]);
  assert.ok(sourceReviewCorrectionIssues(comparison,{...comparison,issues:[note]}).some(issue=>issue.path==="$.issues.disposition"));
  assert.ok(sourceReviewCorrectionIssues(comparison,{...comparison,preferred_version:"revision"}).some(issue=>issue.code==="review_preference_changed"));
  assert.ok(sourceReviewCorrectionIssues({...noteReview,quality_assessment:{...sourceAcceptance.quality_assessment as JsonObject,prose:"revise"}},noteReview)
    .some(issue=>issue.path==="$.quality_assessment.prose"));
  const annotation={...note,disposition:"correction",category:"annotation",owner:"annotation"};
  const annotationReview={...noteReview,issues:[annotation]};
  assert.deepEqual(sourceReviewCorrectionIssues(annotationReview,annotationReview),[]);
  assert.ok(sourceReviewCorrectionIssues(annotationReview,sourceAcceptance).some(issue=>issue.code==="review_criticism_lost"));
  assert.ok(sourceReviewCorrectionIssues(annotationReview,{...annotationReview,issues:[{...annotation,disposition:"precision_note"}]}).some(issue=>issue.path==="$.issues.disposition"));
  const annotationBlocker={...annotationReview,verdict:"revise",revision_target:"annotation",issues:[{...annotation,disposition:"blocking"}]};
  assert.ok(sourceReviewCorrectionIssues(annotationBlocker,annotationReview).some(issue=>issue.code==="review_correction_cannot_accept"));
});
