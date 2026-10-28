/** Compile model-authored choices into a closed reference graph.
 * This module never chooses dependencies, claim kinds, scope levels, roles,
 * psychological meanings, contrary-evidence disposition, or Exile warrants.
 * Raw authoring is immutable. Mechanical closure is inspectable and reproducible.
 */
import { createHash } from 'node:crypto';
import { normalizeReferenceLists, withoutRuntimeFields } from './pwrp71-bookkeeping.ts';
type Row = Record<string, any>;
export interface CompilerIssue { code:string; path:string; message:string }
export const FORMULATION_COMPILER = 'pwrp71-reference-compiler-2';
export const FORMULATION_CONTRACT = 'PWRP-FORMULATION-7';
const RUNTIME_FIELDS = ['report_release','release_id','snapshot_id','evidence_sha256','report_type','formulation_contract'];
const row = (v:unknown):Row|undefined => v !== null && typeof v==='object' && !Array.isArray(v) ? v as Row : undefined;
const array = (v:unknown):unknown[] => Array.isArray(v) ? v : [];
const strings = (v:unknown):string[] => array(v).filter((x):x is string=>typeof x==='string');
const validIds = (v:unknown):v is string[] => Array.isArray(v) && v.every(x=>typeof x==='string' && x.length>0) && new Set(v).size===v.length;
const sorted = (xs:Iterable<string>):string[] => [...new Set(xs)].sort();
const canonical = (v:unknown):string => {
  if(v===undefined)throw new Error('Undefined is not canonical JSON.');
  if(v===null||typeof v!=='object')return JSON.stringify(v);
  if(Array.isArray(v))return `[${v.map(canonical).join(',')}]`;
  const r=v as Row;return `{${Object.keys(r).sort().map(k=>`${JSON.stringify(k)}:${canonical(r[k])}`).join(',')}}`;
};
const hash = (v:unknown):string => createHash('sha256').update(canonical(v)).digest('hex');
const issue=(code:string,path:string,message:string):CompilerIssue=>({code,path,message});
export interface ClaimCompilation {
  claim_id:string;
  direct_evidence_ids:string[];
  direct_counterevidence_ids:string[];
  dependency_claim_ids:string[];
  sequence_edge_ids:string[];
  added_evidence_ids:string[];
  added_counterevidence_ids:string[];
  occurrence_ids:string[];
  person_ids:string[];
}
export interface ReferenceCompilation {
  compiler_version:typeof FORMULATION_COMPILER;
  authored_sha256:string;
  compiled_sha256:string;
  claims:ClaimCompilation[];
}
export interface CompiledFormulation {
  authored:Row;
  value:Row;
  issues:CompilerIssue[];
  blocked_claim_ids:string[];
  derivation:ReferenceCompilation;
}

/** One pinned canonical schema; the authoring view removes derived fields.
 * Scope level/description remain model-owned. Explicit leaves and dependencies
 * are author choices; their transitive closure and incidence lists are not.
 */
export function formulationAuthoringSchema(schema:Row):Row {
  const output=withoutRuntimeFields(schema,RUNTIME_FIELDS);
  const claim=output.properties?.claims?.items;
  if(!claim?.properties?.scope?.properties)throw new Error('Unsupported formulation schema shape.');
  for(const field of ['evidence_ids','counterevidence_ids']){
    claim.properties[`direct_${field}`]=claim.properties[field];
    claim.properties[`direct_${field}`].description=field==='evidence_ids'
      ? 'Current observations directly chosen for this assertion. Do not copy dependency or sequence-edge leaves; code compiles those separately.'
      : 'Current contrary observations directly chosen for this assertion. Code also retains every contrary leaf of declared premises; do not suppress contrary material.';
    delete claim.properties[field];
    claim.required=claim.required.map((k:string)=>k===field?`direct_${field}`:k);
  }
  for(const field of ['occurrence_ids','person_ids']){
    delete claim.properties.scope.properties[field];
    claim.properties.scope.required=claim.properties.scope.required.filter((k:string)=>k!==field);
  }
  // A settled assertion can be grounded entirely through declared premises or
  // an explicit source sequence. Final settled evidence must still be nonempty.
  claim.allOf=[{if:{properties:{kind:{enum:['reported','supported_interpretation']}},required:['kind']},then:{anyOf:[
    {properties:{direct_evidence_ids:{minItems:1}},required:['direct_evidence_ids']},
    {properties:{depends_on_claim_ids:{minItems:1}},required:['depends_on_claim_ids']},
    {properties:{sequence_edge_ids:{minItems:1}},required:['sequence_edge_ids']},
  ]}}];
  return output;
}

/** Compile explicit selections and declared dependencies against current source.
 * Invalid components produce diagnostics, never a silently repaired meaning.
 */
export function compileFormulation(authoredValue:Row, source:Row, binding:Row):CompiledFormulation {
  const authored=structuredClone(authoredValue), value=normalizeReferenceLists(structuredClone(authoredValue));
  const issues:CompilerIssue[]=[], blocked=new Set<string>();
  const observations=new Map<string,Row>(), edges=new Map<string,Row>();
  for(const field of ['observations','sequence_edges'])if(!Array.isArray(source[field]))issues.push(issue('compiler_source_shape',`$.source.${field}`,'Current source inventories must be arrays; do not ask the model to repair a missing source inventory.'));
  for(const [field,target] of [['observations',observations],['sequence_edges',edges]] as const){
    for(const [i,v] of array(source[field]).entries()){
      const r=row(v);
      if(!r||typeof r.id!=='string'||!r.id||target.has(r.id)){
        issues.push(issue('compiler_source_identity',`$.source.${field}[${i}]`,'Source identities must be nonempty and unique; do not repair the assessment through formulation.'));
      }else target.set(r.id,r);
    }
  }
  const records=array(value.claims), nodes=new Map<string,{claim:Row;index:number}>(), duplicates=new Set<string>();
  for(const [i,v] of records.entries()){
    const c=row(v);
    if(!c||typeof c.id!=='string'||!c.id){issues.push(issue('compiler_claim_identity',`$.claims[${i}].id`,'Each claim needs its own nonempty identity.'));continue;}
    if(nodes.has(c.id)){duplicates.add(c.id);issues.push(issue('compiler_claim_identity',`$.claims[${i}].id`,'Duplicate claim identity; no dependency can choose between these claims.'));}
    else nodes.set(c.id,{claim:c,index:i});
  }
  const support=new Map<string,Set<string>>(), contrary=new Map<string,Set<string>>();
  const dependencies=new Map<string,string[]>(), pending=new Map<string,number>(), dependents=new Map<string,string[]>();
  for(const [id,{claim:c,index:i}] of nodes){
    const base=`$.claims[${i}]`;
    if(duplicates.has(id))blocked.add(id);
    for(const field of ['direct_evidence_ids','direct_counterevidence_ids','depends_on_claim_ids','sequence_edge_ids'])if(!validIds(c[field])){
      blocked.add(id);issues.push(issue('compiler_reference_shape',`${base}.${field}`,'Use an array of unique, nonempty string IDs; this field cannot be compiled safely.'));
    }
    const yes=new Set(strings(c.direct_evidence_ids)), no=new Set(strings(c.direct_counterevidence_ids));
    support.set(id,yes);contrary.set(id,no);
    for(const field of ['direct_evidence_ids','direct_counterevidence_ids'])for(const ref of strings(c[field]))if(!observations.has(ref)){
      blocked.add(id);issues.push(issue('compiler_observation_reference',`${base}.${field}`,`Observation ${JSON.stringify(ref)} is not in the current source. Correct the declared reference or its assertion; no ID is guessed or dropped.`));
    }
    for(const ref of strings(c.sequence_edge_ids)){
      const edge=edges.get(ref);
      if(!edge){blocked.add(id);issues.push(issue('compiler_sequence_reference',`${base}.sequence_edge_ids`,`Sequence edge ${JSON.stringify(ref)} does not exist.`));continue;}
      if(!validIds(edge.evidence_ids)){blocked.add(id);issues.push(issue('compiler_source_sequence',`${base}.sequence_edge_ids`,'The referenced source edge has malformed evidence; repair source integrity, not prose.'));continue;}
      for(const leaf of edge.evidence_ids){yes.add(leaf);if(!observations.has(leaf)){blocked.add(id);issues.push(issue('compiler_source_sequence',`${base}.sequence_edge_ids`,'A source sequence edge references an unknown observation.'));}}
    }
    const deps=sorted(strings(c.depends_on_claim_ids));dependencies.set(id,deps);
    pending.set(id,deps.length);
    for(const dep of deps){
      if(!nodes.has(dep)||duplicates.has(dep)){blocked.add(id);issues.push(issue('compiler_dependency_reference',`${base}.depends_on_claim_ids`,`Premise ${JSON.stringify(dep)} is absent or ambiguous. No evidence closure can be accepted for this claim.`));}
      dependents.set(dep,[...(dependents.get(dep)??[]),id]);
    }
  }
  // Iterative topological traversal: arbitrary input order, diamonds, and deep
  // chains are handled without recursive stack overflow. Unrelated valid
  // components still compile for diagnostics if another component is invalid.
  const ready=[...pending].filter(([,n])=>n===0).map(([id])=>id), processed=new Set<string>();
  for(let cursor=0;cursor<ready.length;cursor++){
    const id=ready[cursor];processed.add(id);
    for(const dep of dependencies.get(id)??[]){
      if(blocked.has(dep))blocked.add(id);
      for(const leaf of support.get(dep)??[])support.get(id)!.add(leaf);
      for(const leaf of contrary.get(dep)??[])contrary.get(id)!.add(leaf);
    }
    for(const child of dependents.get(id)??[]){const count=pending.get(child)!-1;pending.set(child,count);if(count===0)ready.push(child);}
  }
  for(const [id,{index:i}] of nodes)if(!processed.has(id)){
    blocked.add(id);issues.push(issue('compiler_dependency_unresolved',`$.claims[${i}].depends_on_claim_ids`,'Dependency closure is blocked by a cycle, a missing premise, or a dependency on one. Repair the declarations; do not invent evidence.'));
  }
  const derivations:ClaimCompilation[]=[];
  if(Array.isArray(value.claims))value.claims=value.claims.map((v:unknown,i:number)=>{
    const c=row(v);if(!c)return v;
    const id=typeof c.id==='string'?c.id:'';
    const directYes=strings(c.direct_evidence_ids), directNo=strings(c.direct_counterevidence_ids);
    const yes=sorted(support.get(id)??directYes),no=sorted(contrary.get(id)??directNo);
    const obs=[...yes,...no].map(ref=>observations.get(ref)).filter((v):v is Row=>v!==undefined);
    const occurrences=sorted(obs.map(o=>o.occurrence_id).filter((x):x is string=>typeof x==='string'));
    const people=sorted(obs.map(o=>o.person_id).filter((x):x is string=>typeof x==='string'));
    delete c.direct_evidence_ids;delete c.direct_counterevidence_ids;
    c.evidence_ids=yes;c.counterevidence_ids=no;
    // These are incidence lists, not semantic scope: neither level nor
    // description is changed. Conditions in units are completely untouched.
    if(row(c.scope))c.scope={...c.scope,occurrence_ids:occurrences,person_ids:people};
    if(!blocked.has(id)&&nodes.get(id)?.index===i)derivations.push({claim_id:id,
      direct_evidence_ids:[...directYes],direct_counterevidence_ids:[...directNo],
      dependency_claim_ids:[...strings(c.depends_on_claim_ids)],sequence_edge_ids:[...strings(c.sequence_edge_ids)],
      added_evidence_ids:yes.filter(x=>!directYes.includes(x)),added_counterevidence_ids:no.filter(x=>!directNo.includes(x)),
      occurrence_ids:occurrences,person_ids:people});
    return c;
  });
  Object.assign(value,{
    report_release:binding.report_release,
    release_id:binding.release_id,
    snapshot_id:binding.snapshot_id,
    evidence_sha256:binding.evidence_sha256,
    report_type:binding.report_type,
    formulation_contract:FORMULATION_CONTRACT,
  });
  return {authored,value,issues,blocked_claim_ids:sorted(blocked),derivation:{compiler_version:FORMULATION_COMPILER,
    authored_sha256:hash(authored),compiled_sha256:hash(value),claims:derivations}};
}

/** Verify saved artifacts by recompilation, not by trusting receipt text. */
export function compilationIntegrityIssues(authored:Row, compiled:Row, receipt:ReferenceCompilation, source:Row):CompilerIssue[]{
  const binding=Object.fromEntries(['report_release','release_id','snapshot_id','evidence_sha256','report_type'].map(k=>[k,compiled[k]]));
  const actual=compileFormulation(authored,source,binding);
  return [...actual.issues,...(canonical(actual.value)===canonical(compiled)&&canonical(actual.derivation)===canonical(receipt)
    ? []:[issue('formulation_compilation_drift','$.compilation','Saved authoring, derived references, and compiled formulation do not reproduce exactly.')])];
}

/** Exact authoring projection for a semantic revision; do not ask the model to
 * copy expanded evidence back into its own direct selections. */
export function authoredForRevision(authored:Row):Row {
  // A prior interpretation is nested feedback, not a draft-root name exception.
  const {name_registry,...rest}=structuredClone(authored);
  return {...rest,label_registry:array(name_registry).map(v=>{const {name,...r}=row(v)??{};return {...r,label:name};})};
}
