import { createHash } from 'node:crypto';

export type Crossing = 'planner' | 'writer';
export type Row = Record<string, any>;
export interface BoundaryContext {
  crossing: Crossing;
  source_sha256: string;
  evidence_sha256: string;
  analysis_sha256: string;
  formulation_sha256: string;
  rules_sha256: string;
}
export interface BoundaryRequest {
  context: BoundaryContext;
  source: Row;
  formulation: Row;
  candidate: Row;
  inventory: { path: string; value_sha256: string }[];
  inspected_input_sha256: string;
}
export type CoverageStatus = 'reader_meaning' | 'editorial_guidance' | 'structural_metadata' | 'private_or_mixed' | 'indeterminate';
export interface BoundaryOutput {
  inspected_input_sha256: string;
  verdict: 'accept' | 'reject' | 'indeterminate';
  coverage: { path: string; value_sha256: string; status: CoverageStatus }[];
  issues: { path: string; reason: string; unit_ids: string[]; repair_owner: 'formulation' | 'presentation' | 'supplement' }[];
}
export interface BoundaryReceipt {
  contract: 'PWRP-BOUNDARY-ADMISSION-1';
  context: BoundaryContext;
  candidate: Row;
  candidate_sha256: string;
  inspected_input_sha256: string;
  provider_attempt_id: string;
  output: BoundaryOutput;
  content_sha256: string;
}
export interface Issue { code: string; path: string; message: string }

export const BOUNDARY_RUNTIME = 'pwrp71-boundary-admission-1';
export const BOUNDARY_SYSTEM = `You are an independent semantic boundary inspector. Inspect the exact candidate only for whether private formulation notes or mixed private/report content would cross into the next authoring stage. The current source and full formulation are private context for deciding meaning; they are not candidate content. Inspect every text value in the candidate, including statements, applicability, tensions, labels, plans, and supplements. Read each value in its surrounding context rather than classifying by keywords.

Admit genuine uncertainty, unexplained feelings, actual negative or unchanged outcomes, aim-versus-effect distinctions, capacity and scope limits, earned names, roles and functions, creative comparisons, recaps, insights and possibilities, and composition guidance about order, rhythm or development. A supported conceptual contrast or prospective alternative remains reader meaning even when negatively phrased. Planning choices about structure, emphasis and explaining a role are legitimate editorial guidance; the private analytical justification for assigning or withholding that role is different. Do not require a personal name or history to admit a supported function. Do not impose a findings quota. Do not judge literary merit, assert a new premise, rewrite content, or suppress substance.

Private proof notes about evidence absence, unestablished results, unspecified details, rejected inferences, classification rationale, or what belongs in the report remain private even when phrased as plan instructions. Reject a mixed field for rewrite while preserving all substantive meaning; do not recommend blanketing or dropping its condition or insight. The full current payload is authoritative; examples are not an oracle. If meaning is uncertain, return indeterminate. Return exact path/hash coverage for every inventoried value, and issue locations and concise reasons only. Do not return replacement text.`;

const hashPattern = /^[a-f0-9]{64}$/u;
const statuses: CoverageStatus[] = ['reader_meaning', 'editorial_guidance', 'structural_metadata', 'private_or_mixed', 'indeterminate'];
const owners = ['formulation', 'presentation', 'supplement'] as const;
const schema: Row = {
  type: 'object', additionalProperties: false, required: ['inspected_input_sha256', 'verdict', 'coverage', 'issues'],
  properties: {
    inspected_input_sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    verdict: { enum: ['accept', 'reject', 'indeterminate'] },
    coverage: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['path', 'value_sha256', 'status'], properties: {
      path: { type: 'string', minLength: 1 }, value_sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' }, status: { enum: statuses },
    } } },
    issues: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['path', 'reason', 'unit_ids', 'repair_owner'], properties: {
      path: { type: 'string', minLength: 1 }, reason: { type: 'string', minLength: 1 }, unit_ids: { type: 'array', items: { type: 'string' } }, repair_owner: { enum: owners },
    } } },
  },
};
export function boundarySchema(): Row { return structuredClone(schema); }
export function boundaryDigest(value: unknown): string { return createHash('sha256').update(canonicalJson(value)).digest('hex'); }
export function boundaryRulesDigest(): string { return boundaryDigest({ runtime: BOUNDARY_RUNTIME, system: BOUNDARY_SYSTEM, schema }); }

function canonicalJson(value: unknown): string {
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') throw new Error('Value is not JSON serializable.');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') { if (!Number.isFinite(value)) throw new Error('Non-finite number is not JSON.'); return JSON.stringify(value); }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (!isPlainObject(value)) throw new Error('Only plain JSON objects are supported.');
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
}
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function assertJsonRow(value: unknown, name: string): asserts value is Row {
  if (!isPlainObject(value)) throw new Error(`${name} must be a plain JSON object.`);
  canonicalJson(value);
}
function encodePointer(key: string): string { return key.replace(/~/gu, '~0').replace(/\//gu, '~1'); }
export function boundaryInventory(candidate: Row): { path: string; value_sha256: string }[] {
  assertJsonRow(candidate, 'Candidate');
  const out: { path: string; value_sha256: string }[] = [];
  const visit = (value: unknown, path: string): void => {
    if (typeof value === 'string') { out.push({ path, value_sha256: boundaryDigest(value) }); return; }
    if (Array.isArray(value)) { value.forEach((entry, index) => visit(entry, `${path}/${index}`)); return; }
    if (isPlainObject(value)) { for (const key of Object.keys(value).sort()) visit(value[key], `${path}/${encodePointer(key)}`); }
  };
  visit(candidate, '$');
  return out.sort((a, b) => a.path.localeCompare(b.path));
}
function hashContext(context: BoundaryContext): boolean {
  return !!context && (context.crossing === 'planner' || context.crossing === 'writer') &&
    [context.source_sha256, context.evidence_sha256, context.analysis_sha256, context.formulation_sha256, context.rules_sha256].every(value => typeof value === 'string' && hashPattern.test(value));
}
function requestPayload(request: Omit<BoundaryRequest, 'inspected_input_sha256'> | BoundaryRequest): Row {
  return { context: request.context, source: request.source, formulation: request.formulation, candidate: request.candidate, inventory: request.inventory };
}
export function createBoundaryRequest(context: BoundaryContext, source: Row, formulation: Row, candidate: Row): BoundaryRequest {
  if (!hashContext(context)) throw new Error('Boundary context is malformed.');
  assertJsonRow(source, 'Source'); assertJsonRow(formulation, 'Formulation'); assertJsonRow(candidate, 'Candidate');
  if (boundaryDigest(source) !== context.source_sha256) throw new Error('Boundary source digest is stale.');
  if (boundaryDigest(formulation) !== context.formulation_sha256) throw new Error('Boundary formulation digest is stale.');
  if (typeof formulation.evidence_sha256 === 'string' && formulation.evidence_sha256 !== context.evidence_sha256) throw new Error('Boundary evidence binding is stale.');
  if (typeof formulation.analysis_sha256 === 'string' && formulation.analysis_sha256 !== context.analysis_sha256) throw new Error('Boundary analysis binding is stale.');
  const inventory = boundaryInventory(candidate);
  if (!inventory.length) throw new Error('Candidate must contain at least one string value to inspect.');
  const payload = { context: structuredClone(context), source: structuredClone(source), formulation: structuredClone(formulation), candidate: structuredClone(candidate), inventory };
  return { ...payload, inspected_input_sha256: boundaryDigest(payload) };
}
function exactKeys(value: Row, keys: string[]): boolean { return Object.keys(value).sort().join('\u0000') === [...keys].sort().join('\u0000'); }
function ownerFor(path: string): 'formulation' | 'presentation' | 'supplement' {
  if (path === '$/writer_view' || path.startsWith('$/writer_view/')) return 'formulation';
  if (path === '$/presentation_brief' || path.startsWith('$/presentation_brief/')) return 'presentation';
  return 'supplement';
}
function validOutput(output: unknown, inventory: { path: string; value_sha256: string }[], inspectedHash: string): Issue[] {
  const errors: Issue[] = [];
  const add = (code: string, path: string, message: string) => errors.push({ code, path, message });
  if (!inventory.length) add('boundary_candidate_empty', '$.candidate', 'Candidate has no inspectable string values.');
  if (!isPlainObject(output) || !exactKeys(output, ['inspected_input_sha256', 'verdict', 'coverage', 'issues'])) return [{ code: 'boundary_output_shape', path: '$', message: 'Boundary output must have exactly the contract fields.' }];
  const o = output as unknown as BoundaryOutput;
  if (o.inspected_input_sha256 !== inspectedHash || !hashPattern.test(String(o.inspected_input_sha256))) add('boundary_input_digest', '$.inspected_input_sha256', 'Output must bind to this exact inspection input.');
  if (!['accept', 'reject', 'indeterminate'].includes(o.verdict)) add('boundary_verdict', '$.verdict', 'Unknown boundary verdict.');
  if (!Array.isArray(o.coverage) || !Array.isArray(o.issues)) return [...errors, { code: 'boundary_output_shape', path: '$', message: 'Coverage and issues must be arrays.' }];
  const expected = new Map(inventory.map(item => [item.path, item.value_sha256]));
  const seen = new Set<string>();
  for (const [i, entry] of o.coverage.entries()) {
    const path = `$.coverage/${i}`;
    if (!isPlainObject(entry) || !exactKeys(entry, ['path', 'value_sha256', 'status'])) { add('boundary_coverage_shape', path, 'Coverage entry has an invalid shape.'); continue; }
    if (typeof entry.path !== 'string' || !expected.has(entry.path)) { add('boundary_coverage_unknown', `${path}/path`, 'Coverage path is not in the candidate inventory.'); continue; }
    if (seen.has(entry.path)) add('boundary_coverage_duplicate', `${path}/path`, 'Coverage path is repeated.');
    seen.add(entry.path);
    if (entry.value_sha256 !== expected.get(entry.path)) add('boundary_coverage_hash', `${path}/value_sha256`, 'Coverage hash does not match the candidate value.');
    if (!statuses.includes(entry.status as CoverageStatus)) add('boundary_coverage_status', `${path}/status`, 'Unknown coverage status.');
  }
  for (const item of inventory) if (!seen.has(item.path)) add('boundary_coverage_missing', item.path, 'Candidate string value lacks inspection coverage.');
  for (const [i, entry] of o.issues.entries()) {
    const path = `$.issues/${i}`;
    if (!isPlainObject(entry) || !exactKeys(entry, ['path', 'reason', 'unit_ids', 'repair_owner']) || typeof entry.path !== 'string' || !expected.has(entry.path) || typeof entry.reason !== 'string' || !entry.reason.trim() || !Array.isArray(entry.unit_ids) || entry.unit_ids.some(id => typeof id !== 'string') || !owners.includes(entry.repair_owner)) {
      add('boundary_issue_shape', path, 'Issue entry is malformed or points outside the candidate.'); continue;
    }
    if (entry.repair_owner !== ownerFor(entry.path)) add('boundary_owner', `${path}/repair_owner`, 'Repair owner is determined by the candidate path.');
  }
  const coverage = new Map(o.coverage.filter(isPlainObject).map(entry => [entry.path, entry.status]));
  if (o.verdict === 'accept') {
    if (o.issues.length) add('boundary_accept_issues', '$.issues', 'An accepting inspection cannot contain issues.');
    for (const [path, status] of coverage) if (!['reader_meaning', 'editorial_guidance', 'structural_metadata'].includes(String(status))) add('boundary_accept_status', path, 'Accept requires every value to be affirmatively safe.');
  }
  if (o.verdict === 'reject') {
    const privatePaths = new Set([...coverage].filter(([, status]) => status === 'private_or_mixed').map(([path]) => path));
    if (!privatePaths.size) add('boundary_reject_status', '$.coverage', 'Reject requires a private or mixed value.');
    if (!o.issues.length || o.issues.some(entry => !privatePaths.has(entry.path))) add('boundary_reject_issues', '$.issues', 'Every rejection issue must identify an inspected private or mixed value.');
    for (const path of privatePaths) if (!o.issues.some(entry => entry?.path === path)) add('boundary_reject_missing_issue', path, 'Each private or mixed value needs an explicit owning-stage repair issue.');
    if ([...coverage.values()].includes('indeterminate')) add('boundary_reject_indeterminate', '$.coverage', 'Unresolved inspection uncertainty cannot be treated as a repairable rejection.');
  }
  return errors;
}
export function boundaryOutputIssues(request: BoundaryRequest, output: BoundaryOutput): Issue[] {
  if (!request || !hashContext(request.context) || request.context.rules_sha256 !== boundaryRulesDigest()) return [{ code: 'boundary_context', path: '$.context', message: 'Boundary context or current rules are invalid.' }];
  try {
    if (boundaryDigest(request.source) !== request.context.source_sha256 || boundaryDigest(request.formulation) !== request.context.formulation_sha256) return [{ code: 'boundary_request_stale', path: '$.context', message: 'Source or formulation changed since inspection was prepared.' }];
    const inventory = boundaryInventory(request.candidate);
    if (boundaryDigest(request.inventory) !== boundaryDigest(inventory)) return [{ code: 'boundary_inventory_stale', path: '$.inventory', message: 'Inspection inventory does not match the candidate.' }];
    const hash = boundaryDigest(requestPayload(request));
    if (request.inspected_input_sha256 !== hash) return [{ code: 'boundary_request_digest', path: '$.inspected_input_sha256', message: 'Inspection request changed after preparation.' }];
    return validOutput(output, inventory, hash);
  } catch { return [{ code: 'boundary_request_invalid', path: '$', message: 'Inspection request contains invalid JSON or shape.' }]; }
}
export function sealBoundaryAdmission(request: BoundaryRequest, output: BoundaryOutput, attemptId: string): BoundaryReceipt {
  const issues = boundaryOutputIssues(request, output);
  if (issues.length || output.verdict !== 'accept') throw new Error(`Boundary admission rejected: ${issues.map(i => i.code).join(', ') || output.verdict}.`);
  if (typeof attemptId !== 'string' || !attemptId.trim()) throw new Error('Provider attempt ID is required.');
  const unsigned = { contract: 'PWRP-BOUNDARY-ADMISSION-1' as const, context: structuredClone(request.context), candidate: structuredClone(request.candidate), candidate_sha256: boundaryDigest(request.candidate), inspected_input_sha256: request.inspected_input_sha256, provider_attempt_id: attemptId, output: structuredClone(output) };
  return { ...unsigned, content_sha256: boundaryDigest(unsigned) };
}
export function boundaryReceiptIssues(receipt: BoundaryReceipt, expected: Partial<BoundaryContext>, candidate?: Row): Issue[] {
  const add = (code: string, path: string, message: string): Issue => ({ code, path, message });
  if (!isPlainObject(receipt) || !exactKeys(receipt, ['contract', 'context', 'candidate', 'candidate_sha256', 'inspected_input_sha256', 'provider_attempt_id', 'output', 'content_sha256'])) return [add('boundary_receipt_shape', '$', 'Receipt has an invalid shape.')];
  const r = receipt as BoundaryReceipt;
  const out: Issue[] = [];
  if (r.contract !== 'PWRP-BOUNDARY-ADMISSION-1' || !hashContext(r.context)) out.push(add('boundary_receipt_contract', '$.contract', 'Receipt contract or context is invalid.'));
  for (const key of ['crossing', 'source_sha256', 'evidence_sha256', 'analysis_sha256', 'formulation_sha256', 'rules_sha256'] as const) if (expected[key] !== undefined && r.context?.[key] !== expected[key]) out.push(add('boundary_receipt_context', `$.context.${key}`, 'Receipt context is stale.'));
  if (r.context?.rules_sha256 !== boundaryRulesDigest()) out.push(add('boundary_receipt_rules', '$.context.rules_sha256', 'Receipt uses stale boundary rules.'));
  try {
    assertJsonRow(r.candidate, 'Receipt candidate');
    if (r.candidate_sha256 !== boundaryDigest(r.candidate)) out.push(add('boundary_receipt_candidate_hash', '$.candidate_sha256', 'Receipt candidate digest does not match.'));
    if (candidate && boundaryDigest(candidate) !== boundaryDigest(r.candidate)) out.push(add('boundary_receipt_candidate', '$.candidate', 'Receipt candidate differs from the expected candidate.'));
    if (typeof r.provider_attempt_id !== 'string' || !r.provider_attempt_id.trim()) out.push(add('boundary_receipt_attempt', '$.provider_attempt_id', 'Provider attempt ID is required.'));
    if (!hashPattern.test(r.inspected_input_sha256)) out.push(add('boundary_receipt_input_hash', '$.inspected_input_sha256', 'Inspection input digest is malformed.'));
    const inventory = boundaryInventory(r.candidate);
    out.push(...validOutput(r.output, inventory, r.inspected_input_sha256));
    if (r.output?.verdict !== 'accept') out.push(add('boundary_receipt_verdict', '$.output.verdict', 'Only an accepted inspection can be sealed.'));
    const { content_sha256, ...unsigned } = r;
    if (content_sha256 !== boundaryDigest(unsigned)) out.push(add('boundary_receipt_digest', '$.content_sha256', 'Receipt content digest does not match.'));
  } catch { out.push(add('boundary_receipt_invalid', '$', 'Receipt contains invalid JSON or candidate shape.')); }
  return out;
}
export function boundaryRepairOwner(_request: BoundaryRequest, output: BoundaryOutput): 'formulation' | 'presentation' | 'supplement' {
  const owners = new Set(output.issues.map(item => item.repair_owner));
  return owners.size === 1 ? [...owners][0]! : 'supplement';
}
export function boundaryRepairLocations(output: BoundaryOutput): { code: string; path: string }[] {
  return [...new Set(output.issues.map(item => item.path))].sort().map(path => ({ code: 'private_boundary_content', path }));
}
