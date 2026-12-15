import assert from "node:assert/strict";
import test from "node:test";
import type { JsonObject, ReportType } from "../../lib/question-engine/types.ts";
import type { OpenRouterGenerationRequest } from "../../lib/server/openrouter/types.ts";
import { generateCanonicalReport, type Pwrp71GenerationEvent } from "../../lib/server/reports/generator.ts";
import { validateCurrentPwrp71Artifact } from "../../lib/server/reports/pwrp71-artifact.ts";
import { digest } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import type { Pwrp71ReportArtifact } from "../../lib/server/reports/pwrp71-validation.ts";
import { acceptedSourceLayers, manuscript, requestData, sourceAcceptance, sourceFixture, sourceOptions, sourceProvider, type SourceFixture } from "./helpers/pwrp71-source-fixture.ts";

const revised = manuscript.replace("This portrait calls the response Pause.", "The response is called Pause in this portrait.");
const layersPromise = acceptedSourceLayers();

function finding(value: SourceFixture, category: string, disposition = "correction"): JsonObject {
  return {
    id: `finding-${category}-${disposition}`, disposition, category, owner: "manuscript",
    anchor_ids: category === "omission" ? [] : ["paragraph-1"], evidence_ids: category === "prose" ? [] : [value.observationId],
    problem: `The ${category} finding needs a more precise account.`,
    reader_impact: `The reader could miss the distinction in the ${category} account.`,
    requested_change: `Clarify the ${category} distinction in the manuscript.`,
    ...(value.request.binding.report_type === "SYNTHESIS" ? { layer_references: [] } : {}),
  };
}

function annotationFinding(value: SourceFixture): JsonObject {
  return { ...finding(value, "annotation"), owner: "annotation", problem: "The passage link needs a more precise label.",
    requested_change: "Correct the annotation link." };
}

async function run(type: ReportType, options: {
  proposal?: string | null | ((value: SourceFixture) => string);
  initial?: (value: SourceFixture) => JsonObject[];
  fresh?: JsonObject;
  freshRetry?: JsonObject;
} = {}) {
  const layers = type === "SYNTHESIS" ? await layersPromise : undefined;
  const value = await sourceFixture(type, layers);
  const requests: OpenRouterGenerationRequest[] = [], events: Pwrp71GenerationEvent[] = [];
  let reviews = 0;
  const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, (request): JsonObject | undefined => {
    if (request.schemaName.includes("_source_review_")) {
      if (reviews++ === 0) return { ...sourceAcceptance, proposed_manuscript: typeof options.proposal === "function" ? options.proposal(value) : options.proposal === undefined ? revised : options.proposal,
        issues: options.initial?.(value) ?? [finding(value, "fidelity")] };
      if (reviews > 2 && options.freshRetry) return options.freshRetry;
      return options.fresh ?? { ...sourceAcceptance, preferred_version: "revision" };
    }
    return undefined;
  }, request => { requests.push(request); }), { onPwrp71Event: event => { events.push(event); } }));
  return { result, requests, events, value, layers };
}

function receipts(events: Pwrp71GenerationEvent[]) {
  return events.flatMap(event => event.type === "review_receipt" ? [event] : []);
}

for (const type of ["MAP", "IFS", "PV", "ATT", "SYNTHESIS"] as const) {
  test(`${type} carries editorial and source corrections through a separate comparison`, async () => {
    const sentence = "The response is called Pause in this portrait.";
    const sourceSentence = (value: SourceFixture) => `The recalled response was “${String((value.packet.observations as JsonObject[])[0].text)}”`;
    const proposal = (value: SourceFixture) => revised.replace(sentence, `${sentence} ${sourceSentence(value)}`);
    const { result, requests, events, value } = await run(type, {
      proposal,
      initial: value => [
        { ...finding(value, "fidelity"), requested_change: sourceSentence(value) },
        { ...finding(value, "prose"), requested_change: sentence },
      ],
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    const first = requestData(requests[2]);
    const compared = requestData(requests[4]);
    const keys = ["source", ...(type === "SYNTHESIS" ? ["accepted_layer_sources"] : []), "anchors", "annotation"];
    assert.deepEqual(Object.keys(first), [...keys, "manuscript"]);
    assert.deepEqual(Object.keys(compared), [...keys, "comparison", "manuscript"]);
    assert.equal(first.manuscript, manuscript);
    assert.equal(compared.manuscript, proposal(value));
    const problems = compared.comparison.problems as JsonObject[];
    const prose = problems.find(problem => problem.requested_change === sentence);
    const fidelity = problems.find(problem => problem.requested_change === sourceSentence(value));
    assert.equal(problems.length, 2);
    assert.deepEqual(prose?.passages, ["This portrait calls the response Pause."]);
    assert.deepEqual(prose?.answer_excerpts, []);
    assert.deepEqual(fidelity?.passages, ["This portrait calls the response Pause."]);
    assert.ok(first.source.observations.some((observation: JsonObject) => observation.id === value.observationId));
    const reviewedIssues = (receipts(events)[0].receipt.review as JsonObject).issues as JsonObject[];
    assert.ok(reviewedIssues.some(issue => issue.category === "fidelity" && (issue.evidence_ids as string[]).includes(value.observationId)));
    assert.equal(events.filter(event => event.type === "repair_decision").length, 1);
    assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript, proposal(value));
  });

  test(`${type} annotates the reviewer's proposal and independently compares it`, async () => {
    const { result, requests, events, value, layers } = await run(type, { initial: value => [
      finding(value, "omission"), finding(value, "prose"), finding(value, "fidelity"), finding(value, "richness", "precision_note"), annotationFinding(value),
    ] });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.deepEqual(requests.map(request => request.schemaName.match(/_(manuscript|annotation|source_review)_/u)?.[1]),
      ["manuscript", "annotation", "source_review", "annotation", "source_review"]);
    const annotation = requestData(requests[3]);
    assert.equal(annotation.manuscript, revised);
    assert.equal(annotation.repair, undefined);
    const comparison = requestData(requests[4]).comparison;
    assert.equal(comparison.original_manuscript, manuscript);
    assert.ok(!JSON.stringify(comparison.problems).includes("Correct the annotation link."));
    assert.ok(!JSON.stringify(requestData(requests[3])).includes("Correct the annotation link."));
    assert.deepEqual(comparison.problems.map((problem: Record<string, unknown>) => problem.problem).sort(),
      ["omission", "prose", "fidelity"].map(category => `The ${category} finding needs a more precise account.`).sort());
    assert.ok(comparison.problems.every((problem: Record<string, unknown>) =>
      !("alternative" in problem) && !("reader_gain" in problem) && !("proposed_manuscript" in problem)));
    const problems = comparison.problems as { problem: string; passages: string[] }[];
    assert.deepEqual(problems.find(item => item.problem.includes("omission"))?.passages, []);
    assert.deepEqual(problems.find(item => item.problem.includes("prose"))?.passages, ["This portrait calls the response Pause."]);
    const decision = events.filter(event => event.type === "repair_decision");
    assert.equal(decision.length, 1);
    assert.equal(decision[0].reason, "accepted_correction");
    assert.equal(decision[0].issueCount, 3);
    const reviews = receipts(events);
    assert.equal(reviews.length, 2);
    assert.ok(((reviews[0].receipt.review as JsonObject).issues as JsonObject[]).some(issue =>
      issue.category === "annotation" && issue.owner === "annotation" && issue.disposition === "correction"));
    const artifact = result.value.artifact as Pwrp71ReportArtifact;
    assert.equal(artifact.draft.manuscript, revised);
    assert.equal(reviews[1].receipt.reviewed_draft_sha256, digest(artifact.draft));
    assert.equal((artifact.source_annotation as Record<string, unknown>).author_attempt_id, requests[2].idempotencyKey);
    assert.equal((artifact.source_annotation as Record<string, unknown>).annotation_attempt_id, requests[3].idempotencyKey);
    const checked = validateCurrentPwrp71Artifact({ value: artifact, reportType: type, packet: value.packet,
      source: value.reportSource, snapshotId: String(value.packet.snapshot_id), acceptedLayers: layers });
    assert.equal(checked.ok, true, JSON.stringify(checked.issues));
  });

  test(`${type} precision notes without a proposal do not trigger a correction`, async () => {
    const { result, requests, events } = await run(type, { proposal: null,
      initial: value => [finding(value, "fidelity", "precision_note")] });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(requests.length, 3);
    assert.equal(events.some(event => event.type === "repair_decision"), false);
    if (result.ok) assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript, manuscript);
  });

  test(`${type} keeps a minor annotation correction in the approval without another call`, async () => {
    const { result, requests, events, value, layers } = await run(type, { proposal: null, initial: value => [annotationFinding(value)] });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(requests.map(request => request.schemaName.match(/_(manuscript|annotation|source_review)_/u)?.[1]),
      ["manuscript", "annotation", "source_review"]);
    assert.equal(events.some(event => event.type === "repair_decision"), false);
    const review = receipts(events)[0].receipt.review as JsonObject;
    assert.deepEqual(review.issues, [annotationFinding(value)]);
    if (!result.ok) return;
    const artifact = result.value.artifact as Pwrp71ReportArtifact;
    assert.equal(artifact.draft.manuscript, manuscript);
    const checked = validateCurrentPwrp71Artifact({ value: artifact, reportType: type, packet: value.packet,
      source: value.reportSource, snapshotId: String(value.packet.snapshot_id), acceptedLayers: layers });
    assert.equal(checked.ok, true, JSON.stringify(checked.issues));
  });
}

test("a minor private note on the preferred State edit does not discard it or request another review", async () => {
  const value = await sourceFixture("PV");
  const note = annotationFinding(value);
  const { result, requests, events } = await run("PV", { fresh: {
    ...sourceAcceptance, preferred_version: "revision", issues: [finding(value, "prose"), note],
  } });
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;
  const final = result.value.artifact as Pwrp71ReportArtifact;
  assert.equal(requests.length, 5);
  assert.equal(final.draft.manuscript, revised);
  const approvals = receipts(events);
  assert.equal(approvals.length, 2);
  const approval = approvals[1].receipt;
  assert.equal(approval.reviewed_draft_sha256, digest(final.draft));
  assert.equal(approval.reviewed_source_annotation_sha256, (final.source_annotation as JsonObject).content_sha256);
  assert.deepEqual((approval.review as JsonObject).issues, [finding(value, "prose"), note]);
});

test("a proposal without correction issues counts as one decision and cannot start another correction", async () => {
  const value = await sourceFixture("MAP");
  const { result, requests, events } = await run("MAP", { initial: () => [],
    fresh: { ...sourceAcceptance, proposed_manuscript: revised + "\n", preferred_version: "revision",
      issues: [finding(value, "omission")] } });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(requests.length, 5);
  assert.deepEqual(requestData(requests[4]).comparison.problems, []);
  const decisions = events.filter(event => event.type === "repair_decision");
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].issueCount, 1);
  if (result.ok) assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript, revised);
});

for (const proposal of [null, manuscript, "", "Incomplete manuscript"]) {
  test(`an absent, unchanged or malformed proposal is ignored (${String(proposal)})`, async () => {
    const { result, requests, events } = await run("IFS", { proposal });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(requests.length, 3, "valid approval is not reformatted for optional prose");
    assert.equal(events.some(event => event.type === "repair_decision"), false);
    if (result.ok) assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript, manuscript);
  });
}

test("a comparison preferring the original preserves its review binding", async () => {
  const { result, requests, events } = await run("IFS", { fresh: { ...sourceAcceptance, preferred_version: "original" } });
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;
  assert.equal(requests.length, 5);
  const artifact = result.value.artifact as Pwrp71ReportArtifact;
  const reviews = receipts(events);
  assert.equal(artifact.draft.manuscript, manuscript);
  assert.equal((artifact.source_annotation as Record<string, unknown>).author_attempt_id, requests[0].idempotencyKey);
  assert.equal(reviews[0].receipt.reviewed_draft_sha256, digest(artifact.draft));
  assert.notEqual(reviews[1].receipt.reviewed_draft_sha256, digest(artifact.draft));
});

test("a rejected optional revision preserves the original without another write", async () => {
  const { result, requests, events } = await run("PV", { fresh: {
    ...sourceAcceptance, verdict: "revise", revision_target: "manuscript", preferred_version: "revision",
    quality_assessment: { source_fidelity: "revise", richness: "adequate", prose: "adequate" },
    issues: [{ id: "new-blocker", disposition: "blocking", category: "fidelity", owner: "manuscript",
      anchor_ids: ["paragraph-1"], evidence_ids: [], problem: "The new wording changes the meaning.",
      reader_impact: "The response is now attributed incorrectly.", requested_change: "Restore the original attribution." }],
  } });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(requests.length, 5);
  assert.equal(events.filter(event => event.type === "repair_decision").length, 1);
  if (result.ok) assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript, manuscript);
});

for (const choice of [undefined, "tie", "unknown"] as const) {
  test(`a ${String(choice)} comparison choice requires bounded format correction`, async () => {
    const fresh = choice === undefined ? sourceAcceptance : { ...sourceAcceptance, preferred_version: choice };
    const { result, requests, events } = await run("IFS", { fresh });
    assert.equal(requests.length, 6);
    assert.match(requests[5].idempotencyKey, /:review_retry:/u);
    assert.equal(result.ok, true, JSON.stringify(result));
    if (result.ok) assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript, manuscript);
    assert.equal(events.filter(event => event.type === "repair_decision").length, 1);
  });
}

test("a corrected comparison choice can approve the revised artifact", async () => {
  const { result, requests } = await run("IFS", { fresh: sourceAcceptance,
    freshRetry: { ...sourceAcceptance, preferred_version: "revision" } });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(requests.length, 6);
  assert.match(requests[5].idempotencyKey, /:review_retry:/u);
  if (result.ok) assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript, revised);
});

test("an invalid source on comparative review stops the report", async () => {
  const value = await sourceFixture("IFS");
  const { result, requests } = await run("IFS", { fresh: {
    ...sourceAcceptance, verdict: "invalid_input", revision_target: "source", preferred_version: "original",
    issues: [{ ...finding(value, "fidelity", "blocking"), category: "source_invalid", owner: "source", anchor_ids: [] }],
  } });
  assert.equal(result.ok, false, JSON.stringify(result));
  if (!result.ok) assert.equal(result.failure.code, "source_invalid");
  assert.equal(requests.length, 5);
});

test("a privacy failure in comparative review stops the report", async () => {
  const { result, requests } = await run("IFS", { fresh: { ...sourceAcceptance, preferred_version: "revision", email: "private@example.test" } });
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(requests.length, 5);
});

test("a rejection requires the normal writer repair even when it proposes prose", async () => {
  const value = await sourceFixture("IFS");
  const requests: OpenRouterGenerationRequest[] = [], events: Pwrp71GenerationEvent[] = [];
  let reviews = 0;
  const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, (request): JsonObject | undefined => {
    if (request.schemaName.includes("_manuscript_") && requestData(request).repair) return { manuscript: revised };
    if (request.schemaName.includes("_source_review_") && reviews++ === 0) return {
      ...sourceAcceptance, proposed_manuscript: manuscript.replace("This portrait calls", "We can call"),
      verdict: "revise", revision_target: "manuscript", issues: [finding(value, "fidelity", "blocking")],
      quality_assessment: { source_fidelity: "revise", richness: "adequate", prose: "adequate" },
    };
    return undefined;
  }, request => { requests.push(request); }), { onPwrp71Event: event => { events.push(event); } }));
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(requests.map(request => request.schemaName.match(/_(manuscript|annotation|source_review)_/u)?.[1]),
    ["manuscript", "annotation", "source_review", "manuscript", "annotation", "source_review"]);
  assert.equal(requestData(requests[4]).manuscript, revised);
  assert.equal(events.filter(event => event.type === "repair_decision").length, 1);
  if (result.ok) assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript, revised);
});

test("an acceptance after the semantic budget is spent ignores a further proposal", async () => {
  const value = await sourceFixture("IFS");
  const requests: OpenRouterGenerationRequest[] = [], events: Pwrp71GenerationEvent[] = [];
  let writes = 0, reviews = 0;
  const last = revised.replace("The response", "This response");
  const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, (request): JsonObject | undefined => {
    if (request.schemaName.includes("_manuscript_")) return { manuscript: [manuscript, revised, last][writes++] };
    if (request.schemaName.includes("_source_review_")) {
      if (reviews++ < 2) return { ...sourceAcceptance, verdict: "revise", revision_target: "manuscript",
        quality_assessment: { source_fidelity: "revise", richness: "adequate", prose: "adequate" },
        issues: [finding(value, "fidelity", "blocking")] };
      return { ...sourceAcceptance, proposed_manuscript: revised };
    }
    return undefined;
  }, request => { requests.push(request); }), { onPwrp71Event: event => { events.push(event); } }));
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(requests.length, 9);
  assert.equal(events.filter(event => event.type === "repair_decision").length, 2);
  if (result.ok) assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript, last);
});
