import type { JsonObject } from "../../../question-engine/types.ts";
import type { Pwrp71SourcePackage } from "../pwrp71-source.ts";
import { prepareSourceReview } from "../pwrp71-source-review.ts";
import type { Pwrp71ReportArtifact } from "../pwrp71-validation.ts";

/** Deterministic transport fixture only. Its judgments are NOT semantic acceptance evidence. */
export function structuralReviewFixture(input: {
  source: Pwrp71SourcePackage; packet: JsonObject; artifact: Pwrp71ReportArtifact;
  verdict?: "accept" | "revise" | "invalid_input"; issues?: JsonObject[];
}): JsonObject {
  const { source, packet, artifact, verdict = "accept", issues = [] } = input;
  const blockers = issues.filter(issue => issue.disposition === "blocking");
  const owners = new Set(blockers.map(issue => issue.owner));
  const revision_target = owners.has("source") ? "source" : owners.has("manuscript") ? "manuscript"
    : owners.has("annotation") ? "annotation" : "none";
  return prepareSourceReview({
    proposed_manuscript: null, verdict, revision_target, issues,
    quality_assessment: {
      source_fidelity: blockers.some(issue => ["source_invalid", "fidelity", "omission"].includes(String(issue.category))) ? "revise" : "adequate",
      richness: blockers.some(issue => issue.category === "richness") ? "revise" : "adequate",
      prose: blockers.some(issue => issue.category === "prose") ? "revise" : "adequate",
    },
    summary: "Deterministic transport fixture; this is not an independent semantic judgment.",
  }, artifact, packet, source);
}
