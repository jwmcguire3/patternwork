import type { JsonObject, ReportType, ValidationResult } from "../../question-engine/types.ts";
import { canonical, plain } from "./pwrp71-formulation-core.ts";
import { validateCurrentSourceAnnotation } from "./pwrp71-source-annotation.ts";
import type { Pwrp71SourcePackage } from "./pwrp71-source.ts";
import { type Pwrp71ReportArtifact } from "./pwrp71-validation.ts";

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
    const result = validateCurrentSourceAnnotation(artifact, input.packet, input.source, input.reportType, input.acceptedLayers);
    if (!result.ok) return result;
    rebuilt = result.value;
    if (canonical(rebuilt) !== canonical(artifact)) {
      return { ok: false, issues: [{ code: "artifact_integrity", path: "$.artifact", message: "The stored artifact does not reproduce the exact validated draft, Markdown, and bindings." }] };
    }
  } catch {
    return { ok: false, issues: [{ code: "artifact_shape", path: "$.artifact", message: "The saved report contains malformed or incomplete private metadata." }] };
  }
  return { ok: true, issues: [], value: rebuilt };
}
