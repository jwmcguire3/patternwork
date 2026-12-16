import type { JsonObject, ReportType, ValidationIssue } from "../../question-engine/types.ts";
import { labelMatchText } from "./pwrp71-claim-graph.ts";
import { digest, plain, rows } from "./pwrp71-formulation-core.ts";
import type { Pwrp71SourcePackage } from "./pwrp71-source.ts";
import { validatePwrp71ReportDraft } from "./pwrp71-validation.ts";

export type AcceptedSourceLayers = Readonly<Record<string, JsonObject>>;
export const SOURCE_LAYER_TYPES = ["IFS", "PV", "ATT"] as const;
const issue = (code: string, path: string, message: string): ValidationIssue => ({ code, path, message });

/** Local IDs are meaningful only within one exact accepted layer draft. */
export function qualifiedLayerEntity(layer: string, id: string): string {
  return JSON.stringify([layer, id]);
}

export function acceptedLayerBindings(layers: AcceptedSourceLayers = {}): JsonObject {
  return Object.fromEntries(Object.keys(layers).sort().map(layer => {
    const draft = layers[layer];
    return [layer, {
      report_type: draft.report_type, report_release: draft.report_release, release_id: draft.release_id,
      snapshot_id: draft.snapshot_id, evidence_sha256: draft.evidence_sha256,
      draft_sha256: digest(draft), source_annotation_sha256: draft.source_annotation_sha256,
    }];
  }));
}

/** Acceptance is established by the current generator or by stored artifact/review validation before draft projection. */
export function sourceLayerIssues(reportType: ReportType, layers: AcceptedSourceLayers, packet: JsonObject, source: Pwrp71SourcePackage): ValidationIssue[] {
  if (reportType !== "SYNTHESIS") return Object.keys(layers).length
    ? [issue("accepted_layers_scope", "$.accepted_layers", "Only Synthesis may consume accepted layer interpretations.")] : [];
  const issues: ValidationIssue[] = [];
  if (Object.keys(layers).sort().join(",") !== "ATT,IFS,PV") {
    issues.push(issue("accepted_layer_set", "$.accepted_layers", "Synthesis requires exactly the current accepted IFS, PV and ATT drafts."));
  }
  for (const [layer, draft] of Object.entries(layers)) {
    const path = `$.accepted_layers.${layer}`;
    if (!(SOURCE_LAYER_TYPES as readonly string[]).includes(layer) || draft.report_type !== layer) {
      issues.push(issue("accepted_layer_type", path, "Each accepted draft must match its IFS, PV or ATT layer."));
      continue;
    }
    const checked = validatePwrp71ReportDraft({ value: draft, reportType: layer as ReportType, packet, source, snapshotId: String(packet.snapshot_id) });
    if (!checked.ok) issues.push(...checked.issues.map(row => ({ ...row, code: "accepted_layer_validation", path: `${path}${row.path === "$" ? "" : row.path.slice(1)}` })));
  }
  return issues;
}

/** Reader prose supplies the complete layer meaning; private proof metadata never enters author input. */
export function acceptedLayerManuscripts(layers: AcceptedSourceLayers): JsonObject {
  return Object.fromEntries(Object.entries(layers).map(([layer, draft]) => [layer, {
    manuscript: draft.manuscript,
    entities: rows(draft.name_registry).map(name => ({ label: name.name, entity_kind: name.entity_kind, role: name.role })),
  }]));
}

/** A reversible provider projection; accepted drafts and their local identities remain immutable. */
export function acceptedLayerSources(layers: AcceptedSourceLayers): JsonObject {
  const bindings = acceptedLayerBindings(layers);
  return Object.fromEntries(Object.entries(layers).map(([layer, draft]) => [layer, {
    binding: bindings[layer], manuscript: draft.manuscript,
    graph: {
      claims: draft.claims,
      label_registry: rows(draft.name_registry).map(({ name, ...entry }) => ({ ...entry, name_id: qualifiedLayerEntity(layer, entry.name_id), label: name })),
      relationships: rows(draft.relationships).map(entry => ({ ...entry,
        from_name_id: qualifiedLayerEntity(layer, entry.from_name_id), to_name_id: qualifiedLayerEntity(layer, entry.to_name_id),
      })),
    },
  }]));
}

/** Graph invariants independent of narrator units, plans, and manuscript rhetoric. */
export function sourceGraphLensIssues(graph: JsonObject, reportType: ReportType, layers: AcceptedSourceLayers): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const names = rows(graph.name_registry);
  const refs = rows(graph.layer_references);
  if (reportType !== "IFS" && reportType !== "SYNTHESIS") {
    // A theme can point to a title or other descriptive label. Its role
    // determines whether it introduces a part, not the presence of a label.
    const descriptions = new Set(names.map(name => name.name_id));
    const assignsPart = rows(graph.exile_assessments).some(row =>
      !["theme", "omit"].includes(row.decision) || (row.name_id !== null && !descriptions.has(row.name_id))
      || row.protector_name_ids?.length !== 0 || row.relationship_claim_ids?.length !== 0);
    if (assignsPart || names.some(name => name.entity_kind === "ifs_part" || name.role !== "descriptive_pattern")) {
      issues.push(issue("lens_conflation", "$.name_registry", "This lens must not manufacture an IFS cast."));
    }
  }
  if (reportType !== "SYNTHESIS") {
    if (refs.length) issues.push(issue("unexpected_layers", "$.layer_references", "Only Synthesis consumes layer interpretations."));
    return issues;
  }
  for (const [i, ref] of refs.entries()) {
    const layer = plain(layers[ref.report_type]);
    const known = new Set(rows(layer.claims).map(claim => claim.id));
    if (!(SOURCE_LAYER_TYPES as readonly string[]).includes(ref.report_type)
      || !Array.isArray(ref.claim_ids) || ref.claim_ids.some((id: string) => !known.has(id))) {
      issues.push(issue("layer_claim", `$.layer_references[${i}]`, "Use current layer-qualified claim references."));
    }
  }
  const inherited = new Map(Object.entries(layers).flatMap(([layer, draft]) => rows(draft.name_registry)
    .map(name => [qualifiedLayerEntity(layer, name.name_id), name] as const)));
  const inheritedLabels = new Set([...inherited.values()].map(entry => labelMatchText(String(entry.name).trim())));
  for (const [i, name] of names.entries()) {
    const parent = inherited.get(name.name_id);
    if (parent && ["name", "entity_kind", "role"].some(field => name[field] !== parent[field])) {
      issues.push(issue("layer_identity_conflict", `$.name_registry[${i}]`, "Preserve the inherited entity's exact qualified identity, label, kind and role."));
    }
    if (!parent && name.entity_kind === "ifs_part") {
      issues.push(issue("new_synthesis_part", `$.name_registry[${i}]`, "Use the exact inherited qualified identity; a new IFS part must be resolved in IFS first."));
    } else if (!parent && String(name.name_id).startsWith("[")) {
      issues.push(issue("layer_identity_conflict", `$.name_registry[${i}].name_id`, "A qualified ID must identify an exact inherited entity. Use an unqualified local ID for a new descriptive label."));
    }
    if (!parent && inheritedLabels.has(labelMatchText(String(name.name).trim()))) {
      issues.push(issue("layer_identity_conflict", `$.name_registry[${i}]`, "An inherited label cannot be assigned a fresh identity."));
    }
  }
  return issues;
}
