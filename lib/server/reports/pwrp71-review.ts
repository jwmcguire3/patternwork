import type { JsonObject, ValidationResult } from "../../question-engine/types.ts";
import type { Pwrp71SourcePackage } from "./pwrp71-source.ts";
import type { Pwrp71ReportArtifact } from "./pwrp71-validation.ts";
import { prepareSourceReview, validateSourceReview } from "./pwrp71-source-review.ts";

export interface Pwrp71StructuralReviewReceipt extends JsonObject {
  readonly receipt_type: "pwrp71_structural_review_receipt";
  readonly report_release: string;
  readonly source_manifest_sha256: string;
  readonly report_id: string;
  readonly reviewed_draft_sha256: string;
  readonly reviewed_evidence_sha256: string;
  readonly verdict: "accept" | "revise" | "invalid_input";
  readonly review_sha256: string;
  readonly review: JsonObject;
}

/** Privacy is checked before runtime-owned bindings are attached to the current candidate. */
export function preparePwrp71Review(value: unknown, artifact: Pwrp71ReportArtifact, packet: JsonObject, source: Pwrp71SourcePackage): JsonObject {
  return prepareSourceReview(value, artifact, packet, source);
}

/** Structural receipt validation never supplies release authorization or semantic approval. */
export function validatePwrp71Review(input: {
  readonly value: unknown;
  readonly artifact: Pwrp71ReportArtifact;
  readonly packet: JsonObject;
  readonly source: Pwrp71SourcePackage;
  readonly acceptedLayers?: Readonly<Record<string, JsonObject>>;
}): ValidationResult<Pwrp71StructuralReviewReceipt> {
  return validateSourceReview(input);
}
