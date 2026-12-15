import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { loadPwqe51SourcePackage } from "../../lib/question-engine/pwqe51-source.ts";
import type { JsonObject } from "../../lib/question-engine/types.ts";
import { validateCurrentPwrp71Artifact } from "../../lib/server/reports/pwrp71-artifact.ts";
import { FORMULATION_COMPILER, compileFormulation } from "../../lib/server/reports/pwrp71-formulation-compiler.ts";
import { CLAIM_GRAPH_VERSION } from "../../lib/server/reports/pwrp71-claim-graph.ts";
import { digest } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import { buildPwrp71AuthoredQuestionContext } from "../../lib/server/reports/pwrp71-question-context.ts";
import { PWRP71_PRODUCT_FRAME } from "../../lib/server/reports/pwrp71-render.ts";
import { annotationRulesDigest, compileSourceAnnotation, parseSourceManuscript } from "../../lib/server/reports/pwrp71-source-annotation.ts";
import { buildSourceAnswerRecord } from "../../lib/server/reports/pwrp71-source-record.ts";
import { loadPwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";
import { validatePwrp71ReportDraft } from "../../lib/server/reports/pwrp71-validation.ts";

const evaluation = "private-evaluation-situation";
const reply = "private-reply-situation";
const knownWait = "private-known-wait-situation";
const otherWait = "private-other-wait-situation";
const care = "private-care-situation";
const person = "private-person-id";

async function fixture() {
  const [source, questionSource] = await Promise.all([loadPwrp71SourcePackage(), loadPwqe51SourcePackage()]);
  function observation(optionId: string, occurrenceId: string, stepId = "first", options: Partial<JsonObject> = {}) {
    const question = questionSource.questionBank.items.find(item => item.id === optionId.split(".")[0])!;
    const option = question.options.find(option => option.id === optionId)!;
    return {
      id: `private-${optionId}-${stepId}`, response_id: `private-response-${optionId}`, item_id: question.id,
      option_id: option.id, variant: "base", text: option.text, reported_value: option.reported_value ?? option.text,
      capture: question.captures, source_version: question.version, occurrence_id: occurrenceId, step_id: stepId,
      basis: "actual_recalled", mode: "single", person_id: null, signals: [...(option.candidate_signals ?? [])], ...options,
    };
  }
  function episode(id: string, context: string, family = context, links: Partial<JsonObject> = {}) {
    return { id, context, family, basis: "actual_recalled", linked_from: null, distinct_from: [], ...links };
  }

  const prep = observation("M02.rehearse", evaluation);
  const delayed = observation("M17.reread", reply, "first", { person_id: person });
  const recoveryQuestion = questionSource.questionBank.items.find(item => item.id === "D36")!;
  const recovery = recoveryQuestion.options.slice(0, 2).map((option, index) =>
    observation(option.id, reply, `private-recovery-step-${index}`, { response_id: "private-recovery-response", mode: "order_unknown" }));
  const observations = [prep, observation("M03.exposure", evaluation), observation("D04.sign", evaluation),
    observation("D02.prevent", evaluation), observation("D02.feel", evaluation, "later"),
    delayed, observation("D43.information", reply), ...recovery,
    observation("D42.fine", knownWait), observation("D42.fine", otherWait, "later"),
    observation("D18.want", care), observation("D19.burden", care, "first", { basis: "remembered_expectation" })];
  const observationsByStep = new Map<string, typeof observations>();
  for (const entry of observations) {
    const stepKey = `${entry.occurrence_id}:${entry.step_id}`;
    const current = observationsByStep.get(stepKey) ?? [];
    current.push(entry);
    observationsByStep.set(stepKey, current);
  }
  const body = {
    format: "patternwork-router-evidence-v1",
    release_id: questionSource.questionBank.release,
    snapshot_id: "private-snapshot",
    source_binding: questionSource.manifest.source_binding,
    observations,
    episodes: [episode(evaluation, "evaluation"), episode(reply, "close_relationship", "reply_wait", { person_id: person }),
      episode(knownWait, "close_relationship", "known_delay", { linked_from: reply, distinct_from: [reply] }),
      episode(otherWait, "close_relationship", "known_delay", { linked_from: reply }), episode(care, "receiving_care")],
    steps: [...observationsByStep].map(([id, entries]) => ({ id, occurrence_id: entries[0].occurrence_id, step_id: entries[0].step_id, observation_ids: entries.map(entry => entry.id) })),
    sequence_edges: [{ id: "private-sequence-edge", occurrence_id: reply, from_step: recovery[0].step_id, to_step: recovery[1].step_id,
      relation: "order_unknown", meaning: "reported_recovery_order", evidence_ids: recovery.map(entry => entry.id), first_not_helping: false }],
    referent_scopes: [{ person_id: person, role: "friend" }],
    context_comparisons: [
      { occurrence_id: knownWait, linked_from: reply, distinct_from: [reply], basis: "respondent_confirmed_distinctness" },
      { occurrence_id: otherWait, linked_from: reply, distinct_from: [], basis: "respondent_cannot_tell_distinctness" },
    ],
    reported_context_controls: [{ id: "private-control-id", occurrence_id: care, fact: "need_became_known", value: false }],
    target_resolutions: [],
    missingness: [{ status: "prefer_not" }],
    unresolved_bindings: [{ reason: "private-unresolved-binding" }],
    interpretation_disputes: [{ effect: "private-analytical-dispute" }],
    administration_provenance: observations.map(entry => ({ live_response_id: entry.response_id })),
  };
  const packet = { ...body, content_sha256: digest(body) } as JsonObject;
  const context = buildPwrp71AuthoredQuestionContext(packet, questionSource);
  return { source, packet, context, prep, delayed, questionSource, observation };
}

test("IFS answer record preserves exact authored context, comparison, selections, and response links", async () => {
  const { packet, context, prep, delayed } = await fixture();
  const originalPacket = structuredClone(packet);
  const record = buildSourceAnswerRecord(packet, context);
  assert.deepEqual(buildSourceAnswerRecord(packet, context), record);
  assert.deepEqual(packet, originalPacket);
  assert.doesNotMatch(JSON.stringify(record), /private-|prefer_not|interpretation_rule|candidate_signals/u);
  const situations = record.situations as JsonObject[];
  const answers = (situation: number) => situations[situation].answers as JsonObject[];
  const bound = (answer: JsonObject, key: string) => (answer.bindings as JsonObject)[key] as JsonObject;
  assert.equal(situations.flatMap(s => s.answers).length, (packet.observations as JsonObject[]).length);
  assert.equal(answers(0)[0].question, "Before {evaluator} looked at something you had done, how did you get ready?");
  assert.equal(answers(0)[0].answer, prep.text);
  const prepRef = [{ answer_id: answers(0)[0].answer_id, answer: prep.text }];
  assert.deepEqual(bound(answers(0)[1], "authored_referent").answers, prepRef);
  assert.deepEqual(bound(answers(0)[2], "response_label").answers, prepRef);
  assert.deepEqual(bound(answers(0)[3], "response_label"), { status: "resolved_single", answers: prepRef });
  assert.equal(answers(0)[3].aim_kind, "stated_aim");
  assert.equal(answers(0)[3].answer, "What might happen next.");
  assert.deepEqual(bound(answers(0)[4], "response_label"), { status: "unbound", answers: [] });
  assert.deepEqual(bound(answers(1)[1], "contact_response_label").answers, [{ answer_id: answers(1)[0].answer_id, answer: delayed.text }]);
  assert.equal(answers(1)[2].response_id, answers(1)[3].response_id);
  assert.equal(answers(1)[2].selection_mode, "order_unknown");
  assert.deepEqual(situations[1].sequence, [{ from_step: answers(1)[2].step, to_step: answers(1)[3].step, relation: "order_unknown",
    meaning: "reported_recovery_order", answers: [answers(1)[2].answer_id, answers(1)[3].answer_id], first_not_helping: false }]);
  assert.deepEqual(record.referent_scopes, [{ person: answers(1)[0].person, role: "friend" }]);
  assert.deepEqual(situations[2].distinct_from, [situations[1].situation]);
  assert.equal(situations[3].distinct_from, undefined);
  assert.equal((record.context_comparisons as JsonObject[])[1].basis, "respondent_cannot_tell_distinctness");
  assert.deepEqual(bound(answers(4)[1], "exposed_experience").answers, [{ answer_id: answers(4)[0].answer_id, answer: answers(4)[0].answer }]);
  assert.equal(answers(4)[1].basis, "remembered_expectation");
  assert.deepEqual(situations[4].reported_context_controls, [{ fact: "need_became_known", value: false }]);
});

test("D58 binds the exact previously displayed trigger within the ordered comparison pair", async () => {
  const { packet, questionSource, observation } = await fixture();
  const trigger = observation("M18.upset", reply);
  const secondTrigger = observation("D43.information", knownWait);
  const comparison = observation("D58.absent", reply, "comparison");
  const nextConcern = observation("D03.judged", reply);
  const earlierAnswers = [observation("M03.exposure", evaluation), observation("M17.reread", reply), observation("M18.busy", knownWait),
    observation("M17.reread", knownWait, "first", { id: "private-matching-action", response_id: "private-matching-response" })];
  const pair = { resolution_ids: [comparison.id], comparison_ids: [reply, knownWait] };
  function recordFor(priorConcerns: JsonObject[], targetResolutions: JsonObject[]) {
    const { content_sha256: _oldDigest, ...body } = packet;
    const inputs = { ...body, observations: [...earlierAnswers, ...priorConcerns, comparison, nextConcern], sequence_edges: [], target_resolutions: targetResolutions };
    const currentPacket = { ...inputs, content_sha256: digest(inputs) };
    const context = buildPwrp71AuthoredQuestionContext(currentPacket, questionSource);
    return buildSourceAnswerRecord(currentPacket, context);
  }
  function links(record: JsonObject): JsonObject {
    return (record.situations as JsonObject[]).flatMap(situation => situation.answers as JsonObject[])
      .find(answer => String(answer.question).includes("{candidate_trigger_label}"))?.bindings as JsonObject;
  }

  const resolved = recordFor([trigger, secondTrigger], [pair]);
  const situations = resolved.situations as JsonObject[];
  const firstSelectedConcern = (situations[1].answers as JsonObject[]).find(answer => answer.answer === trigger.text)!;
  assert.deepEqual(links(resolved).comparison_situations, [situations[1].situation, situations[2].situation]);
  assert.deepEqual(links(resolved).candidate_trigger_label, {
    status: "resolved_single", answers: [{ answer_id: firstSelectedConcern.answer_id, answer: trigger.text }],
  });
  assert.doesNotMatch(JSON.stringify(resolved), /relational_threat|practical_aim|prevent_exposure|trigger_not_necessary|private-/u);
  assert.deepEqual(links(recordFor([], [pair])).candidate_trigger_label, { status: "unbound", answers: [] });
  assert.deepEqual(links(recordFor([trigger], [])).candidate_trigger_label, { status: "unbound", answers: [] });
  assert.deepEqual(links(recordFor([trigger], [pair, { ...pair, comparison_ids: [knownWait, reply] }])).candidate_trigger_label,
    { status: "ambiguous", answers: [] });
});

const manuscript = "# Making room\r\n\r\nYou rehearsed what you would say.  \r\nOne sentence at a time.\r\n\r\n\r\n## The Rehearser\r\n\r\nThere is a reason to want a little time.\r\n\r\n";

async function annotationFixture() {
  const { source, packet, prep } = await fixture();
  const claim = {
    id: "rehearsal", text: prep.text, kind: "reported", constructs: ["description"],
    scope: { level: "occurrence", description: "This evaluation situation" },
    direct_evidence_ids: [prep.id], direct_counterevidence_ids: [], sequence_edge_ids: [], depends_on_claim_ids: [],
    support_basis: ["direct_report"], rationale: "The selected evaluation response reports rehearsing.", remaining_uncertainty: [],
  };
  const authored = {
    claims: [claim], name_registry: [{ name_id: "rehearser", name: "The Rehearser", entity_kind: "ifs_part",
      role: "descriptive_pattern", author_generated: true, supporting_claim_ids: [claim.id] }],
    relationships: [], exile_assessments: [], passage_links: [{ anchor_id: "paragraph-1", claim_ids: [claim.id] }],
  };
  const compile = {
    reportType: "IFS" as const, manuscript, authored, source, packet, attemptId: "annotation-attempt", authorAttemptId: "author-attempt",
    annotationRulesSha256: annotationRulesDigest(source, "IFS"),
  };
  return { compile, authored, source, packet, prep };
}

test("IFS annotation closes references and anchors without altering the exact article", async () => {
  const { compile, authored, source, packet, prep } = await annotationFixture();
  const parsed = parseSourceManuscript(manuscript);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.value.anchors.map(anchor => [anchor.anchor_id, anchor.section_id]), [
    ["title", null], ["paragraph-1", "section-0"], ["heading-1", "section-1"], ["paragraph-2", "section-1"],
  ]);
  assert.equal(parsed.value.sections[0].text, "You rehearsed what you would say.  \r\nOne sentence at a time.");
  const artifact = compileSourceAnnotation(compile);
  assert.equal(artifact.ok, true, JSON.stringify(artifact.issues));
  if (!artifact.ok) return;
  assert.equal(artifact.value.draft.manuscript, manuscript);
  assert.equal(artifact.value.report_markdown, `${manuscript}\n\n---\n\n*${PWRP71_PRODUCT_FRAME}*\n`);
  const annotation = artifact.value.source_annotation as JsonObject;
  const graph = annotation.graph as JsonObject;
  assert.deepEqual(annotation.authored, authored);
  assert.deepEqual(annotation.compilation, compileFormulation(authored, packet, annotation.binding as JsonObject).derivation);
  assert.equal(annotation.manuscript_sha256, createHash("sha256").update(manuscript).digest("hex"));
  assert.deepEqual((graph.claims as JsonObject[])[0].evidence_ids, [prep.id]);
  assert.deepEqual(((graph.claims as JsonObject[])[0].scope as JsonObject).occurrence_ids, [evaluation]);
  assert.equal((graph.name_registry as JsonObject[])[0].name, "The Rehearser");
  assert.deepEqual((artifact.value.draft.sections as JsonObject[]).map(section => section.claim_ids), [["rehearsal"], []]);
  assert.equal(artifact.value.formulation, undefined);
  assert.equal(artifact.value.presentation, undefined);
  assert.equal(artifact.value.composition_admission, undefined);
  const canonical = validateCurrentPwrp71Artifact({ value: artifact.value, reportType: "IFS", snapshotId: String(packet.snapshot_id), packet, source });
  assert.deepEqual(canonical, artifact);
  const outdatedDraft = validatePwrp71ReportDraft({ value: { ...artifact.value.draft, formulation_sha256: "a".repeat(64) },
    reportType: "IFS", snapshotId: String(packet.snapshot_id), packet, source });
  assert.equal(outdatedDraft.ok, false);
});

async function relationshipAnnotationFixture() {
  const { compile, authored, prep } = await annotationFixture();
  const report = { ...authored.claims[0], direct_counterevidence_ids: [(compile.packet.observations as JsonObject[])[1].id as string] };
  const premise = {
    ...report, id: "preparation", direct_evidence_ids: [], direct_counterevidence_ids: [],
    depends_on_claim_ids: [report.id],
  };
  const interpretation = {
    ...premise, id: "protective-relation", text: "The pause makes room to rehearse.",
    kind: "supported_interpretation", constructs: ["part_relationship"], support_basis: ["model_formulation"],
    depends_on_claim_ids: [premise.id],
  };
  return {
    ...compile,
    manuscript: manuscript + "## The Pauser\r\n\r\nWaiting gives you time to prepare.\r\n",
    authored: {
      ...authored,
      claims: [report, premise, interpretation],
      name_registry: [...authored.name_registry, {
        ...authored.name_registry[0], name_id: "pauser", name: "The Pauser", supporting_claim_ids: [interpretation.id],
      }],
      relationships: [{
        id: "preparation-relation", from_name_id: "pauser", to_name_id: "rehearser", relation: "reinforces",
        claim_ids: [report.id, interpretation.id, premise.id],
      }],
      passage_links: [...authored.passage_links, { anchor_id: "paragraph-3", claim_ids: [premise.id, interpretation.id] }],
    },
    evidenceId: prep.id,
  };
}

test("IFS projects redundant reported relationship premises through the interpretation", async () => {
  const { evidenceId, ...input } = await relationshipAnnotationFixture();
  const { authored, packet, source } = input;
  const original = structuredClone(authored);
  const artifact = compileSourceAnnotation(input);
  assert.equal(artifact.ok, true, JSON.stringify(artifact.issues));
  if (!artifact.ok) return;
  const annotation = artifact.value.source_annotation as JsonObject;
  const graph = annotation.graph as JsonObject;
  const compiled = compileFormulation(authored, packet, annotation.binding as JsonObject);
  const relationships = [{ ...authored.relationships[0], claim_ids: ["protective-relation"] }];
  assert.deepEqual(authored, original);
  assert.deepEqual(annotation.authored, original);
  assert.deepEqual(annotation.compilation, compiled.derivation);
  assert.deepEqual(compiled.value.relationships, original.relationships);
  assert.deepEqual(graph.relationships, relationships);
  assert.deepEqual(artifact.value.draft.relationships, relationships);
  assert.deepEqual(graph.passage_links, original.passage_links);
  assert.deepEqual(graph.name_registry, original.name_registry);
  assert.deepEqual(graph.claims, compiled.value.claims);
  assert.deepEqual((graph.claims as JsonObject[])[2].evidence_ids, [evidenceId]);
  assert.deepEqual((graph.claims as JsonObject[])[2].counterevidence_ids, authored.claims[0].direct_counterevidence_ids);
  assert.equal(artifact.value.draft.manuscript, input.manuscript);
  assert.equal(artifact.value.report_markdown, `${input.manuscript}\n\n---\n\n*${PWRP71_PRODUCT_FRAME}*\n`);
  assert.deepEqual(validateCurrentPwrp71Artifact({
    value: artifact.value, reportType: "IFS", snapshotId: String(packet.snapshot_id), packet, source,
  }), artifact);

  const priorRules = digest({
    contract: "PWRP-IFS-SOURCE-ANNOTATION-1", compiler: FORMULATION_COMPILER, claim_graph: CLAIM_GRAPH_VERSION,
    prompt: source.prompts.ifsAnnotation, schema: source.schemas.reportFormulation,
  });
  assert.equal(compileSourceAnnotation({ ...input, annotationRulesSha256: priorRules }).issues[0]?.code, "annotation_rules_binding");
});

test("a question about a supported relationship remains visible without becoming evidence for it", async () => {
  const input = await relationshipAnnotationFixture();
  const [report, premise, interpretation] = input.authored.claims;
  const second = { ...interpretation, id: "other-view", depends_on_claim_ids: [interpretation.id] };
  const question = { ...interpretation, id: "question", kind: "open_question", constructs: [],
    text: "Is speaking easier after the pause?", depends_on_claim_ids: [report.id, premise.id, interpretation.id] };
  const unrelated = { ...report, id: "other-report" };
  const supported = [interpretation.id, second.id];
  const links = input.authored.passage_links.map(link => link.anchor_id === "paragraph-3"
    ? { ...link, claim_ids: [...link.claim_ids, second.id, question.id] } : link);
  const make = (claim = question, ids = [...supported, claim.id]) => ({
    ...input.authored, claims: [...input.authored.claims, second, unrelated, claim], passage_links: links,
    relationships: [{ ...input.authored.relationships[0], claim_ids: ids }],
  });
  const authored = make();
  const result = compileSourceAnnotation({ ...input, authored });
  assert.ok(result.ok, JSON.stringify(result.issues));
  const annotation = result.value.source_annotation as JsonObject;
  assert.deepEqual(annotation.authored, make());
  const graph = annotation.graph as JsonObject;
  assert.deepEqual(graph.relationships, make(question, supported).relationships);
  assert.deepEqual(graph.passage_links, links);
  assert.ok((graph.claims as JsonObject[]).some(claim => claim.id === question.id && claim.kind === "open_question"));
  assert.deepEqual(validateCurrentPwrp71Artifact({ value: result.value, reportType: "IFS",
    snapshotId: String(input.packet.snapshot_id), packet: input.packet, source: input.source }), result);
  for (const invalid of [
    make(question, [question.id]),
    make({ ...question, depends_on_claim_ids: [interpretation.id, unrelated.id] }),
    make({ ...question, kind: "not_assessed" }),
    make({ ...question, direct_evidence_ids: report.direct_evidence_ids }),
    make({ ...question, direct_counterevidence_ids: report.direct_counterevidence_ids }),
  ]) {
    const rejected = compileSourceAnnotation({ ...input, authored: invalid });
    assert.ok(rejected.issues.some(issue => issue.code === "relationship_claim"), JSON.stringify(rejected.issues));
  }
});

test("IFS still rejects relationship links without eligible interpretation support", async () => {
  const input = await relationshipAnnotationFixture();
  const [report, premise, interpretation] = input.authored.claims;
  const unrelated = { ...report, id: "unrelated" };
  const open = { ...report, id: "open", kind: "open_question" };
  const unassessed = { ...report, id: "unassessed", kind: "not_assessed" };
  const claims = [...input.authored.claims, unrelated, open, unassessed];
  for (const claimIds of [
    [report.id, premise.id],
    ...[unrelated.id, open.id, unassessed.id, "unknown"].map(id => [report.id, interpretation.id, id]),
  ]) {
    const relationships = [{ ...input.authored.relationships[0], claim_ids: claimIds }];
    const rejected = compileSourceAnnotation({ ...input, authored: { ...input.authored, claims, relationships } });
    assert.deepEqual(rejected.issues.map(issue => issue.code), ["relationship_claim"], claimIds.join(", "));
  }

  const cycle = { ...report, depends_on_claim_ids: [interpretation.id] };
  assert.ok(compileSourceAnnotation({
    ...input, authored: { ...input.authored, claims: [cycle, premise, interpretation] },
  }).issues.some(issue => issue.code === "compiler_dependency_unresolved"));
  const { content_sha256: _previousDigest, ...packet } = input.packet;
  const stalePacket = { ...packet, invalidated_response_ids: [(packet.observations as JsonObject[])[0].response_id] };
  assert.ok(compileSourceAnnotation({
    ...input, packet: { ...stalePacket, content_sha256: digest(stalePacket) },
  }).issues.some(issue => issue.code === "stale_observation"));
});

test("IFS takeover still needs an interpreted handoff and a reported before edge", async () => {
  const input = await relationshipAnnotationFixture();
  const [report, premise, interpretation] = input.authored.claims;
  const relationships = [{ ...input.authored.relationships[0], relation: "takes_over_from" }];
  const reportedHandoff = { ...report, constructs: ["handoff"] };
  const unsupported = compileSourceAnnotation({
    ...input, authored: { ...input.authored, relationships, claims: [reportedHandoff, premise, interpretation] },
  });
  assert.deepEqual(unsupported.issues.map(issue => issue.code), ["relationship_handoff"]);

  const [sequence] = input.packet.sequence_edges as JsonObject[];
  const interpretedHandoff = { ...interpretation, constructs: ["handoff"], sequence_edge_ids: [sequence.id] };
  const authored = { ...input.authored, relationships, claims: [report, premise, interpretedHandoff] };
  const unsequenced = compileSourceAnnotation({ ...input, authored });
  assert.deepEqual(unsequenced.issues.map(issue => issue.code), ["handoff_sequence"]);

  const { content_sha256: _previousDigest, ...packet } = input.packet;
  const sequencedPacket = { ...packet, sequence_edges: [{ ...sequence, relation: "before" }] };
  const sequenced = compileSourceAnnotation({ ...input, authored, packet: { ...sequencedPacket, content_sha256: digest(sequencedPacket) } });
  assert.equal(sequenced.ok, true, JSON.stringify(sequenced.issues));
});

test("IFS rejects changed article, annotations, labels, and references even when outer metadata is rehashed", async () => {
  const { compile, authored, source, packet, prep } = await annotationFixture();
  const artifact = compileSourceAnnotation(compile);
  assert.equal(artifact.ok, true, JSON.stringify(artifact.issues));
  if (!artifact.ok) return;
  const check = (value: unknown) => validateCurrentPwrp71Artifact({ value, reportType: "IFS", snapshotId: String(packet.snapshot_id), packet, source });
  const alteredManuscript = structuredClone(artifact.value);
  alteredManuscript.draft.manuscript = manuscript.replace("One sentence", "Every sentence");
  assert.equal(check(alteredManuscript).issues[0]?.code, "annotation_manuscript_binding");

  const alteredAnnotation = structuredClone(artifact.value);
  const annotation = alteredAnnotation.source_annotation as JsonObject;
  ((annotation.graph as JsonObject).passage_links as JsonObject[])[0].claim_ids = ["invented"];
  const { content_sha256: _savedHash, ...body } = annotation;
  annotation.content_sha256 = digest(body);
  assert.equal(check(alteredAnnotation).issues[0]?.code, "annotation_integrity");
  const invalidAnchor = { ...authored, passage_links: [{ anchor_id: "paragraph-300", claim_ids: ["rehearsal"] }] };
  assert.equal(compileSourceAnnotation({ ...compile, authored: invalidAnchor }).ok, false);
  const invalidClaim = { ...authored, passage_links: [{ anchor_id: "paragraph-1", claim_ids: ["invented"] }] };
  assert.equal(compileSourceAnnotation({ ...compile, authored: invalidClaim }).issues[0]?.code, "annotation_passage_claim");
  const invalidSource = { ...authored, claims: [{ ...authored.claims[0], direct_evidence_ids: ["invented"] }] };
  assert.equal(compileSourceAnnotation({ ...compile, authored: invalidSource }).ok, false);
  const invalidLabel = { ...authored, name_registry: [{ ...authored.name_registry[0], name: "Invented Label" }] };
  assert.equal(compileSourceAnnotation({ ...compile, authored: invalidLabel }).issues[0]?.code, "annotation_label");
  assert.equal(compileSourceAnnotation({ ...compile, attemptId: compile.authorAttemptId }).issues[0]?.code, "annotation_attempts");
  assert.equal(compileSourceAnnotation({ ...compile, annotationRulesSha256: "b".repeat(64) }).issues[0]?.code, "annotation_rules_binding");
  assert.equal(compileSourceAnnotation({ ...compile, manuscript: manuscript + `You recorded ${prep.id}.` }).issues[0]?.code, "reader_internal_source_id");
});
