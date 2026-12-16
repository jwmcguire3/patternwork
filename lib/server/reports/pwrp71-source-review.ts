import Ajv2020 from "ajv/dist/2020.js";
import type { JsonObject, JsonValue, ReportType, ValidationIssue, ValidationResult } from "../../question-engine/types.ts";
import { assertProviderPayloadPrivacy } from "../openrouter/privacy-boundary.ts";
import { validateCurrentPwrp71Artifact } from "./pwrp71-artifact.ts";
import { digest } from "./pwrp71-formulation-core.ts";
import type { Pwrp71StructuralReviewReceipt } from "./pwrp71-review.ts";
import type { Pwrp71SourcePackage } from "./pwrp71-source.ts";
import type { Pwrp71ReportArtifact } from "./pwrp71-validation.ts";
import { acceptedLayerBindings, SOURCE_LAYER_TYPES } from "./pwrp71-source-layers.ts";

export const SOURCE_REVIEW_CONTRACT = "PWRP-SOURCE-REVIEW-7";

const DIMENSIONS = ["source_fidelity", "richness", "prose"] as const;
const REVIEW_BINDINGS = ["review_contract", "report_release", "reviewed_draft_sha256", "reviewed_manuscript_sha256", "reviewed_source_annotation_sha256", "reviewed_evidence_sha256", "accepted_layers_sha256"] as const;

type ReviewVerdict = "accept" | "revise" | "invalid_input";
type IssueOwner = "source" | "manuscript" | "annotation";
type IssueCategory = "source_invalid" | "fidelity" | "omission" | "richness" | "prose" | "annotation";

interface SourceReviewIssue extends JsonObject {
  readonly id: string;
  readonly disposition: "blocking" | "correction" | "precision_note";
  readonly category: IssueCategory;
  readonly owner: IssueOwner;
  readonly anchor_ids: string[];
  readonly evidence_ids: string[];
  readonly problem: string;
  readonly reader_impact: string;
  readonly requested_change: string;
}

interface SourceReview extends JsonObject {
  readonly proposed_manuscript: string | null;
  readonly verdict: ReviewVerdict;
  readonly revision_target: IssueOwner | "none";
  readonly issues: SourceReviewIssue[];
  readonly quality_assessment: Record<typeof DIMENSIONS[number], "adequate" | "revise">;
  readonly summary: string;
}

function strictObject(properties: JsonObject): JsonObject {
  return { type: "object", additionalProperties: false, required: Object.keys(properties), properties };
}

const string = { type: "string" };
const references = { type: "array", items: string };
const status = { type: "string", enum: ["adequate", "revise"] };

export function sourceReviewAuthoringSchema(reportType: ReportType, comparison = false): JsonObject {
  // Complete the assessment of the original before offering any alternative.
  return strictObject({
    summary: string,
    issues: {
      type: "array",
      items: strictObject({
        id: string,
        problem: string,
        reader_impact: string,
        category: { type: "string", enum: ["source_invalid", "fidelity", "omission", "richness", "prose", "annotation"] },
        owner: { type: "string", enum: ["source", "manuscript", "annotation"] },
        anchor_ids: references,
        evidence_ids: references,
        ...(reportType === "SYNTHESIS" ? { layer_references: { type: "array", items: strictObject({
          report_type: { type: "string", enum: [...SOURCE_LAYER_TYPES] }, claim_ids: references,
        }) } } : {}),
        requested_change: string,
        disposition: { type: "string", enum: ["blocking", "correction", "precision_note"] },
      }),
    },
    quality_assessment: strictObject(Object.fromEntries(DIMENSIONS.map(dimension => [dimension, status]))),
    revision_target: { type: "string", enum: ["none", "source", "manuscript", "annotation"] },
    verdict: { type: "string", enum: ["accept", "revise", "invalid_input"] },
    ...(comparison ? { preferred_version: { type: "string", enum: ["original", "revision"] } } : {}),
    proposed_manuscript: { anyOf: [string, { type: "null" }] },
  });
}

const reviewSchemas = new Map<string, ReturnType<Ajv2020["compile"]>>();
function currentReviewSchema(reportType: ReportType, comparison: boolean) {
  const key = `${reportType}:${comparison}`;
  if (!reviewSchemas.has(key)) {
    const schema = sourceReviewAuthoringSchema(reportType, comparison);
    reviewSchemas.set(key, new Ajv2020({ allErrors: true, strict: false }).compile<SourceReview>(strictObject({
      ...schema.properties as JsonObject, ...Object.fromEntries(REVIEW_BINDINGS.map(field => [field, string])),
    })));
  }
  return reviewSchemas.get(key)!;
}

function object(value: unknown): JsonObject | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : undefined;
}

function rows(value: unknown): JsonObject[] {
  return Array.isArray(value) ? value.map(object).filter((entry): entry is JsonObject => entry !== undefined) : [];
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function issue(code: string, path: string, message: string): ValidationIssue {
  return { code, path, message };
}

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function reviewBindings(artifact: Pwrp71ReportArtifact, packet: JsonObject, source: Pwrp71SourcePackage): Record<typeof REVIEW_BINDINGS[number], string> {
  const annotation = object(artifact.source_annotation);
  return {
    review_contract: SOURCE_REVIEW_CONTRACT,
    report_release: source.policy.release,
    reviewed_draft_sha256: digest(artifact.draft),
    reviewed_manuscript_sha256: String(annotation?.manuscript_sha256 ?? ""),
    reviewed_source_annotation_sha256: String(annotation?.content_sha256 ?? ""),
    reviewed_evidence_sha256: String(packet.content_sha256 ?? ""),
    accepted_layers_sha256: String(object(annotation?.binding)?.accepted_layers_sha256 ?? ""),
  };
}

/** Raw output must pass privacy checks before the runtime binds it to the candidate. */
export function prepareSourceReview(value: unknown, artifact: Pwrp71ReportArtifact, packet: JsonObject, source: Pwrp71SourcePackage): JsonObject {
  assertProviderPayloadPrivacy(value);
  return { ...object(value), ...reviewBindings(artifact, packet, source) };
}

function referenceIssues(review: SourceReview, artifact: Pwrp71ReportArtifact, packet: JsonObject, acceptedLayers: Readonly<Record<string, JsonObject>>): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const anchors = new Set(rows(object(artifact.source_annotation)?.anchors).map(anchor => anchor.anchor_id));
  const observations = new Map(rows(packet.observations).map(row => [row.id, row]));
  const liveResponses = new Set(rows(packet.administration_provenance).map(row => row.live_response_id));
  const staleResponses = new Set([...strings(packet.superseded_response_ids), ...strings(packet.invalidated_response_ids)]);
  const issueIds = new Set<string>();
  for (const [index, row] of review.issues.entries()) {
    const path = `$.issues[${index}]`;
    if (!nonempty(row.id) || issueIds.has(row.id)) issues.push(issue("review_issue_id", `${path}.id`, "Give each substantive issue a distinct nonempty ID."));
    issueIds.add(row.id);
    for (const field of ["problem", "reader_impact", "requested_change"] as const) {
      if (!nonempty(row[field])) issues.push(issue("review_issue_text", `${path}.${field}`, `Supply the issue's ${field.replaceAll("_", " ")}.`));
    }
    for (const [i, id] of row.anchor_ids.entries()) {
      if (!anchors.has(id)) issues.push(issue("review_reference", `${path}.anchor_ids[${i}]`, "Locate the issue in the exact current manuscript."));
    }
    for (const [i, id] of row.evidence_ids.entries()) {
      const response = observations.get(id)?.response_id;
      if (!nonempty(response) || !liveResponses.has(response) || staleResponses.has(response)) {
        issues.push(issue("review_reference", `${path}.evidence_ids[${i}]`, "Cite a current observation from the supplied source."));
      }
    }
    for (const [i, ref] of rows(row.layer_references).entries()) {
      const layer = object(acceptedLayers[String(ref.report_type)]);
      const claims = new Set(rows(layer?.claims).map(claim => claim.id));
      if (!layer || strings(ref.claim_ids).some(id => !claims.has(id))) {
        issues.push(issue("review_layer_reference", `${path}.layer_references[${i}]`, "Locate the problem in a current accepted layer; every supplied claim must resolve."));
      }
    }
    if (row.category === "omission" && row.evidence_ids.length === 0) {
      issues.push(issue("review_omission_evidence", `${path}.evidence_ids`, "Ground a consequential omission in the neglected answers."));
    }
    if ((row.disposition === "precision_note" || (row.disposition === "correction" && row.category !== "prose")) && row.evidence_ids.length === 0) {
      issues.push(issue("review_precision_evidence", `${path}.evidence_ids`, "Ground the nonblocking finding in the current source."));
    }
    if (row.owner === "manuscript" && row.category !== "omission" && row.anchor_ids.length === 0) {
      issues.push(issue("review_passage_required", `${path}.anchor_ids`, "Locate the manuscript problem in a current passage."));
    }
    if (row.owner === "annotation" && row.anchor_ids.length === 0 && row.evidence_ids.length === 0) {
      issues.push(issue("review_annotation_location", path, "Locate the annotation problem through its passage or evidence."));
    }
  }
  return issues;
}

function verdictIssues(review: SourceReview): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const owners = new Set(review.issues.filter(row => row.disposition === "blocking").map(row => row.owner));
  const expectedRoute = owners.has("source") ? "source" : owners.has("manuscript") ? "manuscript" : owners.has("annotation") ? "annotation" : "none";
  const expectedVerdict = expectedRoute === "none" ? "accept" : expectedRoute === "source" ? "invalid_input" : "revise";
  if (review.revision_target !== expectedRoute || review.verdict !== expectedVerdict) {
    issues.push(issue("review_route", "$.revision_target", "The verdict and revision target must match the owners of blocking findings. Source takes precedence, then manuscript, then annotation; precision notes alone do not require repair."));
  }
  if (!nonempty(review.summary)) issues.push(issue("review_summary", "$.summary", "Explain the whole-report judgment briefly."));
  if (review.verdict === "accept" && Object.values(review.quality_assessment).includes("revise")) {
    issues.push(issue("review_accept_with_criticism", "$.quality_assessment", "An accepted manuscript needs adequate judgments across the review dimensions."));
  }
  for (const [index, row] of review.issues.entries()) {
    if (row.disposition === "precision_note" && (!["fidelity", "omission", "richness"].includes(row.category) || row.owner !== "manuscript")) {
      issues.push(issue("review_precision_scope", `$.issues[${index}].disposition`, "Only a manuscript fidelity, omission or richness finding can be a nonblocking precision note."));
    }
    // Keep minor annotation findings in the receipt. Only manuscript concerns
    // reach the writer, and only blocking findings initiate a required repair.
    if (row.disposition === "correction" && row.owner === "source") {
      issues.push(issue("review_correction_scope", `$.issues[${index}].disposition`, "An invalid source prevents review and must be blocking."));
    }
    const expectedOwner = row.category === "source_invalid" ? "source" : row.category === "annotation" ? "annotation" : "manuscript";
    if (row.owner !== expectedOwner) issues.push(issue("review_owner", `$.issues[${index}].owner`, "Assign the issue to the stage that can resolve it."));
  }
  return issues;
}

export function validateSourceReview(input: {
  readonly value: unknown;
  readonly artifact: Pwrp71ReportArtifact;
  readonly packet: JsonObject;
  readonly source: Pwrp71SourcePackage;
  readonly acceptedLayers?: Readonly<Record<string, JsonObject>>;
  /** Required for live requests. Stored reviews carry the comparison choice when applicable. */
  readonly expectedComparison?: boolean;
}): ValidationResult<Pwrp71StructuralReviewReceipt> {
  try { assertProviderPayloadPrivacy(input.value); }
  catch { return { ok: false, issues: [issue("respondent_privacy", "$.review", "Review contains prohibited respondent classification, name or identity fields.")] }; }

  const { artifact, packet, source } = input;
  const acceptedLayers = input.acceptedLayers ?? {};
  const current = validateCurrentPwrp71Artifact({ value: artifact, reportType: artifact.report_type, snapshotId: String(packet.snapshot_id ?? ""), packet, source, acceptedLayers });
  if (!current.ok) return current;
  const comparison = input.expectedComparison ?? Object.hasOwn(object(input.value) ?? {}, "preferred_version");
  const reviewSchema = currentReviewSchema(artifact.report_type, comparison);
  if (!reviewSchema(input.value)) {
    return { ok: false, issues: (reviewSchema.errors ?? []).map(error => issue("review_schema", error.instancePath || "$", error.message ?? "Review schema validation failed.")) };
  }
  const review = input.value as SourceReview;
  const bindings = reviewBindings(artifact, packet, source);
  const issues = [...verdictIssues(review), ...referenceIssues(review, artifact, packet, acceptedLayers)];
  if (review.accepted_layers_sha256 !== digest(acceptedLayerBindings(acceptedLayers))) {
    issues.push(issue("review_layer_binding", "$.accepted_layers_sha256", "Review must bind to the exact current accepted layer drafts and annotations."));
  }
  for (const field of REVIEW_BINDINGS) {
    if (review[field] !== bindings[field]) issues.push(issue("review_binding", `$.${field}`, "Review must bind to the exact current manuscript, draft, annotation and evidence."));
  }
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, issues: [], value: {
    receipt_type: "pwrp71_structural_review_receipt",
    source_manifest_sha256: source.manifestSha256,
    report_id: artifact.report_id,
    report_release: bindings.report_release,
    reviewed_draft_sha256: bindings.reviewed_draft_sha256,
    reviewed_manuscript_sha256: bindings.reviewed_manuscript_sha256,
    reviewed_source_annotation_sha256: bindings.reviewed_source_annotation_sha256,
    reviewed_evidence_sha256: bindings.reviewed_evidence_sha256,
    accepted_layers_sha256: bindings.accepted_layers_sha256,
    verdict: review.verdict,
    review_sha256: digest(review),
    review,
  } };
}

/** Reformatting the same judgment may fix references, routing and absent fields. */
export function sourceReviewCorrectionIssues(previous: JsonObject, next: JsonObject): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const priorIssues = rows(previous.issues);
  const nextIssues = rows(next.issues);
  const byId = new Map(nextIssues.map(row => [row.id, row]));
  const priorQuality = object(previous.quality_assessment);
  const nextQuality = object(next.quality_assessment);
  // The reviewer can align the grades with its own explicit acceptance. It
  // must return adequate grades itself and preserve every other field, including
  // all nonblocking edits, evidence, comparison, summary and proposed prose.
  if (previous.verdict === "accept" && previous.revision_target === "none"
    && priorIssues.some(row => row.disposition === "correction")
    && priorIssues.every(row => row.disposition === "correction" || row.disposition === "precision_note")
    && priorQuality && Object.keys(priorQuality).length === DIMENSIONS.length
    && DIMENSIONS.every(key => (priorQuality[key] === "revise" || priorQuality[key] === "adequate") && nextQuality?.[key] === "adequate")
    && digest({ ...previous, quality_assessment: nextQuality }) === digest(next)) return [];
  const lostCriticism = (path: string) => issue("review_criticism_lost", path, "Preserve the original substantive criticism during review format correction.");
  if ((typeof previous.proposed_manuscript === "string" || previous.proposed_manuscript === null)
    && previous.proposed_manuscript !== next.proposed_manuscript) {
    issues.push(issue("review_proposal_changed", "$.proposed_manuscript", "Preserve the proposed manuscript or null during format correction."));
  }
  for (const prior of priorIssues) {
    const fields = ["category", "problem", "reader_impact", "requested_change"] as const;
    const preserves = (row: JsonObject) => fields.every(field => !nonempty(prior[field]) || row[field] === prior[field]);
    const match = nonempty(prior.id) ? byId.get(prior.id) : nextIssues.find(preserves);
    if (!match || !preserves(match)) issues.push(lostCriticism("$.issues"));
    if (["blocking", "correction", "precision_note"].includes(String(prior.disposition)) && match?.disposition !== prior.disposition) {
      issues.push(lostCriticism("$.issues.disposition"));
    }
    const correctedLayers = new Set(rows(match?.layer_references).map(ref => ref.report_type));
    if (match && rows(prior.layer_references).some(ref => !correctedLayers.has(ref.report_type))) {
      issues.push(lostCriticism("$.issues.layer_references"));
    }
  }
  for (const dimension of DIMENSIONS) {
    if (priorQuality?.[dimension] === "revise" && nextQuality?.[dimension] !== "revise") {
      issues.push(lostCriticism(`$.quality_assessment.${dimension}`));
    }
  }
  if (["original", "revision"].includes(String(previous.preferred_version)) && previous.preferred_version !== next.preferred_version) {
    issues.push(issue("review_preference_changed", "$.preferred_version", "Preserve the comparison decision during format correction."));
  }
  const lacksAcceptance = previous.verdict !== "accept"
    || previous.revision_target === "source" || previous.revision_target === "manuscript" || previous.revision_target === "annotation"
    || priorIssues.some(row => row.disposition !== "precision_note" && row.disposition !== "correction") || Object.values(priorQuality ?? {}).includes("revise");
  if (lacksAcceptance && next.verdict === "accept") {
    issues.push(issue("review_correction_cannot_accept", "$.verdict", "Formatting changes cannot create acceptance without an existing acceptance judgment free of blocking findings."));
  }
  return issues;
}

/** Project manuscript-owned concerns and selected answers, without the graph or reviewer's proof commentary. */
export function sourceRepairBrief(review: JsonObject, artifact: Pwrp71ReportArtifact, canonicalSource: JsonObject): { problems: JsonObject[] } {
  const anchors = new Map(rows(object(artifact.source_annotation)?.anchors).map(anchor => [anchor.anchor_id, anchor.text]));
  const context = object(canonicalSource.authored_question_context);
  const answers = new Map(rows(context?.observations).map(answer => [answer.evidence_id, answer]));
  const observations = new Map(rows(canonicalSource.observations).map(observation => [observation.id, observation]));
  const occurrences = new Map(rows(canonicalSource.episodes).map(episode => [episode.id, episode]));
  const findings = rows(review.issues).filter(row => row.owner === "manuscript");
  const corrections = findings.filter(row => row.disposition === "correction");
  const passages = (ids: unknown) => strings(ids).flatMap(id => {
    const passage = anchors.get(id);
    return typeof passage === "string" ? [passage] : [];
  });
  // Explicit historical precision diagnostics and required repairs keep their full briefs.
  const selected = review.verdict === "accept" && (review.proposed_manuscript || corrections.length) ? corrections : findings;
  const problems: JsonObject[] = selected.map(row => ({
    passages: passages(row.anchor_ids),
    problem: row.problem,
    reader_impact: row.reader_impact,
    requested_change: row.requested_change,
    answer_excerpts: strings(row.evidence_ids).flatMap((id): JsonValue[] => {
      const answer = answers.get(id);
      const observation = observations.get(id);
      // A standalone excerpt cannot resolve a placeholder. Its exact binding remains in source_record.
      if (!answer || !observation || !nonempty(answer.prompt) || !nonempty(answer.option_text) || /[{}]/u.test(answer.prompt)) return [];
      const occurrence = occurrences.get(answer.occurrence_id);
      return [{ question: answer.prompt, answer: answer.option_text, context: occurrence?.context ?? answer.context, basis: observation.basis, kind: answer.capture }];
    }),
  }));
  return { problems };
}
