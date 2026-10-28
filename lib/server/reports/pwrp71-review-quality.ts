import { editorialReviewIssues } from './pwrp71-portrait-quality.ts';
import type { JsonObject, ValidationIssue } from "../../question-engine/types.ts";
export const PWRP71_REVIEW_CONTRACT = "PWRP-REVIEW-7.1.0-candidate.9";
export const REVIEW_DIMENSIONS = ["source_fidelity", "semantic_completeness", "narrative_quality"] as const;
function object(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function rows(value: unknown): Record<string, unknown>[] { return Array.isArray(value) ? value.map(object) : []; }
function strings(value: unknown): string[] { return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []; }
/** Enforces routing and issue links; all source and claim meanings are assessed semantically in the reviewer prompt. */
export function validatePwrp71ReviewQuality(review: Record<string, unknown>, draft: JsonObject, _packet: JsonObject): ValidationIssue[] {
 const issues: ValidationIssue[] = [...editorialReviewIssues(review, draft)];
 const add = (code: string, path: string, message: string) => issues.push({code,path,message});
 const quality = object(review.quality_assessment);
 const statuses = REVIEW_DIMENSIONS.map(d => object(quality[d]).status);
 if (review.verdict === "accept" && statuses.some(s => s !== "adequate")) add("review_quality_verdict", "$.quality_assessment", "Acceptance requires all three dimensions adequate.");
 if (review.verdict === "revise" && !statuses.includes("revise")) add("review_quality_verdict", "$.quality_assessment", "Revision must identify a deficient dimension.");
 const blocking = rows(review.issues);
 if (object(quality.source_fidelity).status === "revise" && !blocking.some(r => r.category !== "voice")) add("review_fidelity_basis", "$.quality_assessment.source_fidelity", "Source fidelity requires an actual grounding issue; editorial preferences cannot supply its veto.");
 if (object(quality.semantic_completeness).status === "revise" && !blocking.some(r => ["material_omission", "unrepresented_claim"].includes(String(r.category)))) add("review_completeness_basis", "$.quality_assessment.semantic_completeness", "Completeness revision needs a material omission or unrepresented supported claim, not a stylistic preference.");
 const selection = object(review.selection_assessment);
 if (selection.status === "revise" && (!blocking.some(r => ["material_omission", "unrepresented_claim"].includes(String(r.category)) && r.repair_owner === "formulation") || object(quality.semantic_completeness).status !== "revise" || review.verdict !== "revise")) add("selection_revision_basis", "$.selection_assessment", "A substantial selection failure needs a linked upstream omission and completeness revision.");
 if (selection.status === "adequate" && blocking.some(r => ["material_omission", "unrepresented_claim"].includes(String(r.category)) && r.repair_owner === "formulation")) add("selection_revision_basis", "$.selection_assessment", "An unresolved upstream omission cannot coexist with adequate selection.");
 return issues;
}
