/** Full, stage-owned feedback. One safely detectable defect must not hide an
 * unrelated one. No inferred default here can turn an invalid object valid.
 */
export interface Diagnostic { code:string; path:string; message:string }
export function uniqueDiagnostics(issues:readonly Diagnostic[]):Diagnostic[]{
  const seen=new Set<string>();return issues.filter(i=>{const key=JSON.stringify([i.code,i.path,i.message]);if(seen.has(key))return false;seen.add(key);return true;});
}
export function diagnosticDomain(code:string):'source'|'structure'|'grounding'|'interpretation'{
  if(code==='stage_privacy'||/^compiler_source_/u.test(code)||/^(?:step_lineage|step_observation|sequence_lineage|sequence_cycle|observation_step_lineage|observation_occurrence)$/u.test(code))return 'source';
  if(/^(?:stage_schema|compiled_schema|compiler_claim_identity|compiler_reference_shape|duplicate_|.*_reference$|.*_identity$)/u.test(code))return 'structure';
  if(/(?:scope|observation|premise|dependency|recurrence|typicality|sequence|leaf_evidence|modeled_role_as_report|name_role_claim|relationship_claim)/u.test(code))return 'grounding';
  return 'interpretation';
}
export function formulationRepairDiagnostics(issues:readonly Diagnostic[], blocked:string[]):Record<string,unknown>{
  const all=uniqueDiagnostics(issues);
  return {instruction:'Correct all listed defects in one source-grounded authoring replacement. Deterministic evidence closure is already calculated. Never change psychological meaning merely to repair references; reconsider a dependency, scope level, or claim kind only when the source warrants it.',
    groups:Object.fromEntries(['structure','grounding','interpretation','source'].map(domain=>[domain,all.filter(i=>diagnosticDomain(i.code)===domain)])),
    blocked_claim_ids:blocked,
    completeness:blocked.length?'All safe checks ran; semantic/effective-leaf checks for blocked dependency components remain provisional until their declarations are valid.':'All safely applicable schema, reference, graph, and meaning checks ran on this attempt. Independent semantic review remains required.'};
}

/** Shared by the actual stage checker and regression tests. A schema failure
 * cannot suppress independent graph checks; the graph reader must be defensive. */
export function collectSchemaAndGraph(schemaIssues:readonly Diagnostic[], graphCheck:()=>Diagnostic[]):Diagnostic[]{
  return uniqueDiagnostics([...schemaIssues,...graphCheck()]);
}

/** A broken dependency component cannot establish its full effective scope.
 * Keep its root errors and all independent errors, but mark dependent checks as
 * deferred rather than asking the model to repair misleading downstream fallout. */
export function applicableGraphDiagnostics(issues:readonly Diagnostic[], form:Record<string,any>, blocked:string[]):{issues:Diagnostic[];deferred:Diagnostic[]}{
  const blockedSet=new Set(blocked), claims=Array.isArray(form.claims)?form.claims:[];
  const effectiveOnly=new Set(['claim_leaf_evidence','evidence_scope','person_scope','unsupported_scope','context_scope','typicality_basis','recurrence_basis','recurrence_distinctness','sequence_leaf_evidence']);
  const active:Diagnostic[]=[],deferred:Diagnostic[]=[];
  for(const problem of issues){
    const numeric=problem.path.match(/(?:\$\.claims\[|\/claims\/)(\d+)(?:\]|\/)/u);
    const byId=problem.path.match(/^\$\.claims\.([^.[\]]+)/u);
    const id=numeric?claims[Number(numeric[1])]?.id:byId?.[1];
    const derivedSchema=problem.code==='compiled_schema'&&/(?:evidence_ids|counterevidence_ids|occurrence_ids|person_ids)/u.test(problem.path);
    (id&&blockedSet.has(id)&&(effectiveOnly.has(problem.code)||derivedSchema)?deferred:active).push(problem);
  }
  return {issues:active,deferred};
}
