import assert from "node:assert/strict";
import test from "node:test";
import type { JsonObject, ReportType } from "../../lib/question-engine/types.ts";
import type { OpenRouterGenerationRequest } from "../../lib/server/openrouter/types.ts";
import { generateCanonicalReport, type Pwrp71GenerationEvent } from "../../lib/server/reports/generator.ts";
import { validateCurrentPwrp71Artifact } from "../../lib/server/reports/pwrp71-artifact.ts";
import { digest } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import type { Pwrp71ReportArtifact } from "../../lib/server/reports/pwrp71-validation.ts";
import { acceptedSourceLayers, manuscript, requestData, sourceAcceptance, sourceFixture, sourceOptions, sourceProvider, type Row, type SourceFixture } from "./helpers/pwrp71-source-fixture.ts";

const revised = manuscript.replace("This portrait calls the response Pause.", "The response is called Pause in this portrait.");
const layersPromise = acceptedSourceLayers();

function finding(value: SourceFixture, category: string, disposition = "correction"): JsonObject {
  return {
    id: `finding-${category}-${disposition}`, disposition, category, owner: "manuscript",
    anchor_ids: category === "omission" ? [] : ["paragraph-1"], evidence_ids: [value.observationId],
    problem: `The ${category} finding needs a more precise account.`,
    reader_impact: `The reader could miss the distinction in the ${category} account.`,
    requested_change: `Clarify the ${category} distinction in the manuscript.`,
    ...(value.request.binding.report_type === "SYNTHESIS" ? { layer_references: [] } : {}),
  };
}

async function run(type: ReportType, options: {
  initial?: (value: SourceFixture) => JsonObject[];
  fresh?: JsonObject;
  freshRetry?: JsonObject;
  replacement?: string;
} = {}) {
  const layers = type === "SYNTHESIS" ? await layersPromise : undefined;
  const value = await sourceFixture(type, layers);
  const requests: OpenRouterGenerationRequest[] = [], events: Pwrp71GenerationEvent[] = [];
  let reviews = 0;
  const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, (request): JsonObject | undefined => {
    const data = requestData(request);
    if (request.schemaName.includes("_manuscript_") && data.repair) return { manuscript: options.replacement ?? revised };
    if (request.schemaName.includes("_source_review_")) {
      if (reviews++ === 0) return { ...sourceAcceptance, issues: options.initial?.(value) ?? [finding(value, "fidelity")] };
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
  test(`${type} accepted correction receives a targeted comparison and selects the revised artifact`, async () => {
    const output = await run(type, { initial: value => [finding(value, "omission"), finding(value, "prose"),
      finding(value, "fidelity"), finding(value, "richness", "precision_note")] });
    const { result, requests, events, value, layers } = output;
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(requests.length, 6);
    assert.deepEqual(requests.map(request => request.schemaName.match(/_(manuscript|annotation|source_review)_/u)?.[1]),
      ["manuscript", "annotation", "source_review", "manuscript", "annotation", "source_review"]);
    const repair = requestData(requests[3]);
    assert.equal(repair.previous_manuscript, manuscript);
    assert.deepEqual(repair.repair.problems.map((problem: Row) => problem.problem),
      ["omission", "prose", "fidelity"].map(category => `The ${category} finding needs a more precise account.`));
    assert.deepEqual(repair.repair.problems[0].passages, []);
    assert.deepEqual(repair.repair.problems[1].passages, ["This portrait calls the response Pause."]);
    // The fixture's authored question contains an unresolved episode placeholder.
    assert.ok(repair.repair.problems.every((problem: Row) => Array.isArray(problem.answer_excerpts)));
    assert.equal(requestData(requests[4]).manuscript, revised);
    const comparison = requestData(requests[5]).comparison;
    assert.equal(comparison.original_manuscript, manuscript);
    assert.deepEqual(comparison.problems, repair.repair.problems);
    const decision = events.filter(event => event.type === "repair_decision");
    assert.equal(decision.length, 1);
    assert.equal(decision[0].reason, "accepted_correction");
    assert.equal(decision[0].issueCount, 3);
    const reviews = receipts(events);
    assert.equal(reviews.length, 2);
    const artifact = result.value.artifact as Pwrp71ReportArtifact;
    assert.equal(artifact.draft.manuscript, revised);
    assert.equal(reviews[1].receipt.reviewed_draft_sha256, digest(artifact.draft));
    assert.equal((artifact.source_annotation as Row).author_attempt_id, requests[3].idempotencyKey);
    assert.equal((artifact.source_annotation as Row).annotation_attempt_id, requests[4].idempotencyKey);
    const checked = validateCurrentPwrp71Artifact({ value: artifact, reportType: type, packet: value.packet,
      source: value.reportSource, snapshotId: String(value.packet.snapshot_id), acceptedLayers: layers });
    assert.equal(checked.ok, true, JSON.stringify(checked.issues));
  });

  test(`${type} precision notes alone do not trigger the optional correction`, async () => {
    const { result, requests, events } = await run(type, { initial: value => [finding(value, "fidelity", "precision_note")] });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(requests.length, 3);
    assert.equal(events.some(event => event.type === "repair_decision"), false);
    if (result.ok) assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript, manuscript);
  });
}

test("a comparison preferring the original preserves the original artifact and review binding", async () => {
  const { result, requests, events } = await run("IFS", { fresh: { ...sourceAcceptance, preferred_version: "original" } });
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;
  assert.equal(requests.length, 6);
  const artifact = result.value.artifact as Pwrp71ReportArtifact;
  const reviews = receipts(events);
  assert.equal(artifact.draft.manuscript, manuscript);
  assert.equal((artifact.source_annotation as Row).author_attempt_id, requests[0].idempotencyKey);
  assert.equal((artifact.source_annotation as Row).annotation_attempt_id, requests[1].idempotencyKey);
  assert.equal(reviews[0].receipt.reviewed_draft_sha256, digest(artifact.draft));
  assert.notEqual(reviews[1].receipt.reviewed_draft_sha256, digest(artifact.draft));
});

test("a rejected optional revision preserves the original approval without another write", async () => {
  const { result, requests, events } = await run("PV", { fresh: {
    ...sourceAcceptance, verdict: "revise", revision_target: "manuscript", preferred_version: "revision",
    quality_assessment: { source_fidelity: "revise", richness: "adequate", prose: "adequate" },
    issues: [{ id: "new-blocker", disposition: "blocking", category: "fidelity", owner: "manuscript",
      anchor_ids: ["paragraph-1"], evidence_ids: [], problem: "The new wording changes the meaning.",
      reader_impact: "The response is now attributed incorrectly.", requested_change: "Restore the original attribution." }],
  } });
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;
  assert.equal(requests.length, 6);
  assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript, manuscript);
  assert.equal(receipts(events)[0].receipt.reviewed_draft_sha256, digest((result.value.artifact as Pwrp71ReportArtifact).draft));
  assert.equal(events.filter(event => event.type === "repair_decision").length, 1);
});

test("an unchanged optional manuscript keeps the original approval without reannotation", async () => {
  const { result, requests, events } = await run("ATT", { replacement: manuscript });
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;
  assert.equal(requests.length, 4);
  assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript, manuscript);
  assert.equal(receipts(events)[0].receipt.reviewed_draft_sha256, digest((result.value.artifact as Pwrp71ReportArtifact).draft));
});

test("a fresh accepted revision with new corrections does not start a second optional repair", async () => {
  const value = await sourceFixture("MAP");
  const { result, requests, events } = await run("MAP", { fresh: {
    ...sourceAcceptance, preferred_version: "revision", issues: [finding(value, "omission")],
  } });
  assert.equal(result.ok, true, JSON.stringify(result));
  if (result.ok) assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript, revised);
  assert.equal(requests.length, 6);
  assert.equal(events.filter(event => event.type === "repair_decision").length, 1);
});

test("an accepted correction after the semantic budget is spent does not trigger another repair", async () => {
  const value = await sourceFixture("IFS");
  const requests: OpenRouterGenerationRequest[] = [], events: Pwrp71GenerationEvent[] = [];
  let writes = 0, reviews = 0;
  const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, (request): JsonObject | undefined => {
    if (request.schemaName.includes("_manuscript_")) {
      const versions = [manuscript, revised, revised.replace("The response", "This response")];
      return { manuscript: versions[writes++] };
    }
    if (request.schemaName.includes("_source_review_")) {
      if (reviews++ < 2) return { ...sourceAcceptance, verdict: "revise", revision_target: "manuscript",
        quality_assessment: { source_fidelity: "revise", richness: "adequate", prose: "adequate" },
        issues: [finding(value, "fidelity", "blocking")] };
      return { ...sourceAcceptance, issues: [finding(value, "fidelity")] };
    }
    return undefined;
  }, request => { requests.push(request); }), { onPwrp71Event: event => { events.push(event); } }));
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(requests.length, 9);
  assert.equal(events.filter(event => event.type === "repair_decision").length, 2);
  if (result.ok) assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript, revised.replace("The response", "This response"));
});

for (const choice of [undefined, "tie", "unknown"] as const) {
  test(`a ${String(choice)} comparison choice cannot approve the revision`, async () => {
    const fresh = choice === undefined ? sourceAcceptance : { ...sourceAcceptance, preferred_version: choice };
    const { result, requests, events } = await run("IFS", { fresh });
    assert.equal(requests.length, 7, "comparison gets one format correction");
    assert.match(requests[6].idempotencyKey, /:review_retry:/u);
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    const artifact = result.value.artifact as Pwrp71ReportArtifact;
    assert.equal(artifact.draft.manuscript, manuscript);
    assert.equal(receipts(events)[0].receipt.reviewed_draft_sha256, digest(artifact.draft));
  });
}

test("a corrected comparison choice can approve the revised artifact", async () => {
  const { result, requests } = await run("IFS", { fresh: sourceAcceptance,
    freshRetry: { ...sourceAcceptance, preferred_version: "revision" } });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(requests.length, 7);
  assert.match(requests[6].idempotencyKey, /:review_retry:/u);
  if (result.ok) assert.equal((result.value.artifact as Pwrp71ReportArtifact).draft.manuscript, revised);
});

test("an invalid optional manuscript is discarded after bounded format correction", async () => {
  const { result, requests, events } = await run("IFS", { replacement: "Incomplete manuscript" });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(requests.length, 5);
  if (!result.ok) return;
  const artifact = result.value.artifact as Pwrp71ReportArtifact;
  assert.equal(artifact.draft.manuscript, manuscript);
  assert.equal(receipts(events)[0].receipt.reviewed_draft_sha256, digest(artifact.draft));
});

test("an invalid source on comparative review still stops the report", async () => {
  const value = await sourceFixture("IFS");
  const { result, requests } = await run("IFS", { fresh: {
    ...sourceAcceptance, verdict: "invalid_input", revision_target: "source", preferred_version: "original",
    issues: [{ ...finding(value, "fidelity", "blocking"), category: "source_invalid", owner: "source", anchor_ids: [] }],
  } });
  assert.equal(result.ok, false, JSON.stringify(result));
  if (!result.ok) assert.equal(result.failure.code, "source_invalid");
  assert.equal(requests.length, 6);
});

test("a privacy failure in comparative review still stops the report", async () => {
  const { result, requests } = await run("IFS", { fresh: { ...sourceAcceptance, preferred_version: "revision", email: "private@example.test" } });
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(requests.length, 6);
});
