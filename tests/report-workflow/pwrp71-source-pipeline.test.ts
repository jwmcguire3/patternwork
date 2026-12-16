import assert from "node:assert/strict";
import test from "node:test";
import { PWQE51_RELEASE_IDENTITY } from "../../lib/question-engine/pwqe51-source.ts";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import { digest } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import { runSourceAuthoredReport, type SourceCallMode, type SourceResponse, type SourceStage } from "../../lib/server/reports/pwrp71-source-pipeline.ts";
import { loadPwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";

const original = "# A moment at work\r\n\r\n## Time to pause\r\n\r\nYou called this the Pause.\r\n";
const revised = original.replace("You called this", "We can call this");
const label = { name_id: "label-1", name: "Pause", entity_kind: "ifs_part", role: "protective_part", author_generated: true, supporting_claim_ids: ["claim-1"] };
const annotation = {
  claims: [{ id: "claim-1", text: "There was room for a pause.", kind: "reported", constructs: [], scope: { level: "occurrence", description: "In this work situation." },
    direct_evidence_ids: ["obs-1"], direct_counterevidence_ids: [], sequence_edge_ids: [], depends_on_claim_ids: [],
    support_basis: ["direct_report"], rationale: "A direct answer about that moment.", remaining_uncertainty: [] }],
  name_registry: [label], relationships: [], exile_assessments: [], passage_links: [{ anchor_id: "paragraph-1", claim_ids: ["claim-1"] }],
};
const accepted = { proposed_manuscript: null, verdict: "accept", revision_target: "none", issues: [], summary: "Ready.", quality_assessment: { source_fidelity: "adequate", richness: "adequate", prose: "adequate" } };
const problem = { id: "issue-1", disposition: "blocking", category: "fidelity", owner: "manuscript", anchor_ids: ["paragraph-1"], evidence_ids: ["obs-1"],
  problem: "The wording attributes the label to the person.", reader_impact: "It changes who coined the label.", requested_change: "Present it as a portrait label." };
const reviseManuscript = { ...accepted, verdict: "revise", revision_target: "manuscript", issues: [problem], quality_assessment: { ...accepted.quality_assessment, source_fidelity: "revise" } };
const reviseAnnotation = { ...accepted, verdict: "revise", revision_target: "annotation", issues: [{ ...problem, category: "annotation", owner: "annotation",
  problem: "The graph misattributes the label.", reader_impact: "Later reporting could repeat the mistake.", requested_change: "Correct the attribution." }] };

async function execute(outputs: unknown[], settings: { semanticRevisionLimit?: unknown; recordedCorrection?: boolean } = {}) {
  const loaded = await loadPwrp71SourcePackage();
  const source = Object.hasOwn(settings, "semanticRevisionLimit") ? {
    ...loaded, policy: {...loaded.policy, source_pipeline: {
      ...loaded.policy.source_pipeline, semantic_revision_limit: settings.semanticRevisionLimit as 1 | 2,
    }},
  } : loaded;
  const body = {
    format: "patternwork-router-evidence-v1", release_id: PWQE51_RELEASE_IDENTITY.questionRelease, snapshot_id: "snapshot-a", packet_id: "packet-a",
    source_binding: { question_release: PWQE51_RELEASE_IDENTITY.questionRelease, runtime_version: PWQE51_RELEASE_IDENTITY.routerVersion, source_sha256: PWQE51_RELEASE_IDENTITY.sourceSha256 },
    superseded_response_ids: [], invalidated_response_ids: [],
    observations: [{ id: "obs-1", response_id: "response-1", item_id: "D65", option_id: "D65.a", occurrence_id: "occ-1", step_id: "step-1", basis: "actual_recalled", person_id: null }],
    episodes: [{ id: "occ-1", basis: "actual_recalled", context: "work", distinct_from: [] }],
    steps: [{ id: "step-row-1", occurrence_id: "occ-1", step_id: "step-1", observation_ids: ["obs-1"] }],
    sequence_edges: [], target_resolutions: [], structural_evidence_summaries: [], missingness: [{ status: "unanswered" }], corrections: [],
    referent_scopes: [], administration_provenance: [{ id: "admin-1", live_response_id: "response-1" }],
  } satisfies JsonObject;
  const packet = { ...body, content_sha256: digest(body) };
  const canonicalSource = { ...packet, authored_question_context: { observations: [{ evidence_id: "obs-1", occurrence_id: "occ-1", capture: "self_stance", prompt: "What was your stance?", option_text: "I paused." }] } };
  const sourceRecord = { situations: [{ answers: [{ question: "What was your stance?", answer: "I paused." }] }] };
  const calls: { stage: SourceStage; mode: SourceCallMode; data: JsonObject }[] = [];
  const saved: string[] = [];
  const diagnostics: string[][] = [];
  const repairs: {id: string; target: string; count: number}[] = [];
  const result = await runSourceAuthoredReport({ reportType: "IFS", packet, source, canonicalSource, sourceRecord,
    privacyIdentityContext: { respondentNames: ["Private Surname"] },
    recordedAnnotationCorrection: id => settings.recordedCorrection && id === "attempt-2"
      ? [{ code: "historical", path: "$.claims", message: "Original issue." }] : undefined,
    call: async (stage, data, mode) => {
      calls.push({ stage, data: structuredClone(data), mode });
      const attemptId = `attempt-${calls.length}`;
      assert.ok(outputs.length >= calls.length, "Unexpected provider call.");
      const item = outputs[calls.length - 1];
      data.source_record = { tampered: true }; // Callback receives an isolated request snapshot.
      if (item && typeof item === "object" && "finishReason" in item) return { ...item, attemptId } as SourceResponse;
      return { ok: true, output: item, finishReason: "stop", attemptId };
    },
    onAnnotation: (artifact, id) => { saved.push(`annotation:${id}`); artifact.draft.manuscript = "tampered"; },
    onReview: (receipt, id) => { saved.push(`${receipt.verdict}:${id}`); receipt.review.issues = []; },
    onDiagnostics: (_stage, _id, issues) => { diagnostics.push(issues.map(row => row.code)); },
    onRepair: (id, target, count) => { repairs.push({id, target, count}); },
  });
  return { result, calls, saved, canonicalSource, sourceRecord, diagnostics, repairs };
}

test("a newly admissible original never displaces the corrected annotation the reviewer saw", async () => {
  const corrected = structuredClone(annotation);
  corrected.claims[0].rationale = "Previously corrected claim.";
  const replay = await execute([{ manuscript: original }, annotation, corrected, accepted], { recordedCorrection: true });
  assert.equal(replay.result.ok, true);
  assert.deepEqual(replay.saved, ["annotation:attempt-3", "accept:attempt-4"]);
  assert.deepEqual((replay.calls[2].data.format_correction as JsonObject).validation_issues,
    [{ code: "historical", path: "$.claims", message: "Original issue." }]);
  const reviewed = (replay.calls[3].data.annotation as JsonObject).claims as JsonObject[];
  assert.equal(reviewed[0].rationale, corrected.claims[0].rationale);
  const rejected = await execute([{ manuscript: original }, annotation, { ...corrected, claims: [] }], { recordedCorrection: true });
  assert.equal(rejected.result.ok, false);
  assert.deepEqual(rejected.saved, []);
});

test("private occurrence references do not cause an extra annotation repair", async () => {
  const privateAnnotation = structuredClone(annotation);
  privateAnnotation.claims[0].scope.description = "The response in occ-1.";
  privateAnnotation.claims[0].rationale = "Direct support from occ-1.";
  const { result, calls } = await execute([{ manuscript: original }, privateAnnotation, accepted]);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(calls.map(call => call.stage), ["manuscript", "annotation", "source_review"]);
  if (result.ok) {
    assert.equal(result.artifact.draft.manuscript, original);
    assert.doesNotMatch(result.artifact.report_markdown, /occ-1/u);
  }
});

test("source-first IFS accepts in three calls with exact prose and private annotation", async () => {
  const { result, calls, saved, sourceRecord, canonicalSource } = await execute([{ manuscript: original }, annotation, accepted]);
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;
  assert.deepEqual(calls.map(call => call.stage), ["manuscript", "annotation", "source_review"]);
  assert.deepEqual(calls[0].data, { source_record: sourceRecord });
  assert.deepEqual(calls[1].data.source, canonicalSource);
  assert.deepEqual(calls[2].data.source, canonicalSource);
  assert.equal(calls[1].data.manuscript, original);
  assert.equal(calls[2].data.manuscript, original);
  assert.equal(result.artifact.draft.manuscript, original);
  const metadata = calls[2].data.annotation as JsonObject;
  assert.equal(metadata.name_registry, undefined);
  assert.equal((metadata.label_registry as JsonObject[])[0].label, "Pause");
  assert.deepEqual(saved, ["annotation:attempt-2", "accept:attempt-3"]);
});

test("structural admission of an open premise cannot bypass a rejecting semantic review", async () => {
  const unsupported = original.replace("You called this the Pause.", "You paused to hide your shame from others.");
  const stillUnsupported = unsupported.replace("hide your shame", "conceal your shame");
  const open = {...annotation.claims[0], kind:"open_question", text:"Why the person paused is unknown.",
    support_basis:["model_formulation"], remaining_uncertainty:["No motive was reported."]};
  const assertion = {...annotation.claims[0],id:"claim-2",kind:"supported_interpretation",text:"The pause concealed shame.",
    direct_evidence_ids:[],depends_on_claim_ids:["claim-1"],support_basis:["model_formulation"]};
  const authored = {...annotation,claims:[open,assertion],name_registry:[],
    passage_links:[{anchor_id:"paragraph-1",claim_ids:["claim-2"]}]};
  const rejection={...reviseManuscript,issues:[{...problem,problem:"The source reports a pause without a shame motive.",
    reader_impact:"The invented motive turns unknown experience into an explanation about concealment.",
    requested_change:"Remove the unsupported shame motive."}]};
  const {result,calls,saved,diagnostics}=await execute([
    {manuscript:unsupported},authored,rejection,{manuscript:stillUnsupported},authored,rejection,
  ],{semanticRevisionLimit:1});
  assert.deepEqual(calls.map(call=>call.stage),["manuscript","annotation","source_review","manuscript","annotation","source_review"]);
  assert.deepEqual(diagnostics,Array.from({length:6},()=>[]),"every stage validates and the graph reaches semantic review routing");
  assert.deepEqual(saved,["annotation:attempt-2","revise:attempt-3","annotation:attempt-5","revise:attempt-6"]);
  assert.equal(result.ok,false);
  if(!result.ok)assert.equal(result.code,"semantic_repair_limit");
});

test("annotation-only repair preserves exact prose and requires fresh source review", async () => {
  const fixed = { ...annotation, claims: [{ ...annotation.claims[0], rationale: "The label comes from the manuscript." }] };
  const { result, calls, saved } = await execute([{ manuscript: original }, annotation, reviseAnnotation, fixed, accepted]);
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;
  assert.deepEqual(calls.map(call => [call.stage, call.mode]), [["manuscript", "initial"], ["annotation", "initial"], ["source_review", "initial"], ["annotation", "semantic_repair"], ["source_review", "review_after_repair"]]);
  assert.equal(calls[3].data.manuscript, original);
  assert.equal(calls[4].data.manuscript, original);
  assert.equal(result.artifact.draft.manuscript, original);
  assert.deepEqual(saved, ["annotation:attempt-2", "revise:attempt-3", "annotation:attempt-4", "accept:attempt-5"]);
});

test("an existing manuscript repair carries precision notes but counts only blockers", async () => {
  const note={...problem,id:"precision-1",disposition:"precision_note",problem:"A local reference narrows the reported alternative.",
    reader_impact:"The specific description is narrower while the supported distinction remains intact.",requested_change:"Retain both alternatives."};
  const mixed={...reviseManuscript,issues:[note,problem]};
  const {result,calls,repairs}=await execute([{manuscript:original},annotation,mixed,{manuscript:revised},annotation,accepted]);
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.deepEqual(repairs,[{id:"attempt-3",target:"manuscript",count:1}]);
  const brief=(calls[3].data.repair as JsonObject).problems as JsonObject[];
  assert.deepEqual(brief.map(row=>row.requested_change),[note.requested_change,problem.requested_change]);
  assert.ok(brief.every(row=>row.disposition===undefined),"private disposition bookkeeping does not enter the author handoff");
});

test("a precision note does not steal an annotation repair or leak into its instructions",async()=>{
  const note={...problem,id:"precision-1",disposition:"precision_note"};
  const mixed={...reviseAnnotation,issues:[note,...reviseAnnotation.issues]};
  const fixed={...annotation,claims:[{...annotation.claims[0],rationale:"The label comes from the manuscript."}]};
  const {result,calls,repairs}=await execute([{manuscript:original},annotation,mixed,fixed,{...accepted,issues:[note]}]);
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.deepEqual(repairs,[{id:"attempt-3",target:"annotation",count:1}]);
  assert.deepEqual((calls[3].data.repair as JsonObject).issues,reviseAnnotation.issues);
  assert.deepEqual(calls.map(call=>call.stage),["manuscript","annotation","source_review","annotation","source_review"]);
  if(result.ok)assert.deepEqual(result.receipt.review.issues,[note]);
});

test("manuscript repair receives a reader brief then produces fresh annotation and review", async () => {
  const mixed = { ...reviseManuscript, issues: [problem, { ...reviseAnnotation.issues[0], id: "issue-2" }] };
  const { result, calls, sourceRecord } = await execute([{ manuscript: original }, annotation, mixed, { manuscript: revised }, annotation, accepted]);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(calls.map(call => call.stage), ["manuscript", "annotation", "source_review", "manuscript", "annotation", "source_review"]);
  assert.deepEqual(calls[3].data, { source_record: sourceRecord, previous_manuscript: original, repair: { problems: [{
    passages: ["You called this the Pause."], problem: problem.problem, reader_impact: problem.reader_impact, requested_change: problem.requested_change,
    answer_excerpts: [{ question: "What was your stance?", answer: "I paused.", context: "work", basis: "actual_recalled", kind: "self_stance" }],
  }] } });
  assert.equal(calls[4].data.manuscript, revised);
  assert.equal(calls[5].data.manuscript, revised);
});

test("the pinned one-repair policy still bounds repair when selected", async () => {
  const { result, calls, repairs } = await execute([{ manuscript: original }, annotation, reviseManuscript, { manuscript: revised }, annotation, reviseAnnotation], {semanticRevisionLimit: 1});
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "semantic_repair_limit");
  assert.equal(calls.length, 6);
  assert.equal(repairs.length, 1);
});

test("a new finding after the first repair gets a second manuscript repair and fresh review", async () => {
  const first = original + "\r\nA pause can leave space.\r\n";
  const second = first.replace("You called this", "We can call this");
  const third = second.replace("A pause can leave space.", "There can be room to pause.");
  // Review-local IDs can repeat for a different issue, including an untouched passage.
  const laterProblem = {...problem, anchor_ids: ["paragraph-2"], problem: "The wording overstates what follows from pausing.", reader_impact: "The effect could be mistaken for an established outcome.", requested_change: "Present the possibility without asserting an outcome."};
  const laterReview = {...reviseManuscript, issues: [laterProblem]};
  const {result, calls, repairs, saved} = await execute([
    {manuscript: first}, annotation, reviseManuscript,
    {manuscript: second}, annotation, laterReview,
    {manuscript: third}, annotation, accepted,
  ]);
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;
  assert.equal(calls.length, 9);
  assert.deepEqual(repairs, [{id: "attempt-3", target: "manuscript", count: 1}, {id: "attempt-6", target: "manuscript", count: 1}]);
  assert.equal(calls[6].data.previous_manuscript, second);
  assert.deepEqual((calls[6].data.repair as JsonObject).problems, [{
    passages: ["A pause can leave space."], problem: laterProblem.problem, reader_impact: laterProblem.reader_impact, requested_change: laterProblem.requested_change,
    answer_excerpts: [{question: "What was your stance?", answer: "I paused.", context: "work", basis: "actual_recalled", kind: "self_stance"}],
  }]);
  assert.equal(calls[7].data.manuscript, third);
  assert.equal(calls[8].data.manuscript, third);
  assert.equal(calls[8].mode, "review_after_repair");
  assert.equal(result.artifact.draft.manuscript, third);
  assert.equal(saved.at(-1), "accept:attempt-9");
});

test("a third rejection stops with the latest problem and no third repair", async () => {
  const third = revised.replace("We can call this", "This portrait calls this");
  const lastProblem = {...problem, problem: "A further source issue remains."};
  const {result, calls, repairs} = await execute([
    {manuscript: original}, annotation, reviseManuscript,
    {manuscript: revised}, annotation, reviseManuscript,
    {manuscript: third}, annotation, {...reviseManuscript, issues: [lastProblem]},
  ]);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, "semantic_repair_limit");
    assert.equal(result.issues[0].message, lastProblem.problem);
  }
  assert.equal(calls.length, 9);
  assert.equal(repairs.length, 2);
});

test("a second annotation repair keeps the latest revised manuscript", async () => {
  const fixed = {...annotation, claims: [{...annotation.claims[0], rationale: "The portrait supplies this label."}]};
  const {result, calls, repairs} = await execute([
    {manuscript: original}, annotation, reviseManuscript,
    {manuscript: revised}, annotation, reviseAnnotation,
    fixed, accepted,
  ]);
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;
  assert.deepEqual(repairs.map(repair => repair.target), ["manuscript", "annotation"]);
  assert.equal(calls.length, 8);
  assert.equal(calls[6].stage, "annotation");
  assert.equal(calls[6].data.manuscript, revised);
  assert.equal(calls[7].data.manuscript, revised);
  assert.equal(result.artifact.draft.manuscript, revised);
});

test("unchanged repairs and unsupported repair limits stop without further calls", async () => {
  for (const [outputs, code, count] of [
    [[{manuscript: original}, annotation, reviseManuscript, {manuscript: original}], "manuscript_unchanged", 4],
    [[{manuscript: original}, annotation, reviseAnnotation, annotation], "annotation_unchanged", 4],
    [[{manuscript: original}, annotation, reviseManuscript, {manuscript: revised}, annotation, reviseManuscript, {manuscript: revised}], "manuscript_unchanged", 7],
  ] as const) {
    const {result, calls} = await execute([...outputs]);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, code);
    assert.equal(calls.length, count);
  }
  for (const limit of [undefined, 0, 3, 1.5, "2"]) {
    const {result, calls} = await execute([], {semanticRevisionLimit: limit});
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "source_repair_policy");
    assert.equal(calls.length, 0);
  }
});

test("incomplete, provider failure, raw privacy and source-invalid responses terminate without correction", async () => {
  for (const [outputs, code, count] of [
    [[{ ok: true, output: { manuscript: original }, finishReason: "length" }], "incomplete_manuscript", 1],
    [[{ ok: false, kind: "provider_error", finishReason: null, message: "Failed." }], "provider_error", 1],
    [[{ manuscript: original, unknown: { email: "private@example.test" } }], "respondent_privacy", 1],
    [[{ manuscript: original }, { ...annotation, name_registry: [{ ...label, name: "Private Surname" }] }], "respondent_privacy", 2],
    [[{ manuscript: original }, annotation, { verdict: "invalid_input" }], "source_invalid", 3],
  ] as const) {
    const { result, calls } = await execute([...outputs]);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, code);
    assert.equal(calls.length, count);
  }
});

test("review format correction preserves criticism on the unchanged candidate", async () => {
  const bad = { ...reviseManuscript, issues: [{ ...problem, anchor_ids: ["unknown"] }] };
  const { result, calls, diagnostics } = await execute([{ manuscript: original }, annotation, bad, accepted]);
  assert.equal(result.ok, false);
  assert.equal(calls.length, 4);
  assert.equal(calls[3].mode, "format_correction");
  const { format_correction, ...sameInputs } = calls[3].data;
  assert.deepEqual(sameInputs, calls[2].data);
  assert.deepEqual((format_correction as JsonObject).previous_output, bad);
  assert.ok(diagnostics.at(-1)?.includes("review_correction_cannot_accept"));
  const repaired = await execute([{ manuscript: original }, annotation, bad, reviseManuscript, { manuscript: revised }, annotation, accepted]);
  assert.equal(repaired.result.ok, true, JSON.stringify(repaired.result));
});

const conflicted = {
  ...accepted, proposed_manuscript: "Never copy this proposal into the article.",
  issues: [{ ...problem, disposition: "correction" }, { ...problem, id: "note", disposition: "precision_note" }],
  quality_assessment: reviseManuscript.quality_assessment,
};

test("a contradictory acceptance can supply original corrections but cannot approve a report", async () => {
  for (const second of [accepted, conflicted]) {
    const { result, saved, diagnostics, repairs, calls } = await execute([
      { manuscript: original }, annotation, conflicted, second, { manuscript: revised }, annotation, accepted,
    ], { semanticRevisionLimit: 1 });
    assert.deepEqual(diagnostics[2], ["review_accept_with_criticism"]);
    assert.ok(diagnostics[3].includes("review_correction_cannot_accept"));
    assert.deepEqual(repairs, [{ id: "attempt-3", target: "manuscript", count: 1 }]);
    assert.deepEqual(saved, ["annotation:attempt-2", "annotation:attempt-6", "accept:attempt-7"]);
    assert.deepEqual(calls.map(call => call.mode), ["initial", "initial", "initial", "format_correction", "semantic_repair", "initial", "review_after_repair"]);
    assert.equal(calls[4].data.previous_manuscript, original);
    const brief = (calls[4].data.repair as JsonObject).problems as JsonObject[];
    assert.deepEqual(brief.map(row => row.problem), [problem.problem]);
    assert.doesNotMatch(JSON.stringify(calls[4].data), /Never copy/u);
    assert.equal(result.ok && result.artifact.draft.manuscript, revised);
  }
});

test("after a repair an exact grade correction preserves the accepted article unless the new edition wins", async () => {
  const proposed = revised.replace("We can call", "You might call");
  const initial = { ...conflicted, proposed_manuscript: proposed };
  const consistent = { ...initial, quality_assessment: accepted.quality_assessment };
  const { result, saved, calls } = await execute([{ manuscript: original }, annotation, reviseManuscript,
    { manuscript: revised }, annotation, initial, consistent, annotation, { ...accepted, preferred_version: "original" }]);
  assert.equal(result.ok && result.artifact.draft.manuscript, revised);
  assert.deepEqual(saved, ["annotation:attempt-2", "revise:attempt-3", "annotation:attempt-5", "accept:attempt-7", "annotation:attempt-8", "accept:attempt-9"]);
  assert.equal(calls[8].data.manuscript, proposed);
  assert.equal((calls[8].data.comparison as JsonObject).original_manuscript, revised);
});

test("substantively changed criticism gets only the remaining ordinary revision slot", async () => {
  const final = revised.replace("We can call", "You might call");
  const { result, repairs, saved } = await execute([{ manuscript: original }, annotation, reviseManuscript,
    { manuscript: revised }, annotation, conflicted, accepted, { manuscript: final }, annotation, accepted]);
  assert.equal(result.ok && result.artifact.draft.manuscript, final);
  assert.deepEqual(repairs.map(row => row.id), ["attempt-3", "attempt-6"]);
  assert.deepEqual(saved.filter(row => row.startsWith("accept:")), ["accept:attempt-10"]);
});

test("reference correction can inform a new manuscript only with the entire original finding scope", async () => {
  const edit = { ...problem, disposition: "correction" };
  const badReference = { ...accepted, issues: [{ ...edit, evidence_ids: ["unresolved"] }] };
  const located = { ...conflicted, issues: [{ ...edit, requested_change: "Give the label as an idea." }] };
  const run = await execute([{ manuscript: original }, annotation, badReference, located, { manuscript: revised }, annotation, accepted]);
  assert.equal(run.result.ok, true);
  assert.deepEqual(run.repairs, [{ id: "attempt-4", target: "manuscript", count: 1 }]);
  assert.deepEqual(run.saved, ["annotation:attempt-2", "annotation:attempt-6", "accept:attempt-7"]);
  const brief = (run.calls[4].data.repair as JsonObject).problems as JsonObject[];
  assert.equal(brief[0].requested_change, located.issues[0].requested_change);
  assert.match(JSON.stringify(brief), /I paused/u);
  assert.doesNotMatch(JSON.stringify(brief), /unresolved|Never copy/u);
  for (const change of [{ id: "different" }, { anchor_ids: ["title"] }, { category: "richness" },
    { disposition: "precision_note" }, { evidence_ids: ["unresolved"] }]) {
    const stopped = await execute([{ manuscript: original }, annotation, badReference, { ...located, issues: [{ ...edit, ...change }] }]);
    assert.equal(stopped.result.ok, false);
    assert.deepEqual(stopped.repairs, []);
  }
});

test("a conflicted judgment cannot rescue invalid input, missing evidence, or exhausted repairs", async () => {
  const broken = { ...conflicted, issues: [{ ...problem, disposition: "correction", evidence_ids: ["stale"] }] };
  for (const [outputs, code, count] of [
    [[broken, accepted], "source_review_validation_failed", 0],
    [[conflicted, broken], "source_review_validation_failed", 0],
    [[conflicted, { verdict: "invalid_input" }], "source_invalid", 0],
    [[{ ...conflicted, issues: [conflicted.issues[1]] }, accepted], "source_review_validation_failed", 0],
    [[conflicted, accepted, { manuscript: original }], "manuscript_unchanged", 1],
    [[conflicted, accepted, { manuscript: revised }, annotation, reviseManuscript], "semantic_repair_limit", 1],
    [[conflicted, accepted, { manuscript: revised }, annotation, conflicted, accepted], "source_review_validation_failed", 1],
  ] as const) {
    const { result, saved, repairs } = await execute([{ manuscript: original }, annotation, ...outputs], { semanticRevisionLimit: 1 });
    assert.equal(!result.ok && result.code, code);
    assert.equal("manuscriptRepair" in result, false);
    assert.equal(repairs.length, count);
    assert.ok(!saved.some(entry => entry.startsWith("accept:")));
  }
});

test("review format correction cannot add, remove or change a proposed manuscript", async () => {
  const proposal = revised.replace("We can call this", "This portrait calls this");
  for (const [before, after] of [[null, proposal], [proposal, null], [proposal, proposal + "\nChanged."]] as const) {
    const bad = { ...reviseManuscript, proposed_manuscript: before, issues: [{ ...problem, anchor_ids: ["unknown"] }] };
    const { result, calls, diagnostics } = await execute([
      { manuscript: original }, annotation, bad, { ...reviseManuscript, proposed_manuscript: after },
    ]);
    assert.equal(result.ok, false);
    assert.equal(calls.length, 4);
    assert.ok(diagnostics.at(-1)?.includes("review_proposal_changed"));
  }
  for (const proposalValue of [null, proposal]) {
    const bad = { ...reviseManuscript, proposed_manuscript: proposalValue, issues: [{ ...problem, anchor_ids: ["unknown"] }] };
    const { result, calls } = await execute([
      { manuscript: original }, annotation, bad, { ...reviseManuscript, proposed_manuscript: proposalValue },
      { manuscript: revised }, annotation, accepted,
    ]);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(calls.length, 7);
  }
});

test("annotation correction uses the same manuscript and provider-safe labels", async () => {
  const bad = { ...annotation, passage_links: [{ anchor_id: "unknown", claim_ids: ["claim-1"] }] };
  const { result, calls } = await execute([{ manuscript: original }, bad, annotation, accepted]);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(calls[2].mode, "format_correction");
  assert.equal(calls[2].data.manuscript, original);
  const previous = (calls[2].data.format_correction as JsonObject).previous_output as JsonObject;
  assert.equal(previous.name_registry, undefined);
  assert.equal((previous.label_registry as JsonObject[])[0].label, "Pause");
});
