import { createHash } from "node:crypto";
import type { JsonObject, ReportType, ValidationIssue, ValidationResult } from "../../question-engine/types.ts";
import { assertProviderPayloadPrivacy } from "../openrouter/privacy-boundary.ts";
import { digest, plain, rows } from "./pwrp71-formulation-core.ts";
import { parseSourceManuscript } from "./pwrp71-source-annotation.ts";
import { acceptedLayerBindings, sourceLayerIssues, type AcceptedSourceLayers } from "./pwrp71-source-layers.ts";
import { validateSourceReview } from "./pwrp71-source-review.ts";
import type { Pwrp71StructuralReviewReceipt } from "./pwrp71-review.ts";
import type { Pwrp71SourcePackage } from "./pwrp71-source.ts";
import { validatePwrp71ReportDraft, type Pwrp71ReportArtifact } from "./pwrp71-validation.ts";

export const SOURCE_PRECISION_CORRECTION_CONTRACT = "pwrp71-accepted-synthesis-precision-correction-1";
export const V124_PRECISION_BASELINE_MANIFEST = "cd098d1a47396bd61357fbc989aa157eb5e5962785b09be4e2f078449d1fa4ab";
export const V124_PRECISION_BASELINE_MANUSCRIPT = "7d589a97648def7042e2b64bb90b26e1c62e4b63a5b02e784a91442e314a65a3";
const NOTE_IDS = ["SYN-01", "SYN-02", "SYN-03", "SYN-04", "SYN-05"];
const shaText = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
const problem = (code: string, path: string, message: string): ValidationIssue => ({ code, path, message });
const nonempty = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

export interface SourcePrecisionCorrectionContext {
  readonly reportType: ReportType;
  readonly packet: JsonObject;
  readonly source: Pwrp71SourcePackage;
  readonly sourceRecord: JsonObject;
  readonly canonicalSource: JsonObject;
  readonly acceptedLayers: AcceptedSourceLayers;
}

/** Local provenance only. Rehydrate through the trusted loader, never by parsing a saved seed. */
export interface SourcePrecisionCorrectionSeed {
  readonly contract: typeof SOURCE_PRECISION_CORRECTION_CONTRACT;
  readonly episodeId: string;
  readonly baselineArtifact: Pwrp71ReportArtifact;
  readonly baselineReceipt: Pwrp71StructuralReviewReceipt;
  readonly baselineReviewAttemptId: string;
  readonly baselineRunBindingSha256: string;
  readonly compatibility: JsonObject;
  readonly inputBindingSha256: string;
  readonly issueArraySha256: string;
}

export interface SourcePrecisionCorrectionStart extends JsonObject {
  readonly episode_id: string;
  readonly baseline_report_id: string;
  readonly baseline_review_attempt_id: string;
  readonly baseline_review_sha256: string;
  readonly baseline_manuscript_sha256: string;
  readonly issue_array_sha256: string;
  readonly issue_ids: string[];
  readonly compatibility_sha256: string;
}

export interface SourcePrecisionCorrectionOutcome extends JsonObject {
  readonly episode_id: string;
  readonly status: "failed" | "candidate_accepted" | "candidate_rejected";
  readonly correction_assessment: "pending";
  readonly historical_baseline_preserved: true;
  readonly precision_notes: JsonObject[];
}

const issued = new WeakMap<SourcePrecisionCorrectionSeed, string>();
const consumedEpisodes = new Set<string>();

function contextBinding(input: SourcePrecisionCorrectionContext): string {
  return digest({ report_type: input.reportType, packet: input.packet, source: input.source,
    source_record: input.sourceRecord, canonical_source: input.canonicalSource, accepted_layers: input.acceptedLayers });
}

/** Acceptance is historical; current low-level draft validation supplies compatibility only. */
function baselineIssues(input: SourcePrecisionCorrectionContext, seed: SourcePrecisionCorrectionSeed): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const { baselineArtifact: artifact, baselineReceipt: receipt } = seed;
  const annotation = plain(artifact.source_annotation), review = plain(receipt.review);
  const draft = artifact.draft, bindings = plain(annotation.binding);
  const notes = rows(review.issues), parsed = parseSourceManuscript(String(draft.manuscript ?? ""));
  const mismatch = (message: string) => issues.push(problem("precision_correction_binding", "$.sourcePrecisionCorrection", message));
  try { assertProviderPayloadPrivacy({ manuscript: draft.manuscript, review }); }
  catch { issues.push(problem("respondent_privacy", "$.sourcePrecisionCorrection", "The correction baseline failed the local privacy boundary.")); }
  if (input.reportType !== "SYNTHESIS" || artifact.report_type !== "SYNTHESIS" || draft.report_type !== "SYNTHESIS") mismatch("A declared precision correction requires a Synthesis baseline.");
  if (!parsed.ok || digest(parsed.value.anchors) !== digest(annotation.anchors)) mismatch("The accepted baseline anchors must reproduce its exact manuscript.");
  const { digests: _digests, ...artifactPayload } = artifact;
  const { content_sha256: _content, ...annotationPayload } = annotation;
  if (artifact.artifact_type !== "pwrp71_report" || digest(artifactPayload) !== artifact.digests.artifact_sha256
    || shaText(artifact.report_markdown) !== artifact.digests.report_markdown_sha256
    || digest(annotationPayload) !== annotation.content_sha256 || draft.source_annotation_sha256 !== annotation.content_sha256
    || artifact.source_manifest_sha256 !== bindings.source_manifest_sha256
    || annotation.manuscript_sha256 !== shaText(String(draft.manuscript))) mismatch("The accepted artifact and source annotation must retain their exact integrity bindings.");
  const expected = { report_id: artifact.report_id, report_release: artifact.report_release,
    source_manifest_sha256: artifact.source_manifest_sha256, reviewed_draft_sha256: digest(draft),
    reviewed_manuscript_sha256: annotation.manuscript_sha256, reviewed_source_annotation_sha256: annotation.content_sha256,
    reviewed_evidence_sha256: input.packet.content_sha256, accepted_layers_sha256: digest(acceptedLayerBindings(input.acceptedLayers)) };
  if (receipt.receipt_type !== "pwrp71_structural_review_receipt" || receipt.verdict !== "accept" || review.verdict !== "accept"
    || review.revision_target !== "none" || digest(review) !== receipt.review_sha256
    || ["source_fidelity", "richness", "prose"].some(key => plain(review.quality_assessment)[key] !== "adequate")) mismatch("The original complete acceptance judgment must remain unchanged.");
  for (const [key, value] of Object.entries(expected)) {
    if (receipt[key] !== value || (key !== "report_id" && key !== "source_manifest_sha256" && review[key] !== value)) mismatch(`The original review ${key} does not match the correction baseline.`);
  }
  if (artifact.snapshot_id !== input.packet.snapshot_id || artifact.evidence_sha256 !== input.packet.content_sha256
    || artifact.release_id !== input.packet.release_id || digest(bindings.accepted_layer_bindings) !== digest(acceptedLayerBindings(input.acceptedLayers))) mismatch("The current evidence and exact accepted layers must match the baseline.");
  if (notes.length !== NOTE_IDS.length || notes.some((note, i) => note.id !== NOTE_IDS[i]) || digest(notes) !== seed.issueArraySha256) mismatch("Carry all five original precision notes in their accepted order.");
  const anchors = new Set(rows(annotation.anchors).map(anchor => anchor.anchor_id));
  const observations = new Map(rows(input.packet.observations).map(observation => [observation.id, observation]));
  const live = new Set(rows(input.packet.administration_provenance).map(row => row.live_response_id));
  const stale = new Set([...(input.packet.superseded_response_ids as string[] ?? []), ...(input.packet.invalidated_response_ids as string[] ?? [])]);
  for (const note of notes) {
    if (note.disposition !== "precision_note" || note.owner !== "manuscript" || !["fidelity", "omission", "richness"].includes(String(note.category))
      || ["problem", "reader_impact", "requested_change"].some(field => !nonempty(note[field]))
      || !Array.isArray(note.anchor_ids) || note.anchor_ids.length === 0 || note.anchor_ids.some((id: unknown) => !anchors.has(id))
      || !Array.isArray(note.evidence_ids) || note.evidence_ids.length === 0 || note.evidence_ids.some((id: unknown) => {
        const observation = observations.get(id); return !observation || !live.has(observation.response_id) || stale.has(observation.response_id);
      }) || !Array.isArray(note.layer_references)) mismatch("Every original precision note must retain valid passage, live evidence and layer references.");
    for (const ref of rows(note.layer_references)) {
      const claims = new Set(rows(input.acceptedLayers[String(ref.report_type)]?.claims).map(claim => claim.id));
      if (!input.acceptedLayers[String(ref.report_type)] || !Array.isArray(ref.claim_ids) || ref.claim_ids.some((id: unknown) => !claims.has(id))) mismatch("An original precision note has an unresolved inherited layer claim.");
    }
  }
  const current = validatePwrp71ReportDraft({ value: draft, reportType: "SYNTHESIS", snapshotId: String(input.packet.snapshot_id), packet: input.packet, source: input.source, acceptedLayers: input.acceptedLayers });
  if (!current.ok) issues.push(...current.issues);
  issues.push(...sourceLayerIssues("SYNTHESIS", input.acceptedLayers, input.packet, input.source));
  return issues;
}

/** @internal Called by the verified report-dev loader; never accepts a bare compatibility digest. */
export function issueSourcePrecisionCorrectionSeed(input: SourcePrecisionCorrectionContext & {
  readonly episodeId: string; readonly baselineArtifact: Pwrp71ReportArtifact; readonly baselineReceipt: Pwrp71StructuralReviewReceipt;
  readonly baselineReviewAttemptId: string; readonly baselineRunBindingSha256: string; readonly compatibility: JsonObject;
}): SourcePrecisionCorrectionSeed {
  if (!nonempty(input.episodeId) || !nonempty(input.baselineReviewAttemptId) || !/^[a-f0-9]{64}$/u.test(input.baselineRunBindingSha256)
    || Object.keys(input.compatibility).length === 0) throw new Error("A correction seed needs its declared episode, historical run/review identity and verified compatibility record.");
  const seed: SourcePrecisionCorrectionSeed = structuredClone({ contract: SOURCE_PRECISION_CORRECTION_CONTRACT,
    episodeId: input.episodeId, baselineArtifact: input.baselineArtifact, baselineReceipt: input.baselineReceipt,
    baselineReviewAttemptId: input.baselineReviewAttemptId, baselineRunBindingSha256: input.baselineRunBindingSha256,
    compatibility: input.compatibility, inputBindingSha256: contextBinding(input), issueArraySha256: digest(input.baselineReceipt.review.issues) });
  const issues = baselineIssues(input, seed);
  if (issues.length) throw new Error(`Invalid precision correction seed: ${JSON.stringify(issues)}`);
  // Current fixtures require complete current artifact/review validation. The historical
  // route is restricted to the exact qualified V124 pair, verified by the loader.
  if (seed.baselineArtifact.source_manifest_sha256 === input.source.manifestSha256) {
    const review = validateSourceReview({ value: seed.baselineReceipt.review, artifact: seed.baselineArtifact,
      packet: input.packet, source: input.source, acceptedLayers: input.acceptedLayers });
    if (!review.ok || digest(review.value) !== digest(seed.baselineReceipt)) throw new Error("The current correction baseline does not have its exact validated acceptance receipt.");
  } else if (seed.baselineArtifact.source_manifest_sha256 !== V124_PRECISION_BASELINE_MANIFEST
    || digest(seed.baselineArtifact) !== "90a3abb2df5b61437ddf82c9431c4fbe8dd1f846dc0b8551cd70108e6df62fbe"
    || digest(seed.baselineReceipt) !== "94c2f1a9b947c91d2711f5d046aa831b6835942d95b7cdf29a6346bec0014664"
    || shaText(String(seed.baselineArtifact.draft.manuscript)) !== V124_PRECISION_BASELINE_MANUSCRIPT
    || seed.baselineReceipt.review_sha256 !== "7fe171ccc6fca390bc5f636eee585d53cd6b2a65934fbb7a81bf83534a27ca16"
    || input.compatibility.kind !== "qualified_v124_commission_only") {
    throw new Error("Historical correction inputs require the verified fixed V124 acceptance and declared commission-only compatibility.");
  }
  issued.set(seed, digest(seed));
  return seed;
}

/** Checks issued identity, complete local inputs and mutation before any provider dispatch. */
export function beginSourcePrecisionCorrection(seed: SourcePrecisionCorrectionSeed, input: SourcePrecisionCorrectionContext): ValidationResult<SourcePrecisionCorrectionStart> {
  try {
    if (!seed || issued.get(seed) !== digest(seed) || seed.contract !== SOURCE_PRECISION_CORRECTION_CONTRACT
      || seed.inputBindingSha256 !== contextBinding(input) || consumedEpisodes.has(seed.episodeId)) {
      return { ok: false, issues: [problem("precision_correction_seed", "$.sourcePrecisionCorrection", "Reconstruct an unused correction seed from its verified exact baseline and current inputs.")] };
    }
    const issues = baselineIssues(input, seed);
    if (issues.length) return { ok: false, issues };
    consumedEpisodes.add(seed.episodeId);
    return { ok: true, issues: [], value: { episode_id: seed.episodeId, baseline_report_id: seed.baselineArtifact.report_id,
      baseline_review_attempt_id: seed.baselineReviewAttemptId, baseline_review_sha256: seed.baselineReceipt.review_sha256,
      baseline_manuscript_sha256: String(seed.baselineReceipt.reviewed_manuscript_sha256), issue_array_sha256: seed.issueArraySha256,
      issue_ids: rows(seed.baselineReceipt.review.issues).map(note => String(note.id)), compatibility_sha256: digest(seed.compatibility) } };
  } catch {
    return { ok: false, issues: [problem("precision_correction_seed", "$.sourcePrecisionCorrection", "The correction seed is malformed or no longer matches its verified inputs.")] };
  }
}
