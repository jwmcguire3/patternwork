import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, ftruncateSync, fsyncSync, openSync, writeSync } from "node:fs";
import path from "node:path";

export const NATIVE_PROCESS_ACTIVE = "NATIVE_PROCESS_ACTIVE" as const;
export const NATIVE_PROCESS_CENSUS_UNAVAILABLE = "NATIVE_PROCESS_CENSUS_UNAVAILABLE" as const;

const receiptSchema = "native-process-census-receipt/1";
const snapshotSchema = "native-process-census-snapshot/1";
const censusTimeoutMs = 30_000;
const resolutionTimeoutMs = 10_000;
const maximumOutputBytes = 8 * 1024 * 1024;
const maximumRows = 50_000;
const maximumSelectedRows = 8_192;
const maximumResolutionTargets = 1_024;
const maximumReceiptBytes = 8 * 1024 * 1024;

type FailureCode =
  | "INVALID_REQUEST"
  | "INVALID_CENSUS"
  | "CENSUS_OUTPUT_INVALID"
  | "CENSUS_OUTPUT_LIMIT"
  | "CENSUS_TIMEOUT"
  | "CIM_QUERY_FAILED"
  | "RESOLUTION_OUTPUT_INVALID"
  | "RESOLUTION_OUTPUT_UNBOUND"
  | "RESOLUTION_SCOPE_EXCEEDED"
  | "RESOLUTION_TIMEOUT"
  | "CIM_RESOLUTION_FAILED"
  | "PROCESS_NOT_FOUND"
  | "PROCESS_IDENTITY_CHANGED"
  | "PROCESS_IDENTITY_MISSING"
  | "PROCESS_PATH_NOT_RETURNED"
  | "PROCESS_PATH_UNRESOLVED"
  | "RECEIPT_PERSIST_FAILED"
  | "ACQUISITION_FAILED"
  | "RESOLUTION_FAILED";

export interface NativeProcessCensusRow {
  pid: number;
  name: string;
  parentPid: number;
  creationIdentity: string;
  executablePath: string | null;
  pathQueryOutcome: "available" | "unavailable";
  pathQueryErrorCode?: string;
}

interface CensusObservation {
  raw: unknown;
  pid?: number;
  name?: string;
  parentPid?: number;
  creationIdentity?: string;
  executablePath: string | null;
  pathQueryOutcome: "available" | "unavailable";
  pathQueryErrorCode?: string;
}

export interface NativeProcessCensusDependencies {
  acquireCensus: () => unknown;
  resolveImages?: (candidates: readonly NativeProcessCensusRow[]) => unknown;
}

export interface NativeProcessCensusRequest {
  binaryPath: string;
  phase: string;
  receiptPath: string;
}

/** Present only after the exact final receipt was written, flushed and closed. */
export interface NativeProcessCensusReceiptFinalization {
  path: string;
  sha256: string;
}

export interface NativeProcessCensusReceipt {
  schema: typeof receiptSchema;
  timestamp: string;
  phase: string | null;
  binaryPath: string | null;
  status: "IN_PROGRESS" | "PASS" | "FAIL";
  failureCode?: FailureCode | typeof NATIVE_PROCESS_ACTIVE | typeof NATIVE_PROCESS_CENSUS_UNAVAILABLE;
  acquisition: { outcome: "not_started" | "complete" | "failed" | "not_run"; errorCode?: FailureCode };
  resolution: { outcome: "not_needed" | "complete" | "failed" | "not_run"; candidateCount: number; errorCode?: FailureCode };
  censusRowCount: number | null;
  selectedRows: Array<{
    source: "census" | "resolution";
    pid?: number;
    name?: string;
    parentPid?: number;
    creationIdentity?: string;
    executablePath: string | null;
    queryOutcome: "available" | "unavailable" | "not_found";
    queryErrorCode?: string;
    identityValidation?: "invalid";
    resolutionOutcome?: "resolved" | "not_found" | "identity_mismatch" | "unavailable";
    resolutionErrorCode?: FailureCode;
  }>;
}

class CensusBackendError extends Error {
  readonly failureCode: FailureCode;

  constructor(failureCode: FailureCode) {
    super(failureCode);
    this.name = "CensusBackendError";
    this.failureCode = failureCode;
  }
}

const powershellCensusScript = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
try {
  $rows = @(Get-CimInstance -ClassName Win32_Process -Property Name,ProcessId,ParentProcessId,CreationDate,ExecutablePath -ErrorAction Stop | ForEach-Object {
    $creationIdentity = $null
    if ($null -ne $_.CreationDate) {
      $creationIdentity = [System.Management.ManagementDateTimeConverter]::ToDmtfDateTime([datetime]$_.CreationDate)
    }
    $imagePath = $null
    $pathOutcome = 'available'
    $pathError = $null
    if ($null -eq $_.ExecutablePath -or [string]::IsNullOrWhiteSpace([string]$_.ExecutablePath)) {
      $pathOutcome = 'unavailable'
      $pathError = 'PROCESS_PATH_NOT_RETURNED'
    } else {
      $imagePath = [string]$_.ExecutablePath
    }
    [PSCustomObject]@{
      pid = [int]$_.ProcessId
      name = [string]$_.Name
      parentPid = [int]$_.ParentProcessId
      creationIdentity = $creationIdentity
      executablePath = $imagePath
      pathQueryOutcome = $pathOutcome
      pathQueryErrorCode = $pathError
    }
  })
  [PSCustomObject]@{ schema = 'native-process-census-snapshot/1'; status = 'complete'; rows = $rows } | ConvertTo-Json -Depth 5 -Compress
} catch {
  [PSCustomObject]@{ schema = 'native-process-census-snapshot/1'; status = 'error'; errorCode = 'CIM_QUERY_FAILED' } | ConvertTo-Json -Depth 3 -Compress
}
`;

function powershellResolutionScript(targetPids: readonly number[]): string {
  const pidList = targetPids.join(",");
  return String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
try {
  $targetPids = @(${pidList})
  $all = @(Get-CimInstance -ClassName Win32_Process -Property Name,ProcessId,ParentProcessId,CreationDate,ExecutablePath -ErrorAction Stop)
  $rows = @($all | Where-Object { $targetPids -contains [int]$_.ProcessId } | ForEach-Object {
    $creationIdentity = $null
    if ($null -ne $_.CreationDate) {
      $creationIdentity = [System.Management.ManagementDateTimeConverter]::ToDmtfDateTime([datetime]$_.CreationDate)
    }
    $imagePath = $null
    $pathOutcome = 'available'
    $pathError = $null
    if ($null -eq $_.ExecutablePath -or [string]::IsNullOrWhiteSpace([string]$_.ExecutablePath)) {
      $pathOutcome = 'unavailable'
      $pathError = 'PROCESS_PATH_NOT_RETURNED'
    } else {
      $imagePath = [string]$_.ExecutablePath
    }
    [PSCustomObject]@{
      pid = [int]$_.ProcessId
      name = [string]$_.Name
      parentPid = [int]$_.ParentProcessId
      creationIdentity = $creationIdentity
      executablePath = $imagePath
      pathQueryOutcome = $pathOutcome
      pathQueryErrorCode = $pathError
    }
  })
  [PSCustomObject]@{ schema = 'native-process-census-snapshot/1'; status = 'complete'; rows = $rows } | ConvertTo-Json -Depth 5 -Compress
} catch {
  [PSCustomObject]@{ schema = 'native-process-census-snapshot/1'; status = 'error'; errorCode = 'CIM_RESOLUTION_FAILED' } | ConvertTo-Json -Depth 3 -Compress
}
`;
}

function thrownFailureCode(error: unknown, fallback: FailureCode, timeoutCode: FailureCode): FailureCode {
  if (error instanceof CensusBackendError) return error.failureCode;
  if (typeof error === "object" && error !== null) {
    const candidate = error as { code?: unknown; killed?: unknown };
    if (candidate.code === "ETIMEDOUT" || candidate.killed === true) return timeoutCode;
    if (candidate.code === "ENOBUFS") return "CENSUS_OUTPUT_LIMIT";
  }
  return fallback;
}

function runPowerShell(script: string, timeoutMs: number, timeoutCode: FailureCode, failureCode: FailureCode): unknown {
  if (process.platform !== "win32") throw new CensusBackendError(failureCode);
  const systemRoot = process.env.SystemRoot;
  if (!systemRoot) throw new CensusBackendError(failureCode);

  let output: string;
  try {
    output = execFileSync(path.win32.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      script,
    ], {
      encoding: "utf8",
      timeout: timeoutMs,
      maxBuffer: maximumOutputBytes,
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch (error) {
    throw new CensusBackendError(thrownFailureCode(error, failureCode, timeoutCode));
  }

  try {
    return JSON.parse(output.trim()) as unknown;
  } catch {
    throw new CensusBackendError("CENSUS_OUTPUT_INVALID");
  }
}

function parseSnapshotEnvelope(value: unknown, expectedError: FailureCode): unknown[] {
  if (!isRecord(value) || value.schema !== snapshotSchema) throw new CensusBackendError("CENSUS_OUTPUT_INVALID");
  if (value.status === "error") {
    if (value.errorCode === "CIM_QUERY_FAILED" || value.errorCode === "CIM_RESOLUTION_FAILED") {
      throw new CensusBackendError(value.errorCode);
    }
    throw new CensusBackendError(expectedError);
  }
  if (value.status !== "complete" || !Array.isArray(value.rows)) throw new CensusBackendError("CENSUS_OUTPUT_INVALID");
  return value.rows;
}

function acquireWindowsCensus(): unknown {
  return parseSnapshotEnvelope(runPowerShell(powershellCensusScript, censusTimeoutMs, "CENSUS_TIMEOUT", "CIM_QUERY_FAILED"), "CIM_QUERY_FAILED");
}

function resolveWindowsImages(candidates: readonly NativeProcessCensusRow[]): unknown {
  if (candidates.length > maximumResolutionTargets) throw new CensusBackendError("RESOLUTION_SCOPE_EXCEEDED");
  const targetPids = candidates.map((candidate) => candidate.pid);
  return parseSnapshotEnvelope(runPowerShell(powershellResolutionScript(targetPids), resolutionTimeoutMs, "RESOLUTION_TIMEOUT", "CIM_RESOLUTION_FAILED"), "CIM_RESOLUTION_FAILED");
}

export const nativeProcessCensusDependencies: NativeProcessCensusDependencies = Object.freeze({
  acquireCensus: acquireWindowsCensus,
  resolveImages: resolveWindowsImages,
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSafeCode(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z][A-Z0-9_]{0,79}$/u.test(value);
}

function normalizeFullWindowsPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 32_767 || value.trim() !== value || /[\u0000-\u001f]/u.test(value)) return null;
  if (!path.win32.isAbsolute(value)) return null;
  const normalized = path.win32.normalize(value);
  const root = path.win32.parse(normalized).root;
  if (/^[A-Za-z]:\\$/u.test(root)) return normalized;
  const unc = /^\\\\([^\\]+)\\([^\\]+)\\?$/u.exec(root);
  // A rooted path without a drive is still relative to the current drive.
  // Device namespaces are not a proved different filesystem image here.
  if (unc && unc.slice(1).every((part) => part !== "." && part !== ".." && !/[<>:"/\\|?*]/u.test(part))) return normalized;
  return null;
}

function normalizePhase(value: unknown): string | null {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/u.test(value) ? value : null;
}

function validateCensusRow(value: unknown): NativeProcessCensusRow {
  if (!isRecord(value)) throw new CensusBackendError("INVALID_CENSUS");
  const allowed = new Set(["pid", "name", "parentPid", "creationIdentity", "executablePath", "pathQueryOutcome", "pathQueryErrorCode"]);
  if (Object.keys(value).some((key) => !allowed.has(key))) throw new CensusBackendError("INVALID_CENSUS");
  if (!Number.isSafeInteger(value.pid) || (value.pid as number) <= 0 || (value.pid as number) > 0x7fffffff) throw new CensusBackendError("INVALID_CENSUS");
  if (!Number.isSafeInteger(value.parentPid) || (value.parentPid as number) < 0 || (value.parentPid as number) > 0x7fffffff) throw new CensusBackendError("INVALID_CENSUS");
  if (typeof value.name !== "string" || value.name.length === 0 || value.name.length > 260 || /[\\/\u0000-\u001f]/u.test(value.name)) throw new CensusBackendError("INVALID_CENSUS");
  if (typeof value.creationIdentity !== "string" || !/^\d{14}\.\d{6}[+-]\d{3}$/u.test(value.creationIdentity)) throw new CensusBackendError("PROCESS_IDENTITY_MISSING");
  if (value.pathQueryOutcome !== "available" && value.pathQueryOutcome !== "unavailable") throw new CensusBackendError("INVALID_CENSUS");

  if (value.pathQueryOutcome === "available") {
    if (normalizeFullWindowsPath(value.executablePath) === null || (value.pathQueryErrorCode !== undefined && value.pathQueryErrorCode !== null)) throw new CensusBackendError("INVALID_CENSUS");
  } else {
    if (value.executablePath !== null || (value.pathQueryErrorCode !== undefined && value.pathQueryErrorCode !== null && !isSafeCode(value.pathQueryErrorCode))) throw new CensusBackendError("INVALID_CENSUS");
  }

  return {
    pid: value.pid as number,
    name: value.name,
    parentPid: value.parentPid as number,
    creationIdentity: value.creationIdentity,
    executablePath: value.pathQueryOutcome === "available" ? normalizeFullWindowsPath(value.executablePath) : null,
    pathQueryOutcome: value.pathQueryOutcome,
    ...(value.pathQueryErrorCode === undefined || value.pathQueryErrorCode === null ? {} : { pathQueryErrorCode: value.pathQueryErrorCode as string }),
  };
}

function validName(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 260 && !/[\\/\u0000-\u001f]/u.test(value);
}

function validateCensusObservation(value: unknown): CensusObservation {
  if (!isRecord(value)) throw new CensusBackendError("INVALID_CENSUS");
  const allowed = new Set(["pid", "name", "parentPid", "creationIdentity", "executablePath", "pathQueryOutcome", "pathQueryErrorCode"]);
  if (Object.keys(value).some((key) => !allowed.has(key)) || !Object.prototype.hasOwnProperty.call(value, "executablePath")) throw new CensusBackendError("INVALID_CENSUS");
  if (value.pathQueryOutcome !== "available" && value.pathQueryOutcome !== "unavailable") throw new CensusBackendError("INVALID_CENSUS");

  const executablePath = value.pathQueryOutcome === "available" ? normalizeFullWindowsPath(value.executablePath) : null;
  if (value.pathQueryOutcome === "available") {
    if (executablePath === null || (value.pathQueryErrorCode !== undefined && value.pathQueryErrorCode !== null)) throw new CensusBackendError("INVALID_CENSUS");
  } else if (value.executablePath !== null || (value.pathQueryErrorCode !== undefined && value.pathQueryErrorCode !== null && !isSafeCode(value.pathQueryErrorCode))) {
    throw new CensusBackendError("INVALID_CENSUS");
  }

  const name = validName(value.name) ? value.name : undefined;
  if (executablePath === null && !name) throw new CensusBackendError("INVALID_CENSUS");
  return {
    raw: value,
    ...(Number.isSafeInteger(value.pid) && (value.pid as number) > 0 && (value.pid as number) <= 0x7fffffff ? { pid: value.pid as number } : {}),
    ...(name ? { name } : {}),
    ...(Number.isSafeInteger(value.parentPid) && (value.parentPid as number) >= 0 && (value.parentPid as number) <= 0x7fffffff ? { parentPid: value.parentPid as number } : {}),
    ...(typeof value.creationIdentity === "string" && /^\d{14}\.\d{6}[+-]\d{3}$/u.test(value.creationIdentity) ? { creationIdentity: value.creationIdentity } : {}),
    executablePath,
    pathQueryOutcome: value.pathQueryOutcome,
    ...(value.pathQueryErrorCode === undefined || value.pathQueryErrorCode === null ? {} : { pathQueryErrorCode: value.pathQueryErrorCode as string }),
  };
}

function validateCensus(value: unknown): CensusObservation[] {
  if (!Array.isArray(value) || value.length > maximumRows) throw new CensusBackendError("INVALID_CENSUS");
  return value.map(validateCensusObservation);
}

function validateResolution(value: unknown, requestedPids: ReadonlySet<number>): NativeProcessCensusRow[] {
  if (!Array.isArray(value) || value.length > maximumResolutionTargets) throw new CensusBackendError("RESOLUTION_OUTPUT_INVALID");
  const rows = value.map((row) => validateCensusRow(row));
  const seen = new Set<number>();
  for (const row of rows) {
    if (!requestedPids.has(row.pid)) throw new CensusBackendError("RESOLUTION_OUTPUT_UNBOUND");
    if (seen.has(row.pid)) throw new CensusBackendError("RESOLUTION_OUTPUT_INVALID");
    seen.add(row.pid);
  }
  return rows;
}

function sameIdentity(left: NativeProcessCensusRow, right: NativeProcessCensusRow): boolean {
  return left.pid === right.pid
    && left.name === right.name
    && left.parentPid === right.parentPid
    && left.creationIdentity === right.creationIdentity;
}

function isPinnedPath(row: NativeProcessCensusRow, pinnedPath: string): boolean {
  return row.executablePath !== null && row.executablePath.toLowerCase() === pinnedPath.toLowerCase();
}

function rawPinnedRows(value: unknown, pinnedPath: string): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row) => isRecord(row) && normalizeFullWindowsPath(row.executablePath)?.toLowerCase() === pinnedPath.toLowerCase());
}

function rawRowNeedsReceipt(value: Record<string, unknown>, pinnedPath: string, pinnedBaseName: string): boolean {
  const executablePath = normalizeFullWindowsPath(value.executablePath);
  const nameMatches = typeof value.name === "string" && value.name.toLowerCase() === pinnedBaseName.toLowerCase();
  const allowed = new Set(["pid", "name", "parentPid", "creationIdentity", "executablePath", "pathQueryOutcome", "pathQueryErrorCode"]);
  const malformed = Object.keys(value).some((key) => !allowed.has(key))
    || !Object.prototype.hasOwnProperty.call(value, "executablePath")
    || (value.pathQueryOutcome !== "available" && value.pathQueryOutcome !== "unavailable")
    || (value.pathQueryOutcome === "available" && (executablePath === null || (value.pathQueryErrorCode !== undefined && value.pathQueryErrorCode !== null)))
    || (value.pathQueryOutcome === "unavailable" && (value.executablePath !== null || (value.pathQueryErrorCode !== undefined && value.pathQueryErrorCode !== null && !isSafeCode(value.pathQueryErrorCode))))
    || (value.executablePath === null && !validName(value.name));
  return nameMatches || executablePath?.toLowerCase() === pinnedPath.toLowerCase() || malformed;
}

function rawEvidenceRows(value: unknown, pinnedPath: string, pinnedBaseName: string): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row) => isRecord(row) && rawRowNeedsReceipt(row, pinnedPath, pinnedBaseName));
}

function toRawReceiptRow(source: "census" | "resolution", value: Record<string, unknown>): NativeProcessCensusReceipt["selectedRows"][number] {
  const executablePath = normalizeFullWindowsPath(value.executablePath);
  const identityValid = Number.isSafeInteger(value.pid) && (value.pid as number) > 0 && (value.pid as number) <= 0x7fffffff
    && validName(value.name)
    && Number.isSafeInteger(value.parentPid) && (value.parentPid as number) >= 0 && (value.parentPid as number) <= 0x7fffffff
    && typeof value.creationIdentity === "string" && /^\d{14}\.\d{6}[+-]\d{3}$/u.test(value.creationIdentity);
  return {
    source,
    ...(Number.isSafeInteger(value.pid) && (value.pid as number) > 0 && (value.pid as number) <= 0x7fffffff ? { pid: value.pid as number } : {}),
    ...(typeof value.name === "string" && value.name.length > 0 && value.name.length <= 260 && !/[\\/\u0000-\u001f]/u.test(value.name) ? { name: value.name } : {}),
    ...(Number.isSafeInteger(value.parentPid) && (value.parentPid as number) >= 0 && (value.parentPid as number) <= 0x7fffffff ? { parentPid: value.parentPid as number } : {}),
    ...(typeof value.creationIdentity === "string" && /^\d{14}\.\d{6}[+-]\d{3}$/u.test(value.creationIdentity) ? { creationIdentity: value.creationIdentity } : {}),
    executablePath,
    queryOutcome: executablePath !== null ? "available" : "unavailable",
    ...(isSafeCode(value.pathQueryErrorCode) ? { queryErrorCode: value.pathQueryErrorCode } : {}),
    ...(identityValid ? {} : { identityValidation: "invalid" as const }),
  };
}

function toObservationReceiptRow(row: CensusObservation): NativeProcessCensusReceipt["selectedRows"][number] {
  return {
    source: "census",
    ...(row.pid === undefined ? {} : { pid: row.pid }),
    ...(row.name === undefined ? {} : { name: row.name }),
    ...(row.parentPid === undefined ? {} : { parentPid: row.parentPid }),
    ...(row.creationIdentity === undefined ? {} : { creationIdentity: row.creationIdentity }),
    executablePath: row.executablePath,
    queryOutcome: row.executablePath === null ? "unavailable" : "available",
    ...(row.pathQueryErrorCode ? { queryErrorCode: row.pathQueryErrorCode } : {}),
    ...(row.pid === undefined || row.name === undefined || row.parentPid === undefined || row.creationIdentity === undefined ? { identityValidation: "invalid" as const } : {}),
  };
}

function isPinnedName(name: string, pinnedBaseName: string): boolean {
  return name.toLowerCase() === pinnedBaseName.toLowerCase();
}

function toReceiptRow(
  source: "census" | "resolution",
  row: NativeProcessCensusRow,
  extras: { resolutionOutcome?: "resolved" | "not_found" | "identity_mismatch" | "unavailable"; resolutionErrorCode?: FailureCode } = {},
): NativeProcessCensusReceipt["selectedRows"][number] {
  return {
    source,
    pid: row.pid,
    name: row.name,
    parentPid: row.parentPid,
    creationIdentity: row.creationIdentity,
    executablePath: row.executablePath,
    queryOutcome: row.pathQueryOutcome,
    ...(row.pathQueryErrorCode ? { queryErrorCode: row.pathQueryErrorCode } : {}),
    ...extras,
  };
}

function receiptPath(value: unknown): string | null {
  if (typeof value !== "string" || value.trim() !== value || value.length === 0 || /[\u0000-\u001f]/u.test(value)) return null;
  try {
    return path.resolve(value);
  } catch {
    return null;
  }
}

function persistReceipt(fd: number, receipt: NativeProcessCensusReceipt): string {
  const encoded = Buffer.from(`${JSON.stringify(receipt, null, 2)}\n`, "utf8");
  if (encoded.byteLength > maximumReceiptBytes) throw new CensusBackendError("RECEIPT_PERSIST_FAILED");
  ftruncateSync(fd, 0);
  let written = 0;
  while (written < encoded.byteLength) {
    written += writeSync(fd, encoded, written, encoded.byteLength - written, written);
  }
  fsyncSync(fd);
  return createHash("sha256").update(encoded).digest("hex");
}

function publicError(code: typeof NATIVE_PROCESS_ACTIVE | typeof NATIVE_PROCESS_CENSUS_UNAVAILABLE, receiptFinalization?: NativeProcessCensusReceiptFinalization): Error & { code: string; receiptFinalization?: NativeProcessCensusReceiptFinalization } {
  const message = code === NATIVE_PROCESS_ACTIVE
    ? "Pinned native process remains active; root must resolve exclusive ownership."
    : "Pinned-image process census unavailable; root must check the complete execution context.";
  return Object.assign(new Error(message), { code, ...(receiptFinalization ? { receiptFinalization } : {}) });
}

/**
 * Checks the pinned executable against one bounded census. Pathless rows with
 * the pinned basename get one batched, identity-bound CIM lookup. The caller
 * supplies a unique receipt path; its exclusive file reservation is persisted
 * before acquisition and the final receipt is flushed before this returns or throws.
 */
export function assertNoNativeProcess(
  request: NativeProcessCensusRequest,
  dependencies: NativeProcessCensusDependencies = nativeProcessCensusDependencies,
): NativeProcessCensusReceipt {
  const targetReceiptPath = receiptPath(request?.receiptPath);
  if (!targetReceiptPath) throw publicError(NATIVE_PROCESS_CENSUS_UNAVAILABLE);

  const pinnedPath = normalizeFullWindowsPath(request?.binaryPath);
  const phase = normalizePhase(request?.phase);
  const receipt: NativeProcessCensusReceipt = {
    schema: receiptSchema,
    timestamp: new Date().toISOString(),
    phase,
    binaryPath: pinnedPath,
    status: "IN_PROGRESS",
    acquisition: { outcome: "not_started" },
    resolution: { outcome: "not_run", candidateCount: 0 },
    censusRowCount: null,
    selectedRows: [],
  };

  let receiptFd: number | undefined;
  try {
    receiptFd = openSync(targetReceiptPath, "wx", 0o600);
    persistReceipt(receiptFd, receipt);
  } catch {
    try {
      if (receiptFd !== undefined) closeSync(receiptFd);
    } catch {
      // The unavailable outcome below is already fail-closed.
    }
    throw publicError(NATIVE_PROCESS_CENSUS_UNAVAILABLE);
  }
  const activeReceiptFd = receiptFd;
  if (activeReceiptFd === undefined) throw publicError(NATIVE_PROCESS_CENSUS_UNAVAILABLE);

  let activeObserved = false;
  let failureCode: FailureCode | typeof NATIVE_PROCESS_ACTIVE | typeof NATIVE_PROCESS_CENSUS_UNAVAILABLE | undefined;

  try {
    if (!pinnedPath || !phase || typeof dependencies?.acquireCensus !== "function") {
      receipt.acquisition = { outcome: "not_run", errorCode: "INVALID_REQUEST" };
      receipt.resolution = { outcome: "not_run", candidateCount: 0, errorCode: "INVALID_REQUEST" };
      failureCode = "INVALID_REQUEST";
    } else {
      const pinnedBaseName = path.win32.basename(pinnedPath);
      let rows: CensusObservation[] = [];
      let acquisitionRaw: unknown;
      try {
        acquisitionRaw = dependencies.acquireCensus();
        activeObserved = rawPinnedRows(acquisitionRaw, pinnedPath).length > 0;
        rows = validateCensus(acquisitionRaw);
        receipt.acquisition = { outcome: "complete" };
        receipt.censusRowCount = rows.length;
      } catch (error) {
        const code = thrownFailureCode(error, "ACQUISITION_FAILED", "CENSUS_TIMEOUT");
        receipt.acquisition = { outcome: "failed", errorCode: code };
        failureCode = code;
        for (const rawRow of rawEvidenceRows(acquisitionRaw, pinnedPath, path.win32.basename(pinnedPath))) {
          receipt.selectedRows.push(toRawReceiptRow("census", rawRow));
        }
      }

      if (receipt.acquisition.outcome === "complete") {
        const selected = rows.filter((row) => (row.name !== undefined && isPinnedName(row.name, pinnedBaseName)) || row.executablePath?.toLowerCase() === pinnedPath.toLowerCase());
        if (selected.length > maximumSelectedRows) failureCode ??= "INVALID_CENSUS";
        for (const row of selected.slice(0, maximumSelectedRows)) receipt.selectedRows.push(toObservationReceiptRow(row));

        activeObserved ||= rows.some((row) => row.executablePath?.toLowerCase() === pinnedPath.toLowerCase());
        const candidateObservations = rows.filter((row) => row.name !== undefined && row.name.toLowerCase() === pinnedBaseName.toLowerCase() && row.executablePath === null);
        const candidates: NativeProcessCensusRow[] = [];
        let candidateIdentityError: FailureCode | undefined;
        for (const candidateObservation of candidateObservations) {
          try {
            candidates.push(validateCensusRow(candidateObservation.raw));
          } catch (error) {
            const code = thrownFailureCode(error, "INVALID_CENSUS", "CENSUS_TIMEOUT");
            candidateIdentityError ??= code;
            failureCode ??= code;
            const receiptRow = [...receipt.selectedRows].reverse().find((entry) => entry.source === "census"
              && entry.pid === candidateObservation.pid
              && entry.name === candidateObservation.name
              && entry.executablePath === null);
            if (receiptRow) {
              receiptRow.resolutionOutcome = "unavailable";
              receiptRow.resolutionErrorCode = code;
            }
          }
        }

        const candidatePids = candidates.map((candidate) => candidate.pid);
        if (new Set(candidatePids).size !== candidatePids.length) {
          candidateIdentityError ??= "INVALID_CENSUS";
          failureCode ??= "INVALID_CENSUS";
        }

        receipt.resolution.candidateCount = candidateObservations.length;
        if (candidateObservations.length === 0) {
          receipt.resolution = { outcome: "not_needed", candidateCount: 0 };
        } else if (candidateIdentityError) {
          receipt.resolution = { outcome: "failed", candidateCount: candidateObservations.length, errorCode: candidateIdentityError };
        } else if (candidateObservations.length > maximumResolutionTargets) {
          receipt.resolution = { outcome: "failed", candidateCount: candidateObservations.length, errorCode: "RESOLUTION_SCOPE_EXCEEDED" };
          failureCode ??= "RESOLUTION_SCOPE_EXCEEDED";
        } else if (typeof dependencies.resolveImages !== "function") {
          receipt.resolution = { outcome: "failed", candidateCount: candidateObservations.length, errorCode: "RESOLUTION_FAILED" };
          failureCode ??= "RESOLUTION_FAILED";
        } else {
          let resolvedRows: NativeProcessCensusRow[] = [];
          let resolutionRaw: unknown;
          try {
            resolutionRaw = dependencies.resolveImages(candidates.map((candidate) => ({ ...candidate })));
            activeObserved ||= rawPinnedRows(resolutionRaw, pinnedPath).length > 0;
            resolvedRows = validateResolution(resolutionRaw, new Set(candidates.map((candidate) => candidate.pid)));
            receipt.resolution = { outcome: "complete", candidateCount: candidateObservations.length };
          } catch (error) {
            const code = thrownFailureCode(error, "RESOLUTION_FAILED", "RESOLUTION_TIMEOUT");
            receipt.resolution = { outcome: "failed", candidateCount: candidateObservations.length, errorCode: code };
            failureCode ??= code;
            for (const rawRow of Array.isArray(resolutionRaw) ? resolutionRaw.filter(isRecord) : []) {
              receipt.selectedRows.push(toRawReceiptRow("resolution", rawRow));
            }
          }

          if (receipt.resolution.outcome === "complete") {
            for (const candidate of candidates) {
              const matches = resolvedRows.filter((row) => row.pid === candidate.pid);
              if (matches.length === 0) {
                receipt.selectedRows.push(toReceiptRow("resolution", {
                  ...candidate,
                  executablePath: null,
                  pathQueryOutcome: "unavailable",
                  pathQueryErrorCode: "PROCESS_NOT_FOUND",
                }, { resolutionOutcome: "not_found", resolutionErrorCode: "PROCESS_NOT_FOUND" }));
                failureCode ??= "PROCESS_NOT_FOUND";
                continue;
              }

              const resolved = matches[0]!;
              if (!sameIdentity(candidate, resolved)) {
                receipt.selectedRows.push(toReceiptRow("resolution", resolved, {
                  resolutionOutcome: "identity_mismatch",
                  resolutionErrorCode: "PROCESS_IDENTITY_CHANGED",
                }));
                failureCode ??= "PROCESS_IDENTITY_CHANGED";
                continue;
              }

              if (resolved.executablePath === null) {
                const errorCode: FailureCode = resolved.pathQueryErrorCode === "PROCESS_PATH_NOT_RETURNED"
                  ? "PROCESS_PATH_NOT_RETURNED"
                  : "PROCESS_PATH_UNRESOLVED";
                receipt.selectedRows.push(toReceiptRow("resolution", resolved, {
                  resolutionOutcome: "unavailable",
                  resolutionErrorCode: errorCode,
                }));
                failureCode ??= errorCode;
                continue;
              }

              receipt.selectedRows.push(toReceiptRow("resolution", resolved, { resolutionOutcome: "resolved" }));
              if (isPinnedPath(resolved, pinnedPath)) activeObserved = true;
            }
          }
        }
      }
    }
  } catch (error) {
    failureCode ??= thrownFailureCode(error, "ACQUISITION_FAILED", "CENSUS_TIMEOUT");
    if (receipt.acquisition.outcome === "not_started") receipt.acquisition = { outcome: "failed", errorCode: failureCode as FailureCode };
  }

  const finalCode = activeObserved ? NATIVE_PROCESS_ACTIVE : failureCode;
  receipt.status = finalCode ? "FAIL" : "PASS";
  if (finalCode) receipt.failureCode = finalCode;

  let receiptSha256: string;
  try {
    receiptSha256 = persistReceipt(activeReceiptFd, receipt);
  } catch {
    try {
      closeSync(activeReceiptFd);
    } catch {
      // Preserve the fail-closed receipt error.
    }
    throw publicError(NATIVE_PROCESS_CENSUS_UNAVAILABLE);
  }

  try {
    closeSync(activeReceiptFd);
  } catch {
    throw publicError(NATIVE_PROCESS_CENSUS_UNAVAILABLE);
  }

  const receiptFinalization = { path: targetReceiptPath, sha256: receiptSha256 };
  if (finalCode === NATIVE_PROCESS_ACTIVE) throw publicError(NATIVE_PROCESS_ACTIVE, receiptFinalization);
  if (finalCode) throw publicError(NATIVE_PROCESS_CENSUS_UNAVAILABLE, receiptFinalization);
  return receipt;
}
