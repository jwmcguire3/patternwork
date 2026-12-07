import {presentationIssues,presentationEnvelopeIssues,sealPresentation,preparePresentation,type PresentationEnvelope} from './pwrp71-presentation.ts';
import { normalizeReferenceLists } from './pwrp71-bookkeeping.ts';
/** Formulation-first reporting. No provider, filesystem, or app-global dependencies.
 * All external effects are injected through the existing journaled generator.
 * IDs/hashes establish provenance, never semantic truth.
 */
import { compileFormulation, compilationIntegrityIssues, authoredForRevision, type ReferenceCompilation, type CompiledFormulation } from './pwrp71-formulation-compiler.ts';
import { uniqueDiagnostics, formulationRepairDiagnostics, applicableGraphDiagnostics } from './pwrp71-formulation-diagnostics.ts';
import { createHash } from 'node:crypto';
import { portraitFormulationIssues, editorialReviewIssues, selectionReviewIssues, isNarratable, selectedNarrativeUnits } from './pwrp71-portrait-quality.ts';
import { repairRoutingIssues, narrativeRepairBrief, priorNarrativeCriticism, canCorrectReview, reviewCorrectionIssues, type ReviewCorrection } from './pwrp71-repair-contract.ts';
import { developmentContinuity } from './pwrp71-development-continuity.ts';
import {createBoundaryRequest,boundaryOutputIssues,sealBoundaryAdmission,boundaryReceiptIssues,boundaryRepairOwner,boundaryRepairLocations,boundaryDigest,type BoundaryReceipt,type BoundaryOutput,type Crossing} from './pwrp71-boundary.ts';
export type Row = Record<string, any>;
export interface Issue { code: string; path: string; message: string }
export type Stage = 'formulation' | 'presentation' | 'narrative' | 'boundary';
export const FORMULATION_RUNTIME = 'pwrp71-meaning-first-17-admitted-provider-view';
export const PIPELINE_CALL_LIMIT = 32;
export interface BoundaryAdmissions {planner:BoundaryReceipt;writer:BoundaryReceipt}
export interface Binding {
  report_type: string; report_release: string; release_id: string;
  snapshot_id: string; evidence_sha256: string; analysis_sha256: string;
}
export interface FormulationEnvelope {
  contract: 'PWRP-FORMULATION-ENVELOPE-2'; binding: Binding;
  authored_formulation: Row; compilation: ReferenceCompilation;
  authoring_manifest_sha256: string; formulation: Row; content_sha256: string;
}
export function canonical(value: unknown): string {
  if (value === undefined) throw new Error('Undefined is not canonical JSON.');
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const row = value as Record<string, unknown>;
  return `{${Object.keys(row).sort().map(k => `${JSON.stringify(k)}:${canonical(row[k])}`).join(',')}}`;
}
export function digest(value: unknown): string { return createHash('sha256').update(canonical(value)).digest('hex'); }
export function plain(value: unknown): Row { return value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}; }
export function rows(value: unknown): Row[] { return Array.isArray(value) ? value.map(plain) : []; }
function ids(value: unknown): string[] { return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []; }
function issue(code: string, path: string, message: string): Issue { return { code, path, message }; }
function index(value: unknown, key: string, path: string, out: Issue[]): Map<string, Row> {
  const result = new Map<string, Row>();
  for (const [i, r] of rows(value).entries()) {
    if (typeof r[key] !== 'string' || !r[key] || result.has(r[key])) out.push(issue('duplicate_id', `${path}[${i}].${key}`, 'IDs must be nonempty and unique.'));
    else result.set(r[key], r);
  }
  return result;
}
export function claimClosure(form: Row, roots: readonly string[]): string[] {
  const claims = new Map(rows(form.claims).map(c => [c.id, c]));
  const done = new Set<string>(), visiting = new Set<string>();
  function visit(id: string): void {
    if (done.has(id)) return;
    if (visiting.has(id)) throw new Error(`Claim cycle at ${id}`);
    const claim = claims.get(id); if (!claim) throw new Error(`Unknown claim ${id}`);
    visiting.add(id); ids(claim.depends_on_claim_ids).forEach(visit); visiting.delete(id); done.add(id);
  }
  roots.forEach(visit); return [...done].sort();
}

/** Exact private identifiers are mechanical failures. Wording needs contextual review. */
export function narrativeLeakage(text: string): Issue[] {
  return /\b(?:pwep_[a-z0-9-]+|O[a-f0-9]{19,})\b/u.test(text)
    ? [issue('opaque_identifier', '$.reader_text', 'Reader text exposes an exact private source identifier.')] : [];
}

/** Explicit projection. Previous prose is never a source of new formulation. */
export function analystSource(input: Row): Row {
  const { accepted_layers, report_markdown, draft, ...source } = input;
  if (!accepted_layers) return source;
  const accepted_layer_graphs: Row = {};
  for (const [type, value] of Object.entries(plain(accepted_layers))) {
    const d = plain(value);
    accepted_layer_graphs[type] = {
      report_type: d.report_type, evidence_sha256: d.evidence_sha256, snapshot_id: d.snapshot_id,
      claims: d.claims, relationships: d.relationships,
      label_registry: rows(d.name_registry).map(({ name, ...r }) => ({ ...r, label: name })),
    };
  }
  return { ...source, accepted_layer_graphs };
}
/** Validated author-generated name_registry.name -> label, not identity scrubbing. */
export function providerFormulation(form: Row): Row {
  const { name_registry, ...rest } = form;
  return { ...rest, label_registry: rows(name_registry).map(({ name, ...r }) => ({ ...r, label: name })) };
}
/** Validated generated labels use the same provider-safe aliases as review and
 * revision inputs. This is a key projection, never identity scrubbing. */
export function providerBoundaryFormulation(envelope:FormulationEnvelope):Row {
  return {...structuredClone(envelope),authored_formulation:authoredForRevision(envelope.authored_formulation),
    formulation:providerFormulation(envelope.formulation)};
}
export function writerView(form: Row): Row {
  // Composition receives selected meanings and their actual scope. Private
  // guardrails and analytical treatment labels remain in the full formulation.
  const visibleUnits=selectedNarrativeUnits(form);
  const entityIds=new Set(visibleUnits.flatMap(u=>ids(u.entity_ids)));
  return {
    report_type: form.report_type,
    units: visibleUnits.map(u => ({ id:u.id, kind:u.kind, statement:u.statement,
      applicability:u.applicability, entity_ids:u.entity_ids })),
    entities: rows(form.name_registry).filter(n=>entityIds.has(n.name_id)).map(n => ({id:n.name_id,label:n.name,role:n.role,entity_kind:n.entity_kind})),
    relationships: rows(form.relationships).filter(r=>entityIds.has(r.from_name_id)&&entityIds.has(r.to_name_id)).map(r => ({id:r.id,from_entity_id:r.from_name_id,
      to_entity_id:r.to_name_id,relation:r.relation,
      unit_ids:visibleUnits.filter(u=>ids(u.claim_ids).some(id=>ids(r.claim_ids).includes(id))).map(u=>u.id)})).filter(r=>r.unit_ids.length>0),
    central_tensions: rows(form.central_tensions).filter(t=>ids(t.unit_ids).every(id=>visibleUnits.some(u=>u.id===id))).map(t=>({id:t.id,statement:t.statement,unit_ids:t.unit_ids})),
  };
}
export function validateFormulationMeaning(form: Row, binding: Binding, source: Row): Issue[] {
  const out: Issue[] = [...portraitFormulationIssues(form)];
  for (const key of ['report_type','report_release','release_id','snapshot_id','evidence_sha256'] as const) {
    if (form[key] !== binding[key]) out.push(issue('formulation_binding', `$.${key}`, 'Formulation must bind to the current assessment and selected report.'));
  }
  const claims = index(form.claims, 'id', '$.claims', out), units = index(form.units, 'id', '$.units', out);
  const names = index(form.name_registry, 'name_id', '$.name_registry', out);
  const relations = index(form.relationships, 'id', '$.relationships', out);
  const settled = (id: string) => ['reported','supported_interpretation'].includes(claims.get(id)?.kind);
  for (const [i, u] of rows(form.units).entries()) {
    for (const id of ids(u.claim_ids)) if (!claims.has(id) || !settled(id)) out.push(issue('unit_open_claim', `$.units[${i}].claim_ids`, 'Narrator units require settled, source-supported premises.'));
    for (const id of ids(u.entity_ids)) if (!names.has(id)) out.push(issue('unit_entity', `$.units[${i}].entity_ids`, 'Unknown entity.'));
    out.push(...narrativeLeakage(`${u.statement} ${u.applicability}`).map(x => ({...x, path:`$.units[${i}]`})));
  }
  for (const t of rows(form.central_tensions)) out.push(...narrativeLeakage(String(t.statement)));
  for (const [id] of names) if (!rows(form.units).some(u => ids(u.entity_ids).includes(id))) out.push(issue('entity_without_meaning', '$.name_registry', 'Every retained entity needs a narrator-safe meaning unit.'));
  for (const [, r] of relations) if (!rows(form.units).some(u => isNarratable(u) && ids(u.claim_ids).some(id => ids(r.claim_ids).includes(id)))) out.push(issue('relationship_without_meaning', '$.relationships', 'A retained relationship requires an explanatory unit.'));
  const observations = new Set(rows(source.observations).map(r => r.id));
  for (const a of rows(form.alternatives)) for (const id of ids(a.evidence_ids)) if (!observations.has(id)) out.push(issue('alternative_evidence', '$.alternatives', 'Alternative cites noncurrent evidence.'));
  const assessments = rows(form.exile_assessments);
  index(form.exile_assessments,'candidate_id','$.exile_assessments',out);
  for (const [i, a] of assessments.entries()) {
    if(a.name_id!==null&&!names.has(a.name_id))out.push(issue('exile_reference',`$.exile_assessments[${i}].name_id`,'A named assessment must reference a current entity; use null when no entity is assigned.'));
    for (const field of ['affect_claim_ids','exclusion_claim_ids','relationship_claim_ids']) for (const id of ids(a[field])) {
      if (!claims.has(id)) out.push(issue('exile_reference', `$.exile_assessments[${i}].${field}`, 'Unknown claim.'));
    }
    for (const id of ids(a.protector_name_ids)) if (!names.has(id)) out.push(issue('exile_reference', `$.exile_assessments[${i}]`, 'Unknown protector.'));
    if (a.decision !== 'earned_exile') continue;
    if (names.get(a.name_id)?.role !== 'exile') out.push(issue('exile_role', `$.exile_assessments[${i}]`, 'An earned Exile must be registered as an Exile, not euphemized.'));
    for (const field of ['affect_claim_ids','exclusion_claim_ids','relationship_claim_ids']) if (!ids(a[field]).length || ids(a[field]).some(id => !settled(id))) out.push(issue('exile_warrant', `$.exile_assessments[${i}].${field}`, 'Earned Exiles require settled present affect, exclusion and protective-relationship warrants.'));
    if (!ids(a.exclusion_claim_ids).some(id => ids(claims.get(id)?.constructs).includes('internal_exclusion'))) out.push(issue('exile_exclusion', `$.exile_assessments[${i}]`, 'Internal exclusion needs explicit formulation, not an inferred age or history.'));
    if (!ids(a.protector_name_ids).some(id => ['manager','firefighter','protective_part','context_dependent'].includes(names.get(id)?.role))) out.push(issue('exile_protector', `$.exile_assessments[${i}]`, 'Identify the protective relationship.'));
    if (!rows(form.units).some(u => u.importance === 'core' && ids(u.entity_ids).includes(a.name_id) && ['need','burden','mechanism'].includes(u.kind))) out.push(issue('exile_development', `$.exile_assessments[${i}]`, 'Earned Exiles need core emotional meaning, not merely a label.'));
  }
  for (const [id,n] of names) if (n.role === 'exile' && !assessments.some(a => a.name_id === id && a.decision === 'earned_exile')) out.push(issue('unexamined_exile', '$.name_registry', 'Every Exile requires an earned-Exile decision.'));
  if (form.report_type !== 'IFS' && form.report_type !== 'SYNTHESIS' && (assessments.length || [...names.values()].some(n => n.entity_kind === 'ifs_part'))) out.push(issue('lens_conflation', '$.name_registry', 'This lens must not manufacture an IFS cast.'));
  if (form.report_type === 'SYNTHESIS') {
    const layers = plain(source.accepted_layer_graphs);
    if (Object.keys(layers).sort().join(',') !== 'ATT,IFS,PV') out.push(issue('synthesis_layers', '$.source', 'Exactly IFS, PV and ATT source graphs are required.'));
    for (const [type, layer] of Object.entries(layers)) {
      if (layer.evidence_sha256 !== binding.evidence_sha256 || layer.snapshot_id !== binding.snapshot_id) out.push(issue('synthesis_binding', `$.accepted_layer_graphs.${type}`, 'Layers must share this source snapshot.'));
    }
    const referencedTypes = new Set<string>();
    for (const lr of rows(form.layer_references)) {
      referencedTypes.add(lr.report_type); const c = new Set(rows(layers[lr.report_type]?.claims).map(r => r.id));
      for (const id of ids(lr.claim_ids)) if (!c.has(id)) out.push(issue('layer_claim', '$.layer_references', 'Unknown layer-qualified claim.'));
    }
    if (referencedTypes.size !== 3) out.push(issue('layer_omission', '$.layer_references', 'Inspect all three accepted layer graphs.'));
    const inherited = new Map<string, Row>();
    for (const layer of Object.values(layers)) for (const n of rows(layer.label_registry)) {
      const prior = inherited.get(n.name_id);
      if (prior && (prior.label !== n.label || prior.role !== n.role)) out.push(issue('layer_identity_conflict', '$.source', 'Repair the accepted layer identity upstream.'));
      inherited.set(n.name_id,n);
    }
    for (const n of names.values()) {
      const parent = inherited.get(n.name_id);
      if (parent && (parent.label !== n.name || parent.role !== n.role)) out.push(issue('layer_identity_conflict', '$.name_registry', 'Synthesis cannot rename or reclassify an inherited identity.'));
      if (!parent && n.entity_kind === 'ifs_part') out.push(issue('new_synthesis_part', '$.name_registry', 'Repair/extend the IFS layer first; synthesis cannot add a new IFS part.'));
    }
  } else if (rows(form.layer_references).length) out.push(issue('unexpected_layers', '$.layer_references', 'Only synthesis consumes layer interpretations.'));
  return out;
}
export function sealFormulation(prepared: CompiledFormulation, binding: Binding, manifest: string): FormulationEnvelope {
  if(prepared.issues.length||prepared.blocked_claim_ids.length)throw new Error('Cannot seal an incomplete reference compilation.');
  const payload = { contract:'PWRP-FORMULATION-ENVELOPE-2' as const, binding, authoring_manifest_sha256:manifest,
    authored_formulation:structuredClone(prepared.authored),compilation:structuredClone(prepared.derivation),formulation:structuredClone(prepared.value) };
  return { ...payload, content_sha256:digest(payload) };
}
export function seedIssues(seed: FormulationEnvelope, binding: Binding): Issue[] {
  if (!seed || typeof seed !== 'object' || !seed.binding || !seed.formulation || !seed.authored_formulation || !seed.compilation || typeof seed.content_sha256 !== 'string') {
    return [issue('formulation_seed_shape','$','Saved formulation envelope is malformed.')];
  }
  const { content_sha256, ...payload } = seed;
  const out: Issue[]=[];
  if (seed.contract !== 'PWRP-FORMULATION-ENVELOPE-2' || !seed.authored_formulation || !seed.compilation || digest(payload) !== content_sha256) out.push(issue('formulation_digest','$','Saved formulation has changed.'));
  if(seed.compilation && (seed.compilation.authored_sha256!==digest(seed.authored_formulation) || seed.compilation.compiled_sha256!==digest(seed.formulation)))out.push(issue('formulation_compilation_binding','$','Raw and compiled formulation hashes do not match the compilation receipt.'));
  if (canonical(seed.binding) !== canonical(binding)) out.push(issue('formulation_stale','$','Assessment or analytical contract changed; re-formulate. Voice-only changes may reuse the formulation.'));
  return out;
}
export function narrativeIssues(form: Row, narrative: Row): Issue[] {
  const out: Issue[]=[]; const units=index(selectedNarrativeUnits(form),'id','$.units',out);
  index(narrative.sections,'id','$.sections',out);
  const bodyRefs=rows(narrative.sections).flatMap(s => rows(s.paragraphs).flatMap(p => ids(p.unit_ids)));
  const refs=[...ids(narrative.title_unit_ids),...bodyRefs];
  for (const id of refs) { if (rows(form.units).some(u=>u.id===id&&!isNarratable(u))) out.push(issue('guardrail_citation','$','A guardrail must constrain the portrait, not become a narrated unit.')); if (!units.has(id)) out.push(issue('narrative_unit','$','Narrator introduced an unknown meaning unit.')); }
  for(const request of rows(narrative.formulation_requests)){
    out.push(...narrativeLeakage(String(request.detail??'')));
    if(!String(request.detail??'').trim())out.push(issue('formulation_request_detail','$.formulation_requests','Describe the specific missing meaning or condition.'));
    if(!ids(request.unit_ids).length||ids(request.unit_ids).some(id=>!units.has(id)))out.push(issue('formulation_request_reference','$.formulation_requests','Request expansion of an existing meaning, not invented material.'));
  }
  const text=[narrative.title,...rows(narrative.sections).flatMap(s => [s.heading,...rows(s.paragraphs).map(p => p.text)])].join('\n\n');
  out.push(...narrativeLeakage(text));
  return out;
}
export function compileNarrative(form: Row, narrative: Row, formulationSha: string, presentationSha: string, writerAdmissionSha:string): Row {
  if(rows(narrative.formulation_requests).length)throw new Error('A narrative requesting reformulation cannot be compiled for delivery.');
  const problems=narrativeIssues(form,narrative);if(problems.length)throw new Error(JSON.stringify(problems));
  const unitById=new Map(rows(form.units).map(u=>[u.id,u]));
  const names=rows(form.name_registry);
  function supports(unitIds:string[]):string[] {
    const us=unitIds.map(id=>unitById.get(id)!);
    const entityIds=new Set(us.flatMap(u=>ids(u.entity_ids)));
    return claimClosure(form,[...us.flatMap(u=>ids(u.claim_ids)),...names.filter(n=>entityIds.has(n.name_id)).flatMap(n=>ids(n.supporting_claim_ids))]);
  }
  const titleClaims=supports(ids(narrative.title_unit_ids));
  const sections=rows(narrative.sections).map(s=>({id:s.id,heading:s.heading,text:rows(s.paragraphs).map(p=>p.text).join('\n\n'),claim_ids:supports(rows(s.paragraphs).flatMap(p=>ids(p.unit_ids)))}));
  // Keep the selected source graph available for semantic review even if prose
  // has missing attribution tags. Never fabricate section/title citations.
  const usedUnits=selectedNarrativeUnits(form);
  const claimed=new Set(supports(usedUnits.map(u=>u.id)));
  const entityIds=new Set(usedUnits.flatMap(u=>ids(u.entity_ids)));
  const metadata=Object.fromEntries(['report_release','release_id','snapshot_id','evidence_sha256','report_type'].map(k=>[k,form[k]]));
  return {...metadata, formulation_sha256:formulationSha,presentation_sha256:presentationSha,writer_admission_sha256:writerAdmissionSha,title:narrative.title,title_claim_ids:titleClaims,content_status:'complete',sections,
    claims:rows(form.claims).filter(c=>claimed.has(c.id)),name_registry:names.filter(n=>entityIds.has(n.name_id)),
    relationships:rows(form.relationships).filter(r=>entityIds.has(r.from_name_id)&&entityIds.has(r.to_name_id)&&ids(r.claim_ids).every(id=>claimed.has(id))),reflection_questions:[]};
}
/** Persist the private analytical and presentation envelopes in the artifact digest. */
export function attachFormulation<A extends Row>(artifact:A, envelope:FormulationEnvelope,presentation:PresentationEnvelope,admissions:BoundaryAdmissions):A {
  const {digests:oldDigests,...contents}=artifact;
  if(!admissions?.planner||!admissions?.writer)throw new Error('Current composition admission receipts are required.');
  const withFormulation={...contents,formulation:envelope,presentation,composition_admission:structuredClone(admissions)};
  return {...withFormulation,digests:{...oldDigests,artifact_sha256:digest(withFormulation)}} as unknown as A;
}
export interface PresentationArtifactRules {
  rulesSha256:string;
  boundaryRulesSha256:string;
  check:(presentation:Row)=>Issue[];
  checkFormulation:(authored:Row,compiled:Row)=>Issue[];
}
export function artifactFormulationIssues(artifact:Row, source:Row|undefined, rules:PresentationArtifactRules):Issue[] {
  const seed=artifact.formulation as FormulationEnvelope;
  if(!seed||!seed.binding)return [issue('missing_formulation','$.formulation','This report requires its private source-bound formulation.')];
  const out=seedIssues(seed,seed.binding);if(out.length)return out;
  if(!source)return [issue('artifact_formulation_source','$.formulation','Current source is required to inspect the complete saved formulation.')];
  out.push(...rules.checkFormulation(seed.authored_formulation,seed.formulation).map(e=>({...e,code:`artifact_${e.code}`})));
  out.push(...validateFormulationMeaning(seed.formulation,seed.binding,source).map(e=>({...e,code:`artifact_${e.code}`})));
  out.push(...compilationIntegrityIssues(seed.authored_formulation,seed.formulation,seed.compilation,source));
  const draft=plain(artifact.draft),form=seed.formulation;
  const presentation=artifact.presentation;
  out.push(...presentationEnvelopeIssues(presentation,{formulation_sha256:seed.content_sha256,writer_view_sha256:digest(writerView(form)),presentation_rules_sha256:rules.rulesSha256}).map(e=>({...e,code:`artifact_${e.code}`})));
  if(presentation?.presentation){
    out.push(...rules.check(presentation.presentation).map(e=>({...e,code:`artifact_${e.code}`})));
    out.push(...presentationIssues(writerView(form),presentation.presentation).map(e=>({...e,code:`artifact_${e.code}`})));
    if(rows(presentation.presentation.formulation_requests).length)out.push(issue('artifact_presentation_request','$.presentation','An unresolved presentation cannot accompany a delivered report.'));}
  if(draft.presentation_sha256!==presentation?.content_sha256)out.push(issue('artifact_presentation_binding','$.draft.presentation_sha256','Draft must bind to its exact presentation envelope.'));
  if(draft.formulation_sha256!==seed.content_sha256)out.push(issue('artifact_formulation_binding','$.draft.formulation_sha256','Draft and formulation differ.'));
  const admissions=plain(artifact.composition_admission);
  const expected={evidence_sha256:seed.binding.evidence_sha256,analysis_sha256:seed.binding.analysis_sha256,
    formulation_sha256:boundaryDigest(providerBoundaryFormulation(seed)),rules_sha256:rules.boundaryRulesSha256};
  for(const crossing of ['planner','writer'] as const){
    out.push(...boundaryReceiptIssues(admissions[crossing],{...expected,crossing}).map(e=>({...e,code:`artifact_${e.code}`,path:`$.composition_admission.${crossing}${e.path.slice(1)}`})));
    if(admissions[crossing]?.candidate&&digest(admissions[crossing].candidate.writer_view??null)!==digest(writerView(form)))out.push(issue('artifact_boundary_view',`$.composition_admission.${crossing}`,'Recorded admission must contain the exact current writer view.'));
  }
  if(presentation?.binding?.planner_admission_sha256!==admissions.planner?.content_sha256||presentation?.binding?.input_sha256!==admissions.planner?.candidate_sha256)out.push(issue('artifact_planner_admission','$.presentation','Presentation must bind to its exact planner-input admission.'));
  if(draft.writer_admission_sha256!==admissions.writer?.content_sha256)out.push(issue('artifact_writer_admission','$.draft.writer_admission_sha256','Draft must bind to its exact writer-input admission.'));
  if(admissions.writer?.candidate&&digest(admissions.writer.candidate.presentation_brief??null)!==digest(presentation?.presentation??null))out.push(issue('artifact_boundary_plan','$.composition_admission.writer','Writer admission must contain this exact plan.'));
  if(admissions.planner?.context?.source_sha256!==admissions.writer?.context?.source_sha256)out.push(issue('artifact_boundary_source','$.composition_admission','Both admissions must record the same exact source context.'));
  for(const k of ['report_type','report_release','release_id','snapshot_id','evidence_sha256'])if(draft[k]!==form[k]||form[k]!==plain(seed.binding)[k])out.push(issue('artifact_formulation_binding',`$.formulation.${k}`,'Formulation must bind to this report and evidence.'));
  for(const [field,key] of [['claims','id'],['name_registry','name_id'],['relationships','id']]){
    const originals=new Map(rows(form[field]).map(r=>[r[key],r]));
    for(const r of rows(draft[field]))if(!originals.has(r[key])||canonical(originals.get(r[key]))!==canonical(r))out.push(issue('compiled_claim_drift',`$.draft.${field}`,'Compiled assertions and identities must be exact projections, never new interpretations.'));
  }
  return out;
}
export function reviewRoutingIssues(review:Row, form:Row, draft:Row):Issue[] {
  return [...repairRoutingIssues(review,form,draft),...selectionReviewIssues(review,form)];
}
export interface StageResponse { ok:boolean; output?:Row; finishReason?:string; message?:string; attemptId?:string }
export interface ReviewResult { ok:boolean; verdict?:'accept'|'revise'|'invalid_input'; review?:Row; issues?:Issue[] }
export interface PipelineOptions<A> {
  binding:Binding; manifest:string; source:Row; seed?:FormulationEnvelope;
  presentationRulesSha256:string;
  boundaryRulesSha256:string;
  savePresentation:(presentation:PresentationEnvelope)=>Promise<void>;
  onPresentationDiagnostics?:(event:Row)=>Promise<void>|void;
  onBoundaryDiagnostics?:(event:Row)=>Promise<void>|void;
  call:(stage:Stage, data:Row, repair:boolean)=>Promise<StageResponse>;
  check:(stage:Stage, value:Row, representation?:'authored'|'compiled')=>Issue[];
  /** Local diagnostic event; no new provider call and no raw identity exposure. */
  onFormulationDiagnostics?:(event:Row)=>Promise<void>|void;
  validateDraft:(draft:Row, envelope:FormulationEnvelope, presentation:PresentationEnvelope, admissions:BoundaryAdmissions)=>Promise<{ok:true;artifact:A}|{ok:false;issues:Issue[]}>;
  review:(artifact:A, envelope:FormulationEnvelope, revised:boolean, correction?:ReviewCorrection, preservationBrief?:Row)=>Promise<ReviewResult>;
  saveFormulation:(form:FormulationEnvelope)=>Promise<void>;
}
export type PipelineResult<A> = {ok:true;artifact:A;formulation:FormulationEnvelope;presentation:PresentationEnvelope;narrative:Row;admissions:BoundaryAdmissions}|{ok:false;code:string;issues:Issue[]};
/** Six ordinary calls: formulation, planner admission, presentation, writer
 * admission, narrative, source review. Two authored slots per stage/pass include
 * boundary regeneration; one semantic revision and one review-format correction.
 * Inspection never rewrites content and has no format retry. Shared ceiling32.
 */
export async function runFormulationPipeline<A>(o:PipelineOptions<A>):Promise<PipelineResult<A>> {
  const fail=(code:string,issues:Issue[]=[]):PipelineResult<A>=>({ok:false,code,issues});
  let providerCalls=0;
  function immutable<T>(value:T):T {
    const cloned=structuredClone(value);
    function freeze(v:any):void {if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}}
    freeze(cloned);return cloned;
  }
  const invoke=async(stage:Stage,data:Row,repair:boolean):Promise<StageResponse>=>{
    if(providerCalls>=PIPELINE_CALL_LIMIT)return {ok:false,message:'Shared pipeline call ceiling reached.'};
    providerCalls++;return o.call(stage,immutable(data),repair);
  };
  const inspectReview:PipelineOptions<A>['review']=async(artifact,form,revised,correction,preservation)=>{
    if(providerCalls>=PIPELINE_CALL_LIMIT)return {ok:false,issues:[issue('pipeline_call_limit','$','Shared pipeline call ceiling reached.')]};
    providerCalls++;return o.review(artifact,form,revised,correction,preservation);
  };
  const safeLocations=(errors:Issue[])=>errors.map(e=>({code:/^[a-zA-Z0-9_]+$/.test(e.code)?e.code:'invalid_output',
    path:/^[A-Za-z0-9_$./~\[\]-]+$/.test(e.path)?e.path:'$'}));
  const correction=(locations:Row[])=>({instruction:'Return a complete replacement from the current supplied meanings. Correct the listed locations while preserving every substantive experience, condition, outcome and insight.',locations});
  let envelope=o.seed;let narrative:Row|undefined;
  let target:'formulation'|'narrative'='formulation';let feedback:Row|undefined;let editorialFeedback:Row|undefined;
  if(envelope){
    const bad=seedIssues(envelope,o.binding);if(bad.length)return fail('formulation_seed_rejected',bad);
    const authored=o.check('formulation',envelope.authored_formulation,'authored');
    const errors=uniqueDiagnostics([...authored,...compilationIntegrityIssues(envelope.authored_formulation,envelope.formulation,envelope.compilation,o.source),
      ...o.check('formulation',envelope.formulation),...validateFormulationMeaning(envelope.formulation,o.binding,o.source)]);
    if(errors.length)return fail('formulation_seed_rejected',errors);
  }
  semantic:for(let pass=0;pass<2;pass++){
    const counts={formulation:0,presentation:0,narrative:0};
    const priorFormulation=pass>0&&target==='formulation'?envelope?.formulation:undefined;
    let errors:Issue[]=[];
    async function authorFormulation(boundaryFeedback?:Row):Promise<string|undefined>{
      let previous:Row|undefined;let repairDiagnostics:Row|undefined;
      while(counts.formulation<2){
        const attempt=counts.formulation++;
        const response=await invoke('formulation',{source:o.source,binding:o.binding,...(feedback?{feedback}:{}),
          ...(boundaryFeedback?{boundary_feedback:boundaryFeedback,previous_formulation:authoredForRevision(envelope!.authored_formulation)}:{}),
          ...(previous?{rejected_output:previous,validator_feedback:errors,repair_diagnostics:repairDiagnostics}:{})},pass>0||attempt>0);
        if(!response.ok||response.finishReason!=='stop'||!response.output){errors=[issue('formulation_response','$',response.message??'Formulation response was incomplete.')];return 'incomplete_or_failed_formulation';}
        previous=structuredClone(response.output);
        const authored=o.check('formulation',previous,'authored');
        if(authored.some(i=>i.code==='stage_privacy')){errors=authored;return 'formulation_privacy';}
        const prepared=compileFormulation(previous,o.source,o.binding);
        const canonical=o.check('formulation',prepared.value,'compiled');
        if(canonical.some(i=>i.code==='stage_privacy')){errors=canonical;return 'formulation_privacy';}
        const applicable=applicableGraphDiagnostics(canonical,prepared.value,prepared.blocked_claim_ids);
        errors=uniqueDiagnostics([...authored,...prepared.issues,...applicable.issues,...validateFormulationMeaning(prepared.value,o.binding,o.source)]);
        repairDiagnostics={...formulationRepairDiagnostics(errors,prepared.blocked_claim_ids),deferred_checks:applicable.deferred};
        await o.onFormulationDiagnostics?.({pass,attempt,authored_sha256:prepared.derivation.authored_sha256,compiled_sha256:prepared.derivation.compiled_sha256,
          compiled_reference_additions:prepared.derivation.claims.reduce((n,c)=>n+c.added_evidence_ids.length+c.added_counterevidence_ids.length,0),
          issues:structuredClone(errors),blocked_claim_ids:prepared.blocked_claim_ids,repair_diagnostics:repairDiagnostics});
        if(prepared.issues.some(i=>i.code.startsWith('compiler_source_')))return 'formulation_source_integrity';
        if(!errors.length){envelope=sealFormulation(prepared,o.binding,o.manifest);await o.saveFormulation(structuredClone(envelope));return undefined;}
      }
      return 'formulation_validation';
    }
    async function inspect(crossing:Crossing,data:Row){
      const current=envelope!;const privateForm=providerBoundaryFormulation(current);
      const sourceHash=digest(o.source),originalFormHash=boundaryDigest(current),formHash=boundaryDigest(privateForm),candidateHash=digest(data);
      const request=createBoundaryRequest({crossing,source_sha256:sourceHash,evidence_sha256:o.binding.evidence_sha256,
        analysis_sha256:o.binding.analysis_sha256,formulation_sha256:formHash,rules_sha256:o.boundaryRulesSha256},o.source,privateForm,data);
      const requestHash=boundaryDigest(request);
      const response=await invoke('boundary',request,pass>0);
      if(digest(o.source)!==sourceHash||boundaryDigest(envelope)!==originalFormHash||digest(data)!==candidateHash||boundaryDigest(request)!==requestHash)
        return {state:'failed' as const,code:'boundary_input_mutation',issues:[issue('boundary_input_mutation','$','Inspection inputs changed during the check.')]};
      if(!response.ok||response.finishReason!=='stop'||!response.output)
        return {state:'failed' as const,code:'incomplete_or_failed_boundary',issues:[issue('boundary_response','$',response.message??'Boundary inspection was incomplete.')]};
      const output=response.output as BoundaryOutput;const problems=[...o.check('boundary',response.output),...boundaryOutputIssues(request,output)];
      if(problems.some(e=>e.code==='stage_privacy'))return {state:'failed' as const,code:'boundary_privacy',issues:problems};
      await o.onBoundaryDiagnostics?.({pass,crossing,provider_attempt_id:response.attemptId??null,inspected_input_sha256:request.inspected_input_sha256,
        candidate_sha256:candidateHash,verdict:output.verdict,output:structuredClone(output),issues:structuredClone(problems)});
      if(problems.length)return {state:'failed' as const,code:'boundary_validation',issues:problems};
      if(output.verdict==='indeterminate')return {state:'failed' as const,code:'boundary_indeterminate',issues:[issue('boundary_indeterminate','$','Inspection did not establish admission.')]};
      if(output.verdict==='reject')return {state:'rejected' as const,owner:boundaryRepairOwner(request,output),output};
      if(!response.attemptId)return {state:'failed' as const,code:'boundary_attempt_missing',issues:[issue('boundary_attempt_missing','$','Inspector attempt identity is required.')]};
      const receipt=sealBoundaryAdmission(request,output,response.attemptId);
      const invalid=boundaryReceiptIssues(receipt,request.context,data);
      if(invalid.length)return {state:'failed' as const,code:'boundary_admission_invalid',issues:invalid};
      await o.onBoundaryDiagnostics?.({pass,crossing,verdict:'admitted',receipt:structuredClone(receipt)});
      return {state:'accepted' as const,receipt};
    }
    const regenerateFormulation=async(output:BoundaryOutput)=>{
      if(counts.formulation>=2){errors=[issue('boundary_repair_limit','$','No formulation authoring slot remains.')];return 'boundary_repair_limit';}
      return authorFormulation({issues:output.issues,instruction:'Separate the located private analysis from writer-facing meanings. Preserve every substantive fact, condition, function, emotional distinction, relationship, outcome and possibility in mixed fields. Move only private proof/model-construction commentary upstream; do not delete the field or weaken its meaning.'});
    };
    if(!envelope||(pass>0&&target==='formulation')){const failed=await authorFormulation();if(failed)return fail(failed,errors);}
    let form:Row={},written:Row|undefined,presentation:PresentationEnvelope|undefined,admissions:BoundaryAdmissions|undefined,preservationBrief:Row|undefined;
    let planCorrection:Row|undefined,narrativeCorrection:Row|undefined;
    assembly:while(true){
      form=envelope!.formulation;
      const challenged=[...rows(plain(feedback).review?.issues),...rows(plain(feedback).narrator_requests)].flatMap(r=>ids(r.unit_ids));
      preservationBrief=priorFormulation?developmentContinuity(priorFormulation,form,writerView(priorFormulation),writerView(form),challenged):undefined;
      const writerPreservation=preservationBrief?{units:structuredClone(preservationBrief.units),instruction:'These current meanings and identities are unchanged and unchallenged. Preserve their substantive understanding. Choose composition from current writer_view; this supplies no old prose, extra evidence, length target or required arrangement.'}:undefined;
      if(target==='formulation')narrative=undefined;
      const view=writerView(form);
      const presentationBase={writer_view:structuredClone(view),...(writerPreservation?{preservation_brief:writerPreservation}:{}),...(editorialFeedback?{editorial_feedback:editorialFeedback}:{})};
      composition:while(true){
        let plannerAdmission:BoundaryReceipt|undefined;
        presentation=undefined;
        while(counts.presentation<2){
          const planInput={...presentationBase,...(planCorrection?{correction:planCorrection}:{})};
          const inspected=await inspect('planner',planInput);
          if(inspected.state==='failed')return fail(inspected.code,inspected.issues);
          if(inspected.state==='rejected'){
            if(inspected.owner!=='formulation')return fail('boundary_supplement_rejected',[issue('boundary_supplement_rejected','$','Private supplemental instructions cannot be forwarded or silently discarded.')]);
            const failed=await regenerateFormulation(inspected.output);if(failed)return fail(failed,errors);
            narrative=undefined;planCorrection=undefined;narrativeCorrection=undefined;continue assembly;
          }
          plannerAdmission=inspected.receipt;
          const attempt=counts.presentation++;
          const response=await invoke('presentation',plannerAdmission.candidate,pass>0||attempt>0);
          if(!response.ok||response.finishReason!=='stop'||!response.output)return fail('incomplete_or_failed_presentation',[issue('presentation_response','$',response.message??'Presentation response was incomplete.')]);
          const value=preparePresentation(response.output);errors=[...o.check('presentation',value),...presentationIssues(view,value)];
          await o.onPresentationDiagnostics?.({pass,attempt,input_sha256:plannerAdmission.candidate_sha256,formulation_sha256:envelope!.content_sha256,
            writer_view_sha256:digest(view),presentation_rules_sha256:o.presentationRulesSha256,planner_admission_sha256:plannerAdmission.content_sha256,
            issues:structuredClone(errors),formulation_requests:structuredClone(rows(value.formulation_requests))});
          if(errors.some(e=>e.code==='stage_privacy'))return fail('presentation_privacy',errors);
          if(!errors.length){
            presentation=sealPresentation(value,{formulation_sha256:envelope!.content_sha256,writer_view_sha256:digest(view),input_sha256:plannerAdmission.candidate_sha256,
              presentation_rules_sha256:o.presentationRulesSha256,planner_admission_sha256:plannerAdmission.content_sha256});
            const bad=presentationEnvelopeIssues(presentation,{formulation_sha256:envelope!.content_sha256,writer_view_sha256:digest(view),input_sha256:plannerAdmission.candidate_sha256,
              presentation_rules_sha256:o.presentationRulesSha256,planner_admission_sha256:plannerAdmission.content_sha256});
            if(bad.length)return fail('presentation_binding',bad);
            await o.savePresentation(structuredClone(presentation));break;
          }
          planCorrection=correction(safeLocations(errors));
        }
        if(!presentation||!plannerAdmission)return fail('presentation_validation',errors);
        if(rows(presentation.presentation.formulation_requests).length){
          if(pass===1)return fail('formulation_expansion_limit');
          target='formulation';narrative=undefined;
          feedback={narrator_requests:rows(presentation.presentation.formulation_requests).map(r=>({aspect:r.aspect,unit_ids:ids(r.unit_ids),detail:r.detail})),
            previous_formulation:authoredForRevision(envelope!.authored_formulation),instruction:'Examine requested meaning against source. Develop what is earned; narrow what is not. Do not invent to satisfy presentation.'};
          continue semantic;
        }
        let regeneratePlan=false;written=undefined;
        while(counts.narrative<2){
          const writerInput={writer_view:structuredClone(view),presentation_brief:structuredClone(presentation.presentation),
            ...(writerPreservation?{preservation_brief:writerPreservation}:{}),...(editorialFeedback?{editorial_feedback:editorialFeedback}:{}),
            ...(narrative&&!narrativeCorrection?{previous_narrative:structuredClone(narrative)}:{}),...(narrativeCorrection?{correction:narrativeCorrection}:{})};
          const inspected=await inspect('writer',writerInput);
          if(inspected.state==='failed')return fail(inspected.code,inspected.issues);
          if(inspected.state==='rejected'){
            if(inspected.owner==='formulation'){
              const failed=await regenerateFormulation(inspected.output);if(failed)return fail(failed,errors);
              narrative=undefined;planCorrection=undefined;narrativeCorrection=undefined;continue assembly;
            }
            if(inspected.owner==='presentation'&&counts.presentation<2){planCorrection=correction(boundaryRepairLocations(inspected.output));regeneratePlan=true;break;}
            return fail(inspected.owner==='presentation'?'boundary_repair_limit':'boundary_supplement_rejected',[issue('boundary_rejected','$','No safe bounded owning-stage regeneration is available; input was not forwarded.')]);
          }
          const attempt=counts.narrative++;
          const response=await invoke('narrative',inspected.receipt.candidate,pass>0||attempt>0);
          if(!response.ok||response.finishReason!=='stop'||!response.output)return fail('incomplete_or_failed_narrative',[issue('narrative_response','$',response.message??'Narrative response was incomplete.')]);
          const value=normalizeReferenceLists(response.output);errors=[...o.check('narrative',value),...narrativeIssues(form,value)];
          if(errors.some(e=>e.code==='stage_privacy'))return fail('narrative_privacy',errors);
          if(!errors.length){narrative=value;written=value;admissions={planner:plannerAdmission,writer:inspected.receipt};break;}
          narrativeCorrection=correction(safeLocations(errors));
        }
        if(regeneratePlan)continue composition;
        if(!written||!admissions)return fail('narrative_validation',errors);
        break composition;
      }
      break assembly;
    }
    if(!envelope||!written||!presentation||!admissions)return fail('composition_admission_missing');
    if(rows(written.formulation_requests).length){
      if(pass===1)return fail('formulation_expansion_limit');
      target='formulation';
      feedback={narrator_requests:rows(written.formulation_requests).map(r=>({aspect:r.aspect,unit_ids:ids(r.unit_ids),detail:r.detail})),
        previous_formulation:authoredForRevision(envelope.authored_formulation),instruction:'Examine requested meaning against source. Develop what is earned; narrow what is not. Do not invent to satisfy composition.'};
      continue;
    }
    const compiled=compileNarrative(form,written,envelope.content_sha256,presentation.content_sha256,admissions.writer.content_sha256);
    const built=await o.validateDraft(compiled,envelope,presentation,structuredClone(admissions));
    if(!built.ok)return fail('compiled_draft_validation',built.issues);
    // A review-format correction does not consume or increase the semantic
    // revision allowance. The exact draft/formulation/source remain unchanged.
    const artifactHash=digest(built.artifact), formHash=digest(envelope), sourceHash=digest(o.source),presentationHash=digest(presentation);
    const checkReview=(result:ReviewResult):Issue[]=>{
      const problems:Issue[]=[...(result.issues??[])];
      if(!result.review)return problems.length?problems:[issue('review_missing_output','$','No complete review object is available.')];
      const review=result.review;
      if(!result.ok&&!problems.length)problems.push(issue('review_invalid_output','$','Review did not pass its structural validator.'));
      if(result.ok&&review.verdict!==undefined&&review.verdict!==result.verdict)problems.push(issue('review_verdict_binding','$.verdict','Callback verdict differs from the reviewed object.'));
      const verdict=result.verdict??review.verdict;
      problems.push(...reviewRoutingIssues({...review,verdict},form,compiled),...editorialReviewIssues({...review,verdict},compiled));
      if(review.reviewed_formulation_sha256!==envelope!.content_sha256)problems.push(issue('review_formulation_binding','$.reviewed_formulation_sha256','Review must bind to the unchanged formulation.'));
      return problems;
    };
    let originalReviewForRepair:Row|undefined;
    let reviewed=await inspectReview(built.artifact,envelope,pass>0,undefined,preservationBrief?structuredClone(preservationBrief):undefined);
    if(digest(built.artifact)!==artifactHash||digest(envelope)!==formHash||digest(o.source)!==sourceHash||digest(presentation)!==presentationHash)return fail('review_input_mutation');
    let reviewProblems=checkReview(reviewed);
    if(reviewProblems.length){
      if(!canCorrectReview(reviewed.review,reviewProblems))return fail('review_validation',reviewProblems);
      const previous=structuredClone(reviewed.review!);
      originalReviewForRepair=structuredClone(previous);
      const correction:ReviewCorrection={previous_review:previous,validation_issues:reviewProblems,
        reviewed_draft_sha256:digest(compiled),reviewed_formulation_sha256:envelope.content_sha256,
        reviewed_evidence_sha256:o.binding.evidence_sha256};
      reviewed=await inspectReview(built.artifact,envelope,pass>0,structuredClone(correction),preservationBrief?structuredClone(preservationBrief):undefined);
      if(digest(built.artifact)!==artifactHash||digest(envelope)!==formHash||digest(o.source)!==sourceHash||digest(presentation)!==presentationHash)return fail('review_input_mutation');
      reviewProblems=checkReview(reviewed);
      if(reviewed.review)reviewProblems.push(...reviewCorrectionIssues(previous,reviewed.review,rows(o.source.observations).map(o=>o.id)));
      if(reviewProblems.length)return fail('review_correction_failed',reviewProblems);
    }
    if(!reviewed.ok||!reviewed.review)return fail('review_validation',reviewed.issues??[]);
    const r=reviewed.review;
    if(reviewed.verdict==='accept'){
      if(r.revision_target!=='none')return fail('review_route_mismatch');
      return {ok:true,artifact:built.artifact,formulation:envelope,presentation,narrative:written,admissions};
    }
    if(reviewed.verdict==='invalid_input')return fail('review_invalid_input');
    if(pass===1)return fail('review_not_accepted');
    if(!['formulation','narrative'].includes(r.revision_target))return fail('review_route_mismatch');
    target=r.revision_target;
    // Prose criticism survives formulation repair; private diagnosis stays upstream.
    editorialFeedback=target==='narrative'?narrativeRepairBrief(r,form,compiled):priorNarrativeCriticism(r);
    feedback=target==='formulation'
      ?{review:r,...(originalReviewForRepair?{original_review:originalReviewForRepair}:{}),previous_formulation:authoredForRevision(envelope.authored_formulation)}
      :undefined;
  }
  return fail('repair_limit');
}
