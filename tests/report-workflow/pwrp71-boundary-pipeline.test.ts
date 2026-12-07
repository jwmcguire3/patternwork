import assert from 'node:assert/strict';
import test from 'node:test';
import {
  artifactFormulationIssues,
  attachFormulation,
  digest,
  providerBoundaryFormulation,
  runFormulationPipeline,
  sealFormulation,
  type Binding,
  type Row,
  type Stage,
} from '../../lib/server/reports/pwrp71-formulation-core.ts';
import { compileFormulation } from '../../lib/server/reports/pwrp71-formulation-compiler.ts';
import {
  boundaryDigest,
  boundaryRulesDigest,
  createBoundaryRequest,
  sealBoundaryAdmission,
  type BoundaryOutput,
  type BoundaryRequest,
} from '../../lib/server/reports/pwrp71-boundary.ts';
import { assertProviderPayloadPrivacy, REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT } from '../../lib/server/openrouter/privacy-boundary.ts';

const source: Row = {
  observations: [
    { id: 'O1', occurrence_id: 'E1', person_id: null, text: 'I explained because I hoped to feel better.' },
    { id: 'O2', occurrence_id: 'E2', person_id: null, text: 'The later activity made no noticeable difference.' },
  ],
  sequence_edges: [],
};
const binding: Binding = {
  report_type: 'IFS', report_release: 'PWRP-7.1.0-candidate.1', release_id: 'PWQE-5.1.0',
  snapshot_id: 'snapshot-1', evidence_sha256: 'e'.repeat(64), analysis_sha256: 'a'.repeat(64),
};
const manifest = 'm'.repeat(64);

function authored(applicability = 'During a later activity, attention shifted away from feeling and no change was noticed; quiet music was enjoyable in its own right.'): Row {
  return {
    ...binding,
    formulation_contract: 'PWRP-FORMULATION-7',
    claims: [{
      id: 'C1', text: 'Explanation was intended to ease distress.', kind: 'reported', constructs: [],
      scope: { level: 'occurrence', description: 'One recalled attempt.' },
      direct_evidence_ids: ['O1'], direct_counterevidence_ids: [], depends_on_claim_ids: [], sequence_edge_ids: [],
      support_basis: ['direct_report'], rationale: 'The person stated this aim.', remaining_uncertainty: [],
    }],
    name_registry: [
      { name_id: 'N1', name: 'Lantern', role: 'manager', entity_kind: 'ifs_part', supporting_claim_ids: ['C1'] },
      { name_id: 'N2', name: 'Brake', role: 'protective_part', entity_kind: 'ifs_part', supporting_claim_ids: ['C1'] },
    ],
    relationships: [{ id: 'R1', from_name_id: 'N1', to_name_id: 'N2', relation: 'checks', claim_ids: ['C1'] }],
    units: [
      { id: 'U1', kind: 'mechanism', statement: 'Lantern wants to explain so distress might ease, while Brake slows a refusal when conflict feels close.',
        applicability, claim_ids: ['C1'], entity_ids: ['N1', 'N2'], importance: 'core', delivery: 'develop' },
      { id: 'U2', kind: 'need', statement: 'Agreed help was appreciated, although receiving it felt uncomfortable because wanting seemed visible.',
        applicability: 'When the help was offered and accepted.', claim_ids: ['C1'], entity_ids: ['N1', 'N2'], importance: 'supporting', delivery: 'develop' },
    ],
    selected_unit_ids: ['U1', 'U2'],
    central_tensions: [{ id: 'T1', statement: 'Wanting relief can coexist with caution about what happens next.', unit_ids: ['U1', 'U2'] }],
    organizing_unit_ids: ['U1', 'U2'],
    development_order: [{ purpose: 'Move from aim to outcome and relationship.', reader_gain: 'Keep what was hoped for distinct from what happened.',
      advances_tension_ids: ['T1'], unit_ids: ['U1', 'U2'], reframes_unit_ids: [] }],
    exile_assessments: [], alternatives: [], coverage: [], layer_references: [], portraits: [],
  };
}

function plan(withRequest = false, privatePlan = false): Row {
  return {
    portrait_account: { text: privatePlan ? 'The agreed help mattered; explain that the private file does not specify the object.' : 'Move from an aim for relief to the actual mixed outcome.', unit_ids: ['U1', 'U2'] },
    movements: [{
      reader_gain: 'Understand how the wish to ease distress can coexist with caution.',
      approach: privatePlan ? 'Keep the object unspecified because the evidence does not establish it.' : 'Open with the aim, then develop the actual outcome and the relationship between the two meanings.',
      unit_ids: ['U1', 'U2'],
    }],
    formulation_requests: withRequest ? [{ unit_ids: ['U1'], aspect: 'missing_condition', detail: 'Clarify when the wish for relief and the actual outcome diverge.' }] : [],
  };
}

function narrative(title = 'An aim and what followed'): Row {
  return {
    title, title_unit_ids: ['U1'], formulation_requests: [],
    sections: [{ id: 'S1', heading: 'What was hoped for', paragraphs: [{
      text: 'Lantern hopes an explanation may ease distress, but the later attempt brings no noticeable change. The appreciation and discomfort around receiving help remain together.',
      unit_ids: ['U1', 'U2'],
    }] }],
  };
}

function accepted(request: BoundaryRequest): BoundaryOutput {
  return {
    inspected_input_sha256: request.inspected_input_sha256,
    verdict: 'accept',
    coverage: request.inventory.map(item => ({ ...item, status: item.path.startsWith('$/presentation_brief/') ? 'editorial_guidance' : 'reader_meaning' })),
    issues: [],
  };
}

function rejected(request: BoundaryRequest, path: string, reason = 'This value mixes a private proof note with useful substance.'): BoundaryOutput {
  return {
    inspected_input_sha256: request.inspected_input_sha256,
    verdict: 'reject',
    coverage: request.inventory.map(item => ({ ...item, status: item.path === path ? 'private_or_mixed' : 'reader_meaning' })),
    issues: [{ path, reason, unit_ids: ['U1'], repair_owner: path.startsWith('$/writer_view/') ? 'formulation' : path.startsWith('$/presentation_brief/') ? 'presentation' : 'supplement' }],
  };
}

type Inspect = (request: BoundaryRequest) => BoundaryOutput;
interface HarnessOptions {
  formulations?: Row[];
  plans?: Row[];
  narratives?: Row[];
  inspector?: Inspect;
  malformedBoundary?: 'coverage' | 'attempt' | 'provider_failure' | 'indeterminate' | 'non_stop';
  seed?: ReturnType<typeof sealFormulation>;
  narrativeErrorOnBadTitle?: boolean;
  presentationErrorOnPrivatePlan?: boolean;
  review?: (formulationSha: string, draft: Row) => Row;
}

function harness(options: HarnessOptions = {}) {
  const calls: { stage: Stage; data: Row; repair: boolean }[] = [];
  const inspections: BoundaryRequest[] = [];
  const savedPlans: Row[] = [];
  let formulationIndex = 0, planIndex = 0, narrativeIndex = 0, boundaryIndex = 0, reviewCount = 0;
  const formValues = options.formulations ?? [authored()];
  const planValues = options.plans ?? [plan()];
  const narrativeValues = options.narratives ?? [narrative()];
  const inspector = options.inspector ?? accepted;
  const pipeline = runFormulationPipeline<Row>({
    binding, manifest, source, ...(options.seed ? { seed: options.seed } : {}),
    presentationRulesSha256: 'c'.repeat(64), boundaryRulesSha256: boundaryRulesDigest(),
    saveFormulation: async () => {}, savePresentation: async value => { savedPlans.push(structuredClone(value.presentation)); },
    onBoundaryDiagnostics: () => {}, onPresentationDiagnostics: () => {}, onFormulationDiagnostics: () => {},
    check: (stage, value) => options.narrativeErrorOnBadTitle && stage === 'narrative' && value.title === 'BAD'
      ? [{ code: 'fixture_narrative_shape', path: '$.title', message: 'Private checker explanation must not be sent to the writer.' }]
      : options.presentationErrorOnPrivatePlan && stage === 'presentation' && JSON.stringify(value).includes('evidence does not establish it')
        ? [{ code: 'fixture_plan_shape', path: '$.movements/0/approach', message: 'A private validation explanation: evidence does not establish it.' }]
        : [],
    call: async (stage, data, repair) => {
      calls.push({ stage, data: structuredClone(data), repair });
      if (stage === 'formulation') {
        const value = formValues[Math.min(formulationIndex, formValues.length - 1)]!;
        formulationIndex++;
        return { ok: true, finishReason: 'stop', output: structuredClone(value) };
      }
      if (stage === 'presentation') {
        const value = planValues[Math.min(planIndex, planValues.length - 1)]!;
        planIndex++;
        return { ok: true, finishReason: 'stop', output: structuredClone(value) };
      }
      if (stage === 'narrative') {
        const value = narrativeValues[Math.min(narrativeIndex, narrativeValues.length - 1)]!;
        narrativeIndex++;
        return { ok: true, finishReason: 'stop', output: structuredClone(value) };
      }
      boundaryIndex++;
      const request = data as unknown as BoundaryRequest;
      inspections.push(structuredClone(request));
      if (options.malformedBoundary === 'provider_failure') return { ok: false, finishReason: 'error', message: 'Inspector unavailable.' };
      if (options.malformedBoundary === 'coverage') {
        const output = accepted(request);
        return { ok: true, finishReason: 'stop', attemptId: `inspect-${boundaryIndex}`, output: { ...output, coverage: output.coverage.slice(1) } as unknown as Row };
      }
      if (options.malformedBoundary === 'indeterminate') {
        const output = accepted(request);
        return { ok: true, finishReason: 'stop', attemptId: `inspect-${boundaryIndex}`, output: { ...output, verdict: 'indeterminate' } as unknown as Row };
      }
      if (options.malformedBoundary === 'non_stop') {
        return { ok: true, finishReason: 'length', attemptId: `inspect-${boundaryIndex}`, output: accepted(request) as unknown as Row };
      }
      if (options.malformedBoundary === 'attempt') return { ok: true, finishReason: 'stop', output: accepted(request) as unknown as Row };
      const output = inspector(request);
      return { ok: true, finishReason: 'stop', attemptId: `inspect-${boundaryIndex}`, output: structuredClone(output) as unknown as Row };
    },
    validateDraft: async (draft, _envelope, _presentation, admissions) => ({ ok: true, artifact: { draft, admissions } }),
    review: async (artifact, envelope) => {
      reviewCount++;
      const draft = (artifact as Row).draft;
      const review = options.review?.(envelope.content_sha256, draft) ?? {
        verdict: 'accept', revision_target: 'none', reviewed_formulation_sha256: envelope.content_sha256,
        issues: [], narrative_tasks: [], selection_assessment: { status: 'adequate', rationale: 'Fixture source review.' },
        quality_assessment: { narrative_quality: { status: 'adequate' } },
        editorial_assessment: Object.fromEntries(['recognizable_opening', 'distinctive_throughline', 'human_names', 'psychological_development', 'emotional_specificity', 'cumulative_structure', 'plain_language', 'nonrepetition', 'grounded_possibility'].map(key => [key, { status: 'pass' }])),
      };
      return { ok: true, verdict: review.verdict, review } as any;
    },
  });
  return { pipeline, calls, inspections, savedPlans, get reviewCount() { return reviewCount; } };
}

test('real pipeline gates exact planner and writer bundles before their author calls', async () => {
  const h = harness();
  const result = await h.pipeline;
  assert.equal(result.ok, true, result.ok ? '' : `${result.code}: ${JSON.stringify(result.issues)}`);
  assert.deepEqual(h.calls.map(call => call.stage), ['formulation', 'boundary', 'presentation', 'boundary', 'narrative']);
  assert.deepEqual(h.inspections.map(request => request.context.crossing), ['planner', 'writer']);
  const planner = h.inspections[0]!, writer = h.inspections[1]!;
  assert.deepEqual(planner.candidate.writer_view, writer.candidate.writer_view);
  assert.deepEqual(writer.candidate.presentation_brief, h.savedPlans[0]);
  const providerSafeEnvelope = providerBoundaryFormulation(result.formulation);
  const rawEnvelopeRequest = createBoundaryRequest({ ...planner.context, formulation_sha256: boundaryDigest(result.formulation) },
    source, result.formulation, planner.candidate);
  const projectedEnvelopeRequest = createBoundaryRequest({ ...planner.context, formulation_sha256: boundaryDigest(providerSafeEnvelope) },
    source, providerSafeEnvelope, planner.candidate);
  assert.doesNotThrow(() => assertProviderPayloadPrivacy(providerSafeEnvelope, 'v7.1', '$', REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT), 'projected envelope');
  assert.doesNotThrow(() => assertProviderPayloadPrivacy(source, 'v7.1', '$', REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT), 'current source');
  assert.doesNotThrow(() => assertProviderPayloadPrivacy(planner.candidate, 'v7.1', '$', REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT), 'inspector candidate');
  assert.throws(() => assertProviderPayloadPrivacy(rawEnvelopeRequest, 'v7.1', '$', REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT));
  assert.doesNotThrow(() => assertProviderPayloadPrivacy(projectedEnvelopeRequest, 'v7.1', '$', REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT));
  assert.deepEqual(planner.formulation, providerSafeEnvelope);
  assert.equal(planner.context.formulation_sha256, boundaryDigest(providerSafeEnvelope));
  assert.equal(providerSafeEnvelope.formulation.units[0].statement, result.formulation.formulation.units[0].statement);
  assert.equal(providerSafeEnvelope.formulation.units[0].applicability, result.formulation.formulation.units[0].applicability);
  assert.deepEqual(providerSafeEnvelope.formulation.label_registry.map((entity: Row) => entity.label), result.formulation.formulation.name_registry.map((entity: Row) => entity.name));
  assert.deepEqual(providerSafeEnvelope.authored_formulation.label_registry.map((entity: Row) => entity.label), result.formulation.authored_formulation.name_registry.map((entity: Row) => entity.name));
  assert.match(JSON.stringify(writer.candidate.writer_view), /no change was noticed/u);
  assert.match(JSON.stringify(writer.candidate.writer_view), /appreciated/u);
  assert.match(JSON.stringify(writer.candidate.writer_view), /Lantern/u);
  assert.match(JSON.stringify(writer.candidate.writer_view), /Brake/u);
  assert.match(JSON.stringify(writer.candidate.writer_view), /receiving it felt uncomfortable/u);
  assert.match(JSON.stringify(writer.candidate.presentation_brief), /actual outcome/u);
  assert.equal(h.calls.filter(call => call.stage === 'boundary').length + h.calls.filter(call => call.stage !== 'boundary').length <= 32, true);
  assert.equal(h.reviewCount, 1);
  if (result.ok) {
    assert.equal(result.presentation.binding.planner_admission_sha256, result.admissions.planner.content_sha256);
    assert.equal((result.artifact as Row).draft.writer_admission_sha256, result.admissions.writer.content_sha256);
    assert.equal((result.artifact as Row).admissions.writer.content_sha256, result.admissions.writer.content_sha256);
  }
});

test('mixed selected applicability is rejected, its substantive condition survives formulation repair, and the rebuilt plan is freshly gated', async () => {
  const note = 'The object of the wanting remains unspecified, so no recipient can be inferred.';
  const initial = authored(`The agreed help was appreciated and receiving it felt uncomfortable; ${note}`);
  const repaired = authored('The agreed help was appreciated, and receiving it felt uncomfortable because the wanting felt visible.');
  const reason = 'Private inspection explanation: this is a mixed evidence-absence defense.';
  const h = harness({ formulations: [initial, repaired], inspector: request => {
    const applicability = request.candidate.writer_view?.units?.[0]?.applicability ?? '';
    if (request.context.crossing === 'planner' && applicability.includes(note)) {
      return rejected(request, '$/writer_view/units/0/applicability', reason);
    }
    return accepted(request);
  } });
  const result = await h.pipeline;
  assert.equal(result.ok, true, result.ok ? '' : `${result.code}: ${JSON.stringify(result.issues)}`);
  assert.deepEqual(h.calls.filter(call => call.stage === 'formulation').map(call => call.repair), [false, true]);
  const plannerInspections = h.inspections.filter(request => request.context.crossing === 'planner');
  assert.equal(plannerInspections.length, 2);
  assert.match(JSON.stringify(plannerInspections[0]!.candidate.writer_view), /appreciated/u);
  assert.match(JSON.stringify(plannerInspections[0]!.candidate.writer_view), /uncomfortable/u);
  assert.match(JSON.stringify(plannerInspections[1]!.candidate.writer_view), /appreciated/u);
  assert.match(JSON.stringify(plannerInspections[1]!.candidate.writer_view), /uncomfortable/u);
  assert.match(JSON.stringify(plannerInspections[1]!.candidate.writer_view), /visible/u);
  assert.doesNotMatch(JSON.stringify(h.calls.find(call => call.stage === 'presentation')!.data), /unspecified|no recipient can be inferred|Private inspection explanation/u);
  const formulationRetry = h.calls.filter(call => call.stage === 'formulation')[1]!.data;
  assert.doesNotThrow(() => assertProviderPayloadPrivacy(formulationRetry, 'v7.1', '$', REVIEWED_IDENTITY_FREE_FIXTURE_CONTEXT));
  assert.equal('name_registry' in formulationRetry.previous_formulation, false);
  assert.deepEqual(formulationRetry.previous_formulation.label_registry.map((entity: Row) => entity.label), initial.name_registry.map((entity: Row) => entity.name));
  assert.equal(formulationRetry.previous_formulation.units[0].statement, initial.units[0].statement);
  assert.match(JSON.stringify(formulationRetry.boundary_feedback), /\$\/writer_view\/units\/0\/applicability/u);
  assert.match(JSON.stringify(formulationRetry.boundary_feedback), /applicability/u);
  assert.match(JSON.stringify(formulationRetry.boundary_feedback), /Private inspection explanation/u);
});

test('a rejected plan is regenerated from fixed locations; rejected plan text never reaches the writer or repair request', async () => {
  const reason = 'Private inspection explanation: the plan contains an evidence-boundary defense.';
  const h = harness({ plans: [plan(false, true), plan()], inspector: request => {
    const text = JSON.stringify(request.candidate.presentation_brief ?? {});
    if (request.context.crossing === 'writer' && text.includes('private file does not specify')) {
      return rejected(request, '$/presentation_brief/portrait_account/text', reason);
    }
    return accepted(request);
  } });
  const result = await h.pipeline;
  assert.equal(result.ok, true, result.ok ? '' : `${result.code}: ${JSON.stringify(result.issues)}`);
  assert.equal(h.calls.filter(call => call.stage === 'presentation').length, 2);
  assert.equal(h.calls.filter(call => call.stage === 'narrative').length, 1);
  const secondPlanInput = h.calls.filter(call => call.stage === 'presentation')[1]!.data;
  assert.match(JSON.stringify(secondPlanInput.correction), /private_boundary_content/u);
  assert.doesNotMatch(JSON.stringify(secondPlanInput), /private file does not specify|Private inspection explanation|does not establish it/u);
  assert.equal(h.inspections.filter(request => request.context.crossing === 'planner').length, 2);
  assert.equal(h.inspections.filter(request => request.context.crossing === 'writer').length, 2);
  assert.doesNotMatch(JSON.stringify(h.calls.find(call => call.stage === 'narrative')!.data), /private file does not specify|Private inspection explanation/u);
});

test('incomplete inspection, missing inspector identity, and provider failure stop before the corresponding author call', async () => {
  for (const failure of ['coverage', 'attempt', 'provider_failure'] as const) {
    const h = harness({ malformedBoundary: failure });
    const result = await h.pipeline;
    assert.equal(result.ok, false, failure);
    assert.equal(h.calls.some(call => call.stage === 'presentation'), false, failure);
    assert.equal(h.calls.some(call => call.stage === 'narrative'), false, failure);
    assert.equal(h.reviewCount, 0, failure);
  }
});

test('a supplement rejection fails closed instead of dropping continuity content', async () => {
  const first = plan(true);
  const note = 'This preservation instruction is private proof commentary.';
  const h = harness({ formulations: [authored(), authored()], plans: [first, plan()], inspector: request => {
    const instruction = request.candidate.preservation_brief?.instruction;
    if (request.context.crossing === 'planner' && typeof instruction === 'string') {
      return rejected(request, '$/preservation_brief/instruction', note);
    }
    return accepted(request);
  } });
  const result = await h.pipeline;
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'boundary_supplement_rejected');
  assert.equal(h.calls.filter(call => call.stage === 'presentation').length, 1);
  assert.equal(h.calls.some(call => call.stage === 'narrative'), false);
  assert.equal(h.reviewCount, 0);
});

test('a valid saved seed is re-inspected and cannot bypass current writer admission', async () => {
  const saved = authored('The object of the wanting remains unspecified, so no conclusion about it can be drawn. The help was appreciated.');
  const seed = sealFormulation(compileFormulation(saved, source, binding), binding, manifest);
  const privateText = 'The object of the wanting remains unspecified';
  const h = harness({ seed, formulations: [authored('The help was appreciated, and receiving it felt uncomfortable because wanting was visible.')], inspector: request => {
    const text = JSON.stringify(request.candidate.writer_view ?? {});
    if (request.context.crossing === 'planner' && text.includes(privateText)) {
      return rejected(request, '$/writer_view/units/0/applicability');
    }
    return accepted(request);
  } });
  const result = await h.pipeline;
  assert.equal(h.calls.filter(call => call.stage === 'boundary').length >= 2, true);
  assert.equal(h.inspections[0]?.context.crossing, 'planner');
  assert.match(JSON.stringify(h.inspections[0]?.candidate.writer_view), /unspecified/u);
  assert.equal(result.ok, true, result.ok ? '' : `${result.code}: ${JSON.stringify(result.issues)}`);
  if (result.ok) assert.equal(result.admissions.planner.context.formulation_sha256, boundaryDigest(providerBoundaryFormulation(result.formulation)));
});

test('changed narrative retry is re-inspected with fixed codes and paths, without rejected prose or free-form validator text', async () => {
  const h = harness({ narratives: [narrative('BAD'), narrative('A clear replacement')], narrativeErrorOnBadTitle: true });
  const result = await h.pipeline;
  assert.equal(result.ok, true, result.ok ? '' : `${result.code}: ${JSON.stringify(result.issues)}`);
  assert.equal(h.calls.filter(call => call.stage === 'narrative').length, 2);
  assert.equal(h.inspections.filter(request => request.context.crossing === 'writer').length, 2);
  const retry = h.inspections.filter(request => request.context.crossing === 'writer')[1]!.candidate;
  assert.equal('previous_narrative' in retry, false);
  assert.match(JSON.stringify(retry.correction), /fixture_narrative_shape/u);
  assert.match(JSON.stringify(retry.correction), /\$\.title/u);
  assert.doesNotMatch(JSON.stringify(retry), /Private checker explanation|BAD/u);
  assert.match(JSON.stringify(h.inspections[1]!.candidate.presentation_brief), /actual outcome/u);
});

test('seedless ordinary flow makes six stage/review calls and retains the accepted review route', async () => {
  let reviewCalls = 0;
  const h = harness({ review: (formulationSha, _draft) => {
    reviewCalls++;
    return { verdict: 'accept', revision_target: 'none', reviewed_formulation_sha256: formulationSha,
      issues: [], narrative_tasks: [], selection_assessment: { status: 'adequate', rationale: 'Source remains adequately represented.' },
      quality_assessment: { narrative_quality: { status: 'adequate' } },
      editorial_assessment: Object.fromEntries(['recognizable_opening', 'distinctive_throughline', 'human_names', 'psychological_development', 'emotional_specificity', 'cumulative_structure', 'plain_language', 'nonrepetition', 'grounded_possibility'].map(key => [key, { status: 'pass' }])),
    };
  } });
  const result = await h.pipeline;
  assert.equal(result.ok, true);
  assert.equal(reviewCalls, 1);
  assert.deepEqual(h.calls.map(call => call.stage), ['formulation', 'boundary', 'presentation', 'boundary', 'narrative']);
  assert.equal(h.calls.length + reviewCalls, 6);
  assert.ok(h.calls.length + reviewCalls <= 32);
});

test('a second dirty formulation exhausts its authored slots and never dispatches the planner', async () => {
  const note = 'The object of the wanting remains unspecified, so no recipient can be inferred.';
  const dirty = authored(`The help was appreciated and receiving it felt uncomfortable; ${note}`);
  const h = harness({ formulations: [dirty, dirty], inspector: request => {
    const value = request.candidate.writer_view?.units?.[0]?.applicability ?? '';
    return request.context.crossing === 'planner' && value.includes(note)
      ? rejected(request, '$/writer_view/units/0/applicability') : accepted(request);
  } });
  const result = await h.pipeline;
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'boundary_repair_limit');
  assert.equal(h.calls.filter(call => call.stage === 'formulation').length, 2);
  assert.equal(h.calls.some(call => call.stage === 'presentation'), false);
  assert.equal(h.calls.some(call => call.stage === 'narrative'), false);
  assert.deepEqual(h.calls.map(call => call.stage), ['formulation', 'boundary', 'formulation', 'boundary']);
});

test('indeterminate and non-stop inspections fail before the gated authoring stage', async () => {
  for (const failure of ['indeterminate', 'non_stop'] as const) {
    const h = harness({ malformedBoundary: failure });
    const result = await h.pipeline;
    assert.equal(result.ok, false, failure);
    if (!result.ok) assert.equal(result.code, failure === 'indeterminate' ? 'boundary_indeterminate' : 'incomplete_or_failed_boundary');
    assert.equal(h.calls.some(call => call.stage === 'presentation'), false, failure);
    assert.equal(h.calls.some(call => call.stage === 'narrative'), false, failure);
  }
});

test('structural plan rejection retries through a fresh planner gate without rejected text or free-form diagnostics', async () => {
  const unsafePlan = plan(false, true);
  const unsafeText = 'Keep the object unspecified because the evidence does not establish it.';
  const h = harness({ plans: [{
    ...unsafePlan,
    movements: [{ ...unsafePlan.movements[0], approach: unsafeText }],
  }, plan()], presentationErrorOnPrivatePlan: true });
  const result = await h.pipeline;
  assert.equal(result.ok, true, result.ok ? '' : `${result.code}: ${JSON.stringify(result.issues)}`);
  const plannerInspections = h.inspections.filter(request => request.context.crossing === 'planner');
  assert.equal(plannerInspections.length, 2);
  assert.equal(h.calls.filter(call => call.stage === 'presentation').length, 2);
  assert.equal(h.calls.filter(call => call.stage === 'narrative').length, 1);
  assert.match(JSON.stringify(plannerInspections[1]!.candidate.correction), /fixture_plan_shape/u);
  assert.match(JSON.stringify(plannerInspections[1]!.candidate.correction), /movements\/0\/approach/u);
  assert.doesNotMatch(JSON.stringify(plannerInspections[1]!.candidate), /Keep the object unspecified|evidence does not establish|private validation explanation/u);
  assert.doesNotMatch(JSON.stringify(h.calls.filter(call => call.stage === 'presentation')[1]!.data), /Keep the object unspecified|evidence does not establish|private validation explanation/u);
});

function admittedArtifact(result: Extract<Awaited<ReturnType<typeof runFormulationPipeline<Row>>>, { ok: true }>): Row {
  const value = result.artifact as Row;
  return attachFormulation({ artifact_type: 'pwrp71', draft: value.draft, digests: {} }, result.formulation, result.presentation, result.admissions);
}

function recomputeArtifactDigest(artifact: Row): Row {
  const { digests = {}, ...contents } = artifact;
  return { ...contents, digests: { ...digests, artifact_sha256: digest(contents) } };
}

const artifactRules = (overrides: Partial<{ rulesSha256: string; boundaryRulesSha256: string }> = {}) => ({
  rulesSha256: overrides.rulesSha256 ?? 'c'.repeat(64),
  boundaryRulesSha256: overrides.boundaryRulesSha256 ?? boundaryRulesDigest(),
  check: () => [],
  checkFormulation: () => [],
});

test('saved artifact admission accepts current receipts and rejects absent or tampered writer receipts', async () => {
  const h = harness();
  const result = await h.pipeline;
  assert.equal(result.ok, true, result.ok ? '' : result.code);
  if (!result.ok) return;
  const artifact = admittedArtifact(result);
  assert.deepEqual(artifactFormulationIssues(artifact, source, artifactRules()), []);

  const missing = structuredClone(artifact);
  delete missing.composition_admission.writer;
  assert.ok(artifactFormulationIssues(recomputeArtifactDigest(missing), source, artifactRules()).some(issue => issue.code.includes('boundary_receipt_shape')));

  const tampered = structuredClone(artifact);
  tampered.composition_admission.writer.content_sha256 = '0'.repeat(64);
  assert.ok(artifactFormulationIssues(recomputeArtifactDigest(tampered), source, artifactRules()).some(issue => issue.code === 'artifact_boundary_receipt_digest'));
});

test('saved artifact admission detects stale writer view, stale plan, rule version, and source context', async () => {
  const h = harness();
  const result = await h.pipeline;
  assert.equal(result.ok, true, result.ok ? '' : result.code);
  if (!result.ok) return;
  const base = admittedArtifact(result);
  assert.deepEqual(artifactFormulationIssues(base, source, artifactRules()), []);
  const receipts = base.composition_admission;
  const envelope = result.formulation;

  const currentViewCandidate = structuredClone(receipts.writer.candidate);
  currentViewCandidate.writer_view.units[0].statement = 'A mismatched admitted view.';
  const projectedEnvelope = providerBoundaryFormulation(envelope);
  const currentViewRequest = createBoundaryRequest(receipts.writer.context, source, projectedEnvelope, currentViewCandidate);
  const currentViewReceipt = sealBoundaryAdmission(currentViewRequest, accepted(currentViewRequest), 'reissued-view');
  const staleView = structuredClone(base);
  staleView.composition_admission.writer = currentViewReceipt;
  staleView.draft.writer_admission_sha256 = currentViewReceipt.content_sha256;
  assert.ok(artifactFormulationIssues(recomputeArtifactDigest(staleView), source, artifactRules()).some(issue => issue.code === 'artifact_boundary_view'));

  const changedPlanCandidate = structuredClone(receipts.writer.candidate);
  changedPlanCandidate.presentation_brief.portrait_account.text = 'A different plan with the same approved meanings.';
  const changedPlanRequest = createBoundaryRequest(receipts.writer.context, source, projectedEnvelope, changedPlanCandidate);
  const changedPlanReceipt = sealBoundaryAdmission(changedPlanRequest, accepted(changedPlanRequest), 'reissued-plan');
  const stalePlan = structuredClone(base);
  stalePlan.composition_admission.writer = changedPlanReceipt;
  stalePlan.draft.writer_admission_sha256 = changedPlanReceipt.content_sha256;
  assert.ok(artifactFormulationIssues(recomputeArtifactDigest(stalePlan), source, artifactRules()).some(issue => issue.code === 'artifact_boundary_plan'));

  const staleRulesIssues = artifactFormulationIssues(recomputeArtifactDigest(base), source, artifactRules({ boundaryRulesSha256: 'f'.repeat(64) }));
  assert.ok(staleRulesIssues.some(issue => issue.code === 'artifact_boundary_receipt_context' && issue.path.endsWith('.rules_sha256')), JSON.stringify(staleRulesIssues));

  const otherSource = { ...source, observations: [...source.observations, { id: 'O3', occurrence_id: 'E3', person_id: null, text: 'A different current source.' }] };
  const plannerCandidate = structuredClone(receipts.planner.candidate);
  const alternateContext = { ...receipts.planner.context, source_sha256: boundaryDigest(otherSource) };
  const otherSourceRequest = createBoundaryRequest(alternateContext, otherSource, projectedEnvelope, plannerCandidate);
  const otherSourceReceipt = sealBoundaryAdmission(otherSourceRequest, accepted(otherSourceRequest), 'reissued-source');
  const mismatchedSource = structuredClone(base);
  mismatchedSource.composition_admission.planner = otherSourceReceipt;
  mismatchedSource.presentation.binding.planner_admission_sha256 = otherSourceReceipt.content_sha256;
  assert.ok(artifactFormulationIssues(recomputeArtifactDigest(mismatchedSource), source, artifactRules()).some(issue => issue.code === 'artifact_boundary_source'));
});
