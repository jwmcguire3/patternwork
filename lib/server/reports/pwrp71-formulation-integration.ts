import {PRESENTATION_RUNTIME} from './pwrp71-presentation.ts';
import {BOUNDARY_SYSTEM,boundarySchema,boundaryRulesDigest} from './pwrp71-boundary.ts';
import {normalizeReferenceLists} from './pwrp71-bookkeeping.ts';
import { formulationAuthoringSchema, FORMULATION_COMPILER } from './pwrp71-formulation-compiler.ts';
import { collectSchemaAndGraph } from './pwrp71-formulation-diagnostics.ts';
import Ajv2020 from 'ajv/dist/2020.js';
import type { JsonObject, ValidationIssue } from '../../question-engine/types.ts';
import type { Pwrp71SourcePackage } from './pwrp71-source.ts';
import { assertNoRespondentClassification, assertNoRespondentFullNameInGeneratedDraft } from './content-boundary.ts';
import { validatePwrp71ClaimGraph, CLAIM_GRAPH_VERSION } from './pwrp71-claim-graph.ts';
import { digest, FORMULATION_RUNTIME, type Row, type Stage } from './pwrp71-formulation-core.ts';
export function layerKey(reportType:string): 'mapping'|'ifs'|'state'|'attachment'|'synthesis' {
  switch(reportType){case 'MAP':return 'mapping';case 'IFS':return 'ifs';case 'PV':return 'state';case 'ATT':return 'attachment';case 'SYNTHESIS':return 'synthesis';default:throw new Error('Unknown report type');}
}
export function analysisDigest(source:Pwrp71SourcePackage, reportType:string, authoredContext:unknown, scopeGuidance:unknown, acceptedLayerGraphs:unknown = null):string {
  return digest({runtime:FORMULATION_RUNTIME,boundary_rules:boundaryRulesDigest(),compiler:FORMULATION_COMPILER,graph:CLAIM_GRAPH_VERSION,
    shared:source.prompts.shared,analyst:source.prompts.formulation,layer:source.prompts[layerKey(reportType)],
    guide:source.constructGuide,schema:source.schemas.reportFormulation,
    authored_question_context:authoredContext,scope_guidance:scopeGuidance,
    accepted_layer_graphs:reportType === 'SYNTHESIS' ? acceptedLayerGraphs : null});
}
export interface NarrativePromptContext {
  narrativeEdit?: boolean;
  editorialFeedback?: boolean;
  preservationBrief?: boolean;
}
function narrativeInstructions(source:Pwrp71SourcePackage, reportType:string, context:NarrativePromptContext):string {
  const parts=source.prompts.narrative.split(/^## ([A-Z_]+)[ \t]*\r?$/mu);
  const sections=new Map<string,string>();
  for(let i=1;i<parts.length;i+=2){
    if(sections.has(parts[i]))throw new Error('Duplicate narrative prompt section: '+parts[i]);
    sections.set(parts[i],parts[i+1].trim());
  }
  const selected=['FIDELITY','PRESENTATION_BRIEF','OUTPUT',context.narrativeEdit?'EDIT':'DRAFT',reportType,'MISSING_MEANING',
    ...(context.editorialFeedback?['REPAIR']:[]),...(context.preservationBrief?['CONTINUITY']:[])];
  return [parts[0].trim(),...selected.map(key=>{
    const text=sections.get(key);
    if(!text)throw new Error('Missing narrative prompt section: '+key);
    return `## ${key}\n${text}`;
  })].join('\n\n');
}
export function stageSystem(source:Pwrp71SourcePackage, reportType:string, stage:Stage, repair=false, context:NarrativePromptContext={}):string {
  if(stage==='boundary')return BOUNDARY_SYSTEM;
  if(stage==='presentation')return source.prompts.presentation;
  const blocks=stage==='formulation'
    ? [source.prompts.shared,source.constructGuide,source.prompts[layerKey(reportType)],source.prompts.formulation]
    : [source.prompts.voiceCompanion,narrativeInstructions(source,reportType,context)];
  // Analytical layer instructions stay with the analyst/reviewer, never the narrator.
  if(repair)blocks.push(source.prompts.repair);
  return blocks.join('\n\n');
}
export function createStageChecker(source:Pwrp71SourcePackage, packet:JsonObject):(stage:Stage,value:Row,representation?:'authored'|'compiled')=>ValidationIssue[] {
  const ajv=new Ajv2020({allErrors:true,strict:false});
  const authoring=ajv.compile(formulationAuthoringSchema(source.schemas.reportFormulation as Row) as object);
  const validators={formulation:ajv.compile(source.schemas.reportFormulation as object),narrative:ajv.compile(source.schemas.reportNarrative as object),presentation:ajv.compile(source.schemas.reportPresentation as object),boundary:ajv.compile(boundarySchema() as object)};
  return (stage,value,representation='compiled')=>{
    const problems:ValidationIssue[]=[];
    try {assertNoRespondentClassification(value);assertNoRespondentFullNameInGeneratedDraft(value);}catch(error){return [{code:'stage_privacy',path:'$',message:String(error)}];}
    const validate=stage==='formulation'&&representation==='authored'?authoring:validators[stage];
    const inspected=normalizeReferenceLists(value);
    if(!validate(inspected))problems.push(...(validate.errors??[]).map(e=>({
      code:stage==='formulation'&&representation==='compiled'?'compiled_schema':'stage_schema',
      path:(e.instancePath||'$')+(e.keyword==='required'?`/${String(e.params.missingProperty)}`:''),
      message:e.message||'Stage schema failed.'})));
    // Schema errors are not a global gate. The graph reader is defensive and
    // inspects every usable component; malformed shapes still prevent acceptance.
    return collectSchemaAndGraph(problems,()=>{
      const graph:ValidationIssue[]=[];
      if(stage==='formulation'&&representation==='compiled')validatePwrp71ClaimGraph(value,packet,graph,false);
      return graph;
    });
  };
}

/** Presentation rules change independently of source-bound analytical interpretation. */
export function presentationRulesDigest(source:Pwrp71SourcePackage,reportType:string):string {
  return digest({runtime:PRESENTATION_RUNTIME,system:stageSystem(source,reportType,'presentation'),schema:source.schemas.reportPresentation});
}

/** Same current-source schema/privacy/rules gate for every stored artifact consumer. */
export function presentationArtifactRules(source:Pwrp71SourcePackage,packet:JsonObject,reportType:string){
  const check=createStageChecker(source,packet);
  return {rulesSha256:presentationRulesDigest(source,reportType),boundaryRulesSha256:boundaryRulesDigest(),check:(value:Row)=>check('presentation',value),
    checkFormulation:(authored:Row,compiled:Row)=>[...check('formulation',authored,'authored'),...check('formulation',compiled,'compiled')]};
}
