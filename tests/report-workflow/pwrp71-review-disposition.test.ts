import assert from "node:assert/strict";
import test from "node:test";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import type { OpenRouterGenerationRequest } from "../../lib/server/openrouter/types.ts";
import { generateCanonicalReport } from "../../lib/server/reports/generator.ts";
import { prepareSourceReview, sourceReviewCorrectionIssues, validateSourceReview } from "../../lib/server/reports/pwrp71-source-review.ts";
import type { Pwrp71ReportArtifact } from "../../lib/server/reports/pwrp71-validation.ts";
import { acceptedSourceLayers, sourceAcceptance, sourceFixture, sourceOptions, sourceProvider } from "./helpers/pwrp71-source-fixture.ts";

function precisionNote(evidenceId: string): JsonObject {
  return {id:"precision-1",disposition:"precision_note",category:"fidelity",owner:"manuscript",
    anchor_ids:["paragraph-1"],evidence_ids:[evidenceId],problem:"The local wording narrows the reported alternative.",
    reader_impact:"The particular description is narrower, while the paragraph's central distinction remains supported.",
    requested_change:"Retain both reported alternatives in this reference."};
}

test("all five source pipelines retain grounded precision notes without another author call",async()=>{
  const layers=await acceptedSourceLayers();
  for(const type of ["MAP","IFS","PV","ATT","SYNTHESIS"] as const){
    const value=await sourceFixture(type,type==="SYNTHESIS"?layers:undefined);
    const note={...precisionNote(value.observationId),...(type==="SYNTHESIS"?{layer_references:[]}: {})};
    const review={...sourceAcceptance,issues:[note]};
    const requests:OpenRouterGenerationRequest[]=[];
    const receipts:JsonObject[]=[];
    const result=await generateCanonicalReport(sourceOptions(value,sourceProvider(value,request=>
      request.schemaName.includes("_source_review_")?review:undefined,request=>{requests.push(request);}),
      {onPwrp71Event:event=>{if(event.type==="review_receipt")receipts.push(event.receipt);}}));
    assert.equal(result.ok,true,`${type}: ${JSON.stringify(result)}`);
    assert.equal(requests.length,3,type);
    assert.equal(requests.filter(request=>request.schemaName.includes("_manuscript_")).length,1,type);
    assert.deepEqual((receipts[0].review as JsonObject).issues,[note],"the note remains bound and visible in the saved review");
  }
});

test("precision notes require manuscript fidelity, a current source reference and an exact passage",async()=>{
  const value=await sourceFixture("IFS");
  const generated=await generateCanonicalReport(sourceOptions(value,sourceProvider(value)));
  assert.equal(generated.ok,true);if(!generated.ok)return;
  const artifact=generated.value.artifact as Pwrp71ReportArtifact;
  const note=precisionNote(value.observationId);
  const validate=(issue:JsonObject)=>validateSourceReview({artifact,packet:value.packet,source:value.reportSource,
    value:prepareSourceReview({...sourceAcceptance,issues:[issue]},artifact,value.packet,value.reportSource)});
  assert.equal(validate(note).ok,true);
  for(const [category,owner]of [["prose","manuscript"],["omission","manuscript"],["annotation","annotation"],["source_invalid","source"]]){
    assert.ok(validate({...note,category,owner}).issues.some(issue=>issue.code==="review_precision_scope"));
  }
  assert.ok(validate({...note,evidence_ids:[]}).issues.some(issue=>issue.code==="review_precision_evidence"));
  assert.ok(validate({...note,evidence_ids:["missing"]}).issues.some(issue=>issue.code==="review_reference"));
  assert.ok(validate({...note,anchor_ids:[]}).issues.some(issue=>issue.code==="review_passage_required"));
  assert.ok(validate({...note,disposition:"blocking"}).issues.some(issue=>issue.code==="review_route"),"a blocking finding cannot accompany acceptance");
  const {disposition:_oldContract,...withoutDisposition}=note;
  assert.ok(validate(withoutDisposition).issues.some(issue=>issue.code==="review_schema"),"old findings cannot silently acquire nonblocking authority");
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
  assert.ok(sourceReviewCorrectionIssues({...noteReview,quality_assessment:{...sourceAcceptance.quality_assessment as JsonObject,prose:"revise"}},noteReview)
    .some(issue=>issue.path==="$.quality_assessment.prose"));
});
