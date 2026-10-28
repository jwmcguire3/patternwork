/** Mechanical normalization only. This module never chooses or repairs meaning. */
type Row = Record<string, any>;

/** Reference lists are sets; record arrays and prose retain their exact order/content. */
export function normalizeReferenceLists<T>(value: T): T {
  const visit = (v: unknown, key = ''): unknown => {
    if (Array.isArray(v)) {
      if (key.endsWith('_ids') && v.every(item => typeof item === 'string')) return [...new Set(v)];
      return v.map(item => visit(item));
    }
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, item]) => [k, visit(item, k)]));
    return v;
  };
  return visit(value) as T;
}

/** Model response schemas omit values already owned by the exact runtime request. */
export function withoutRuntimeFields(schema: Row, fields: readonly string[]): Row {
  const output = structuredClone(schema);
  for (const field of fields) delete output.properties?.[field];
  output.required = (output.required ?? []).filter((field: string) => !fields.includes(field));
  output.$id = String(output.$id ?? 'patternwork:response') + '-authoring';
  return output;
}

/** Incidence is a review aid, never proof of meaning, selection or representation. */
export function referenceCoverageInventory(form: Row, source: Row, selectedUnits: Row[], narrative?: Row): Row {
  const rows = (v: unknown): Row[] => Array.isArray(v) ? v.filter(item => item && typeof item === 'object' && !Array.isArray(item)) : [];
  const ids = (v: unknown): string[] => Array.isArray(v) ? v.filter((item): item is string => typeof item === 'string') : [];
  const claims = rows(form.claims).filter(c => ['reported', 'supported_interpretation'].includes(c.kind));
  const units = rows(form.units), selected = new Set(selectedUnits.map(u => u.id));
  const claimMap = new Map(claims.map(c => [c.id, c]));
  const closure = (roots: string[]): Set<string> => {
    const found = new Set<string>(), queue = [...roots];
    while (queue.length) {
      const id = queue.pop()!;
      if (found.has(id)) continue;
      found.add(id); queue.push(...ids(claimMap.get(id)?.depends_on_claim_ids));
    }
    return found;
  };
  const usedByUnit = new Map(units.map(u => [u.id, closure(ids(u.claim_ids))]));
  const bodyRefs = new Set(rows(narrative?.sections).flatMap(s => rows(s.paragraphs).flatMap(p => ids(p.unit_ids))));
  const selectedClaims = new Set(selectedUnits.flatMap(u => [...(usedByUnit.get(u.id) ?? [])]));
  const observations = rows(source.observations).map(o => {
    const supported = claims.filter(c => [...ids(c.evidence_ids), ...ids(c.counterevidence_ids)].includes(o.id));
    const supportIds = new Set(supported.map(c => c.id));
    const related = units.filter(u => [...(usedByUnit.get(u.id) ?? [])].some(id => supportIds.has(id)));
    return { observation_id: o.id, claim_ids: [...supportIds], unit_ids: related.map(u => u.id), selected_unit_ids: related.filter(u => selected.has(u.id)).map(u => u.id) };
  });
  return {
    authority: 'Reference incidence only. Read the complete source and actual prose; absent tags do not prove an omission and present tags do not prove representation.',
    observations,
    observations_without_claim_references: observations.filter(o => !o.claim_ids.length).map(o => o.observation_id),
    unselected_settled_claim_ids: claims.filter(c => !selectedClaims.has(c.id)).map(c => c.id),
    ...(narrative ? { selected_units_without_body_references: selectedUnits.filter(u => !bodyRefs.has(u.id)).map(u => u.id) } : {}),
  };
}
