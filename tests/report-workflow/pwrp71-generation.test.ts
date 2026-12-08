import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import type { JsonObject, ReportType } from "../../lib/question-engine/types.ts";
import type { OpenRouterGenerationRequest, ProviderPrivacyIdentityContext } from "../../lib/server/openrouter/types.ts";
import { generateCanonicalReport } from "../../lib/server/reports/generator.ts";
import { sourceStagePrompt } from "../../lib/server/reports/pwrp71-source-prompts.ts";
import { validatePwrp71Review } from "../../lib/server/reports/pwrp71-review.ts";
import type { Pwrp71ReportArtifact } from "../../lib/server/reports/pwrp71-validation.ts";
import { FileQualificationAttemptStore, JournaledPwrp71Transport } from "../../lib/server/reports/qualification/attempt-store.ts";
import { maximumQuotedCallCostMicros } from "../../lib/server/openrouter/qualification-budget.ts";
import { REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT } from "../../lib/server/openrouter/privacy-boundary.ts";
import { acceptedSourceLayers, manuscript, requestData, sourceAcceptance, sourceFixture, sourceOptions, sourceProvider, sourceUsage } from "./helpers/pwrp71-source-fixture.ts";

test("every current lens dispatches only manuscript, annotation and full source review", async () => {
  const layers = await acceptedSourceLayers();
  for (const reportType of ["MAP", "IFS", "PV", "ATT", "SYNTHESIS"] as ReportType[]) {
    const value = await sourceFixture(reportType, reportType === "SYNTHESIS" ? layers : undefined);
    const requests: OpenRouterGenerationRequest[] = [];
    const identities: Array<ProviderPrivacyIdentityContext | undefined> = [];
    const identity: ProviderPrivacyIdentityContext = {identityInventoryReviewed: true, accountIds: ["local-account-123"], emails: ["local@example.test"]};
    const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, undefined, (request, context) => {
      requests.push(request); identities.push(context);
    }), {privacyIdentityContext: identity}));
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) continue;
    assert.deepEqual(requests.map(request => request.schemaName), ["manuscript", "annotation", "source_review"].map(stage => "patternwork_" + reportType.toLowerCase() + "_pwrp71_" + stage + "_2"));
    assert.deepEqual(requests.map(request => request.system), ["manuscript", "annotation", "source_review"].map(stage => sourceStagePrompt(value.reportSource, reportType, stage as any)));
    assert.deepEqual(identities, requests.map(() => identity));
    assert.doesNotMatch(JSON.stringify(requests), /local-account-123|local@example\.test/u);
    const writer = requestData(requests[0]);
    assert.ok(writer.source_record.situations[0].answers[0].question);
    assert.equal(writer.source, undefined);
    assert.equal(writer.formulation, undefined);
    assert.equal(writer.annotation, undefined);
    assert.ok(requestData(requests[1]).source.authored_question_context);
    assert.ok(requestData(requests[2]).source.authored_question_context);
    assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript, manuscript);
    assert.equal(result.value.artifact.formulation, undefined);
    assert.equal(result.value.artifact.presentation, undefined);
  }
});

test("a length finish reason stops immediately without correction or escalation", async () => {
  const value = await sourceFixture(); let calls = 0;
  const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, undefined, () => {calls++;}, sourceUsage, "length")));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.failure.code, "incomplete_manuscript");
  assert.equal(calls, 1);
});

test("unresolved authored question context fails before transport", async () => {
  const value = await sourceFixture(); let calls = 0;
  const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, undefined, () => {calls++;}), {
    pwrp71: {...sourceOptions(value, sourceProvider(value)).pwrp71!, questionSource: {...value.questionSource, sourceManifestSha256: "0".repeat(64)} as typeof value.questionSource},
  }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.failure.code, "pwrp71_question_context_binding");
  assert.equal(calls, 0);
});

test("article repair regenerates annotation and review and invalidates the previous review", async () => {
  const value = await sourceFixture(); const requests: OpenRouterGenerationRequest[] = []; const receipts: JsonObject[] = [];
  let manuscripts = 0, reviews = 0;
  const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, (request): JsonObject | undefined => {
    if (request.schemaName.includes("_manuscript_")) return {manuscript: ++manuscripts === 1 ? manuscript : manuscript.replace("the response", "this response")};
    if (request.schemaName.includes("_source_review_") && ++reviews === 1) return {...sourceAcceptance, verdict: "revise", revision_target: "manuscript",
      issues: [{id:"issue-1",disposition:"blocking",category:"prose",owner:"manuscript",anchor_ids:["paragraph-1"],evidence_ids:[],problem:"A local wording issue.",reader_impact:"The reference is difficult to follow.",requested_change:"Clarify the response reference."}],
      quality_assessment:{source_fidelity:"adequate",richness:"adequate",prose:"revise"}};
  }, request => {requests.push(request);}), {onPwrp71Event: event => {if(event.type === "review_receipt") receipts.push(event.receipt);}}));
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;
  assert.equal(requests.length, 6);
  const repair = requestData(requests[3]);
  assert.equal(repair.previous_manuscript, manuscript);
  assert.ok(repair.repair.problems[0].reader_impact);
  assert.equal(repair.annotation, undefined);
  assert.equal(repair.formulation, undefined);
  assert.equal(requestData(requests[4]).manuscript, (result.value.artifact as Pwrp71ReportArtifact).draft.manuscript);
  assert.ok(requests[5].idempotencyKey.includes(":review_after_repair:"));
  const old = validatePwrp71Review({value:receipts[0].review,artifact:result.value.artifact as any,packet:value.packet,source:value.reportSource});
  assert.equal(old.ok, false);
  assert.ok(old.issues.some(issue => issue.code === "review_binding"));
});

test("journal aggregate budget blocks the next source stage and preserves completed attempts", async () => {
  const value = await sourceFixture();
  const root = path.join(process.cwd(), ".codex-temp"); await mkdir(root, {recursive:true});
  const directory = await mkdtemp(path.join(root, "v105-source-budget-"));
  try {
    const requests: OpenRouterGenerationRequest[] = [];
    const options = sourceOptions(value, sourceProvider(value));
    const policy = options.modelPolicy.MAP;
    const quote = maximumQuotedCallCostMicros({model:policy.model,reasoningEffort:policy.reasoningEffort,
      system:value.request.system,prompt:"budget bound sample",schemaName:"budget_test",schema:value.request.response_schema,
      maxOutputTokens:policy.maxOutputTokens,idempotencyKey:"budget-bound-sample"});
    const store = new FileQualificationAttemptStore(directory);
    const transport = new JournaledPwrp71Transport({store, transport:sourceProvider(value, undefined, request => {requests.push(request);}, {...sourceUsage,costMicros:quote}),
      maxCallCostMicros:quote, aggregateCostCapMicros:quote, usageStatus:"reported", privacyIdentityContext:REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT});
    const result = await generateCanonicalReport({...options,provider:transport,costCapMicros:quote});
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.failure.code, "cost_cap_exceeded");
    assert.equal(requests.length, 1);
    const records = await store.list();
    assert.equal(records.length, 1);
    assert.equal(records[0].status, "completed");
    assert.equal(records[0].usage?.costMicros, quote);
  } finally {await rm(directory,{recursive:true,force:true});}
});
