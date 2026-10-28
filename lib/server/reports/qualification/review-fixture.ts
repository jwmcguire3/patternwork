import { createHash } from "node:crypto";
import type { JsonObject } from "../../../question-engine/types.ts";
import type { Pwrp71SourcePackage } from "../pwrp71-source.ts";
import { PWRP71_REVIEW_CONTRACT, REVIEW_DIMENSIONS } from "../pwrp71-review-quality.ts";

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const row = value as Record<string, unknown>;
  return `{${Object.keys(row).filter(k => row[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${canonical(row[k])}`).join(",")}}`;
}
const EDITORIAL_DIMENSIONS = ["recognizable_opening", "distinctive_throughline", "human_names", "psychological_development", "emotional_specificity", "cumulative_structure", "plain_language", "nonrepetition", "grounded_possibility"] as const;

/** Deterministic transport fixture only. Its judgments are NOT semantic acceptance evidence. */
export function structuralReviewFixture(input: {
  source: Pwrp71SourcePackage; packet: JsonObject; draft: JsonObject;
  verdict?: "accept" | "revise"; issues?: JsonObject[];
}): JsonObject {
  const { source, packet, draft, verdict = "accept", issues = [] } = input;
  const rationale = "Deterministic transport fixture; this is not an independent semantic judgment.";
  return {
    review_contract: PWRP71_REVIEW_CONTRACT,
    report_release: source.policy.release,
    reviewed_draft_sha256: createHash("sha256").update(canonical(draft)).digest("hex"),
    reviewed_formulation_sha256: String(draft.formulation_sha256),
    reviewed_evidence_sha256: String(packet.content_sha256),
    verdict, revision_target: verdict === "accept" ? "none" : "formulation", narrative_tasks: [],
    issues: issues.map(issue => ({ editorial_dimensions: [], reader_impact: "", ...issue })),
    editorial_advice: [],
    selection_assessment: { status: "adequate", rationale },
    summary: rationale,
    quality_assessment: Object.fromEntries(REVIEW_DIMENSIONS.map(dimension => [dimension, {
      status: verdict === "revise" && dimension === "narrative_quality" ? "revise" : "adequate", rationale,
    }])),
    editorial_assessment: Object.fromEntries(EDITORIAL_DIMENSIONS.map(dimension => [dimension, { status: "pass" }])),
  } as JsonObject;
}
