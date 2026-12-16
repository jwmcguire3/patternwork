import type { JsonObject, ReportType } from "../lib/question-engine/types.ts";
import type { GeneratedCanonicalArtifact, PassReportWorkflowInput, PreparedReportInputs } from "../lib/server/reports/types.ts";
import { failureFromUnknown } from "../lib/server/reports/failure-policy.ts";
import {
  buildSynthesisBundleStep,
  claimReportAttemptStep,
  generateReportStep,
  initializeReportRunsStep,
  isGeneratedArtifact,
  persistReportFailureStep,
  persistUnexpectedReportFailureStep,
  persistReportUsageStep,
  prepareReportInputsStep,
  raiseFatalReportFailureStep,
  releaseReportsStep,
  heartbeatReportAttemptStep,
  renderReportPdfsStep,
  deliverReleasedReportsStep,
  dispatchReportFailureNotificationStep,
} from "../lib/server/reports/steps.ts";

export function layerInput(reportType: "IFS" | "PV" | "ATT", prepared: PreparedReportInputs): JsonObject {
  const packet = prepared.routerPacket;
  if (!packet) throw new Error(`Missing router packet for ${reportType}.`);
  if (prepared.contractVersion === "v6") {
    return { release_id: "PWQE-5.0.0-design.1", snapshot_id: prepared.snapshot.snapshotId, report_type: reportType, packet } as unknown as JsonObject;
  }
  if (prepared.contractVersion === "v7.1") {
    return {
      report_release: "PWRP-7.1.0-candidate.1",
      release_id: packet.release_id,
      snapshot_id: prepared.snapshot.snapshotId,
      evidence_sha256: packet.content_sha256,
      report_type: reportType,
      packet,
    } as unknown as JsonObject;
  }
  throw new Error(`Missing supported router packet contract for ${reportType}.`);
}

async function requireGenerated(
  input: PassReportWorkflowInput,
  prepared: PreparedReportInputs,
  reportType: ReportType,
  reportInput: JsonObject,
  spentMicros: number,
  synthesisBundle?: Awaited<ReturnType<typeof buildSynthesisBundleStep>>,
): Promise<GeneratedCanonicalArtifact> {
  const result = await generateReportStep(input, prepared, reportType, reportInput, spentMicros, synthesisBundle);
  if (!isGeneratedArtifact(result)) {
    await persistReportFailureStep(input, result);
    return await raiseFatalReportFailureStep(result);
  }
  await persistReportUsageStep(input, result);
  return result;
}

export async function passReportWorkflow(input: PassReportWorkflowInput): Promise<{ readonly status: "released" | "already_released"; readonly reportTypes: readonly ReportType[] }> {
  "use workflow";
  const reportTypes: readonly ReportType[] = input.completedPass === 1 ? ["MAP"] : ["IFS", "PV", "ATT", "SYNTHESIS"];
  const claim = await claimReportAttemptStep(input);
  if (claim === "already_released") {
    if (!input.workerLeaseId) try { await deliverReleasedReportsStep(input); } catch { /* Released artifacts remain authoritative; delivery owns its failures. */ }
    return { status: "already_released", reportTypes };
  }

  try {
    await heartbeatReportAttemptStep(input, "PREFLIGHT");
    const prepared = await prepareReportInputsStep(input);
    const initialized = await initializeReportRunsStep(input, prepared);
    if (initialized.alreadyReleased) {
      if (!input.workerLeaseId) try { await deliverReleasedReportsStep(input); } catch { /* Delivery owns its terminal state. */ }
      return { status: "already_released", reportTypes };
    }
    await heartbeatReportAttemptStep(input, "GENERATION");
    const generated: GeneratedCanonicalArtifact[] = [];
    let spentMicros = 0;
    if (input.completedPass === 1) {
      generated.push(await requireGenerated(input, prepared, "MAP", { release_id: "PWQE-5.0.0-design.1", snapshot_id: prepared.snapshot.snapshotId, report_type: "MAP", packets: prepared.routerPacket ? [prepared.routerPacket] : prepared.packets } as unknown as JsonObject, spentMicros));
      await heartbeatReportAttemptStep(input, "GENERATION");
    } else {
      for (const reportType of ["IFS", "PV", "ATT"] as const) {
        const layer = await requireGenerated(input, prepared, reportType, layerInput(reportType, prepared), spentMicros);
        generated.push(layer);
        spentMicros += layer.usage.costMicros;
        await heartbeatReportAttemptStep(input, "GENERATION");
      }
      const bundle = await buildSynthesisBundleStep(input, prepared, generated);
      generated.push(await requireGenerated(input, prepared, "SYNTHESIS", { bundle } as unknown as JsonObject, spentMicros, bundle));
      await heartbeatReportAttemptStep(input, "GENERATION");
    }
    await heartbeatReportAttemptStep(input, "PDF");
    const pdfs = await renderReportPdfsStep(input, prepared, generated);
    await heartbeatReportAttemptStep(input, "RELEASE");
    await releaseReportsStep(input, generated, pdfs);
  } catch (error) {
    await persistUnexpectedReportFailureStep(input, failureFromUnknown(error));
    await dispatchReportFailureNotificationStep(input);
    throw error;
  }
  // A leased job handles and retries delivery separately after the atomic release.
  if (!input.workerLeaseId) try { await deliverReleasedReportsStep(input); } catch { /* Delivery retry is independent from report readiness. */ }
  return { status: "released", reportTypes };
}
