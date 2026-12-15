import assert from "node:assert/strict";
import test from "node:test";
import { loadPwqe51SourcePackage } from "../../lib/question-engine/pwqe51-source.ts";
import type { JsonObject, ReportType } from "../../lib/question-engine/types.ts";
import { preparePwrp71Request } from "../../lib/server/reports/pwrp71-adapter.ts";
import { digest } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import { buildPwrp71AuthoredQuestionContext } from "../../lib/server/reports/pwrp71-question-context.ts";
import { buildSourceAnswerRecord, buildSourceAuthorRecord } from "../../lib/server/reports/pwrp71-source-record.ts";
import { generateCanonicalReport } from "../../lib/server/reports/generator.ts";
import { manuscript, requestData, sourceFixture, sourceOptions, sourceProvider } from "./helpers/pwrp71-source-fixture.ts";

const questionSource = loadPwqe51SourcePackage();
type Selection = { option: string; step?: string; mode?: string; basis?: string; response?: string };

async function makeRecord(selections: Selection[], sequence = false) {
  const source = await questionSource;
  const observations = selections.map((selection, index) => {
    const itemId = selection.option.split(".")[0];
    const question = source.questionBank.items.find(item => item.id === itemId)!;
    assert.ok(question, itemId);
    const variant = source.questionBank.variants.find(row => row.options?.some(option => option.id === selection.option));
    const option = (variant?.options ?? question.options).find(row => row.id === selection.option);
    const control = source.questionBank.common_response_controls.find(row => row.id === selection.option.split(".")[1]);
    assert.ok(option || (control && question.response_controls.includes(control.id)), selection.option);
    const text = option?.text ?? control!.text;
    return {
      id: `source-observation-${index}`, response_id: selection.response ?? `source-response-${index}`,
      item_id: question.id, option_id: option?.id ?? control!.id, variant: variant?.id ?? "base", text,
      reported_value: option?.reported_value ?? text, capture: variant?.captures ?? question.captures,
      source_version: question.version, occurrence_id: "source-occurrence",
      step_id: selection.step ?? "first", basis: selection.basis ?? "actual_recalled",
      mode: selection.mode ?? "single", person_id: null, signals: [...(option?.candidate_signals ?? [])],
    };
  });
  const root = source.questionBank.items.find(item => item.id === observations[0].item_id)!;
  const body = {
    release_id: source.questionBank.release, source_binding: source.manifest.source_binding,
    observations, episodes: [{ id: "source-occurrence", family: root.episode_family, context: root.context,
      basis: selections[0].basis ?? "actual_recalled", linked_from: null, distinct_from: [] }],
    referent_scopes: [], reported_context_controls: [], context_comparisons: [], target_resolutions: [],
    sequence_edges: sequence ? [{ occurrence_id: "source-occurrence", from_step: "first", to_step: "later",
      meaning: "reported_recovery_order", relation: "before", evidence_ids: observations.map(row => row.id), first_not_helping: false }] : [],
  };
  const packet = { ...body, content_sha256: digest(body) } as JsonObject;
  const context = buildPwrp71AuthoredQuestionContext(packet, source);
  const record = buildSourceAnswerRecord(packet, context);
  return { record, context, author: buildSourceAuthorRecord(record, context) };
}

function situations(record: JsonObject): JsonObject[] {
  return record.situations as JsonObject[];
}

function account(record: JsonObject): string {
  const situation = situations(record)[0];
  assert.equal(typeof situation.account, "string", JSON.stringify(situation));
  assert.equal(situation.answers, undefined);
  return String(situation.account);
}

test("a straightforward recalled mapping answer becomes a first-person account without modifying canonical evidence", async () => {
  const { record, context } = await makeRecord([{ option: "M01.own_pace" }]);
  const before = structuredClone({ record, context });
  const author = buildSourceAuthorRecord(record, context);
  assert.match(account(author), /\bI\b.*own pace/iu);
  assert.equal(situations(author)[0].situation, situations(record)[0].situation);
  assert.deepEqual({ record, context }, before);
  assert.deepEqual(buildSourceAuthorRecord(record, context), author);
});

test("all choices for independent Mapping openers retain the selected words, including the observable variant", async () => {
  const bank = (await questionSource).questionBank;
  const roots = ["M01", "M02", "M04", "M07", "M08", "M10", "M15", "M17", "M20", "M22", "M23", "M24", "M25", "M26"];
  for (const item of [...bank.items.filter(q => roots.includes(q.id)), ...bank.variants.filter(q => q.id === "M10.observable")]) {
    for (const option of item.options ?? []) {
      const prose = account((await makeRecord([{ option: option.id }])).author);
      assert.ok(prose.toLowerCase().includes(option.text.toLowerCase()), option.id);
      if (option.id === "M10.observable.words") assert.match(prose, /in what I was doing/u);
      if (option.id === "M10.observable.late") assert.doesNotMatch(prose, /first sign/u);
    }
  }
});

test("a later aim attaches to the right action without turning nearby concerns into motives", async () => {
  const contact = await makeRecord([{ option: "M17.reread" }, { option: "M18.upset" },
    { option: "M19.distance" }, { option: "D43.information" }]);
  assert.match(account(contact.author), /I reread the conversation\. In doing that, I wanted the practical information\. During the wait, I thought I might have upset them\./u);
  const mistake = await makeRecord([{ option: "M04.explain" }, { option: "M05.attack", step: "self_response" },
    { option: "M06.worse", step: "self_response" }, { option: "D02.feel" }, { option: "D16.unsafe" }]);
  assert.match(account(mistake.author), /I explained how it happened\. I was trying to change how difficult the feeling was to bear\..*harsh with myself\..*felt worse about myself\..*circumstance that mattered most/u);
});

test("distinct waits do not establish a shared person and a shared role cannot supply one", async () => {
  const { record, context } = await makeRecord([{ option: "D42.fine" }]);
  const group = situations(record)[0];
  group.linked_to = "another wait";
  group.distinct_from = ["another wait"];
  const author = buildSourceAuthorRecord(record, context);
  assert.match(account(author), /someone close couldn't respond and I knew why/u);
  assert.doesNotMatch(account(author), /same person/u);
  assert.deepEqual(situations(author)[0].distinct_from, group.distinct_from);
});

test("bound details preserve the selected action, aim, stopping condition and contact purpose", async () => {
  const cases: { selections: Selection[]; meanings: RegExp[] }[] = [
    { selections: [{ option: "M02.rehearse" }, { option: "M03.exposure" }, { option: "D04.sign" }],
      meanings: [/rehears/iu, /(?:caught|unprepared|answer)/iu, /(?:sign|okay)/iu] },
    { selections: [{ option: "M04.explain" }, { option: "M05.attack" }, { option: "M06.worse" }],
      meanings: [/explain/iu, /(?:attack|critic|harsh)/iu, /worse/iu] },
    { selections: [{ option: "M04.explain" }, { option: "D02.feel" }],
      meanings: [/explain/iu, /(?:feeling|bear)/iu] },
    { selections: [{ option: "M17.reread" }, { option: "D43.information" }],
      meanings: [/reread/iu, /(?:information|practical)/iu] },
    { selections: [{ option: "M26.speak" }, { option: "M27.second" }],
      meanings: [/speak/iu, /peace/iu] },
  ];
  for (const { selections, meanings } of cases) {
    const { author } = await makeRecord(selections);
    const prose = account(author);
    for (const meaning of meanings) assert.match(prose, meaning, selections.map(row => row.option).join(", "));
  }
});

test("ambiguous bindings, controls, non-recalled material and explicit sequences retain the full source situation", async () => {
  const cases: { selections: Selection[]; sequence?: boolean }[] = [
    { selections: [{ option: "M02.rehearse" }, { option: "M02.feedback" }, { option: "D04.sign" }] },
    { selections: [{ option: "M01.not_sure" }] },
    { selections: [{ option: "M01.rest", basis: "remembered_expectation" }] },
    { selections: [{ option: "M01.rest", mode: "simultaneous" }] },
    { selections: [{ option: "M01.rest" }, { option: "M01.tasks", step: "later" }], sequence: true },
    { selections: [{ option: "D65.curious" }] },
  ];
  for (const { selections, sequence } of cases) {
    const { record, author } = await makeRecord(selections, sequence);
    assert.deepEqual(situations(author)[0], situations(record)[0], selections.map(row => row.option).join(", "));
  }
});

test("linked situations keep their comparison metadata", async () => {
  const first = await makeRecord([{ option: "M01.rest" }]);
  const second = await makeRecord([{ option: "M01.own_pace" }]);
  const record = structuredClone(first.record);
  const context = structuredClone(first.context);
  const next = structuredClone(situations(second.record)[0]);
  next.situation = "situation 2";
  next.linked_to = "situation 1";
  next.distinct_from = ["situation 1"];
  (next.answers as JsonObject[])[0].answer_id = "answer 2";
  (next.answers as JsonObject[])[0].response_id = "response 2";
  situations(record).push(next);
  (record as JsonObject).context_comparisons = [{ situation: "situation 2", linked_to: "situation 1",
    distinct_from: ["situation 1"], basis: "respondent_confirmed_distinctness" }];
  (context.observations as JsonObject[]).push(...second.context.observations as JsonObject[]);
  const author = buildSourceAuthorRecord(record, context);
  assert.deepEqual(author.context_comparisons, record.context_comparisons);
  assert.equal(situations(author)[1].linked_to, "situation 1");
  assert.deepEqual(situations(author)[1].distinct_from, ["situation 1"]);
  assert.match(String(situations(author)[1].account), /own pace/iu);
});

test("all five report types preserve the writer view and canonical evidence across their respective stages", async () => {
  const base = await sourceFixture("MAP");
  const question = base.questionSource.questionBank.items.find(item => item.id === "M01")!;
  const option = question.options.find(row => row.id === "M01.own_pace")!;
  const packet = structuredClone(base.packet);
  const observation = (packet.observations as JsonObject[])[0];
  const observationId = `O${digest([observation.response_id, option.id]).slice(0, 20)}`;
  Object.assign(observation, { id: observationId, item_id: question.id, option_id: option.id,
    text: option.text, displayed_text: option.text, reported_value: option.reported_value ?? option.text,
    capture: question.captures, source_version: question.version, signals: option.candidate_signals ?? [] });
  Object.assign((packet.episodes as JsonObject[])[0], { family: question.episode_family, context: question.context, root_item_id: question.id });
  (packet.steps as JsonObject[])[0].observation_ids = [observationId];
  const provenance = (packet.administration_provenance as JsonObject[])[0];
  provenance.item_id = question.id;
  provenance.option_order = [option.id];
  delete packet.content_sha256;
  packet.content_sha256 = digest(packet);

  const layers: Record<string, JsonObject> = {};
  for (const reportType of ["IFS", "PV", "ATT"] as const) {
    const prepared = preparePwrp71Request({ packet, reportType, questionSource: base.questionSource, reportSource: base.reportSource });
    assert.equal(prepared.ok, true, JSON.stringify(prepared.issues));
    if (!prepared.ok) return;
    const value = { ...base, packet, request: prepared.value, observationId };
    const generated = await generateCanonicalReport(sourceOptions(value, sourceProvider(value)));
    assert.equal(generated.ok, true, JSON.stringify(generated));
    if (!generated.ok) return;
    layers[reportType] = (generated.value.artifact as { draft: JsonObject }).draft;
  }

  for (const reportType of ["MAP", "IFS", "PV", "ATT", "SYNTHESIS"] as ReportType[]) {
    const acceptedLayers = reportType === "SYNTHESIS" ? layers : undefined;
    const prepared = preparePwrp71Request({ packet, reportType, questionSource: base.questionSource,
      reportSource: base.reportSource, acceptedLayers });
    assert.equal(prepared.ok, true, `${reportType}: ${JSON.stringify(prepared.issues)}`);
    if (!prepared.ok) continue;
    const value = { ...base, packet, request: prepared.value, observationId };
    const calls: ReturnType<typeof requestData>[] = [];
    let manuscriptCalls = 0;
    let reviewCalls = 0;
    const provider = sourceProvider(value, (request): JsonObject | undefined => {
      if (request.schemaName.includes("_manuscript_")) {
        manuscriptCalls += 1;
        if (manuscriptCalls === 1) return { manuscript: 4 };
        if (manuscriptCalls === 3) return { manuscript: manuscript.replace("calls the response", "names the response") };
      }
      if (request.schemaName.includes("_source_review_") && ++reviewCalls === 1) {
        return { proposed_manuscript: null, verdict: "revise", revision_target: "manuscript", summary: "Clarify who chose the name.",
          quality_assessment: { source_fidelity: "revise", richness: "adequate", prose: "adequate" },
          issues: [{ id: "issue-1", disposition: "blocking", category: "fidelity", owner: "manuscript",
            anchor_ids: ["paragraph-1"], evidence_ids: [observationId],
            ...(reportType === "SYNTHESIS" ? { layer_references: [] } : {}),
            problem: "The naming is unclear.", reader_impact: "The reader may misattribute the label.",
            requested_change: "Clarify the naming." }] };
      }
    }, request => { calls.push(requestData(request)); });
    const result = await generateCanonicalReport(sourceOptions(value, provider));
    assert.equal(result.ok, true, `${reportType}: ${JSON.stringify(result)}`);
    assert.equal(calls.length, 7, reportType);
    const initial = calls[0].source_record as JsonObject;
    assert.match(account(initial), /own pace/iu);
    assert.deepEqual(calls[1].source_record, initial, "format correction retains the initial writer view");
    assert.ok(calls[1].format_correction);
    const canonical = calls[2].source as JsonObject;
    const context = canonical.authored_question_context as JsonObject;
    const record = buildSourceAnswerRecord(packet, context);
    assert.deepEqual(initial, buildSourceAuthorRecord(record, context));
    assert.equal((situations(record)[0].answers as JsonObject[])[0].answer, option.text);
    assert.deepEqual(calls[3].source, canonical, "review receives the same canonical source as annotation");
    assert.deepEqual(calls[4].source_record, record, "semantic repair receives the original answer record");
    assert.ok(calls[4].repair);
    assert.deepEqual(calls[5].source, canonical);
    assert.deepEqual(calls[6].source, canonical);
    assert.equal(situations(initial)[0].answers, undefined);
  }
});
