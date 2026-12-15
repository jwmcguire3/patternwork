import Ajv2020 from "ajv/dist/2020.js";
import { createHash } from "node:crypto";
import type { JsonObject, ReportType, ValidationIssue, ValidationResult } from "../../question-engine/types.ts";
import { assertNoRespondentClassification, assertNoRespondentFullNameInGeneratedDraft, assertNoRespondentIdentityFields } from "./content-boundary.ts";
import { CLAIM_GRAPH_VERSION, labelMatchText, REPORTED_RESTRICTED_CONSTRUCTS, validatePwrp71ClaimGraph } from "./pwrp71-claim-graph.ts";
import { canonical, claimClosure, digest, narrativeLeakage, plain, rows, type Row } from "./pwrp71-formulation-core.ts";
import { FORMULATION_COMPILER, compileFormulation, formulationAuthoringSchema } from "./pwrp71-formulation-compiler.ts";
import { constrainPwrp71ReferenceSchema } from "./pwrp71-reference-schema.ts";
import type { Pwrp71SourcePackage } from "./pwrp71-source.ts";
import { sourceStagePrompt } from "./pwrp71-source-prompts.ts";
import { acceptedLayerBindings, qualifiedLayerEntity, sourceGraphLensIssues, sourceLayerIssues, type AcceptedSourceLayers } from "./pwrp71-source-layers.ts";
import { validatePwrp71ReportDraft, type Pwrp71ReportArtifact } from "./pwrp71-validation.ts";

const ANNOTATION_CONTRACT = "PWRP-SOURCE-ANNOTATION-2";
const graphFields = ["claims", "name_registry", "relationships", "exile_assessments"] as const;
const DESCRIPTIVE_LABEL_REPORT_TYPES: readonly ReportType[] = ["MAP", "PV", "ATT"];
const NON_IFS_LABEL_AUTHORING_SCHEMA = "nonifs-descriptive-1";

export const SOURCE_MANUSCRIPT_SCHEMA: JsonObject = {
  type: "object",
  additionalProperties: false,
  properties: { manuscript: { type: "string", minLength: 1 } },
  required: ["manuscript"],
};

export interface SourceManuscriptAnchor extends JsonObject {
  anchor_id: string;
  kind: "title" | "heading" | "paragraph";
  section_id: string | null;
  text: string;
}

interface SourceManuscriptSection extends JsonObject {
  id: string;
  heading: string;
  text: string;
}

interface SourceManuscript {
  title: string;
  sections: SourceManuscriptSection[];
  anchors: SourceManuscriptAnchor[];
}

function issue(code: string, path: string, message: string): ValidationIssue {
  return { code, path, message };
}

function markdownHeading(text: string): string {
  return text.replace(/[ \t]+#+[ \t]*$/u, "").trim();
}

/** Extract locations without rewriting any of the authored Markdown. */
export function parseSourceManuscript(markdown: unknown): ValidationResult<SourceManuscript> {
  const invalid = (message: string): ValidationResult<SourceManuscript> => ({
    ok: false, issues: [issue("source_manuscript_format", "$.manuscript", message)],
  });
  if (typeof markdown !== "string") return invalid("Return the finished manuscript as a Markdown string.");
  const lines = [...markdown.matchAll(/([^\r\n]*)(?:\r\n|\n|\r|$)/gu)];
  const title = markdownHeading(lines[0]?.[1].match(/^#[ \t]+(.+)$/u)?.[1] ?? "");
  if (!title) return invalid("Begin the manuscript with one level-one title.");

  const anchors: SourceManuscriptAnchor[] = [{ anchor_id: "title", kind: "title", section_id: null, text: title }];
  const sections: SourceManuscriptSection[] = [];
  let sectionNumber = 0;
  let paragraphNumber = 0;
  let heading = "";
  let sectionStart: number | undefined;
  let paragraphStart: number | undefined;
  let paragraphEnd = 0;
  const sectionId = () => `section-${sectionNumber}`;

  function finishParagraph(source: string): void {
    if (paragraphStart === undefined) return;
    anchors.push({ anchor_id: `paragraph-${++paragraphNumber}`, kind: "paragraph", section_id: sectionId(), text: source.slice(paragraphStart, paragraphEnd) });
    paragraphStart = undefined;
  }

  function finishSection(source: string): boolean {
    finishParagraph(source);
    if (sectionStart === undefined) return sectionNumber === 0;
    sections.push({ id: sectionId(), heading, text: source.slice(sectionStart, paragraphEnd) });
    sectionStart = undefined;
    return true;
  }

  for (const line of lines.slice(1)) {
    const text = line[1];
    if (/^ {0,3}#(?:[ \t]+|$)/u.test(text)) return invalid("Keep one level-one title and use level-two headings for article sections.");
    const headingText = text.match(/^ {0,3}##[ \t]+(.+)$/u)?.[1];
    if (headingText !== undefined) {
      if (!finishSection(markdown)) return invalid("Each level-two heading needs its own body text.");
      heading = markdownHeading(headingText);
      if (!heading) return invalid("Each level-two heading needs its own text.");
      sectionNumber++;
      anchors.push({ anchor_id: `heading-${sectionNumber}`, kind: "heading", section_id: sectionId(), text: heading });
    } else if (!text.trim()) {
      finishParagraph(markdown);
    } else {
      sectionStart ??= line.index;
      paragraphStart ??= line.index;
      paragraphEnd = line.index + text.length;
    }
  }
  if (!finishSection(markdown) || !sections.length) return invalid("The manuscript needs body text below its title and under each section heading.");
  const leakage = narrativeLeakage(markdown);
  return leakage.length ? { ok: false, issues: leakage } : { ok: true, issues: [], value: { title, sections, anchors } };
}

function inheritedNameIds(layers: AcceptedSourceLayers): string[] {
  return Object.entries(layers).flatMap(([layer, draft]) =>
    rows(draft.name_registry).map(name => qualifiedLayerEntity(layer, name.name_id)));
}

export function sourceAnnotationAuthoringSchema(formulationSchema: JsonObject, packet: JsonObject, reportType: ReportType, anchors?: readonly SourceManuscriptAnchor[], acceptedLayers: AcceptedSourceLayers = {}): JsonObject {
  const authoring = formulationAuthoringSchema(constrainPwrp71ReferenceSchema(formulationSchema, packet));
  const fields = Object.fromEntries(graphFields.map(field => [field, authoring.properties[field]]));
  if (reportType === "SYNTHESIS") {
    // Expose the existing graph identity rule before annotation is authored.
    // New descriptive labels use local IDs; qualified IDs belong to exact inherited entities.
    const inheritedIds = inheritedNameIds(acceptedLayers);
    const nameId = fields.name_registry.items.properties.name_id;
    const localId = { ...nameId, pattern: "^[^\\[]" };
    fields.name_registry.items.properties.name_id = {
      ...(inheritedIds.length ? { anyOf: [{ ...nameId, enum: inheritedIds }, localId] } : localId),
      description: "Reuse an exact inherited qualified ID, or use an unqualified local ID for a new descriptive label. Local IDs must not start with [.",
    };
    const reference = structuredClone(authoring.properties.layer_references);
    reference.items = { anyOf: Object.entries(acceptedLayers).filter(([, draft]) => rows(draft.claims).length).map(([layer, draft]) => ({
      type: "object", additionalProperties: false,
      properties: {
        report_type: { const: layer },
        claim_ids: { type: "array", minItems: 1, uniqueItems: true, items: { type: "string", enum: rows(draft.claims).map(claim => claim.id) } },
      }, required: ["report_type", "claim_ids"],
    })) };
    // An absent source set is rejected before dispatch; still produce a valid schema for inspection.
    if (!Object.values(acceptedLayers).some(draft => rows(draft.claims).length)) { reference.items = structuredClone(authoring.properties.layer_references.items); reference.maxItems = 0; }
    fields.layer_references = reference;
  }
  fields.name_registry.items.properties.author_generated = { const: true };
  if (DESCRIPTIVE_LABEL_REPORT_TYPES.includes(reportType)) {
    fields.name_registry.items.properties.role = { type: "string", const: "descriptive_pattern" };
    fields.name_registry.items.properties.entity_kind = {
      type: "string", enum: ["state_pattern", "relational_pattern", "descriptive_pattern"],
    };
  }
  const sequenceReferences = fields.claims.items.properties.sequence_edge_ids;
  const edgeIds = rows(packet.sequence_edges).map(edge => edge.id);
  if (edgeIds.length) sequenceReferences.items.enum = edgeIds;
  else sequenceReferences.maxItems = 0;
  // Keep the generation grammar aligned with modeled_role_as_report validation.
  // Full object branches retain every authored constraint and are disjoint on kind.
  const claim = fields.claims.items as Record<string, any>;
  const claimProperties = claim.properties as Record<string, any>;
  const kindValues = claimProperties.kind?.enum;
  const constructValues = claimProperties.constructs?.items?.enum;
  if (!Array.isArray(kindValues) || !kindValues.includes("reported")
    || !kindValues.includes("supported_interpretation") || !kindValues.includes("open_question")
    || !kindValues.includes("not_assessed") || !Array.isArray(constructValues)) {
    throw new Error("Unsupported claim schema for reported construct restrictions.");
  }
  const variant = (reported: boolean) => {
    const output = structuredClone(claim);
    const { kind, ...otherFields } = output.properties;
    if (reported) {
      delete kind.enum;
      kind.const = "reported";
      otherFields.constructs.items.enum = constructValues.filter(value => !REPORTED_RESTRICTED_CONSTRUCTS.includes(value));
    } else {
      kind.enum = kindValues.filter(value => value !== "reported");
    }
    output.properties = { kind, ...otherFields };
    return output;
  };
  fields.claims.items = { anyOf: [variant(true), variant(false)] };
  return {
    type: "object",
    additionalProperties: false,
    ...(authoring.$defs ? { $defs: authoring.$defs } : {}),
    properties: {
      ...fields,
      passage_links: {
        type: "array",
        description: "Sparse links from current manuscript locations to claims represented there. A link does not certify every assertion in the passage.",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            anchor_id: { type: "string", minLength: 1, ...(anchors?.length ? { enum: anchors.map(anchor => anchor.anchor_id) } : {}) },
            claim_ids: { type: "array", minItems: 1, uniqueItems: true, items: { type: "string", minLength: 1 } },
          },
          required: ["anchor_id", "claim_ids"],
        },
      },
    },
    required: [...Object.keys(fields), "passage_links"],
  };
}

export function annotationRulesDigest(source: Pwrp71SourcePackage, reportType: ReportType): string {
  return digest({
    contract: ANNOTATION_CONTRACT,
    compiler: FORMULATION_COMPILER,
    claim_graph: CLAIM_GRAPH_VERSION,
    projection: reportType === "SYNTHESIS" ? "synthesis-manuscript-labels-4" : "relationship-premise-closure-and-distinct-name-records-3",
    report_type: reportType,
    prompt: sourceStagePrompt(source, reportType, "annotation"),
    schema: source.schemas.reportFormulation,
    ...(DESCRIPTIVE_LABEL_REPORT_TYPES.includes(reportType)
      ? { label_authoring_schema: NON_IFS_LABEL_AUTHORING_SCHEMA } : {}),
  });
}

function projectAnnotationGraph(compiled: Row, authored: Row): Row {
  const graph = Object.fromEntries([...graphFields, "passage_links"].map(field => [field, compiled[field]]));
  if (Object.hasOwn(compiled, "layer_references")) graph.layer_references = compiled.layer_references;
  // Keep the complete authored receipt. Only identical rows are redundant in
  // the graph. Two definitions of one ID must still reach identity validation.
  const seenNames = new Set<string>();
  graph.name_registry = rows(graph.name_registry).filter(name => {
    const key = canonical(name);
    if (seenNames.has(key)) return false;
    seenNames.add(key);
    return true;
  });
  const claims = new Map(rows(authored.claims).map(claim => [claim.id, claim]));
  const relationships = rows(graph.relationships).map(relationship => {
    const claimIds: string[] = relationship.claim_ids;
    const interpretations = claimIds.filter(id => claims.get(id)?.kind === "supported_interpretation");
    if (!interpretations.length || interpretations.length === claimIds.length) return relationship;

    const premises = new Set(claimClosure(compiled, interpretations));
    return {
      ...relationship,
      claim_ids: claimIds.filter(id => {
        const claim = claims.get(id);
        if (claim?.kind === "reported") return !premises.has(id);
        // A downstream question is still visible in claims and passage links.
        // Exclude it from asserted support only if it contributes no evidence
        // or premises beyond the relationship's own settled interpretations.
        if (claim?.kind !== "open_question" || claim.direct_evidence_ids.length
          || claim.direct_counterevidence_ids.length || claim.sequence_edge_ids.length) return true;
        const dependencies: string[] = claim.depends_on_claim_ids;
        return !dependencies.length || !dependencies.every(dep => premises.has(dep)
          && ["reported", "supported_interpretation"].includes(claims.get(dep)?.kind));
      }),
    };
  });
  return { ...graph, relationships };
}

// An inherited layer title can support a comparison without naming anything in
// this article. Only omit an unused description after checking its provenance.
function manuscriptNameRegistry(graph: Row, manuscript: string, reportType: ReportType, layers: AcceptedSourceLayers, issues: ValidationIssue[]): Row[] {
  const inherited = new Set(reportType === "SYNTHESIS" ? inheritedNameIds(layers) : []);
  const referenced = new Set([
    ...rows(graph.relationships).flatMap(row => [row.from_name_id, row.to_name_id]),
    ...rows(graph.exile_assessments).flatMap(row => [row.name_id, ...row.protector_name_ids]),
  ]);
  const readerText = labelMatchText(manuscript.replace(/[*_`]+/gu, ""));
  return rows(graph.name_registry).filter((name, index) => {
    const label = labelMatchText(String(name.name).trim()).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    const labelToken = new RegExp(`(?:^|[^\\p{L}\\p{N}_])${label}(?=$|[^\\p{L}\\p{N}_])`, "iu");
    if (label && labelToken.test(readerText)) return true;
    if (label && inherited.has(name.name_id) && name.role === "descriptive_pattern"
      && name.entity_kind !== "ifs_part" && !referenced.has(name.name_id)) return false;
    issues.push(issue("annotation_label", `$.name_registry[${index}].name`, "Use a label the author actually used in the current manuscript."));
    return true;
  });
}

function annotationGraphIssues(graph: Row, anchors: SourceManuscriptAnchor[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const claims = new Map(rows(graph.claims).map(claim => [claim.id, claim]));
  const names = new Map(rows(graph.name_registry).map(name => [name.name_id, name]));
  const anchorIds = new Set(anchors.map(anchor => anchor.anchor_id));
  const linkedAnchors = new Set<string>();
  for (const [index, link] of rows(graph.passage_links).entries()) {
    if (!anchorIds.has(link.anchor_id) || linkedAnchors.has(link.anchor_id)) {
      issues.push(issue("annotation_passage_anchor", `$.passage_links[${index}].anchor_id`, "Passage links must identify distinct current manuscript anchors."));
    }
    linkedAnchors.add(link.anchor_id);
    for (const claimId of link.claim_ids) if (!claims.has(claimId)) {
      issues.push(issue("annotation_passage_claim", `$.passage_links[${index}].claim_ids`, `Passage link references unknown claim ${JSON.stringify(claimId)}.`));
    }
  }
  for (const [index, name] of rows(graph.name_registry).entries()) {
    if (!name.supporting_claim_ids.some((id: string) => ["reported", "supported_interpretation"].includes(claims.get(id)?.kind))) {
      issues.push(issue("annotation_name_warrant", `$.name_registry[${index}].supporting_claim_ids`, "A retained identity needs at least one settled supporting claim."));
    }
  }

  const assessments = rows(graph.exile_assessments);
  const assessedIds = new Set<string>();
  for (const [index, assessment] of assessments.entries()) {
    const path = `$.exile_assessments[${index}]`;
    if (assessedIds.has(assessment.candidate_id)) issues.push(issue("exile_identity", `${path}.candidate_id`, "Exile assessment identities must be unique."));
    assessedIds.add(assessment.candidate_id);
    if (assessment.name_id !== null && !names.has(assessment.name_id)) issues.push(issue("exile_reference", `${path}.name_id`, "A named assessment must identify a current entity."));
    for (const field of ["affect_claim_ids", "exclusion_claim_ids", "relationship_claim_ids"]) {
      const refs = assessment[field] as string[];
      if (refs.some(id => !claims.has(id))) issues.push(issue("exile_reference", `${path}.${field}`, "Exile warrants must refer to current claims."));
      if (assessment.decision === "earned_exile" && (!refs.length || refs.some(id => !["reported", "supported_interpretation"].includes(claims.get(id)?.kind)))) {
        issues.push(issue("exile_warrant", `${path}.${field}`, "An earned Exile requires settled present affect, exclusion, and protective-relationship warrants."));
      }
    }
    if (assessment.protector_name_ids.some((id: string) => !names.has(id))) issues.push(issue("exile_reference", `${path}.protector_name_ids`, "Exile protectors must refer to current entities."));
    if (assessment.decision !== "earned_exile") continue;
    if (names.get(assessment.name_id)?.role !== "exile") issues.push(issue("exile_role", `${path}.name_id`, "An earned Exile must be registered as an Exile."));
    if (!assessment.exclusion_claim_ids.some((id: string) => claims.get(id)?.constructs.includes("internal_exclusion"))) {
      issues.push(issue("exile_exclusion", `${path}.exclusion_claim_ids`, "An earned Exile requires a present internal-exclusion claim."));
    }
    if (!assessment.protector_name_ids.some((id: string) => ["manager", "firefighter", "protective_part", "context_dependent"].includes(names.get(id)?.role))) {
      issues.push(issue("exile_protector", `${path}.protector_name_ids`, "Identify a registered protective entity for an earned Exile."));
    }
  }
  for (const [id, name] of names) if (name.role === "exile" && !assessments.some(assessment => assessment.name_id === id && assessment.decision === "earned_exile")) {
    issues.push(issue("unexamined_exile", "$.name_registry", `Exile ${JSON.stringify(id)} needs an earned-Exile decision.`));
  }
  return issues;
}

function manuscriptSha256(manuscript: string): string {
  return createHash("sha256").update(manuscript, "utf8").digest("hex");
}

/** Compile source references for review and synthesis. Reference closure cannot establish semantic warrant. */
export function compileSourceAnnotation(input: {
  reportType: ReportType;
  manuscript: string;
  authored: unknown;
  attemptId: string;
  authorAttemptId: string;
  packet: JsonObject;
  source: Pwrp71SourcePackage;
  annotationRulesSha256: string;
  acceptedLayers?: AcceptedSourceLayers;
}): ValidationResult<Pwrp71ReportArtifact> {
  const { reportType, manuscript, authored, attemptId, authorAttemptId, packet, source, annotationRulesSha256, acceptedLayers = {} } = input;
  const layerIssues = sourceLayerIssues(reportType, acceptedLayers, packet, source);
  if (layerIssues.length) return { ok: false, issues: layerIssues };
  const parsed = parseSourceManuscript(manuscript);
  if (!parsed.ok) return parsed;
  const { title, sections, anchors } = parsed.value;
  if (typeof attemptId !== "string" || !attemptId.trim() || typeof authorAttemptId !== "string" || !authorAttemptId.trim() || attemptId === authorAttemptId) {
    return { ok: false, issues: [issue("annotation_attempts", "$.source_annotation", "The annotation and author must bind to distinct, recorded provider attempts.")] };
  }
  if (annotationRulesSha256 !== annotationRulesDigest(source, reportType)) {
    return { ok: false, issues: [issue("annotation_rules_binding", "$.source_annotation.binding.annotation_rules_sha256", "The annotation must use the current annotation rules.")] };
  }

  try {
    assertNoRespondentClassification(authored);
    assertNoRespondentIdentityFields(authored);
    assertNoRespondentFullNameInGeneratedDraft(authored);
  } catch (error) {
    return { ok: false, issues: [issue("annotation_privacy", "$.source_annotation.authored", String(error))] };
  }

  let schema: JsonObject;
  try {
    schema = sourceAnnotationAuthoringSchema(source.schemas.reportFormulation as JsonObject, packet, reportType, anchors, acceptedLayers);
  } catch (error) {
    return { ok: false, issues: [issue("annotation_source_schema", "$.source_annotation", String(error))] };
  }
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const validate = ajv.compile(schema);
  if (!validate(authored)) return { ok: false, issues: (validate.errors ?? []).map(error => issue(
    "annotation_schema", `$${error.instancePath}${error.keyword === "required" ? `/${error.params.missingProperty}` : ""}`,
    error.keyword === "enum" ? "Select a reference from the current source or manuscript inventory." : error.message ?? "Annotation schema validation failed.",
  )) };

  const draftBinding = {
    report_type: reportType,
    report_release: source.policy.release,
    release_id: String(packet.release_id),
    snapshot_id: String(packet.snapshot_id),
    evidence_sha256: String(packet.content_sha256),
  };
  const compiled = compileFormulation(plain(authored), packet, draftBinding);
  if (compiled.issues.length) return { ok: false, issues: compiled.issues };
  const fullGraph = projectAnnotationGraph(compiled.value, compiled.authored);
  const problems = [...annotationGraphIssues(fullGraph, anchors), ...sourceGraphLensIssues(fullGraph, reportType, acceptedLayers)];
  const registry = manuscriptNameRegistry(fullGraph, manuscript, reportType, acceptedLayers, problems);
  if (registry.length !== fullGraph.name_registry.length) {
    // The draft validator sees only the projected names. Check every original
    // identity and support reference first so projection cannot hide conflicts.
    validatePwrp71ClaimGraph({ ...fullGraph, report_type: reportType }, packet, problems, false, acceptedLayers);
  }
  if (problems.length) return { ok: false, issues: problems };
  const graph: Row = { ...fullGraph, name_registry: registry };

  const payload = {
    contract: ANNOTATION_CONTRACT,
    binding: { ...draftBinding, source_manifest_sha256: source.manifestSha256, annotation_rules_sha256: annotationRulesSha256,
      accepted_layer_bindings: acceptedLayerBindings(acceptedLayers), accepted_layers_sha256: digest(acceptedLayerBindings(acceptedLayers)) },
    manuscript_sha256: manuscriptSha256(manuscript),
    author_attempt_id: authorAttemptId,
    annotation_attempt_id: attemptId,
    authored: compiled.authored,
    graph,
    // The receipt addresses the compiler's bound value before projection.
    // The graph also omits redundant premises, duplicate rows and unused inherited descriptions.
    compilation: compiled.derivation,
    anchors,
  };
  const sourceAnnotation = { ...payload, content_sha256: digest(payload) };
  const links = new Map(rows(graph.passage_links).map(link => [link.anchor_id, link.claim_ids as string[]]));
  const result = validatePwrp71ReportDraft({
    value: {
      ...draftBinding,
      manuscript,
      source_annotation_sha256: sourceAnnotation.content_sha256,
      title,
      title_claim_ids: links.get("title") ?? [],
      content_status: "complete",
      sections: sections.map(section => ({
        ...section,
        claim_ids: [...new Set(anchors.filter(anchor => anchor.section_id === section.id).flatMap(anchor => links.get(anchor.anchor_id) ?? []))],
      })),
      claims: graph.claims,
      name_registry: graph.name_registry,
      relationships: graph.relationships,
      reflection_questions: [],
    },
    reportType, snapshotId: draftBinding.snapshot_id, packet, source, acceptedLayers,
  });
  if (!result.ok) return result;
  const { digests, ...base } = result.value;
  const artifact = { ...base, source_annotation: sourceAnnotation };
  return { ok: true, issues: [], value: { ...artifact, digests: { ...digests, artifact_sha256: digest(artifact) } } as unknown as Pwrp71ReportArtifact };
}

export function validateCurrentSourceAnnotation(value: unknown, packet: JsonObject, source: Pwrp71SourcePackage, reportType: ReportType, acceptedLayers: AcceptedSourceLayers = {}): ValidationResult<Pwrp71ReportArtifact> {
  const artifact = plain(value);
  const draft = plain(artifact.draft);
  const annotation = plain(artifact.source_annotation);
  if (!annotation.contract || !Object.hasOwn(annotation, "authored")) {
    return { ok: false, issues: [issue("missing_source_annotation", "$.source_annotation", "A current report requires its source annotation envelope.")] };
  }
  const rebuilt = compileSourceAnnotation({
    reportType, acceptedLayers,
    manuscript: draft.manuscript,
    authored: annotation.authored,
    attemptId: annotation.annotation_attempt_id,
    authorAttemptId: annotation.author_attempt_id,
    packet, source,
    annotationRulesSha256: plain(annotation.binding).annotation_rules_sha256,
  });
  if (!rebuilt.ok) return rebuilt;
  const expectedAnnotation = plain(rebuilt.value.source_annotation);
  if (annotation.manuscript_sha256 !== expectedAnnotation.manuscript_sha256) {
    return { ok: false, issues: [issue("annotation_manuscript_binding", "$.source_annotation.manuscript_sha256", "The annotation does not bind to the exact current manuscript.")] };
  }
  if (canonical(annotation) !== canonical(expectedAnnotation)) {
    return { ok: false, issues: [issue("annotation_integrity", "$.source_annotation", "The saved annotation does not reproduce its source binding, graph, reference compilation, and anchors.")] };
  }
  return rebuilt;
}
