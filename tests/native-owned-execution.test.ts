import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs, { readFileSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertNoNativeProcess, NATIVE_PROCESS_ACTIVE, NATIVE_PROCESS_CENSUS_UNAVAILABLE,
  type NativeProcessCensusReceipt, type NativeProcessCensusRequest, type NativeProcessCensusRow,
} from "../scripts/report-dev/native-process-census.ts";
import {
  observeNativeGlobalCensus, NativeGlobalCensusEvidenceError, NativeGlobalPinnedImageError,
  type NativeGlobalCensusDependencies,
} from "../scripts/report-dev/native-owned-execution.ts";

const binaryPath = "C:\\Patternwork\\bin\\codex.exe";
const otherPath = "C:\\Tools\\desktop\\codex.exe";
const identity = "20261210101530.123456-300";
const receiptPaths = new Set<string>();
const fixtureRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
let deniedProcessOrNetworkCalls = 0;

test.before(() => {
  const deny = () => { deniedProcessOrNetworkCalls++; throw new Error("Actual process/model execution is denied in this offline suite."); };
  for (const method of ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"] as const) test.mock.method(childProcess, method, deny);
  test.mock.method(globalThis, "fetch", deny);
  syncBuiltinESMExports();
});

test.afterEach(() => {
  for (const file of receiptPaths) rmSync(file, { force: true });
  receiptPaths.clear();
});

test.after(() => {
  assert.equal(deniedProcessOrNetworkCalls, 0, "No offline case may even attempt actual process/model execution.");
  test.mock.restoreAll();
  syncBuiltinESMExports();
});

function request(overrides: Partial<NativeProcessCensusRequest> = {}): NativeProcessCensusRequest {
  const receiptPath = path.resolve(fixtureRoot, ".codex-temp", `v132-owned-policy-receipt-${randomUUID()}.json`);
  receiptPaths.add(receiptPath);
  return { binaryPath, phase: "owned_policy_offline", receiptPath, ...overrides };
}

function row(overrides: Partial<NativeProcessCensusRow> = {}): NativeProcessCensusRow {
  return { pid: 421, name: "codex.exe", parentPid: 99, creationIdentity: identity, executablePath: otherPath, pathQueryOutcome: "available", ...overrides };
}

const pathless = () => row({ executablePath: null, pathQueryOutcome: "unavailable", pathQueryErrorCode: "PROCESS_PATH_NOT_RETURNED" });
const unavailable = () => Object.assign(new Error("Strict census remains unavailable."), { code: NATIVE_PROCESS_CENSUS_UNAVAILABLE });
const active = () => Object.assign(new Error("Strict census observed the pinned image."), { code: NATIVE_PROCESS_ACTIVE });
const encode = (value: unknown) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
const sha = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");

function baseReceipt(req: NativeProcessCensusRequest): NativeProcessCensusReceipt {
  return {
    schema: "native-process-census-receipt/1", timestamp: "2026-12-10T23:34:53.625Z", phase: req.phase,
    binaryPath: req.binaryPath, status: "PASS", acquisition: { outcome: "complete" },
    resolution: { outcome: "not_needed", candidateCount: 0 }, censusRowCount: 0, selectedRows: [],
  };
}

function recorded(
  req: NativeProcessCensusRequest, value: unknown,
  outcome: { error?: unknown; returned?: unknown; finalization?: unknown } = {}, raw = encode(value),
): NativeGlobalCensusDependencies {
  return {
    collect() {
      writeFileSync(req.receiptPath, raw, { flag: "wx" });
      if (Object.hasOwn(outcome, "error")) {
        if (outcome.error instanceof Error && outcome.finalization !== false) {
          Object.assign(outcome.error, { receiptFinalization: outcome.finalization ?? { path: req.receiptPath, sha256: sha(raw) } });
        }
        throw outcome.error;
      }
      return (Object.hasOwn(outcome, "returned") ? outcome.returned : value) as NativeProcessCensusReceipt;
    },
  };
}

function evidenceFailure(action: () => unknown, reason?: string): NativeGlobalCensusEvidenceError {
  let captured: NativeGlobalCensusEvidenceError | undefined;
  assert.throws(action, (error) => {
    assert.ok(error instanceof NativeGlobalCensusEvidenceError);
    if (reason) assert.equal(error.reason, reason);
    captured = error;
    return true;
  });
  return captured!;
}

function strictDependencies(rows: unknown[], resolved?: unknown[] | (() => unknown)): { dependencies: NativeGlobalCensusDependencies; counts: { census: number; resolution: number } } {
  const counts = { census: 0, resolution: 0 };
  return { counts, dependencies: {
    collect(req) {
      return assertNoNativeProcess(req, {
        acquireCensus() { counts.census++; return rows; },
        ...(resolved !== undefined ? { resolveImages() { counts.resolution++; return typeof resolved === "function" ? resolved() : resolved; } } : {}),
      });
    },
  } };
}

test("complete absent and different-image censuses return a pinned diagnostic without owned acceptance", () => {
  for (const rows of [[], [row()], [row({ name: "editor.exe", executablePath: "C:\\Editor\\editor.exe" })]]) {
    const req = request(), fixture = strictDependencies(rows);
    const observed = observeNativeGlobalCensus(req, fixture.dependencies);
    assert.equal(observed.state, "ABSENT_AT_EDGE");
    assert.equal(observed.pinnedImageAbsentAtCensus, true);
    for (const key of ["globalAbsenceGuaranteed", "continuousExclusivityGuaranteed", "descendantContainmentGuaranteed", "ownedExecutionAccepted"] as const) assert.equal(observed[key], false);
    assert.deepEqual(observed.strictCensus, { status: "PASS", failureCode: null });
    assert.equal(observed.receipt.path, req.receiptPath);
    assert.equal(observed.receipt.sha256, sha(readFileSync(req.receiptPath)));
    assert.deepEqual(observed.receipt.value, JSON.parse(readFileSync(req.receiptPath, "utf8")));
    assert.deepEqual(fixture.counts, { census: 1, resolution: 0 });
  }
});

test("one exact identity-bound different-image resolution preserves ordinary strict PASS", () => {
  const req = request(), candidate = pathless(), fixture = strictDependencies([candidate], [row()]);
  assert.equal(observeNativeGlobalCensus(req, fixture.dependencies).state, "ABSENT_AT_EDGE");
  assert.deepEqual(fixture.counts, { census: 1, resolution: 1 });
});

test("retained real V131 disappearing rows remain the old failure and become explicit new UNKNOWN", () => {
  const saved = readFileSync(path.join(fixtureRoot, ".report-dev/ellis-pv-correction-v131-20261210-g2/census/native_postflight_2-1796945693624-88e7dd52d80cf6eb427f01d0.json"));
  const receipt = JSON.parse(saved.toString("utf8")) as NativeProcessCensusReceipt;
  assert.equal(sha(saved), "fbcace9f0ef1dc271cf8bc6bb48f606329b566d21048d585f54e0cf0ccc09400");
  const req = request({ binaryPath: receipt.binaryPath!, phase: receipt.phase! });
  const observed = observeNativeGlobalCensus(req, recorded(req, receipt, { error: unavailable() }, saved));
  assert.equal(observed.state, "UNKNOWN");
  assert.equal(observed.pinnedImageAbsentAtCensus, false);
  assert.equal(observed.globalAbsenceGuaranteed, false);
  assert.deepEqual(observed.strictCensus, { status: "FAIL", failureCode: "PROCESS_NOT_FOUND" });
  assert.deepEqual(readFileSync(req.receiptPath), saved, "Original strict receipt bytes must remain unchanged.");
  const censusRows = receipt.selectedRows.filter((entry) => entry.source === "census").map((entry) => ({
    pid: entry.pid, name: entry.name, parentPid: entry.parentPid, creationIdentity: entry.creationIdentity,
    executablePath: entry.executablePath, pathQueryOutcome: entry.queryOutcome, ...(entry.queryErrorCode ? { pathQueryErrorCode: entry.queryErrorCode } : {}),
  }));
  const strictReq = request({ binaryPath: receipt.binaryPath! }), fixture = strictDependencies(censusRows, []);
  const fresh = observeNativeGlobalCensus(strictReq, fixture.dependencies);
  assert.equal(fresh.state, "UNKNOWN");
  assert.equal(fresh.receipt.value.failureCode, "PROCESS_NOT_FOUND");
  assert.deepEqual(fresh.receipt.value.selectedRows.filter((entry) => entry.resolutionOutcome === "not_found").map((entry) => entry.pid), [11812, 19696]);
  assert.deepEqual(fixture.counts, { census: 1, resolution: 1 });
});

test("a positively observed pinned image always vetoes, including malformed identity and later clean resolution", () => {
  for (const pinned of [row({ executablePath: binaryPath }), row({ executablePath: "c:\\patternwork\\BIN\\CODEX.EXE", creationIdentity: undefined })]) {
    const req = request(), fixture = strictDependencies([pinned, { ...pathless(), pid: 422 }], [row({ pid: 422 })]);
    assert.throws(() => observeNativeGlobalCensus(req, fixture.dependencies), (error) => {
      assert.ok(error instanceof NativeGlobalPinnedImageError);
      assert.equal(error.code, NATIVE_PROCESS_ACTIVE);
      assert.equal(error.observation.state, "PINNED_IMAGE_OBSERVED");
      assert.equal(error.observation.strictCensus.failureCode, NATIVE_PROCESS_ACTIVE);
      assert.equal(error.observation.pinnedImageAbsentAtCensus, false);
      assert.ok(error.observation.receipt.value.selectedRows.some((entry) => entry.executablePath?.toLowerCase() === binaryPath.toLowerCase()));
      return true;
    });
    assert.deepEqual(fixture.counts, { census: 1, resolution: 1 });
  }
});

test("positive paths survive malformed receipt fields and return/file disagreement as blocking pinned evidence", () => {
  for (const mutate of [
    (value: Record<string, unknown>) => { value.phase = "wrong_phase"; },
    (value: Record<string, unknown>) => { value.unexpected = true; },
    (value: Record<string, unknown>) => { value.acquisition = { outcome: "malformed" }; },
  ]) {
    const req = request(), value = baseReceipt(req) as unknown as Record<string, unknown>;
    value.status = "FAIL"; value.failureCode = NATIVE_PROCESS_ACTIVE;
    value.selectedRows = [{ source: "census", executablePath: binaryPath, queryOutcome: "available" }];
    mutate(value);
    const error = evidenceFailure(() => observeNativeGlobalCensus(req, recorded(req, value, { error: active() })));
    assert.equal(error.pinnedImageObserved, true);
    assert.equal(error.receiptPin?.sha256, sha(readFileSync(req.receiptPath)));
  }
  const req = request(), clean = baseReceipt(req), returned = structuredClone(clean);
  returned.selectedRows = [{ source: "census", executablePath: binaryPath, queryOutcome: "available" }];
  assert.equal(evidenceFailure(() => observeNativeGlobalCensus(req, recorded(req, clean, { returned }))).pinnedImageObserved, true);
});

test("all process-identification UNKNOWN families remain explicit failed strict censuses", () => {
  const cases: Array<{ initial: unknown[]; resolved?: unknown[]; code: string }> = [
    { initial: [pathless()], resolved: [], code: "PROCESS_NOT_FOUND" },
    { initial: [pathless()], resolved: [row({ creationIdentity: "20261210101531.123456-300" })], code: "PROCESS_IDENTITY_CHANGED" },
    { initial: [pathless()], resolved: [pathless()], code: "PROCESS_PATH_NOT_RETURNED" },
    { initial: [pathless()], resolved: [row({ executablePath: null, pathQueryOutcome: "unavailable", pathQueryErrorCode: "ACCESS_DENIED" })], code: "PROCESS_PATH_UNRESOLVED" },
    { initial: [row({ executablePath: null, pathQueryOutcome: "unavailable", creationIdentity: undefined })], code: "PROCESS_IDENTITY_MISSING" },
  ];
  for (const entry of cases) {
    const req = request(), fixture = strictDependencies(entry.initial, entry.resolved);
    const observed = observeNativeGlobalCensus(req, fixture.dependencies);
    assert.equal(observed.state, "UNKNOWN");
    assert.equal(observed.strictCensus.status, "FAIL");
    assert.equal(observed.strictCensus.failureCode, entry.code);
    assert.equal(observed.pinnedImageAbsentAtCensus, false);
    assert.equal(fixture.counts.census, 1);
    assert.equal(fixture.counts.resolution, entry.resolved ? 1 : 0);
  }
});

test("bounded CIM query/timeout outcomes are UNKNOWN only with their matching structured evidence", () => {
  for (const code of ["CENSUS_TIMEOUT", "CIM_QUERY_FAILED", "RESOLUTION_TIMEOUT", "CIM_RESOLUTION_FAILED"] as const) {
    const req = request(), value = baseReceipt(req), acquisition = code === "CENSUS_TIMEOUT" || code === "CIM_QUERY_FAILED";
    value.status = "FAIL"; value.failureCode = code;
    if (acquisition) {
      value.acquisition = { outcome: "failed", errorCode: code };
      value.resolution = { outcome: "not_run", candidateCount: 0 };
      value.censusRowCount = null;
    } else {
      value.resolution = { outcome: "failed", candidateCount: 1, errorCode: code };
      value.censusRowCount = 1;
      value.selectedRows = [{ source: "census", pid: 421, name: "codex.exe", parentPid: 99, creationIdentity: identity, executablePath: null, queryOutcome: "unavailable" }];
    }
    assert.equal(observeNativeGlobalCensus(req, recorded(req, value, { error: unavailable() })).state, "UNKNOWN");
  }
  const req = request(), fixture = strictDependencies([pathless()], () => { throw Object.assign(new Error("sensitive text"), { code: "ETIMEDOUT" }); });
  assert.equal(observeNativeGlobalCensus(req, fixture.dependencies).strictCensus.failureCode, "RESOLUTION_TIMEOUT");
  assert.deepEqual(fixture.counts, { census: 1, resolution: 1 });
});

test("generic acquisition/resolution exceptions and malformed, scope, persistence or invalid-request failures never become UNKNOWN", () => {
  const codes = ["ACQUISITION_FAILED", "RESOLUTION_FAILED", "INVALID_REQUEST", "INVALID_CENSUS", "CENSUS_OUTPUT_INVALID", "CENSUS_OUTPUT_LIMIT", "RESOLUTION_OUTPUT_INVALID", "RESOLUTION_OUTPUT_UNBOUND", "RESOLUTION_SCOPE_EXCEEDED", "RECEIPT_PERSIST_FAILED"] as const;
  for (const code of codes) {
    const req = request(), value = baseReceipt(req);
    value.status = "FAIL"; value.failureCode = code;
    value.acquisition = { outcome: "failed", errorCode: code }; value.censusRowCount = null;
    value.resolution = { outcome: "not_run", candidateCount: 0 };
    evidenceFailure(() => observeNativeGlobalCensus(req, recorded(req, value, { error: unavailable() })), "failure_is_not_qualified_global_unknown");
  }
});

test("missing, incomplete, malformed, noncanonical and unbound receipts are evidence failures", () => {
  const missing = request();
  evidenceFailure(() => observeNativeGlobalCensus(missing, { collect() { throw unavailable(); } }), "receipt_read_or_parse_failed");
  for (const mutate of [
    (value: Record<string, unknown>) => { value.status = "IN_PROGRESS"; },
    (value: Record<string, unknown>) => { value.binaryPath = otherPath; },
    (value: Record<string, unknown>) => { value.phase = "another_phase"; },
    (value: Record<string, unknown>) => { value.timestamp = "not-a-time"; },
    (value: Record<string, unknown>) => { value.censusRowCount = null; },
    (value: Record<string, unknown>) => { value.resolution = { outcome: "complete", candidateCount: 0 }; },
  ]) {
    const req = request(), value = baseReceipt(req) as unknown as Record<string, unknown>; mutate(value);
    evidenceFailure(() => observeNativeGlobalCensus(req, recorded(req, value)));
  }
  for (const raw of [Buffer.from("{\"schema\":"), Buffer.from("{\"status\":\"PASS\",\"status\":\"FAIL\"}\n"), Buffer.from("{}")]) {
    const req = request(); evidenceFailure(() => observeNativeGlobalCensus(req, recorded(req, {}, {}, raw)));
  }
});

test("collector return/error and durable receipt must agree; programming exceptions stay evidence failures", () => {
  for (const outcome of [{ error: unavailable() }, { error: active() }, { error: new TypeError("programming error") }, { error: { code: NATIVE_PROCESS_CENSUS_UNAVAILABLE } }, { error: undefined }, { returned: undefined }, { returned: {} }]) {
    const req = request(), value = baseReceipt(req);
    evidenceFailure(() => observeNativeGlobalCensus(req, recorded(req, value, outcome)));
  }
  const req = request(), value = baseReceipt(req);
  value.status = "FAIL"; value.failureCode = "CENSUS_TIMEOUT"; value.acquisition = { outcome: "failed", errorCode: "CENSUS_TIMEOUT" };
  value.resolution = { outcome: "not_run", candidateCount: 0 }; value.censusRowCount = null;
  evidenceFailure(() => observeNativeGlobalCensus(req, recorded(req, value)), "collector_return_receipt_inconsistent");
  const programmingReq = request(), programmingValue = { ...value, phase: programmingReq.phase };
  evidenceFailure(() => observeNativeGlobalCensus(programmingReq, recorded(programmingReq, programmingValue, { error: new TypeError("do not swallow me") })), "unexpected_collector_exception");
});

test("complete UNKNOWN bytes require the exact successful finalization witness", () => {
  for (const finalization of [false, {}, { path: "wrong", sha256: "0".repeat(64) }, { sha256: "0".repeat(64) }, { path: "wrong", sha256: "0".repeat(64), extra: true }]) {
    const req = request(), value = baseReceipt(req);
    value.status = "FAIL"; value.failureCode = "CENSUS_TIMEOUT";
    value.acquisition = { outcome: "failed", errorCode: "CENSUS_TIMEOUT" }; value.censusRowCount = null;
    value.resolution = { outcome: "not_run", candidateCount: 0 };
    const error = evidenceFailure(() => observeNativeGlobalCensus(req, recorded(req, value, { error: unavailable(), finalization })), "collector_finalization_witness_missing_or_mismatched");
    assert.equal(error.receiptPin?.sha256, sha(readFileSync(req.receiptPath)));
  }
  const req = request(), value = baseReceipt(req);
  value.status = "FAIL"; value.failureCode = "CENSUS_TIMEOUT";
  value.acquisition = { outcome: "failed", errorCode: "CENSUS_TIMEOUT" }; value.censusRowCount = null;
  value.resolution = { outcome: "not_run", candidateCount: 0 };
  evidenceFailure(() => observeNativeGlobalCensus(req, recorded(req, value, { error: unavailable(), finalization: { path: req.receiptPath, sha256: "0".repeat(64) } })), "collector_finalization_witness_missing_or_mismatched");
  const positiveReq = request(), positive = baseReceipt(positiveReq);
  positive.status = "FAIL"; positive.failureCode = NATIVE_PROCESS_ACTIVE;
  positive.censusRowCount = 1;
  positive.selectedRows = [{ source: "census", executablePath: binaryPath, queryOutcome: "available", identityValidation: "invalid" }];
  assert.equal(evidenceFailure(() => observeNativeGlobalCensus(positiveReq, recorded(positiveReq, positive, { error: active(), finalization: false })), "collector_finalization_witness_missing_or_mismatched").pinnedImageObserved, true);
});

test("the actual strict fsync and close failure channels cannot be swallowed as UNKNOWN", () => {
  for (const boundary of ["fsync", "close"] as const) {
    const req = request(); let collectorError: unknown, acquisitionCount = 0;
    const originalFsync = fs.fsyncSync, originalClose = fs.closeSync;
    let flushes = 0;
    const method = boundary === "fsync"
      ? test.mock.method(fs, "fsyncSync", (fd: number) => { flushes++; if (flushes === 2) throw new Error("simulated final fsync failure"); originalFsync(fd); })
      : test.mock.method(fs, "closeSync", (fd: number) => { originalClose(fd); throw new Error("simulated reported close failure"); });
    syncBuiltinESMExports();
    const error = evidenceFailure(() => observeNativeGlobalCensus(req, {
      collect(requestValue) {
        try {
          return assertNoNativeProcess(requestValue, { acquireCensus() { acquisitionCount++; return [pathless()]; }, resolveImages() { return []; } });
        } catch (caught) {
          collectorError = caught;
          throw caught;
        } finally {
          method.mock.restore();
          syncBuiltinESMExports();
        }
      },
    }), "collector_finalization_witness_missing_or_mismatched");
    assert.equal(acquisitionCount, 1);
    assert.equal((collectorError as { code?: string }).code, NATIVE_PROCESS_CENSUS_UNAVAILABLE);
    assert.equal((collectorError as { receiptFinalization?: unknown }).receiptFinalization, undefined);
    assert.equal(JSON.parse(readFileSync(req.receiptPath, "utf8")).failureCode, "PROCESS_NOT_FOUND", "Final-looking UNKNOWN bytes alone are insufficient.");
    assert.equal(error.receiptPin?.sha256, sha(readFileSync(req.receiptPath)));
  }
});

test("a failed receipt read and a pre-existing receipt block without another acquisition", () => {
  const req = request(), value = baseReceipt(req); let collections = 0;
  evidenceFailure(() => observeNativeGlobalCensus(req, {
    collect() { collections++; return value; }, readReceipt() { throw new Error("read failed"); },
  }), "receipt_read_or_parse_failed");
  assert.equal(collections, 1);
  writeFileSync(req.receiptPath, encode(value), { flag: "wx" });
  evidenceFailure(() => observeNativeGlobalCensus(req, { collect() { collections++; return value; } }), "receipt_not_proved_absent_before_collection");
  assert.equal(collections, 1);
  const staleReq = request(), stale = baseReceipt(staleReq);
  stale.status = "FAIL"; stale.failureCode = "CENSUS_TIMEOUT";
  stale.acquisition = { outcome: "failed", errorCode: "CENSUS_TIMEOUT" }; stale.censusRowCount = null;
  stale.resolution = { outcome: "not_run", candidateCount: 0 };
  writeFileSync(staleReq.receiptPath, encode(stale), { flag: "wx" });
  evidenceFailure(() => observeNativeGlobalCensus(staleReq, { collect() { collections++; throw unavailable(); } }), "receipt_not_proved_absent_before_collection");
  assert.equal(collections, 1, "A stale completed UNKNOWN cannot stand in for a newly reserved receipt.");
});

test("unbound resolution evidence and unsupported absence claims fail", () => {
  const req = request(), value = baseReceipt(req);
  value.resolution = { outcome: "complete", candidateCount: 1 };
  value.selectedRows = [{ source: "resolution", pid: 999, executablePath: otherPath, queryOutcome: "available", resolutionOutcome: "resolved" }];
  evidenceFailure(() => observeNativeGlobalCensus(req, recorded(req, value)), "absence_not_established");
  const unresolvedReq = request(), unresolved = baseReceipt(unresolvedReq);
  unresolved.selectedRows = [{ source: "census", pid: 421, executablePath: null, queryOutcome: "unavailable" }];
  evidenceFailure(() => observeNativeGlobalCensus(unresolvedReq, recorded(unresolvedReq, unresolved)), "absence_not_established");
  const inconsistentReq = request(), inconsistent = baseReceipt(inconsistentReq);
  inconsistent.status = "FAIL"; inconsistent.failureCode = "PROCESS_NOT_FOUND";
  inconsistent.censusRowCount = 1; inconsistent.resolution = { outcome: "complete", candidateCount: 1 };
  inconsistent.selectedRows = [
    { source: "census", pid: 421, executablePath: null, queryOutcome: "unavailable" },
    { source: "resolution", pid: 421, executablePath: otherPath, queryOutcome: "available", resolutionOutcome: "resolved", resolutionErrorCode: "PROCESS_NOT_FOUND" },
  ];
  evidenceFailure(() => observeNativeGlobalCensus(inconsistentReq, recorded(inconsistentReq, inconsistent, { error: unavailable() })), "malformed_or_unbound_receipt");
});

test("invalid requests fail before collection, with no PID or parent exemption", () => {
  let collections = 0;
  for (const overrides of [{ binaryPath: "\\Tools\\codex.exe" }, { phase: "bad phase" }, { receiptPath: "" }]) {
    evidenceFailure(() => observeNativeGlobalCensus(request(overrides), { collect() { collections++; throw new Error("must not run"); } }), "invalid_request");
  }
  assert.equal(collections, 0);
});
