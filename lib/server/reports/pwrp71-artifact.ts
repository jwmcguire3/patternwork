import type { JsonObject, ReportType, ValidationResult } from "../../question-engine/types.ts";
import { analystSource, artifactFormulationIssues, attachFormulation, canonical, plain, type BoundaryAdmissions, type FormulationEnvelope } from "./pwrp71-formulation-core.ts";
import { presentationArtifactRules } from "./pwrp71-formulation-integration.ts";
import type { PresentationEnvelope } from "./pwrp71-presentation.ts";
import { validateCurrentIfsAnnotation } from "./pwrp71-source-annotation.ts";
import type { Pwrp71SourcePackage } from "./pwrp71-source.ts";
import { validatePwrp71ReportDraft, type Pwrp71ReportArtifact } from "./pwrp71-validation.ts";

/** Rebuild the current canonical artifact before review, approval, or delivery. */
export function validateCurrentPwrp71Artifact(input: {
  readonly value: unknown;
  readonly reportType: ReportType;
  readonly snapshotId: string;
  readonly packet: JsonObject;
  readonly source: Pwrp71SourcePackage;
  readonly acceptedLayers?: Readonly<Record<string, JsonObject>>;
}): ValidationResult<Pwrp71ReportArtifact> {
  const artifact = plain(input.value);
  if (artifact.artifact_type !== "pwrp71_report" || artifact.report_type !== input.reportType
    || artifact.snapshot_id !== input.snapshotId || input.packet.snapshot_id !== input.snapshotId) {
    return { ok: false, issues: [{ code: "artifact_source_binding", path: "$.artifact", message: "Report artifact must identify the requested report and current assessment snapshot." }] };
  }

  let rebuilt: Pwrp71ReportArtifact;
  try {
    if (input.reportType === "IFS") {
      const result = validateCurrentIfsAnnotation(artifact, input.packet, input.source);
      if (!result.ok) return result;
      rebuilt = result.value;
    } else {
      const validated = validatePwrp71ReportDraft({ ...input, value: artifact.draft });
      if (!validated.ok) return validated;
      const issues = artifactFormulationIssues(artifact,
        analystSource({ ...input.packet, accepted_layers: input.acceptedLayers ?? {} }),
        presentationArtifactRules(input.source, input.packet, input.reportType));
      if (issues.length) return { ok: false, issues };
      rebuilt = attachFormulation(validated.value, artifact.formulation as FormulationEnvelope,
        artifact.presentation as PresentationEnvelope, artifact.composition_admission as BoundaryAdmissions);
    }
    if (canonical(rebuilt) !== canonical(artifact)) {
      return { ok: false, issues: [{ code: "artifact_integrity", path: "$.artifact", message: "The stored artifact does not reproduce the exact validated draft, Markdown, and bindings." }] };
    }
  } catch {
    return { ok: false, issues: [{ code: "artifact_shape", path: "$.artifact", message: "The saved report contains malformed or incomplete private metadata." }] };
  }
  return { ok: true, issues: [], value: rebuilt };
}
