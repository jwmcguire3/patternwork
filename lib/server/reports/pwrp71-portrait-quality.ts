/** Editorial contracts for a portrait, not a taxonomy. Deterministic checks validate
 * shape, references and known failure signals; they do not certify psychological
 * truth or literary merit. Semantic judgments remain an independent review task.
 */
import { resolveDraftAnchor } from './pwrp71-review-anchors.ts';
type Row = Record<string, any>;
export interface PortraitIssue { code: string; path: string; message: string }
export const EDITORIAL_DIMENSIONS = [
  'recognizable_opening', 'distinctive_throughline', 'human_names',
  'psychological_development', 'emotional_specificity', 'cumulative_structure',
  'plain_language', 'nonrepetition', 'grounded_possibility',
] as const;
const row = (v:unknown):Row => v && typeof v==='object'&&!Array.isArray(v)? v as Row : {};
const rows = (v:unknown):Row[] => Array.isArray(v)?v.map(row):[];
const ids = (v:unknown):string[] => Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):[];
const issue = (code:string,path:string,message:string):PortraitIssue => ({code,path,message});
const normalize = (v:unknown):string => String(v??'').replace(/\s+/gu,' ').trim();
export const isNarratable = (u:Row):boolean => u.delivery!=='guardrail';
/** Select the article, not the entire analytical inventory. Core material remains
 * compulsory; supporting material is selected explicitly without an article outline. */
export function selectedNarrativeUnits(form:Row):Row[] {
  const selected=new Set([...ids(form.selected_unit_ids),...rows(form.units).filter(u=>u.importance==='core').map(u=>u.id)]);
  return rows(form.units).filter(u=>isNarratable(u)&&selected.has(u.id));
}

/** Judge selection against the complete source; no repeated inventory declaration. */
export function selectionReviewIssues(review:Row,_form:Row):PortraitIssue[]{
  if(review.verdict==='invalid_input')return [];
  const out:PortraitIssue[]=[],a=row(review.selection_assessment);
  if(!['adequate','revise'].includes(a.status)||!normalize(a.rationale))out.push(issue('selection_judgment','$.selection_assessment','Judge selection and explain material omissions against the whole source.'));
  const omissions=rows(review.issues).filter(i=>['material_omission','unrepresented_claim'].includes(i.category)&&i.repair_owner==='formulation'&&i.material_state==='missing_from_writer_view'&&ids(i.evidence_ids).length&&normalize(i.reason)&&normalize(i.requested_change));
  if(a.status==='revise'&&(!omissions.length||review.verdict!=='revise'||row(row(review.quality_assessment).semantic_completeness).status!=='revise'))out.push(issue('selection_revision_basis','$.selection_assessment','A material selection failure needs an evidence-linked upstream omission and completeness revision.'));
  if(a.status==='adequate'&&omissions.length)out.push(issue('selection_revision_basis','$.selection_assessment','An unresolved omission from the writer view cannot coexist with adequate selection.'));
  return out;
}

/** Possible jargon is an inspection cue, never a naming eligibility test.
 * A creative or technical-sounding label may be clear in its actual context.
 */
export function technicalPartLabel(label:string):boolean {
  const s=normalize(label).replace(/^the\s+/iu,'');
  return /\b(?:manager|firefighter|protector|exile|pattern|affect|regulation)\b/iu.test(s)
    || /\b(?:low[- ]input|overload[- ]vulnerable|relational caution|vulnerable part)\b/iu.test(s);
}

export function portraitFormulationIssues(form:Row):PortraitIssue[]{
  const out:PortraitIssue[]=[];
  if(form.formulation_contract!=='PWRP-FORMULATION-7')out.push(issue('portrait_contract','$.formulation_contract','Use the current source-bound meaning and selection contract.'));
  const units=new Map(rows(form.units).map(u=>[u.id,u]));
  for(const [i,u] of rows(form.units).entries()){
    if(!['develop','embed','guardrail'].includes(u.delivery))out.push(issue('unit_delivery',`$.units[${i}].delivery`,'Choose development, embedded context, or a guardrail.'));
    if(u.delivery==='guardrail'&&u.importance==='core')out.push(issue('guardrail_not_topic',`$.units[${i}]`,'A private limit cannot be a compulsory topic. Express substantive meaning separately.'));
  }
  for(const id of ids(form.selected_unit_ids))if(!units.has(id)||!isNarratable(units.get(id)!))out.push(issue('selection_reference','$.selected_unit_ids','Select a current narratable meaning, not a private constraint.'));
  const tensionIds=new Set<string>();
  for(const [i,t] of rows(form.central_tensions).entries()){
    const path=`$.central_tensions[${i}]`;
    if(!t.id||tensionIds.has(t.id))out.push(issue('central_tension_identity',path,'Use distinct tension IDs.'));
    tensionIds.add(t.id);
    if(!normalize(t.statement)||!ids(t.unit_ids).length)out.push(issue('central_tension_meaning',path,'State the supported connection and its meanings.'));
    for(const id of ids(t.unit_ids))if(!units.has(id)||!isNarratable(units.get(id)!))out.push(issue('central_tension_reference',path,'Use current narrator-visible meanings.'));
  }
  return out;
}

export interface EditorialSignal { code:string; dimension:typeof EDITORIAL_DIMENSIONS[number]; section_id:string; quote:string }
/** Inspection cues, not automatic editorial failures. Context and the effect
 * on the reader determine whether a detected passage warrants revision.
 */
export function editorialSignals(draft:Row):EditorialSignal[]{
  const signals:EditorialSignal[]=[], sections=rows(draft.sections);
  const add=(code:string,dimension:EditorialSignal['dimension'],s:Row,quote:string)=>signals.push({code,dimension,section_id:s.id,quote});
  const first=sections[0];
  if(first){
    const opening=String(first.text??'').split(/\n\s*\n/u)[0];
    const labels=rows(draft.name_registry).filter(n=>opening.includes(n.name));
    if(labels.length>=3)add('cast_list_opening','recognizable_opening',first,opening);
  }
  const patterns:[string,RegExp][]=[
    ['opaque_affect',/[^.!?\n]*(?:associated affect|hard-to-bear affect|protected from internal contact)[^.!?\n]*[.!?]?/iu],
    ['classification_defense',/[^.!?\n]*(?:grouping them all|neither should be collapsed|does not give the self-criticism|the relief aim belongs to the explanation|do not reduce to one all-purpose)[^.!?\n]*[.!?]?/iu],
    ['opaque_position',/[^.!?\n]*changes the function of explanation with your position[^.!?\n]*[.!?]?/iu],
    ['evidence_defense_wording',/[^.!?\n]*(?:the evidence (?:does not|doesn't|cannot)|not enough evidence|not (?:established|determined)|your (?:responses|answers) suggest)[^.!?\n]*[.!?]?/iu],
    ['assessment_wording',/[^.!?\n]*\byou (?:selected|reported|chose|recalled|described|answered)\b[^.!?\n]*[.!?]?/iu],
    ['biography_requires_source_review',/[^.!?\n]*(?:as a child|growing up|your childhood|your parents taught|you learned long ago)[^.!?\n]*[.!?]?/iu],
  ];
  const seen=new Map<string,{section:Row;text:string}>();
  for(const s of sections){
    for(const [code,re] of patterns){const hit=String(s.text??'').match(re);if(hit)add(code,'plain_language',s,hit[0].trim());}
    for(const paragraph of String(s.text??'').split(/\n\s*\n/u)){
      const key=normalize(paragraph).toLowerCase();
      if(key.length>80&&seen.has(key))add('duplicate_paragraph','nonrepetition',s,paragraph);
      seen.set(key,{section:s,text:paragraph});
    }
  }
  for(const n of rows(draft.name_registry))if(technicalPartLabel(n.name)){
    const s=sections.find(s=>String(s.text??'').includes(n.name)||String(s.heading??'').includes(n.name));
    if(s)add('technical_part_name','human_names',s,n.name);
  }
  return signals;
}

/** Bind editorial vetoes to blocking issues and an explained substantial impact.
 * Pass means adequate for delivery; advice and inspection cues cannot veto it.
 * Presence and linkage do not establish that a claimed reader impact is true.
 */
export function editorialReviewIssues(review:Row,draft:Row):PortraitIssue[]{
  if(review.verdict==='invalid_input')return []; // source failures are not a literary judgment
  const out:PortraitIssue[]=[], assessment=row(review.editorial_assessment);
  let hasFailure=false, requiresFormulation=false;
  for(const [dimension,value] of Object.entries(assessment)){
    const a=row(value), path=`$.editorial_assessment.${dimension}`;
    if(!EDITORIAL_DIMENSIONS.includes(dimension as typeof EDITORIAL_DIMENSIONS[number])){
      out.push(issue('editorial_dimension',path,'Unknown editorial dimension.'));continue;
    }
    if(!['pass','revise','not_applicable'].includes(a.status)){
      out.push(issue('editorial_judgment_required',path,'Use an explicit editorial judgment.'));continue;
    }
    const anchors=rows(a.anchors);
    for(const anchor of anchors)if(!resolveDraftAnchor(draft,anchor))out.push(issue('editorial_anchor',path,'Use a location from the current draft.'));
    if(a.status==='pass'){
      // Passing observations may be concise; the overall review still judges prose.
    }else if(a.status==='revise'){
      hasFailure=true;
      if(!normalize(a.rationale))out.push(issue('editorial_judgment_required',path,'Explain the substantial editorial defect.'));
      if(!['formulation','narrative'].includes(a.repair_owner))out.push(issue('editorial_owner',path,'An editorial failure needs a stage-specific repair owner.'));
      if(a.repair_owner==='formulation')requiresFormulation=true;
      const linked=rows(review.issues).filter(i=>ids(i.editorial_dimensions).includes(dimension)&&normalize(i.reader_impact));
      if(!linked.length)out.push(issue('editorial_blocking_basis',path,'An editorial veto needs a linked blocking issue explaining a substantial effect on the reader. Optional improvements belong in editorial_advice.'));
      for(const i of linked){
        const omission=['material_omission','unrepresented_claim'].includes(i.category)&&ids(i.evidence_ids).length&&normalize(i.reason);
        if(!anchors.some(a=>ids(i.section_ids).includes(resolveDraftAnchor(draft,a)?.section_id??''))&&!omission)out.push(issue('editorial_failure_location',path,'Locate each linked defect with an exact anchor in its affected sections, or locate a genuine omission in current evidence.'));
      }
    }
  }
  for(const [i,r] of rows(review.issues).entries()){
    const path=`$.issues[${i}]`, dimensions=ids(r.editorial_dimensions);
    if(!Array.isArray(r.editorial_dimensions)||dimensions.length!==r.editorial_dimensions.length||new Set(dimensions).size!==dimensions.length)out.push(issue('editorial_issue_dimensions',path,'Declare distinct editorial dimensions, or an empty array for a purely grounding issue.'));
    if(r.category==='voice'&&!dimensions.length)out.push(issue('editorial_voice_basis',path,'A voice objection can block only through a qualified editorial dimension.'));
    if(dimensions.length&&!normalize(r.reader_impact))out.push(issue('editorial_reader_impact',path,'Explain the substantial misunderstanding, obstruction or loss of supported meaning caused by this defect.'));
    for(const dimension of dimensions)if(!EDITORIAL_DIMENSIONS.includes(dimension as typeof EDITORIAL_DIMENSIONS[number])||row(assessment[dimension]).status!=='revise')out.push(issue('editorial_issue_dimensions',path,'Each blocking editorial dimension must exist and be marked revise.'));
  }
  if(hasFailure&&(review.verdict!=='revise'||row(row(review.quality_assessment).narrative_quality).status!=='revise'))out.push(issue('editorial_verdict','$.verdict','Any failed editorial dimension requires revision and a deficient narrative-quality judgment.'));
  if(!hasFailure&&row(row(review.quality_assessment).narrative_quality).status==='revise')out.push(issue('editorial_quality_basis','$.quality_assessment.narrative_quality','Narrative quality cannot bypass the qualified editorial-veto threshold.'));
  if(requiresFormulation&&review.revision_target!=='formulation')out.push(issue('editorial_route','$.revision_target','Changed names or meanings require formulation repair, not a synonym in prose.'));
  return out;
}
