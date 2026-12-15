import type { JsonObject } from "../../../question-engine/types.ts";
import type { OpenRouterGenerationRequest } from "../../openrouter/types.ts";
import type { Pwrp71SourcePackage } from "../pwrp71-source.ts";

type Row = Record<string, any>;

/** Local transport fixtures only: acceptance here is not semantic qualification. */
export function offlinePwrp71StageOutput(input: {
  source: Pwrp71SourcePackage;
  packet: JsonObject;
  request: Pick<OpenRouterGenerationRequest, "schemaName" | "prompt">;
}): JsonObject {
  const { packet, request } = input;
  const inputStart = request.prompt.indexOf("\n\n{");
  if (inputStart < 0) throw new Error("Offline fixture request has no current stage input.");
  const data = JSON.parse(request.prompt.slice(inputStart + 2));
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
  if (request.schemaName.endsWith("_manuscript_2")) {
    return { manuscript: `# A reported moment\n\n## The selected response\n\n${text}\n` };
  }
  if (request.schemaName.endsWith("_annotation_2")) {
    return { claims: [claim], name_registry: [], relationships: [], exile_assessments: [],
      ...(request.schemaName.startsWith("patternwork_synthesis_") ? { layer_references: [] } : {}),
      passage_links: [{ anchor_id: "paragraph-1", claim_ids: [claim.id] }] };
  }
  if (request.schemaName.endsWith("_source_review_2")) {
    return { proposed_manuscript: null, verdict: "accept", revision_target: "none", issues: [],
      ...(data.comparison ? { preferred_version: "original" } : {}),
      quality_assessment: { source_fidelity: "adequate", richness: "adequate", prose: "adequate" },
      summary: "Deterministic transport fixture; not an independent semantic judgment." };
  }
  throw new Error(`Unsupported offline structural fixture stage: ${request.schemaName}`);
}
