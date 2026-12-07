/** Repair is a change to a specific artifact, not permission to relax acceptance.
 * This module validates bookkeeping and writer-visible references. It cannot
 * establish the psychological truth of an edit instruction; review still owns that.
 */
import { selectedNarrativeUnits } from './pwrp71-portrait-quality.ts';
import { draftAnchorCatalog, resolveDraftAnchor } from './pwrp71-review-anchors.ts';
type Row = Record<string, any>;
export interface RepairIssue { code: string; path: string; message: string }
const row = (v: unknown): Row => v && typeof v === 'object' && !Array.isArray(v) ? v as Row : {};
const rows = (v: unknown): Row[] => Array.isArray(v) ? v.map(row) : [];
const ids = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const normalized = (v: unknown): string => String(v ?? '').replace(/\s+/gu, ' ').trim();
const issue = (code: string, path: string, message: string): RepairIssue => ({ code, path, message });
const BASIS_STATES = new Set(['available_in_writer_view', 'missing_from_writer_view', 'incorrect_formulation', 'no_new_meaning_required', 'source_invalid']);
const MEANING_ACTIONS = new Set(['develop_logic', 'develop_cost', 'develop_relationship', 'develop_exile', 'restore_condition', 'restore_contrast', 'develop_expectation', 'develop_felt_experience', 'make_possibility_specific', 'embed_context']);
// A possible private-language phrase prompts inspection; only an exact private ID is a hard failure.
const privateLanguageCue = /\b(?:you (?:selected|reported|chose|recalled|answered)|(?:the|your) (?:assessment|questionnaire|selected option)|in (?:the|a|one|another|a separate) .{0,45}\b(?:situation|scenario|account)|(?:evidence|claim|observation|occurrence)[ _-]ids?)\b/iu;
export function hasPrivateLanguageCue(text: string): boolean { return privateLanguageCue.test(text); }

/** Every issue declares whether its solution exists in the exact writer view.
 * A missing/incorrect meaning cannot be repaired merely by editing the prose.
 */
export function repairRoutingIssues(review: Row, form: Row, draft: Row): RepairIssue[] {
  const out: RepairIssue[] = [];
  const visible = new Map(selectedNarrativeUnits(form).map(u => [u.id, u]));
  const sections = new Map(rows(draft.sections).map(s => [s.id, s]));
  const privateIds = [...rows(form.claims).map(c => c.id), ...rows(form.claims).flatMap(c => [...ids(c.evidence_ids), ...ids(c.counterevidence_ids), ...ids(row(c.scope).occurrence_ids)])].filter((id): id is string => typeof id === 'string' && id.length > 0);
  const containsPrivateId = (text: string): boolean => {
    const words = new Set(text.match(/[\p{L}\p{N}_-]+/gu) ?? []);
    return privateIds.some(id => words.has(id));
  };
  const priorReferences = [...rows(form.units).map(u => u.id), ...sections.keys(), ...draftAnchorCatalog(draft).map(a => a.anchor_id)]
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
  const containsPriorReference = (text: string): boolean => priorReferences.some(id => {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    return new RegExp(`(?:^|[^\\p{L}\\p{N}_-])${escaped}(?=$|[^\\p{L}\\p{N}_-])`, 'u').test(text);
  });
  const issues = rows(review.issues), issueMap = new Map<string, Row>();
  let needsFormulation = false, needsSource = false;
  for (const [i, r] of issues.entries()) {
    const path = `$.issues[${i}]`, state = r.material_state;
    if (!r.id || issueMap.has(r.id)) out.push(issue('repair_issue_identity', path, 'Repair issues need distinct IDs.'));
    issueMap.set(r.id, r);
    if (!BASIS_STATES.has(state)) out.push(issue('repair_material_state', path, 'State whether the required meaning is available to this writer.'));
    if (!['source', 'formulation', 'narrative'].includes(r.repair_owner)) out.push(issue('repair_owner', path, 'Assign the stage that can actually fix this issue.'));
    if (['missing_from_writer_view', 'incorrect_formulation'].includes(state) && r.repair_owner !== 'formulation') out.push(issue('repair_requires_formulation', path, 'Missing or incorrect approved meaning requires formulation repair.'));
    if ((state === 'source_invalid') !== (r.repair_owner === 'source')) out.push(issue('repair_source_owner', path, 'Source defects are not prose or interpretation repairs.'));
    if (state === 'available_in_writer_view' && (!ids(r.unit_ids).length || ids(r.unit_ids).some(id => !visible.has(id)))) out.push(issue('repair_unavailable_basis', path, 'Available means present in the exact writer view, not only in private claims or unselected units.'));
    if (r.repair_owner === 'narrative' && !['available_in_writer_view', 'no_new_meaning_required'].includes(state)) out.push(issue('repair_wrong_stage', path, 'A narrator can only develop existing meanings or edit their expression.'));
    if (r.repair_owner === 'narrative' && ids(r.unit_ids).some(id => !visible.has(id))) out.push(issue('repair_private_unit', path, 'Private or guardrail units cannot supply new narrative meaning.'));
    if (r.repair_owner === 'narrative' && state === 'no_new_meaning_required') {
      const editorialText = `${r.reason ?? ''}\n${r.requested_change ?? ''}`;
      if (containsPrivateId(editorialText) || containsPriorReference(editorialText)) out.push(issue('repair_brief_leakage', path, 'Describe the prose problem without private source identifiers or old unit, section or anchor references; use the reference fields for locations.'));
    }
    needsFormulation ||= r.repair_owner === 'formulation';
    needsSource ||= r.repair_owner === 'source';
  }
  for (const a of Object.values(row(review.editorial_assessment)).map(row)) if (a.status === 'revise') needsFormulation ||= a.repair_owner === 'formulation';
  if (needsSource && (review.verdict !== 'invalid_input' || review.revision_target !== 'source')) out.push(issue('repair_source_route', '$.revision_target', 'Invalid source takes precedence.'));
  if (!needsSource && needsFormulation && review.revision_target !== 'formulation') out.push(issue('repair_formulation_route', '$.revision_target', 'Formulation must be repaired before prose when required meaning is missing or wrong.'));
  const tasks = rows(review.narrative_tasks);
  const narrative = review.verdict === 'revise' && review.revision_target === 'narrative';
  if (narrative && !tasks.length) out.push(issue('missing_narrative_tasks', '$.narrative_tasks', 'Narrative repair needs an actionable brief.'));
  if (!narrative && tasks.length) out.push(issue('unexpected_narrative_tasks', '$.narrative_tasks', 'Only a narrative revision may dispatch a writer brief.'));
  const addressed = new Set<string>();
  for (const [i, t] of tasks.entries()) {
    const path = `$.narrative_tasks[${i}]`;
    if (!ids(t.issue_ids).length) out.push(issue('repair_task_issue', path, 'Connect the task to the actual criticism.'));
    for (const id of ids(t.issue_ids)) {
      const r = issueMap.get(id);
      if (!r || r.repair_owner !== 'narrative') out.push(issue('repair_task_issue', path, 'A narrative task must resolve a current narrative-owned issue.'));
      addressed.add(id);
    }
    for (const id of ids(t.section_ids)) if (!sections.has(id)) out.push(issue('task_section', path, 'Unknown current section.'));
    for (const id of ids(t.unit_ids)) if (!visible.has(id)) out.push(issue('task_unit', path, 'Unknown or non-narratable approved meaning.'));
    if (!ids(t.section_ids).length && !ids(t.unit_ids).length) out.push(issue('unlocated_narrative_task', path, 'Locate the correction.'));
    const passages = rows(t.passages), basis = rows(t.meaning_basis);
    for (const p of passages) { const anchor=resolveDraftAnchor(draft,p); if (!anchor || !ids(t.section_ids).includes(anchor.section_id)) out.push(issue('repair_passage', path, 'Select an exact current draft anchor in a targeted section.')); }
    if (ids(t.section_ids).length && !passages.length) out.push(issue('repair_passage_required', path, 'Provide the passage being edited, not just a section ID.'));
    if (!normalized(t.problem) || !normalized(t.edit_instruction)) out.push(issue('repair_brief_required', path, 'Explain the specific problem and the concrete edit.'));
    const editorialText = `${t.problem ?? ''}\n${t.edit_instruction ?? ''}`;
    // The broad language cue is advisory only; exact private IDs remain a hard leak.
    if (containsPrivateId(editorialText)) out.push(issue('repair_brief_leakage', path, 'Rewrite the brief using only writer-visible meanings, not raw evidence or private analytic records.'));
    for (const b of basis) {
      const u = visible.get(b.unit_id);
      if (!u || !ids(t.unit_ids).includes(b.unit_id) || !['statement', 'applicability'].includes(b.field) || !normalized(u?.[b.field])) out.push(issue('repair_meaning_basis', path, 'Select a nonempty current approved statement or applicability field that licenses the edit.'));
      if (!ids(t.issue_ids).some(id => ids(issueMap.get(id)?.unit_ids).includes(b.unit_id))) out.push(issue('repair_unlinked_basis', path, 'The approved basis must belong to a linked issue.'));
    }
    if (MEANING_ACTIONS.has(t.action) && !basis.length) out.push(issue('repair_basis_required', path, 'A meaning-level edit needs an approved textual basis. Missing meaning belongs upstream.'));
    if (t.action === 'restore_condition' && !basis.some(b => b.field === 'applicability' || ['context', 'contrast'].includes(visible.get(b.unit_id)?.kind))) out.push(issue('repair_condition_basis', path, 'Restore this unit’s approved condition, not a condition borrowed from a different context.'));
  }
  if (narrative) for (const r of issues) if (r.repair_owner === 'narrative' && !addressed.has(r.id)) out.push(issue('repair_unaddressed_issue', '$.narrative_tasks', 'Every narrative criticism needs a matching repair task.'));
  return out;
}

/** Prior prose criticism survives upstream repair without carrying old meanings. */
export function priorNarrativeCriticism(review: Row): Row | undefined {
  const tasks = rows(review.issues)
    .filter(r => r.repair_owner === 'narrative' && r.material_state === 'no_new_meaning_required')
    .map(r => ({ problem: r.reason, edit_instruction: r.requested_change }));
  return tasks.length ? {
    tasks,
    instruction: "These criticisms concern the previous draft's expression. Apply them using current reported experience, interpretations, possibilities and actual scope. Preserve substantive distinctions, emotional depth and outcomes; private proof commentary is not a reader meaning to restore. Editorial derivation adds no personal premise. Criticism supplies no personal facts, old meanings or required arrangement.",
  } : undefined;
}

/** Only this allowlist reaches the writer. The full review stays private. */
export function narrativeRepairBrief(review: Row, form: Row, draft: Row): Row {
  const problems = repairRoutingIssues(review, form, draft);
  if (problems.length) throw new Error(JSON.stringify(problems));
  return {
    tasks: rows(review.narrative_tasks).map(t => ({
      action: t.action, section_ids: ids(t.section_ids), unit_ids: ids(t.unit_ids),
      passages: rows(t.passages).map(p => {const a=resolveDraftAnchor(draft,p)!;return {section_id:a.section_id,quote:a.quote};}),
      problem: t.problem, edit_instruction: t.edit_instruction,
      meaning_basis: rows(t.meaning_basis).map(b => ({ unit_id: b.unit_id, field: b.field, quote: selectedNarrativeUnits(form).find(u=>u.id===b.unit_id)![b.field] })),
    })),
    instruction: "The passages are rejected writing, not new personal evidence. Use current materialized meaning_basis and actual applicability. Preserve experience, interpretive/prospective status, conditions, emotional depth and real outcomes. Private proof defenses in a field or plan can be omitted; they are not substantive meaning or a formulation gap. Several fields can jointly license an implication without prewritten phrasing. Add no personal premise, import no private claims or transfer scope. Request formulation for a missing substantive premise or relationship.",
  };
}

export interface ReviewCorrection {
  previous_review: Row;
  validation_issues: RepairIssue[];
  reviewed_draft_sha256: string;
  reviewed_formulation_sha256: string;
  reviewed_evidence_sha256: string;
}
/** Incomplete/provider/privacy/source failures must not masquerade as formatting errors. */
export function canCorrectReview(review: unknown, problems: readonly RepairIssue[]): boolean {
  return !!review && typeof review === 'object' && !Array.isArray(review) && problems.length > 0
    && !problems.some(p => /^(?:artifact_|packet_|source_manifest|respondent_|privacy|review_stale_evidence|incomplete_|provider_)/u.test(p.code));
}
/** Stable issue IDs preserve lineage, not proof that criticism is semantically unchanged. */
export function reviewCorrectionIssues(previous: Row, next: Row, _currentObservationIds?: readonly string[]): RepairIssue[] {
  const out: RepairIssue[] = [], nextIssues = new Map(rows(next.issues).map(r => [r.id, r]));
  for (const old of rows(previous.issues)) {
    const current = nextIssues.get(old.id);
    if (!old.id || !current || current.category !== old.category) out.push(issue('review_criticism_lost', '$.issues', 'Keep a stable ID and category for every prior substantive issue.'));
  }
  for (const field of ['quality_assessment', 'editorial_assessment']) {
    for (const [key, oldValue] of Object.entries(row(previous[field]))) {
      if (row(oldValue).status === 'revise' && row(row(next[field])[key]).status !== 'revise') out.push(issue('review_criticism_lost', `$.${field}.${key}`, 'Preserve each failed assessment status during bookkeeping correction.'));
    }
  }
  if (row(previous.selection_assessment).status === 'revise' && row(next.selection_assessment).status !== 'revise') out.push(issue('review_criticism_lost', '$.selection_assessment', 'Preserve the failed selection judgment during bookkeeping correction.'));
  const hadCriticism = rows(previous.issues).length > 0 || ['quality_assessment', 'editorial_assessment'].some(f => Object.values(row(previous[f])).some(x => row(x).status === 'revise')) || row(previous.selection_assessment).status === 'revise';
  if ((hadCriticism || previous.verdict === 'revise') && next.verdict === 'accept') out.push(issue('review_correction_cannot_accept', '$.verdict', 'Bookkeeping correction does not resolve the unchanged draft’s substantive defects.'));
  if (previous.verdict === 'invalid_input' && next.verdict !== 'invalid_input') out.push(issue('review_source_downgrade', '$.verdict', 'A source-invalid finding requires a new source investigation, not bookkeeping correction.'));
  return out;
}
