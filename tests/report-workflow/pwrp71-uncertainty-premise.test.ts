import assert from "node:assert/strict";
import test from "node:test";
import type { JsonObject, ReportType } from "../../lib/question-engine/types.ts";
import { validateCurrentPwrp71Artifact } from "../../lib/server/reports/pwrp71-artifact.ts";
import { validatePwrp71ClaimGraph } from "../../lib/server/reports/pwrp71-claim-graph.ts";
import { FORMULATION_COMPILER } from "../../lib/server/reports/pwrp71-formulation-compiler.ts";
import { digest } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import { annotationRulesDigest, compileSourceAnnotation } from "../../lib/server/reports/pwrp71-source-annotation.ts";
import { sourceStagePrompt } from "../../lib/server/reports/pwrp71-source-prompts.ts";
import { acceptedSourceLayers, manuscript, sourceAnnotation, sourceFixture, type Row, type SourceFixture } from "./helpers/pwrp71-source-fixture.ts";

function uncertaintyComparison(value: SourceFixture, kind: "open_question" | "not_assessed") {
  const authored = sourceAnnotation(value);
  authored.name_registry = [];
  const premise = (authored.claims as Row[])[0];
  premise.kind = kind;
  premise.text = "Whether this pause changed the experience is not established.";
  premise.support_basis = ["model_formulation"];
  premise.remaining_uncertainty = ["The outcome of pausing is unknown."];
  const comparison = {...structuredClone(premise), id:"C2", kind:"supported_interpretation",
    text:"Noticing a pause and knowing its outcome are different things.", direct_evidence_ids:[],
    depends_on_claim_ids:["C1"], remaining_uncertainty:[]};
  const conclusion = {...structuredClone(comparison), id:"C3", depends_on_claim_ids:["C2"]};
  authored.claims = [premise, comparison, conclusion];
  authored.passage_links = [{anchor_id:"paragraph-1",claim_ids:["C3"]}];
  return authored;
}

function compile(value: SourceFixture, authored: JsonObject, acceptedLayers: Record<string,JsonObject> = {}) {
  return compileSourceAnnotation({reportType:value.request.binding.report_type, manuscript, authored,
    attemptId:"uncertainty-annotation",authorAttemptId:"uncertainty-author",packet:value.packet,source:value.reportSource,
    annotationRulesSha256:annotationRulesDigest(value.reportSource,value.request.binding.report_type),acceptedLayers});
}

test("all five lenses preserve an authored open premise and transitive source leaves without changing prose",async()=>{
  const layers = await acceptedSourceLayers();
  for(const reportType of ["MAP","IFS","PV","ATT","SYNTHESIS"] as ReportType[]) {
    const acceptedLayers = reportType === "SYNTHESIS" ? layers : {};
    const value = await sourceFixture(reportType,acceptedLayers);
    for(const kind of ["open_question","not_assessed"] as const) {
      const authored = uncertaintyComparison(value,kind), before=structuredClone(authored);
      const result=compile(value,authored,acceptedLayers);
      assert.equal(result.ok,true,reportType+":"+kind+":"+JSON.stringify(result.issues));
      assert.deepEqual(authored,before,"compilation must not repair authored meaning by deleting a dependency");
      if(!result.ok) continue;
      assert.equal(result.value.draft.manuscript,manuscript);
      const claims=result.value.draft.claims as Row[];
      assert.deepEqual(claims[1].depends_on_claim_ids,["C1"]);
      assert.deepEqual(claims[2].depends_on_claim_ids,["C2"]);
      assert.deepEqual(claims[2].evidence_ids,[value.observationId]);
      assert.equal(claims[0].kind,kind,"structural admission is not promotion of an uncertain proposition");
    }
  }
});

test("open dependencies retain cycle, reference and evidence/counterevidence closure refusals",async()=>{
  const value=await sourceFixture();
  const authored=uncertaintyComparison(value,"not_assessed");
  const result=compile(value,authored);assert.equal(result.ok,true,JSON.stringify(result.issues));if(!result.ok)return;
  const check=(change:(draft:Row)=>void,code:string)=>{
    const draft=structuredClone(result.value.draft) as Row;change(draft);
    const issues:{code:string;path:string;message:string}[]=[];
    validatePwrp71ClaimGraph(draft,value.packet,issues);
    assert.ok(issues.some(issue=>issue.code===code),JSON.stringify(issues));
  };
  check(draft=>{draft.claims[0].depends_on_claim_ids=["C3"];},"claim_cycle");
  check(draft=>{draft.claims[1].depends_on_claim_ids=["missing"];},"claim_dependency");
  check(draft=>{draft.claims[2].evidence_ids=[];},"claim_leaf_evidence");
  check(draft=>{draft.claims[0].counterevidence_ids=[value.observationId];},"claim_leaf_evidence");
});

test("a rehashed artifact cannot retain the old generic-kind rule binding",async()=>{
  const value=await sourceFixture("IFS"),source=value.reportSource;
  const result=compile(value,uncertaintyComparison(value,"open_question"));
  assert.equal(result.ok,true,JSON.stringify(result.issues));if(!result.ok)return;
  const stale=structuredClone(result.value) as Row;
  stale.source_annotation.binding.annotation_rules_sha256=digest({contract:"PWRP-SOURCE-ANNOTATION-2",compiler:FORMULATION_COMPILER,
    claim_graph:"pwrp71-claim-graph-source-4-distinct-event-recurrence",projection:"relationship-premise-closure-1",report_type:"IFS",
    prompt:sourceStagePrompt(source,"IFS","annotation"),schema:source.schemas.reportFormulation});
  const {content_sha256: _oldAnnotation,...annotationPayload}=stale.source_annotation;
  stale.source_annotation.content_sha256=digest(annotationPayload);
  stale.draft.source_annotation_sha256=stale.source_annotation.content_sha256;
  stale.report_id="pwrp71_"+digest({report_release:stale.draft.report_release,release_id:stale.draft.release_id,snapshot_id:stale.draft.snapshot_id,
    report_type:stale.draft.report_type,evidence_sha256:stale.draft.evidence_sha256,draft:stale.draft}).slice(0,28);
  const {digests: _oldArtifact,...artifactPayload}=stale;
  stale.digests={...stale.digests,artifact_sha256:digest(artifactPayload)};
  const checked=validateCurrentPwrp71Artifact({value:stale,reportType:"IFS",packet:value.packet,source,snapshotId:String(value.packet.snapshot_id)});
  assert.equal(checked.ok,false);
  assert.ok(checked.issues.some(issue=>issue.code==="annotation_rules_binding"),JSON.stringify(checked.issues));
});
