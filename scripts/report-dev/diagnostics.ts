import type { QualificationAttemptRecord } from "../../lib/server/reports/qualification/attempt-store.ts";
import { sanitizeProgress } from "../../lib/server/reports/qualification/attempt-store.ts";

function safeId(value: string): string | undefined {
 return /^(?:(?:gen-|chatcmpl-|cmpl-)[A-Za-z0-9_.:-]{1,152}|req-[A-Za-z0-9_.:-]{1,156})$/u.test(value) ? value : undefined;
}
function safeCauseToken(value: unknown): string | undefined {
 return typeof value === "string" && /^[A-Za-z0-9_.-]{1,48}$/u.test(value) ? value : undefined;
}

/** Small, allowlisted run-level view of provider transport and billing evidence. */
export function buildProviderDiagnostics(attempts: readonly QualificationAttemptRecord[]) {
 return {
  schema: "patternwork-provider-diagnostics-1",
  attempts: attempts.map((attempt) => ({
   attemptId: attempt.attemptId,
   status: attempt.status,
   stage: attempt.attemptId.split(":").slice(2, 4).join(":"),
   model: attempt.request.requestedModel,
   schemaName: attempt.request.schemaName,
   ...(attempt.sourceAnnotationReceipt ? { sourceAnnotation: attempt.sourceAnnotationReceipt } : {}),
   ...(attempt.sourceStageDiagnostics ? { sourceValidation: attempt.sourceStageDiagnostics.map(d => ({
    stage: d.stage, issues: d.issues.map(i => ({ code: i.code, path: i.path })),
   })) } : {}),
   ...(attempt.boundaryAdmissions?{compositionAdmission:attempt.boundaryAdmissions.map(d=>({
    crossing:d.crossing,verdict:d.verdict,inputSha256:d.inspected_input_sha256,candidateSha256:d.candidate_sha256,
    issues:Array.isArray(d.issues)?d.issues.map((i:any)=>({code:i.code,path:i.path})):[],
    privateLocations:Array.isArray((d.output as any)?.issues)?(d.output as any).issues.map((i:any)=>({path:i.path,repairOwner:i.repair_owner})):[],
    ...((d.receipt as any)?.content_sha256?{receiptSha256:(d.receipt as any).content_sha256}:{})
   }))}:{}),
   ...(attempt.presentationReceipt?{presentation:attempt.presentationReceipt}:{}),
   ...(attempt.presentationDiagnostics?{presentationValidation:attempt.presentationDiagnostics.map(d=>({
    pass:d.pass,attempt:d.attempt,formulationSha256:d.formulation_sha256,writerViewSha256:d.writer_view_sha256,
    inputSha256:d.input_sha256,presentationRulesSha256:d.presentation_rules_sha256,
    issues:Array.isArray(d.issues)?d.issues.map((i:any)=>({code:i.code,path:i.path})):[],
    formulationRequests:Array.isArray(d.formulation_requests)?d.formulation_requests.map((r:any)=>({aspect:r.aspect,unit_ids:r.unit_ids})):[]
   }))}:{}),
   startedAt: attempt.startedAt,
   ...(attempt.completedAt ? { completedAt: attempt.completedAt } : {}),
   ...(attempt.elapsedMs !== undefined ? { elapsedMs: attempt.elapsedMs } : {}),
   usageStatus: attempt.usageStatus,
   ...(attempt.usage ? { usage: {
    ...(safeId(attempt.usage.generationId) ? { generationId: safeId(attempt.usage.generationId) } : {}),
    ...(safeId(attempt.usage.requestId ?? "") ? { requestId: safeId(attempt.usage.requestId!) } : {}),
    inputTokens: attempt.usage.inputTokens,
    outputTokens: attempt.usage.outputTokens,
    reasoningTokens: attempt.usage.reasoningTokens,
    totalTokens: attempt.usage.totalTokens,
    costMicros: attempt.usage.costMicros,
    currency: attempt.usage.currency,
    model: attempt.usage.model,
   } } : {}),
   locallyEstimatedCostMicros: attempt.locallyEstimatedCostMicros,
   ...(attempt.reservedCostMicros !== undefined ? { reservedCostMicros: attempt.reservedCostMicros } : {}),
   ...(attempt.maximumCallCostMicros !== undefined ? { maximumCallCostMicros: attempt.maximumCallCostMicros } : {}),
   ...(attempt.diagnostic ? { failure: {
    kind: attempt.diagnostic.kind,
    ...(safeCauseToken(attempt.diagnostic.causeName) ? { causeName: safeCauseToken(attempt.diagnostic.causeName) } : {}),
    ...(safeCauseToken(attempt.diagnostic.causeCode) ? { causeCode: safeCauseToken(attempt.diagnostic.causeCode) } : {}),
    ...(safeCauseToken(attempt.diagnostic.causeSyscall) ? { causeSyscall: safeCauseToken(attempt.diagnostic.causeSyscall) } : {}),
    ...(attempt.diagnostic.statusCode !== undefined ? { statusCode: attempt.diagnostic.statusCode } : {}),
    ...(attempt.diagnostic.providerCode ? { providerCode: attempt.diagnostic.providerCode } : {}),
    ...(attempt.diagnostic.providerName ? { providerName: attempt.diagnostic.providerName } : {}),
    ...(attempt.diagnostic.retryable !== undefined ? { retryable: attempt.diagnostic.retryable } : {}),
   } } : {}),
   ...(attempt.latestProgress ? { progress: sanitizeProgress(attempt.latestProgress) } : {}),
  })),
 };
}

export function formatProgressLine(attemptId: string, progress: { phase: string; failurePhase?: string; elapsedMs: number; lastByteElapsedMs?: number; bytesReceived: number; framesReceived: number; contentCharacters: number; reasoningCharacters: number; generationId?: string; requestId?: string; reconciliation?: { status: string; costUsd?: number } }): string {
 const id = (value?: string) => value ? value.slice(0, 36) : "pending";
 const seconds = Math.floor(progress.elapsedMs / 1000);
 const sinceLastByte = progress.lastByteElapsedMs === undefined ? "unknown" : `${Math.floor(Math.max(0, progress.elapsedMs - progress.lastByteElapsedMs) / 1000)}s`;
 const failurePhase = progress.failurePhase ? ` failure_phase=${progress.failurePhase}` : "";
 const reconciliation = progress.reconciliation ? ` reconciliation=${progress.reconciliation.status}${progress.reconciliation.costUsd === undefined ? "" : ` cost_usd=${progress.reconciliation.costUsd}`}` : "";
 return `[provider] ${attemptId} ${progress.phase}${failurePhase} ${seconds}s since_last_byte=${sinceLastByte} bytes=${progress.bytesReceived} frames=${progress.framesReceived} content_chars=${progress.contentCharacters} reasoning_chars=${progress.reasoningCharacters} generation=${id(progress.generationId)} request=${id(progress.requestId)}${reconciliation}`;
}
