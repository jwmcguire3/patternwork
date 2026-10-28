/** Exact locations in the hash-bound current draft. Selection is not a judgment
 * that the referenced text proves an editorial opinion. */
type Row = Record<string, any>;
export interface DraftAnchor { anchor_id:string; section_id:string; kind:'heading'|'paragraph'; quote:string }
export function draftAnchorCatalog(draft:Row):DraftAnchor[] {
  const anchors:DraftAnchor[]=[];
  for(const [i,section] of (Array.isArray(draft.sections)?draft.sections:[]).entries()){
    if(!section||typeof section.id!=='string')continue;
    if(typeof section.heading==='string'&&section.heading.trim())anchors.push({anchor_id:`s${i+1}:h`,section_id:section.id,kind:'heading',quote:section.heading});
    if(typeof section.text==='string')for(const [j,text] of section.text.split(/\n\s*\n/u).filter((t:string)=>t.trim()).entries()){
      anchors.push({anchor_id:`s${i+1}:p${j+1}`,section_id:section.id,kind:'paragraph',quote:text});
    }
  }
  return anchors;
}
export function resolveDraftAnchor(draft:Row,reference:Row):DraftAnchor|undefined {
  return draftAnchorCatalog(draft).find(a=>a.anchor_id===reference.anchor_id);
}
