/** A continuity cue made only from unchanged, currently approved meanings.
 * Previous prose and private claim records never enter the returned brief. */
type Row=Record<string,any>;
const rows=(v:unknown):Row[]=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'&&!Array.isArray(x)):[];
const ids=(v:unknown):string[]=>Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):[];
const canonical=(v:any):string=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?`[${v.map(canonical).join(',')}]`:`{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
const same=(a:unknown,b:unknown):boolean=>a!==undefined&&b!==undefined&&canonical(a)===canonical(b);
function premises(form:Row,roots:string[]):Row[]|undefined {
  const claims=new Map(rows(form.claims).map(c=>[c.id,c])),found=new Set<string>(),queue=[...roots];
  while(queue.length){const id=queue.pop()!;if(found.has(id))continue;const c=claims.get(id);if(!c)return;found.add(id);queue.push(...ids(c.depends_on_claim_ids));}
  return [...found].sort().map(id=>claims.get(id)!);
}
export function developmentContinuity(previous:Row,current:Row,previousView:Row,currentView:Row,challengedUnitIds:readonly string[]):Row|undefined {
  const oldUnits=new Map(rows(previousView.units).map(u=>[u.id,u])),challenged=new Set(challengedUnitIds);
  const oldNames=new Map(rows(previous.name_registry).map(n=>[n.name_id,n])),newNames=new Map(rows(current.name_registry).map(n=>[n.name_id,n]));
  // Preserve only selected meanings whose own premise and entity closure is unchanged.
  const units=rows(currentView.units).filter(u=>{
    if(challenged.has(u.id)||!same(u,oldUnits.get(u.id)))return false;
    const identities=ids(u.entity_ids);
    if(identities.some(id=>!same(oldNames.get(id),newNames.get(id))))return false;
    const oldUnit=rows(previous.units).find(x=>x.id===u.id),newUnit=rows(current.units).find(x=>x.id===u.id);
    if(!oldUnit||!newUnit)return false;
    const roots=(unit:Row|undefined,names:Map<any,Row>)=>[...ids(unit?.claim_ids),...identities.flatMap(id=>ids(names.get(id)?.supporting_claim_ids))];
    return same(premises(previous,roots(oldUnit,oldNames)),premises(current,roots(newUnit,newNames)));
  });
  if(!units.length)return;
  return {units:structuredClone(units),instruction:"These selected reader meanings, premises and entity identities are unchanged and unchallenged. Preserve concrete substance, emotional depth, experience/interpretive/prospective status, actual scope, uncertainty and outcomes from current writer_view. Private proof defenses are not preservation obligations, even if bundled into an unchanged field. Editorial derivation adds no personal premise. This cue supplies no old prose, extra evidence, word count, repeated explanation or required arrangement. Current substantive meaning remains authoritative."};
}
