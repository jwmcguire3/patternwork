import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOUNDARY_RUNTIME, BOUNDARY_SYSTEM, boundaryDigest, boundaryInventory, boundaryOutputIssues,
  boundaryReceiptIssues, boundaryRepairLocations, boundaryRepairOwner, boundaryRulesDigest,
  boundarySchema, createBoundaryRequest, sealBoundaryAdmission,
  type BoundaryContext, type BoundaryOutput, type BoundaryRequest, type Row,
} from '../../lib/server/reports/pwrp71-boundary.ts';

const source: Row = { evidence_sha256: 'e'.repeat(64), observations: [{ text: 'I felt unsure.' }] };
const formulation: Row = { evidence_sha256: 'e'.repeat(64), analysis_sha256: 'a'.repeat(64), units: [] };
const candidate: Row = {
  title: 'A careful account',
  writer_view: { units: [{ id: 'u1', statement: 'I felt unsure and could not explain why.', applicability: 'This happened at work.' }] },
  presentation_brief: { order: 'Begin with the moment, then return to its effect.' },
  supplements: ['A recap of the actual negative result.'],
  metadata: { count: 1, enabled: true, empty: '' },
};
function request(overrides: Partial<{ source: Row; formulation: Row; candidate: Row; crossing: 'planner' | 'writer' }> = {}): BoundaryRequest {
  const s = overrides.source ?? source, f = overrides.formulation ?? formulation, c = overrides.candidate ?? candidate;
  const context: BoundaryContext = { crossing: overrides.crossing ?? 'writer', source_sha256: boundaryDigest(s), evidence_sha256: 'e'.repeat(64), analysis_sha256: 'a'.repeat(64), formulation_sha256: boundaryDigest(f), rules_sha256: boundaryRulesDigest() };
  return createBoundaryRequest(context, s, f, c);
}
function accepted(req: BoundaryRequest): BoundaryOutput {
  return { inspected_input_sha256: req.inspected_input_sha256, verdict: 'accept', coverage: req.inventory.map(item => ({ ...item, status: item.path.startsWith('$/writer_view/') ? 'reader_meaning' : item.path.startsWith('$/presentation_brief/') ? 'editorial_guidance' : 'structural_metadata' })), issues: [] };
}
function rejected(req: BoundaryRequest, path: string): BoundaryOutput {
  return { inspected_input_sha256: req.inspected_input_sha256, verdict: 'reject', coverage: req.inventory.map(item => ({ ...item, status: item.path === path ? 'private_or_mixed' : 'reader_meaning' })), issues: [{ path, reason: 'Contains a private proof note mixed with useful meaning.', unit_ids: ['u1'], repair_owner: path.startsWith('$/writer_view/') ? 'formulation' : path.startsWith('$/presentation_brief/') ? 'presentation' : 'supplement' }] };
}

test('runtime, schema, and rules digest are deterministic and include the inspection instructions', () => {
  assert.equal(BOUNDARY_RUNTIME, 'pwrp71-boundary-admission-1');
  assert.match(BOUNDARY_SYSTEM, /Do not judge literary merit/u);
  assert.deepEqual(boundarySchema(), boundarySchema());
  assert.match(boundaryRulesDigest(), /^[a-f0-9]{64}$/u);
  assert.notEqual(boundaryRulesDigest(), boundaryDigest({ runtime: BOUNDARY_RUNTIME }));
});

test('inventory includes empty strings, nested paths, and hashes in deterministic order', () => {
  const got = boundaryInventory({ 'a/b': '', nested: ['x', { '~key': 'y' }], numeric: 2 });
  assert.deepEqual(got.map(row => row.path), ['$/a~1b', '$/nested/0', '$/nested/1/~0key']);
  assert.equal(got[0]!.value_sha256, boundaryDigest(''));
  assert.deepEqual(got, boundaryInventory({ numeric: 2, nested: ['x', { '~key': 'y' }], 'a/b': '' }));
  assert.throws(() => boundaryInventory({ value: Number.NaN }));
  assert.throws(() => boundaryInventory({ value: new Date() }));
  assert.throws(() => request({ candidate: { count: 0 } }));
});

test('host accepts a complete mock inspection of positive payload; this does not claim semantic detection', () => {
  const req = request();
  assert.deepEqual(boundaryOutputIssues(req, accepted(req)), []);
  const receipt = sealBoundaryAdmission(req, accepted(req), 'attempt-17');
  assert.deepEqual(boundaryReceiptIssues(receipt, req.context, req.candidate), []);
  assert.equal(receipt.candidate_sha256, boundaryDigest(candidate));
});

test('paraphrased private proof note rejection is enforced from inspector output, not a phrase blacklist', () => {
  const candidateWithPrivateNote = structuredClone(candidate);
  candidateWithPrivateNote.supplements.push('Describe the absence of independent confirmation and explain why that gap limits the conclusion.');
  const req = request({ candidate: candidateWithPrivateNote });
  const path = '$/supplements/1';
  const output = rejected(req, path);
  assert.deepEqual(boundaryOutputIssues(req, output), []);
  assert.throws(() => sealBoundaryAdmission(req, output, 'attempt-18'));
  assert.deepEqual(boundaryRepairLocations(output), [{ code: 'private_boundary_content', path }]);
  assert.equal(boundaryRepairOwner(req, output), 'supplement');
});

test('mixed substantive meaning is reported for rewrite while the gate preserves the original candidate', () => {
  const mixed = structuredClone(candidate);
  mixed.writer_view.units[0].applicability = 'I felt tense; the record has no detail about what happened next, so do not treat the outcome as established.';
  const req = request({ candidate: mixed });
  const path = '$/writer_view/units/0/applicability';
  const output = rejected(req, path);
  assert.deepEqual(boundaryOutputIssues(req, output), []);
  assert.equal(req.candidate.writer_view.units[0].applicability, mixed.writer_view.units[0].applicability);
  assert.equal(boundaryRepairOwner(req, output), 'formulation');
});

test('rejects omitted, duplicate, unknown, and hash-mismatched coverage', () => {
  const req = request(), good = accepted(req);
  assert.ok(boundaryOutputIssues(req, { ...good, coverage: good.coverage.slice(1) }).some(i => i.code === 'boundary_coverage_missing'));
  assert.ok(boundaryOutputIssues(req, { ...good, coverage: [...good.coverage, good.coverage[0]!] }).some(i => i.code === 'boundary_coverage_duplicate'));
  assert.ok(boundaryOutputIssues(req, { ...good, coverage: good.coverage.map((item, i) => i ? item : { ...item, path: '$/unknown' }) }).some(i => i.code === 'boundary_coverage_unknown'));
  assert.ok(boundaryOutputIssues(req, { ...good, coverage: good.coverage.map((item, i) => i ? item : { ...item, value_sha256: 'f'.repeat(64) }) }).some(i => i.code === 'boundary_coverage_hash'));
});

test('contradictory accept, indeterminate, and malformed partial objects cannot be sealed', () => {
  const req = request(), good = accepted(req);
  assert.ok(boundaryOutputIssues(req, { ...good, issues: [{ path: '$/title', reason: 'private', unit_ids: [], repair_owner: 'supplement' }] }).length);
  assert.ok(boundaryOutputIssues(req, { ...good, coverage: good.coverage.map(item => ({ ...item, status: 'indeterminate' })) }).length);
  assert.deepEqual(boundaryOutputIssues(req, { ...good, verdict: 'indeterminate' }), []);
  assert.ok(boundaryOutputIssues(req, { ...good, coverage: [{ path: '$/title' }] as any }).length);
  assert.ok(boundaryOutputIssues(req, { ...good, inspected_input_sha256: '0'.repeat(64) }).some(i => i.code === 'boundary_input_digest'));
  assert.throws(() => sealBoundaryAdmission(req, { ...good, verdict: 'indeterminate' }, 'attempt-19'));
});

test('reject issues require private coverage and deterministic ownership by path', () => {
  const req = request(), path = '$/writer_view/units/0/statement';
  const good = rejected(req, path);
  assert.deepEqual(boundaryOutputIssues(req, good), []);
  assert.ok(boundaryOutputIssues(req, { ...good, issues: [{ ...good.issues[0]!, repair_owner: 'supplement' }] }).some(i => i.code === 'boundary_owner'));
  assert.ok(boundaryOutputIssues(req, { ...good, issues: [] }).some(i => i.code === 'boundary_reject_issues'));
  assert.equal(boundaryRepairOwner(req, { ...good, issues: [...good.issues, { path: '$/title', reason: 'x', unit_ids: [], repair_owner: 'supplement' }] }), 'supplement');
});

test('mutated request, stale context, rules, source, candidate, and receipt fail closed', () => {
  const req = request(), good = accepted(req);
  const mutated = structuredClone(req); mutated.candidate.title = 'changed';
  assert.ok(boundaryOutputIssues(mutated, good).some(i => i.code === 'boundary_inventory_stale' || i.code === 'boundary_request_digest'));
  const wrongRules = structuredClone(req); wrongRules.context.rules_sha256 = 'f'.repeat(64);
  assert.ok(boundaryOutputIssues(wrongRules, good).length);
  assert.throws(() => createBoundaryRequest({ ...req.context, source_sha256: 'f'.repeat(64) }, source, formulation, candidate));
  assert.throws(() => createBoundaryRequest({ ...req.context, formulation_sha256: 'f'.repeat(64) }, source, formulation, candidate));
  const receipt = sealBoundaryAdmission(req, good, 'attempt-20');
  assert.ok(boundaryReceiptIssues(receipt, { ...req.context, crossing: 'planner' }).some(i => i.code === 'boundary_receipt_context'));
  assert.ok(boundaryReceiptIssues(receipt, req.context, { ...candidate, title: 'different' }).some(i => i.code === 'boundary_receipt_candidate'));
  assert.ok(boundaryReceiptIssues({ ...receipt, output: { ...receipt.output, verdict: 'reject' } }, req.context).length);
  assert.ok(boundaryReceiptIssues({ ...receipt, content_sha256: '0'.repeat(64) }, req.context).some(i => i.code === 'boundary_receipt_digest'));
});

test('source and formulation are snapshotted; context validates current bindings', () => {
  const s = structuredClone(source), f = structuredClone(formulation), req = request({ source: s, formulation: f });
  s.observations[0].text = 'mutated after request'; f.units.push({ id: 'late' });
  assert.deepEqual(boundaryOutputIssues(req, accepted(req)), []);
  assert.throws(() => createBoundaryRequest({ ...req.context, evidence_sha256: '1'.repeat(64) }, source, { ...formulation, evidence_sha256: 'e'.repeat(64) }, candidate));
});
