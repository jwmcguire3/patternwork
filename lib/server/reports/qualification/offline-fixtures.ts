import type { JsonObject } from "../../../question-engine/types.ts";
import type { OpenRouterGenerationRequest } from "../../openrouter/types.ts";
import type { Pwrp71SourcePackage } from "../pwrp71-source.ts";
import { structuralReviewFixture } from "./review-fixture.ts";

type Row = Record<string, any>;

/** Local transport fixtures only: acceptance here is not semantic qualification. */
export function offlinePwrp71StageOutput(input: {
  source: Pwrp71SourcePackage;
  packet: JsonObject;
  request: Pick<OpenRouterGenerationRequest, "schemaName" | "prompt">;
}): JsonObject {
  const { source, packet, request } = input;
  const inputStart = request.prompt.indexOf("\n\n{");
  if (inputStart < 0) throw new Error("Offline fixture request has no current stage input.");
  const data = JSON.parse(request.prompt.slice(inputStart + 2)) as Row;
  const observation = (packet.observations as Row[])[0];
  if (!observation || typeof observation.id !== "string" || typeof observation.text !== "string") {
    throw new Error("Offline structural fixtures require a current textual observation.");
  }
  const text = observation.text;
  const claim = {
    id: "offline-claim", text, kind: "reported", constructs: [],
    scope: { level: "occurrence", description: "The selected recalled response." },
    direct_evidence_ids: [observation.id], direct_counterevidence_ids: [], sequence_edge_ids: [], depends_on_claim_ids: [],
    support_basis: ["direct_report"], rationale: "A deterministic copy of the selected answer; not a semantic assessment.", remaining_uncertainty: [],
  };
  if (request.schemaName.endsWith("_manuscript_1")) {
    return { manuscript: `# A reported moment\n\n## The selected response\n\n${text}\n` };
  }
  if (request.schemaName.endsWith("_annotation_1")) {
    return { claims: [claim], name_registry: [], relationships: [], exile_assessments: [], passage_links: [{ anchor_id: "paragraph-1", claim_ids: [claim.id] }] };
  }
  if (request.schemaName.endsWith("_source_review_1")) {
    return { verdict: "accept", revision_target: "none", issues: [],
      quality_assessment: { source_fidelity: "adequate", richness: "adequate", prose: "adequate" },
      summary: "Deterministic transport fixture; not an independent semantic judgment." };
  }
  if (request.schemaName.endsWith("_formulation_7")) {
    return { claims: [claim], name_registry: [], relationships: [],
      units: [{ id: "offline-unit", kind: "context", statement: text, applicability: "In the recalled situation.", claim_ids: [claim.id], entity_ids: [], importance: "core", delivery: "develop" }],
      central_tensions: [], selected_unit_ids: ["offline-unit"], exile_assessments: [], alternatives: [],
      layer_references: Object.entries(data.source.accepted_layer_graphs ?? {}).map(([report_type, layer]) => ({ report_type, claim_ids: (layer as Row).claims.map((entry: Row) => entry.id) })),
    };
  }
  if (request.schemaName.endsWith("_boundary_1")) {
    return { inspected_input_sha256: data.inspected_input_sha256, verdict: "accept",
      coverage: data.inventory.map((entry: Row) => ({ ...entry, status: entry.path.startsWith("$/presentation_brief/") ? "editorial_guidance" : "reader_meaning" })), issues: [] };
  }
  if (request.schemaName.endsWith("_presentation_2")) {
    return { portrait_account: { text, unit_ids: ["offline-unit"] },
      movements: [{ reader_gain: "Recognize the selected response.", approach: "Present the response in its recalled situation.", unit_ids: ["offline-unit"] }], formulation_requests: [] };
  }
  if (request.schemaName.endsWith("_narrative_4")) {
    return { title: "A reported moment", title_unit_ids: [], formulation_requests: [],
      sections: [{ id: "section-1", heading: "The selected response", paragraphs: [{ text, unit_ids: ["offline-unit"] }] }] };
  }
  if (request.schemaName.endsWith("_review_candidate_9")) {
    const draft = data.draft as JsonObject;
    const review = structuralReviewFixture({ source, packet, draft }) as Row;
    const anchors = data.draft_anchor_catalog.filter((anchor: Row) => anchor.kind === "paragraph").map((anchor: Row) => ({ anchor_id: anchor.anchor_id }));
    review.editorial_assessment = Object.fromEntries(Object.keys(review.editorial_assessment).map(dimension => [dimension, {
      status: dimension === "human_names" ? "not_applicable" : "pass", repair_owner: "none", anchors,
      rationale: "Deterministic transport fixture; not a literary assessment.",
    }]));
    return review as JsonObject;
  }
  throw new Error(`Unsupported offline structural fixture stage: ${request.schemaName}`);
}
