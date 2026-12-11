import { createHash } from "node:crypto";
import type { JsonObject, ReportType, ValidationIssue, ValidationResult } from "../../question-engine/types.ts";
import { assertProviderPayloadPrivacy } from "../openrouter/privacy-boundary.ts";
import { digest, plain, rows } from "./pwrp71-formulation-core.ts";
import { annotationRulesDigest, parseSourceManuscript } from "./pwrp71-source-annotation.ts";
import { acceptedLayerBindings, sourceLayerIssues, type AcceptedSourceLayers } from "./pwrp71-source-layers.ts";
import { validateSourceReview } from "./pwrp71-source-review.ts";
import type { Pwrp71StructuralReviewReceipt } from "./pwrp71-review.ts";
import type { Pwrp71SourcePackage } from "./pwrp71-source.ts";
import { validatePwrp71ReportDraft, type Pwrp71ReportArtifact } from "./pwrp71-validation.ts";

export const SOURCE_PRECISION_CORRECTION_CONTRACT = "pwrp71-accepted-report-precision-correction-3";
export const V124_PRECISION_BASELINE_MANIFEST = "cd098d1a47396bd61357fbc989aa157eb5e5962785b09be4e2f078449d1fa4ab";
export const V124_PRECISION_BASELINE_MANUSCRIPT = "7d589a97648def7042e2b64bb90b26e1c62e4b63a5b02e784a91442e314a65a3";
export const V119_PV_PRECISION_BASELINE_MANIFEST = "fec24d7b0be779359aaccb18d63fac52c5553bbcacfd03513ee54867ed49da48";
export const V119_PV_PRECISION_BASELINE_MANUSCRIPT = "dbbafc5ff305be9b793191a9e2ad723e9869870512a23e228cb3dd65734a1740";
export const V121_ATT_PRECISION_BASELINE_MANIFEST = "fec24d7b0be779359aaccb18d63fac52c5553bbcacfd03513ee54867ed49da48";
export const V121_ATT_PRECISION_BASELINE_MANUSCRIPT = "e9b818783e85299993b959678480ff6b174cde703b579432e3d565f0e19189d2";
// Explicit diagnostic profiles, not a general historical-artifact acceptance route.
// Each loader must separately prove qualified history and current source compatibility.
const BASELINES = {
  SYNTHESIS: {
    noteIds: ["SYN-01", "SYN-02", "SYN-03", "SYN-04", "SYN-05"],
    manifest: V124_PRECISION_BASELINE_MANIFEST, manuscript: V124_PRECISION_BASELINE_MANUSCRIPT,
    artifact: "90a3abb2df5b61437ddf82c9431c4fbe8dd1f846dc0b8551cd70108e6df62fbe",
    receipt: "94c2f1a9b947c91d2711f5d046aa831b6835942d95b7cdf29a6346bec0014664",
    review: "7fe171ccc6fca390bc5f636eee585d53cd6b2a65934fbb7a81bf83534a27ca16",
    compatibility: "qualified_v124_commission_only",
  },
  PV: {
    noteIds: ["PV-01", "PV-02"],
    manifest: V119_PV_PRECISION_BASELINE_MANIFEST, manuscript: V119_PV_PRECISION_BASELINE_MANUSCRIPT,
    artifact: "f451b6072ad254d268101f0468aa233258132a76a1d416cbe743f0ba31203661",
    receipt: "15d9c08f116d16f1d8e85e46ad659e6b466cd656c717c2a51f4f1ce00fc0c6b5",
    review: "d2a0e69a928744449c55d0ab7e175cee6cc3070adece7d743ba0ffa00d6d5460",
    compatibility: "qualified_v119_pv_source_compatible",
  },
  ATT: {
    noteIds: ["F01"],
    manifest: V121_ATT_PRECISION_BASELINE_MANIFEST, manuscript: V121_ATT_PRECISION_BASELINE_MANUSCRIPT,
    artifact: "14e381d9a38e85528e1dc6a93806ed16da71b8212dc0b7dad10e6c78a019aa12",
    receipt: "49d70f38b633535f5353683e2c999d60e110e4b26cd95bd3131e984a062382d5",
    review: "235f97f47b48b7073614ffb65c7e274946ad103f78b969c3ce6653af55d5828e",
    compatibility: "qualified_v121_att_source_compatible",
  },
} as const;

export function supportsSourcePrecisionCorrection(reportType: ReportType): reportType is keyof typeof BASELINES {
  return Object.hasOwn(BASELINES, reportType);
}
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
  if (!supportsSourcePrecisionCorrection(input.reportType) || artifact.report_type !== input.reportType || draft.report_type !== input.reportType) {
    mismatch("A declared precision correction requires a supported baseline matching the requested report type.");
  }
  if (!parsed.ok || digest(parsed.value.anchors) !== digest(annotation.anchors)) mismatch("The accepted baseline anchors must reproduce its exact manuscript.");
  if (bindings.annotation_rules_sha256 !== annotationRulesDigest(input.source, input.reportType)) mismatch("The baseline annotation rules must remain compatible with the current report lens.");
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
  const noteIds = supportsSourcePrecisionCorrection(input.reportType) ? BASELINES[input.reportType].noteIds : [];
  if (notes.length !== noteIds.length || notes.some((note, i) => note.id !== noteIds[i]) || digest(notes) !== seed.issueArraySha256) mismatch("Carry every original precision note in its accepted order for the declared baseline.");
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
      }) || (input.reportType === "SYNTHESIS" ? !Array.isArray(note.layer_references) : note.layer_references !== undefined)) mismatch("Every original precision note must retain valid passage, live evidence and lens-appropriate layer references.");
    for (const ref of rows(note.layer_references)) {
      const claims = new Set(rows(input.acceptedLayers[String(ref.report_type)]?.claims).map(claim => claim.id));
      if (!input.acceptedLayers[String(ref.report_type)] || !Array.isArray(ref.claim_ids) || ref.claim_ids.some((id: unknown) => !claims.has(id))) mismatch("An original precision note has an unresolved inherited layer claim.");
    }
  }
  const current = validatePwrp71ReportDraft({ value: draft, reportType: input.reportType, snapshotId: String(input.packet.snapshot_id), packet: input.packet, source: input.source, acceptedLayers: input.acceptedLayers });
  if (!current.ok) issues.push(...current.issues);
  issues.push(...sourceLayerIssues(input.reportType, input.acceptedLayers, input.packet, input.source));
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
  // Current fixtures require complete current artifact/review validation. Historical
  // inputs must match an exact qualified diagnostic profile, verified by its loader.
  if (seed.baselineArtifact.source_manifest_sha256 === input.source.manifestSha256) {
    const review = validateSourceReview({ value: seed.baselineReceipt.review, artifact: seed.baselineArtifact,
      packet: input.packet, source: input.source, acceptedLayers: input.acceptedLayers });
    if (!review.ok || digest(review.value) !== digest(seed.baselineReceipt)) throw new Error("The current correction baseline does not have its exact validated acceptance receipt.");
  } else {
    if (!supportsSourcePrecisionCorrection(input.reportType)) throw new Error("Unsupported historical correction profile.");
    const baseline = BASELINES[input.reportType];
    if (seed.baselineArtifact.source_manifest_sha256 !== baseline.manifest
      || digest(seed.baselineArtifact) !== baseline.artifact || digest(seed.baselineReceipt) !== baseline.receipt
      || shaText(String(seed.baselineArtifact.draft.manuscript)) !== baseline.manuscript
      || seed.baselineReceipt.review_sha256 !== baseline.review || input.compatibility.kind !== baseline.compatibility) {
      throw new Error("Historical correction inputs require their exact qualified acceptance and declared source compatibility.");
    }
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
