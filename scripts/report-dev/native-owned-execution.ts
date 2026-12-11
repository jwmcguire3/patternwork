import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  assertNoNativeProcess,
  NATIVE_PROCESS_ACTIVE,
  NATIVE_PROCESS_CENSUS_UNAVAILABLE,
  type NativeProcessCensusReceipt,
  type NativeProcessCensusRequest,
} from "./native-process-census.ts";

export const NATIVE_GLOBAL_CENSUS_EVIDENCE_FAILURE = "NATIVE_GLOBAL_CENSUS_EVIDENCE_FAILURE" as const;

export interface NativeGlobalCensusObservation {
  schema: "native-owned-global-observation/1";
  state: "ABSENT_AT_EDGE" | "UNKNOWN" | "PINNED_IMAGE_OBSERVED";
  phase: string;
  binaryPath: string;
  pinnedImageAbsentAtCensus: boolean;
  globalAbsenceGuaranteed: false;
  continuousExclusivityGuaranteed: false;
  descendantContainmentGuaranteed: false;
  ownedExecutionAccepted: false;
  strictCensus: { status: "PASS" | "FAIL"; failureCode: string | null };
  receipt: { path: string; sha256: string; value: NativeProcessCensusReceipt };
}

export interface NativeGlobalCensusDependencies {
  collect?: (request: NativeProcessCensusRequest) => NativeProcessCensusReceipt;
  /** Reject reused receipt paths before invoking the strict collector. */
  assertReceiptAbsent?: (receiptPath: string) => void;
  /** Read the unchanged strict collector's exact final receipt bytes. */
  readReceipt?: (receiptPath: string) => Uint8Array;
}

export class NativeGlobalCensusEvidenceError extends Error {
  readonly code = NATIVE_GLOBAL_CENSUS_EVIDENCE_FAILURE;
  readonly reason: string;
  readonly receiptPin?: { path: string; sha256: string };
  readonly pinnedImageObserved: boolean;

  constructor(reason: string, receiptPin?: { path: string; sha256: string }, pinnedImageObserved = false) {
    super(`Global census evidence is not qualified: ${reason}.`);
    this.name = "NativeGlobalCensusEvidenceError";
    this.reason = reason;
    this.receiptPin = receiptPin;
    this.pinnedImageObserved = pinnedImageObserved;
  }
}

export class NativeGlobalPinnedImageError extends Error {
  readonly code = NATIVE_PROCESS_ACTIVE;
  readonly observation: NativeGlobalCensusObservation;

  constructor(observation: NativeGlobalCensusObservation) {
    super("A positively observed pinned native image vetoes owned execution.");
    this.name = "NativeGlobalPinnedImageError";
    this.observation = observation;
  }
}

const maximumReceiptBytes = 8 * 1024 * 1024;
// These describe a bounded inability to identify the unowned global population.
// Invalid input/output, scope/persistence failures and generic caught exceptions
// are evidence failures instead; they cannot become an UNKNOWN observation.
const queryUnknowns = new Set(["CENSUS_TIMEOUT", "CIM_QUERY_FAILED", "RESOLUTION_TIMEOUT", "CIM_RESOLUTION_FAILED"]);
const processUnknowns = new Set([
  "PROCESS_NOT_FOUND", "PROCESS_IDENTITY_CHANGED", "PROCESS_IDENTITY_MISSING",
  "PROCESS_PATH_NOT_RETURNED", "PROCESS_PATH_UNRESOLVED",
]);

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function fullImage(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 32_767 || value.trim() !== value || /[\u0000-\u001f]/u.test(value)) return null;
  const normalized = path.win32.normalize(value);
  const imageRoot = path.win32.parse(normalized).root;
  if (/^[A-Za-z]:\\$/u.test(imageRoot)) return normalized;
  const unc = /^\\\\([^\\]+)\\([^\\]+)\\?$/u.exec(imageRoot);
  return unc && unc.slice(1).every((part) => part !== "." && part !== ".." && !/[<>:"/\\|?*]/u.test(part)) ? normalized : null;
}

function keys(value: unknown, required: string[], optional: string[] = []): value is Record<string, unknown> {
  return record(value) && required.every((key) => Object.hasOwn(value, key))
    && Object.keys(value).every((key) => required.includes(key) || optional.includes(key));
}

function safeCode(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z][A-Z0-9_]{0,79}$/u.test(value);
}

function integer(value: unknown, minimum: number, maximum = 0x7fffffff): boolean {
  return Number.isSafeInteger(value) && (value as number) >= minimum && (value as number) <= maximum;
}

function rawPinned(value: unknown, binaryPath: string): boolean {
  return record(value) && Array.isArray(value.selectedRows)
    && value.selectedRows.some((row) => record(row) && fullImage(row.executablePath)?.toLowerCase() === binaryPath.toLowerCase());
}

function assertReceiptAbsent(receiptPath: string): void {
  try {
    lstatSync(receiptPath);
  } catch (error) {
    if (record(error) && error.code === "ENOENT") return;
    throw error;
  }
  throw new Error("receipt_already_exists");
}

function validSelectedRow(value: unknown): boolean {
  if (!keys(value, ["source", "executablePath", "queryOutcome"], [
    "pid", "name", "parentPid", "creationIdentity", "queryErrorCode", "identityValidation", "resolutionOutcome", "resolutionErrorCode",
  ]) || !["census", "resolution"].includes(String(value.source))) return false;
  if (value.pid !== undefined && !integer(value.pid, 1)) return false;
  if (value.parentPid !== undefined && !integer(value.parentPid, 0)) return false;
  if (value.name !== undefined && (typeof value.name !== "string" || !value.name.length || value.name.length > 260 || /[\\/\u0000-\u001f]/u.test(value.name))) return false;
  if (value.creationIdentity !== undefined && (typeof value.creationIdentity !== "string" || !/^\d{14}\.\d{6}[+-]\d{3}$/u.test(value.creationIdentity))) return false;
  if (value.queryOutcome === "available") {
    if (!fullImage(value.executablePath) || value.queryErrorCode !== undefined) return false;
  } else if (!["unavailable", "not_found"].includes(String(value.queryOutcome)) || value.executablePath !== null) return false;
  if (value.queryErrorCode !== undefined && !safeCode(value.queryErrorCode)) return false;
  if (value.identityValidation !== undefined && value.identityValidation !== "invalid") return false;
  if (value.resolutionOutcome !== undefined && !["resolved", "not_found", "identity_mismatch", "unavailable"].includes(String(value.resolutionOutcome))) return false;
  if (value.resolutionErrorCode !== undefined && !safeCode(value.resolutionErrorCode)) return false;
  if (value.resolutionOutcome === "resolved" && (value.source !== "resolution" || value.queryOutcome !== "available" || value.resolutionErrorCode !== undefined)) return false;
  if (value.resolutionOutcome === "not_found" && (value.source !== "resolution" || value.executablePath !== null || value.resolutionErrorCode !== "PROCESS_NOT_FOUND" || value.queryErrorCode !== "PROCESS_NOT_FOUND")) return false;
  if (value.resolutionOutcome === "identity_mismatch" && (value.source !== "resolution" || value.resolutionErrorCode !== "PROCESS_IDENTITY_CHANGED")) return false;
  if (value.resolutionOutcome === "unavailable" && (value.executablePath !== null || value.resolutionErrorCode === undefined)) return false;
  if (value.resolutionErrorCode !== undefined && value.resolutionOutcome === undefined) return false;
  if (value.queryOutcome === "not_found" && value.resolutionOutcome !== "not_found") return false;
  return true;
}

function validateReceipt(value: unknown, request: NativeProcessCensusRequest, binaryPath: string): NativeProcessCensusReceipt {
  if (!keys(value, ["schema", "timestamp", "phase", "binaryPath", "status", "acquisition", "resolution", "censusRowCount", "selectedRows"], ["failureCode"])
    || value.schema !== "native-process-census-receipt/1"
    || typeof value.timestamp !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u.test(value.timestamp)
    || !Number.isFinite(Date.parse(value.timestamp)) || new Date(value.timestamp).toISOString() !== value.timestamp
    || value.phase !== request.phase || fullImage(value.binaryPath)?.toLowerCase() !== binaryPath.toLowerCase()
    || !["PASS", "FAIL"].includes(String(value.status))
    || (value.failureCode !== undefined && !safeCode(value.failureCode))
    || !keys(value.acquisition, ["outcome"], ["errorCode"])
    || !["not_started", "complete", "failed", "not_run"].includes(String(value.acquisition.outcome))
    || (value.acquisition.errorCode !== undefined && !safeCode(value.acquisition.errorCode))
    || !keys(value.resolution, ["outcome", "candidateCount"], ["errorCode"])
    || !["not_needed", "complete", "failed", "not_run"].includes(String(value.resolution.outcome))
    || !integer(value.resolution.candidateCount, 0, 50_000)
    || (value.resolution.errorCode !== undefined && !safeCode(value.resolution.errorCode))
    || !(value.censusRowCount === null || integer(value.censusRowCount, 0, 50_000))
    || !Array.isArray(value.selectedRows) || value.selectedRows.length > 16_384 || !value.selectedRows.every(validSelectedRow)) {
    throw new Error("malformed_or_unbound_receipt");
  }
  const receipt = value as unknown as NativeProcessCensusReceipt;
  if ((receipt.acquisition.outcome === "complete") !== (receipt.censusRowCount !== null)
    || (receipt.acquisition.outcome === "complete" && receipt.acquisition.errorCode !== undefined)
    || (receipt.acquisition.outcome === "failed" && receipt.acquisition.errorCode === undefined)
    || (receipt.resolution.outcome === "not_needed" && (receipt.resolution.candidateCount !== 0 || receipt.resolution.errorCode !== undefined))
    || (receipt.resolution.outcome === "complete" && (receipt.resolution.candidateCount === 0 || receipt.resolution.errorCode !== undefined))
    || (receipt.resolution.outcome === "failed" && (receipt.resolution.candidateCount === 0 || receipt.resolution.errorCode === undefined))) {
    throw new Error("inconsistent_receipt_states");
  }
  return receipt;
}

function boundResolutionRows(receipt: NativeProcessCensusReceipt): boolean {
  const candidates = receipt.selectedRows.filter((row) => row.source === "census" && row.executablePath === null);
  const resolutions = receipt.selectedRows.filter((row) => row.source === "resolution");
  const candidatePids = candidates.flatMap((row) => row.pid === undefined ? [] : [row.pid]);
  return candidates.length === receipt.resolution.candidateCount
    && new Set(candidatePids).size === candidatePids.length
    && receipt.selectedRows.filter((row) => row.source === "census").length <= (receipt.censusRowCount ?? 0)
    && resolutions.every((row) => candidates.some((candidate) => candidate.pid !== undefined && candidate.pid === row.pid))
    && new Set(resolutions.map((row) => row.pid)).size === resolutions.length
    && (receipt.resolution.outcome !== "complete" || resolutions.length === candidates.length)
    && (receipt.resolution.outcome !== "not_needed" || resolutions.length === 0);
}

function absentReceipt(receipt: NativeProcessCensusReceipt): boolean {
  if (receipt.failureCode !== undefined || receipt.acquisition.outcome !== "complete"
    || !["not_needed", "complete"].includes(receipt.resolution.outcome) || !boundResolutionRows(receipt)) return false;
  return receipt.selectedRows.filter((row) => row.source === "census" && row.executablePath === null).every((candidate) =>
    receipt.selectedRows.some((row) => row.source === "resolution" && row.resolutionOutcome === "resolved" && row.executablePath !== null
      && row.pid === candidate.pid && row.name === candidate.name && row.parentPid === candidate.parentPid && row.creationIdentity === candidate.creationIdentity));
}

function unknownReceipt(receipt: NativeProcessCensusReceipt): boolean {
  const code = receipt.failureCode;
  if (!code || !boundResolutionRows(receipt)) return false;
  if (queryUnknowns.has(code)) {
    if (code === "CENSUS_TIMEOUT" || code === "CIM_QUERY_FAILED") {
      return receipt.acquisition.outcome === "failed" && receipt.acquisition.errorCode === code
        && receipt.resolution.outcome === "not_run" && receipt.resolution.candidateCount === 0;
    }
    return receipt.acquisition.outcome === "complete" && receipt.resolution.outcome === "failed" && receipt.resolution.errorCode === code;
  }
  if (!processUnknowns.has(code) || receipt.acquisition.outcome !== "complete" || receipt.resolution.candidateCount === 0) return false;
  return (receipt.resolution.outcome === "failed" && receipt.resolution.errorCode === code)
    || (receipt.resolution.outcome === "complete" && receipt.selectedRows.some((row) => row.resolutionErrorCode === code));
}

/**
 * Interprets one strict global census. This never accepts an owned invocation:
 * the caller still has to prove its actual child close, input, output and turn.
 * UNKNOWN preserves the old failed assertion and never establishes global absence.
 */
export function observeNativeGlobalCensus(
  request: NativeProcessCensusRequest,
  dependencies: NativeGlobalCensusDependencies = {},
): NativeGlobalCensusObservation {
  const binaryPath = fullImage(request?.binaryPath);
  if (!binaryPath || typeof request?.phase !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/u.test(request.phase)
    || typeof request?.receiptPath !== "string" || !request.receiptPath.length || request.receiptPath.trim() !== request.receiptPath || /[\u0000-\u001f]/u.test(request.receiptPath)) {
    throw new NativeGlobalCensusEvidenceError("invalid_request");
  }
  const receiptPath = path.resolve(request.receiptPath);
  try {
    (dependencies.assertReceiptAbsent ?? assertReceiptAbsent)(receiptPath);
  } catch {
    throw new NativeGlobalCensusEvidenceError("receipt_not_proved_absent_before_collection");
  }
  let returned: NativeProcessCensusReceipt | undefined;
  let collectorError: unknown;
  let threw = false;
  try {
    returned = (dependencies.collect ?? assertNoNativeProcess)(request);
  } catch (error) {
    threw = true;
    collectorError = error;
  }
  const collectorCode = collectorError instanceof Error && "code" in collectorError ? collectorError.code : undefined;
  let pinnedImageObserved = collectorCode === NATIVE_PROCESS_ACTIVE || rawPinned(returned, binaryPath);
  let receiptPin: { path: string; sha256: string } | undefined;
  let receipt: NativeProcessCensusReceipt;
  try {
    const receiptBytes = (dependencies.readReceipt ?? readFileSync)(receiptPath);
    if (!(receiptBytes instanceof Uint8Array)) throw new Error("receipt_bytes_not_available");
    const raw = Buffer.from(receiptBytes);
    receiptPin = { path: receiptPath, sha256: createHash("sha256").update(raw).digest("hex") };
    if (!raw.length || raw.length > maximumReceiptBytes) throw new Error("receipt_size_invalid");
    const value: unknown = JSON.parse(raw.toString("utf8"));
    pinnedImageObserved ||= rawPinned(value, binaryPath);
    // The unchanged collector always emits these exact JSON bytes. This also
    // rejects duplicate keys, truncation, and lossy/noncanonical byte decoding.
    if (!raw.equals(Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8"))) throw new Error("receipt_bytes_invalid");
    receipt = validateReceipt(value, request, binaryPath);
  } catch (error) {
    const reason = error instanceof Error && /^[a-z_]+$/u.test(error.message) ? error.message : "receipt_read_or_parse_failed";
    throw new NativeGlobalCensusEvidenceError(reason, receiptPin, pinnedImageObserved);
  }
  const fail = (reason: string): never => { throw new NativeGlobalCensusEvidenceError(reason, receiptPin, pinnedImageObserved); };
  if (threw) {
    if (!(collectorError instanceof Error) || (collectorCode !== NATIVE_PROCESS_ACTIVE && collectorCode !== NATIVE_PROCESS_CENSUS_UNAVAILABLE)) fail("unexpected_collector_exception");
    if (receipt.status !== "FAIL" || !receipt.failureCode) fail("collector_error_receipt_inconsistent");
    if ((collectorCode === NATIVE_PROCESS_ACTIVE) !== (receipt.failureCode === NATIVE_PROCESS_ACTIVE)) fail("collector_error_code_inconsistent");
    const witness = record(collectorError) ? collectorError.receiptFinalization : undefined;
    // Readable final-looking bytes alone cannot prove a successful flush/close.
    // The strict collector emits this witness only after both have succeeded.
    if (!keys(witness, ["path", "sha256"]) || witness.path !== receiptPath || witness.sha256 !== receiptPin?.sha256) {
      fail("collector_finalization_witness_missing_or_mismatched");
    }
  } else if (receipt.status !== "PASS" || !isDeepStrictEqual(returned, receipt)) {
    fail("collector_return_receipt_inconsistent");
  }
  let state: NativeGlobalCensusObservation["state"] = "UNKNOWN";
  if (receipt.failureCode === NATIVE_PROCESS_ACTIVE) {
    if (!rawPinned(receipt, binaryPath)) fail("active_receipt_missing_positive_image");
    state = "PINNED_IMAGE_OBSERVED";
  } else if (pinnedImageObserved) {
    fail("positive_image_receipt_inconsistent");
  } else if (receipt.status === "PASS") {
    if (!absentReceipt(receipt)) fail("absence_not_established");
    state = "ABSENT_AT_EDGE";
  } else {
    if (!unknownReceipt(receipt)) fail("failure_is_not_qualified_global_unknown");
    state = "UNKNOWN";
  }
  const observation: NativeGlobalCensusObservation = {
    schema: "native-owned-global-observation/1", state, phase: request.phase, binaryPath,
    pinnedImageAbsentAtCensus: state === "ABSENT_AT_EDGE",
    globalAbsenceGuaranteed: false, continuousExclusivityGuaranteed: false,
    descendantContainmentGuaranteed: false, ownedExecutionAccepted: false,
    strictCensus: { status: receipt.status as "PASS" | "FAIL", failureCode: receipt.failureCode ?? null },
    receipt: { ...receiptPin!, value: receipt },
  };
  if (state === "PINNED_IMAGE_OBSERVED") throw new NativeGlobalPinnedImageError(observation);
  return observation;
}
