import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import type { OpenRouterGenerationRequest } from "../../lib/server/openrouter/types.ts";
import { generateCanonicalReport } from "../../lib/server/reports/generator.ts";
import { sourceStagePrompt } from "../../lib/server/reports/pwrp71-source-prompts.ts";
import { loadPwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";
import { acceptedSourceLayers, manuscript, requestData, sourceAcceptance, sourceFixture, sourceOptions, sourceProvider } from "./helpers/pwrp71-source-fixture.ts";

test("the active repair commission is exactly the prospectively tested plain-text assignment", async () => {
  const protocol = await readFile("docs/report-repair-assignment-v120-protocol.md", "utf8");
  const expected = protocol.match(/```text\r?\n([\s\S]*?)```/u)?.[1]?.replaceAll("\r\n", "\n");
  assert.ok(expected);
  const source = await loadPwrp71SourcePackage();
  assert.equal(source.prompts.sourceRepair, expected);
});

const authors = { MAP: "mapping", IFS: "ifsAuthor", PV: "state", ATT: "attachment", SYNTHESIS: "synthesis" } as const;
for (const type of ["MAP", "IFS", "PV", "ATT", "SYNTHESIS"] as const) {
  test(`${type} uses the correction commission at the real manuscript repair boundary`, async () => {
    const layers = type === "SYNTHESIS" ? await acceptedSourceLayers() : undefined;
    const value = await sourceFixture(type, layers);
    const requests: OpenRouterGenerationRequest[] = [];
    const revised = manuscript.replace("This portrait calls", "We can call");
    const issue = { id: "repair-1", disposition: "blocking", category: "fidelity", owner: "manuscript",
      anchor_ids: ["paragraph-1"], evidence_ids: [value.observationId], problem: "The label's introduction needs clarification.",
      reader_impact: "The reader could mistake a descriptive label for a reported name.", requested_change: "Introduce the label as a possibility.",
      ...(type === "SYNTHESIS" ? { layer_references: [] } : {}) };
    let reviews = 0;
    const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, (request): JsonObject | undefined => {
      if (request.schemaName.includes("_manuscript_") && "repair" in requestData(request)) return { manuscript: revised };
      if (request.schemaName.includes("_source_review_") && reviews++ === 0) return {
        ...sourceAcceptance, verdict: "revise", revision_target: "manuscript", issues: [issue],
        quality_assessment: { source_fidelity: "revise", richness: "adequate", prose: "adequate" },
      };
      return undefined;
    }, request => { requests.push(request); })));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(requests.length, 6);
    assert.equal(requests[0].system, value.reportSource.prompts[authors[type]]);
    assert.equal(requests[3].system, value.reportSource.prompts.sourceRepair);
    assert.notEqual(requests[3].system, requests[0].system);
    assert.deepEqual(requests[3].schema, requests[0].schema);
    assert.equal(requests[3].schemaName, requests[0].schemaName);
    const initial = requestData(requests[0]), repair = requestData(requests[3]);
    assert.deepEqual(repair.source_record, initial.source_record);
    assert.deepEqual(repair.accepted_layer_manuscripts, initial.accepted_layer_manuscripts);
    assert.equal(repair.previous_manuscript, manuscript);
    assert.equal(repair.repair.problems.length, 1);
    assert.equal(repair.repair.problems[0].requested_change, issue.requested_change);
    for (const [index, stage] of [[1, "annotation"], [2, "source_review"], [4, "annotation"], [5, "source_review"]] as const) {
      assert.equal(requests[index].system, sourceStagePrompt(value.reportSource, type, stage));
    }
    assert.equal(requestData(requests[4]).manuscript, revised);
    assert.equal(requestData(requests[5]).manuscript, revised);
  });

  test(`${type} precision-only acceptance still returns without a repair call`, async () => {
    const value = await sourceFixture(type, type === "SYNTHESIS" ? await acceptedSourceLayers() : undefined);
    const requests: OpenRouterGenerationRequest[] = [];
    const result = await generateCanonicalReport(sourceOptions(value, sourceProvider(value, (request): JsonObject | undefined => {
      if (!request.schemaName.includes("_source_review_")) return undefined;
      return { ...sourceAcceptance, issues: [{ id: "note-1", disposition: "precision_note", category: "fidelity", owner: "manuscript",
        anchor_ids: ["paragraph-1"], evidence_ids: [value.observationId], problem: "The local wording could be more precise.",
        reader_impact: "The central account remains supported.", requested_change: "Clarify the local wording when revised.",
        ...(type === "SYNTHESIS" ? { layer_references: [] } : {}) }] };
    }, request => { requests.push(request); })));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(requests.length, 3);
    assert.ok(requests.every(request => !("repair" in requestData(request))));
  });
}
