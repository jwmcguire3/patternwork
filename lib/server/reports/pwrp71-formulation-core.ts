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
export type Row = Record<string, any>;
export interface Issue { code: string; path: string; message: string }
export type Stage = 'formulation' | 'presentation' | 'narrative';
export const FORMULATION_RUNTIME = 'pwrp71-meaning-first-12-premise-grounded-composition';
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
export function compileNarrative(form: Row, narrative: Row, formulationSha: string, presentationSha: string): Row {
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
  return {...metadata, formulation_sha256:formulationSha,presentation_sha256:presentationSha,title:narrative.title,title_claim_ids:titleClaims,content_status:'complete',sections,
    claims:rows(form.claims).filter(c=>claimed.has(c.id)),name_registry:names.filter(n=>entityIds.has(n.name_id)),
    relationships:rows(form.relationships).filter(r=>entityIds.has(r.from_name_id)&&entityIds.has(r.to_name_id)&&ids(r.claim_ids).every(id=>claimed.has(id))),reflection_questions:[]};
}
/** Persist the private analytical and presentation envelopes in the artifact digest. */
export function attachFormulation<A extends Row>(artifact:A, envelope:FormulationEnvelope,presentation:PresentationEnvelope):A {
  const {digests:oldDigests,...contents}=artifact;
  const withFormulation={...contents,formulation:envelope,presentation};
  return {...withFormulation,digests:{...oldDigests,artifact_sha256:digest(withFormulation)}} as unknown as A;
}
export interface PresentationArtifactRules {
  rulesSha256:string;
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
export interface StageResponse { ok:boolean; output?:Row; finishReason?:string; message?:string }
export interface ReviewResult { ok:boolean; verdict?:'accept'|'revise'|'invalid_input'; review?:Row; issues?:Issue[] }
export interface PipelineOptions<A> {
  binding:Binding; manifest:string; source:Row; seed?:FormulationEnvelope;
  presentationRulesSha256:string;
  savePresentation:(presentation:PresentationEnvelope)=>Promise<void>;
  onPresentationDiagnostics?:(event:Row)=>Promise<void>|void;
  call:(stage:Stage, data:Row, repair:boolean)=>Promise<StageResponse>;
  check:(stage:Stage, value:Row, representation?:'authored'|'compiled')=>Issue[];
  /** Local diagnostic event; no new provider call and no raw identity exposure. */
  onFormulationDiagnostics?:(event:Row)=>Promise<void>|void;
  validateDraft:(draft:Row, envelope:FormulationEnvelope, presentation:PresentationEnvelope)=>Promise<{ok:true;artifact:A}|{ok:false;issues:Issue[]}>;
  review:(artifact:A, envelope:FormulationEnvelope, revised:boolean, correction?:ReviewCorrection, preservationBrief?:Row)=>Promise<ReviewResult>;
  saveFormulation:(form:FormulationEnvelope)=>Promise<void>;
}
export type PipelineResult<A> = {ok:true;artifact:A;formulation:FormulationEnvelope;presentation:PresentationEnvelope;narrative:Row}|{ok:false;code:string;issues:Issue[]};
/** Four ordinary calls: formulation, presentation, narrative and review.
 * <=1 structural correction per stage/pass; <=1 semantic revision pass;
 * <=1 bookkeeping correction per unchanged review. Maximum sixteen calls.
 */
export async function runFormulationPipeline<A>(o:PipelineOptions<A>):Promise<PipelineResult<A>> {
  const fail=(code:string,issues:Issue[]=[]):PipelineResult<A>=>({ok:false,code,issues});
  let envelope=o.seed; let narrative:Row|undefined;
  let target:'formulation'|'narrative'='formulation';let feedback:Row|undefined;let editorialFeedback:Row|undefined;
  if(envelope){
    const bad=seedIssues(envelope,o.binding);if(bad.length)return fail('formulation_seed_rejected',bad);
    const authoringErrors=o.check('formulation',envelope.authored_formulation,'authored');
    if(authoringErrors.some(e=>e.code==='stage_privacy'))return fail('formulation_seed_rejected',authoringErrors);
    const errors=uniqueDiagnostics([...authoringErrors,...compilationIntegrityIssues(envelope.authored_formulation,envelope.formulation,envelope.compilation,o.source),
      ...o.check('formulation',envelope.formulation),...validateFormulationMeaning(envelope.formulation,o.binding,o.source)]);
    if(errors.length)return fail('formulation_seed_rejected',errors);
  }
  for(let pass=0;pass<2;pass++){
    const priorFormulation=pass>0&&target==='formulation'?envelope?.formulation:undefined;
    if(!envelope|| (pass>0&&target==='formulation')){
      let previous:Row|undefined;let errors:Issue[]=[];let accepted:CompiledFormulation|undefined;
      let repairDiagnostics:Row|undefined;
      for(let attempt=0;attempt<2;attempt++){
        const response=await o.call('formulation',{source:o.source,binding:o.binding,...(feedback?{feedback}:{}),
          ...(previous?{rejected_output:previous,validator_feedback:errors,repair_diagnostics:repairDiagnostics}: {})},pass>0||attempt>0);
        if(!response.ok||response.finishReason!=='stop'||!response.output)return fail('incomplete_or_failed_formulation');
        previous=structuredClone(response.output);
        const authoredIssues=o.check('formulation',previous,'authored');
        if(authoredIssues.some(i=>i.code==='stage_privacy'))return fail('formulation_privacy',authoredIssues);
        const prepared=compileFormulation(previous,o.source,o.binding);
        const canonicalIssues=o.check('formulation',prepared.value,'compiled');
        if(canonicalIssues.some(i=>i.code==='stage_privacy'))return fail('formulation_privacy',canonicalIssues);
        const applicable=applicableGraphDiagnostics(canonicalIssues,prepared.value,prepared.blocked_claim_ids);
        errors=uniqueDiagnostics([...authoredIssues,...prepared.issues,...applicable.issues,...validateFormulationMeaning(prepared.value,o.binding,o.source)]);
        repairDiagnostics={...formulationRepairDiagnostics(errors,prepared.blocked_claim_ids),deferred_checks:applicable.deferred};
        await o.onFormulationDiagnostics?.({pass,attempt,authored_sha256:prepared.derivation.authored_sha256,
          compiled_sha256:prepared.derivation.compiled_sha256,compiled_reference_additions:prepared.derivation.claims.reduce((n,c)=>n+c.added_evidence_ids.length+c.added_counterevidence_ids.length,0),
          issues:structuredClone(errors),blocked_claim_ids:prepared.blocked_claim_ids,repair_diagnostics:repairDiagnostics});
        if(prepared.issues.some(i=>i.code.startsWith('compiler_source_')))return fail('formulation_source_integrity',errors);
        if(!errors.length){accepted=prepared;break;}
      }
      if(!accepted)return fail('formulation_validation',errors);
      envelope=sealFormulation(accepted,o.binding,o.manifest);await o.saveFormulation(envelope);
    }
    const form=envelope.formulation;let errors:Issue[]=[];let written:Row|undefined;
    const challenged=[...rows(plain(feedback).review?.issues),...rows(plain(feedback).narrator_requests)].flatMap(r=>ids(r.unit_ids));
    const preservationBrief=priorFormulation?developmentContinuity(priorFormulation,form,writerView(priorFormulation),writerView(form),challenged):undefined;
    // The reviewer retains qualified reader gains. The writer preserves their
    // approved meanings without inheriting an analyst's paragraph-by-paragraph
    // construction plan or being asked to reproduce its rhetorical sequence.
    const writerPreservation=preservationBrief?{units:structuredClone(preservationBrief.units),
      instruction:'These current approved meanings are unchanged, with unchanged premises and identities, and were not challenged. Preserve the understanding their explanation earns. Choose the composition from current writer_view; this is not old prose, extra evidence, a length target or a paragraph plan.'}:undefined;
    // Presentation is fresh on each semantic pass; no old draft or private plan reaches it.
    if(target==='formulation')narrative=undefined;
    const view=writerView(form);
    const presentationBase={writer_view:structuredClone(view),
      ...(writerPreservation?{preservation_brief:structuredClone(writerPreservation)}:{}),
      ...(editorialFeedback?{editorial_feedback:structuredClone(editorialFeedback)}:{})};
    let rejectedPresentation:Row|undefined, presentation:PresentationEnvelope|undefined;
    for(let attempt=0;attempt<2;attempt++){
      const planInput={...presentationBase,...(rejectedPresentation?{rejected_presentation:rejectedPresentation,validator_feedback:errors}:{})};
      const inputHash=digest(planInput);
      const response=await o.call('presentation',structuredClone(planInput),pass>0||attempt>0);
      if(!response.ok||response.finishReason!=='stop'||!response.output)return fail('incomplete_or_failed_presentation');
      const value=preparePresentation(response.output);
      errors=[...o.check('presentation',value),...presentationIssues(view,value)];
      await o.onPresentationDiagnostics?.({pass,attempt,input_sha256:inputHash,formulation_sha256:envelope.content_sha256,
        writer_view_sha256:digest(view),presentation_rules_sha256:o.presentationRulesSha256,
        issues:structuredClone(errors),formulation_requests:structuredClone(rows(value.formulation_requests))});
      if(errors.some(e=>e.code==='stage_privacy'))return fail('presentation_privacy',errors);
      if(!errors.length){
        presentation=sealPresentation(value,{formulation_sha256:envelope.content_sha256,writer_view_sha256:digest(view),input_sha256:inputHash,presentation_rules_sha256:o.presentationRulesSha256});
        const bindingIssues=presentationEnvelopeIssues(presentation,{formulation_sha256:envelope.content_sha256,writer_view_sha256:digest(view),input_sha256:inputHash,presentation_rules_sha256:o.presentationRulesSha256});
        if(bindingIssues.length)return fail('presentation_binding',bindingIssues);
        await o.savePresentation(structuredClone(presentation));break;
      }
      rejectedPresentation=value;
    }
    if(!presentation)return fail('presentation_validation',errors);
    if(rows(presentation.presentation.formulation_requests).length){
      if(pass===1)return fail('formulation_expansion_limit');
      target='formulation';narrative=undefined;
      feedback={narrator_requests:rows(presentation.presentation.formulation_requests).map(r=>({aspect:r.aspect,unit_ids:ids(r.unit_ids),detail:r.detail})),
        previous_formulation:authoredForRevision(envelope.authored_formulation),
        instruction:'Examine the requested missing meaning against source. Develop what is earned; narrow or omit what is not. Do not invent to satisfy a presentation.'};
      continue;
    }
    errors=[];
    for(let attempt=0;attempt<2;attempt++){
      const response=await o.call('narrative',{writer_view:structuredClone(view),presentation_brief:structuredClone(presentation.presentation),
        ...(writerPreservation?{preservation_brief:structuredClone(writerPreservation)}:{}),
        ...(editorialFeedback?{editorial_feedback:structuredClone(editorialFeedback)}:{}),
        ...(narrative?{previous_narrative:structuredClone(narrative)}:{}),...(errors.length?{validator_feedback:errors}: {})},pass>0||attempt>0);
      if(!response.ok||response.finishReason!=='stop'||!response.output)return fail('incomplete_or_failed_narrative');
      narrative=normalizeReferenceLists(response.output);errors=[...o.check('narrative',narrative),...narrativeIssues(form,narrative)];
      if(errors.some(e=>e.code==='stage_privacy'))return fail('narrative_privacy',errors);
      if(!errors.length){written=narrative;break;}
    }
    if(!written)return fail('narrative_validation',errors);
    if(rows(written.formulation_requests).length){
      if(pass===1)return fail('formulation_expansion_limit');
      target='formulation';
      feedback={narrator_requests:rows(written.formulation_requests).map(r=>({aspect:r.aspect,unit_ids:ids(r.unit_ids),detail:r.detail})),
        previous_formulation:authoredForRevision(envelope.authored_formulation),
        instruction:'Examine the requested missing meaning against source. Develop what is earned; narrow or omit what is not. Do not invent to satisfy a facet.'};
      continue;
    }
    const compiled=compileNarrative(form,written,envelope.content_sha256,presentation.content_sha256);
    const built=await o.validateDraft(compiled,envelope,presentation);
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
    let reviewed=await o.review(built.artifact,envelope,pass>0,undefined,preservationBrief?structuredClone(preservationBrief):undefined);
    if(digest(built.artifact)!==artifactHash||digest(envelope)!==formHash||digest(o.source)!==sourceHash||digest(presentation)!==presentationHash)return fail('review_input_mutation');
    let reviewProblems=checkReview(reviewed);
    if(reviewProblems.length){
      if(!canCorrectReview(reviewed.review,reviewProblems))return fail('review_validation',reviewProblems);
      const previous=structuredClone(reviewed.review!);
      originalReviewForRepair=structuredClone(previous);
      const correction:ReviewCorrection={previous_review:previous,validation_issues:reviewProblems,
        reviewed_draft_sha256:digest(compiled),reviewed_formulation_sha256:envelope.content_sha256,
        reviewed_evidence_sha256:o.binding.evidence_sha256};
      reviewed=await o.review(built.artifact,envelope,pass>0,structuredClone(correction),preservationBrief?structuredClone(preservationBrief):undefined);
      if(digest(built.artifact)!==artifactHash||digest(envelope)!==formHash||digest(o.source)!==sourceHash||digest(presentation)!==presentationHash)return fail('review_input_mutation');
      reviewProblems=checkReview(reviewed);
      if(reviewed.review)reviewProblems.push(...reviewCorrectionIssues(previous,reviewed.review,rows(o.source.observations).map(o=>o.id)));
      if(reviewProblems.length)return fail('review_correction_failed',reviewProblems);
    }
    if(!reviewed.ok||!reviewed.review)return fail('review_validation',reviewed.issues??[]);
    const r=reviewed.review;
    if(reviewed.verdict==='accept'){
      if(r.revision_target!=='none')return fail('review_route_mismatch');
      return {ok:true,artifact:built.artifact,formulation:envelope,presentation,narrative:written};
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
