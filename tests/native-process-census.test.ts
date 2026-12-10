import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  assertNoNativeProcess,
  NATIVE_PROCESS_ACTIVE,
  NATIVE_PROCESS_CENSUS_UNAVAILABLE,
  type NativeProcessCensusDependencies,
  type NativeProcessCensusReceipt,
  type NativeProcessCensusRequest,
  type NativeProcessCensusRow,
} from "../scripts/report-dev/native-process-census.ts";

const binaryPath = "C:\\Patternwork\\bin\\codex.exe";
const otherPath = "C:\\Tools\\other\\codex.exe";
const identity = "20261210101530.123456-300";
const receiptPaths = new Set<string>();

function request(phase = "offline_test"): NativeProcessCensusRequest {
  const receiptPath = path.resolve(process.cwd(), ".codex-temp", `v121-census-test-${randomUUID()}.txt`);
  receiptPaths.add(receiptPath);
  return { binaryPath, phase, receiptPath };
}

function row(overrides: Partial<NativeProcessCensusRow> = {}): NativeProcessCensusRow {
  return {
    pid: 421,
    name: "codex.exe",
    parentPid: 99,
    creationIdentity: identity,
    executablePath: otherPath,
    pathQueryOutcome: "available",
    ...overrides,
  };
}

function noResolution(acquireCensus: () => unknown): NativeProcessCensusDependencies {
  return { acquireCensus };
}

function assertFailure(run: () => unknown, expectedCode: string): void {
  assert.throws(run, (error: unknown) => {
    assert.equal((error as { code?: string }).code, expectedCode);
    return true;
  });
}

function readReceipt(requestValue: NativeProcessCensusRequest): NativeProcessCensusReceipt {
  return JSON.parse(readFileSync(requestValue.receiptPath, "utf8")) as NativeProcessCensusReceipt;
}

test.afterEach(() => {
  for (const receiptPath of receiptPaths) rmSync(receiptPath, { force: true });
  receiptPaths.clear();
});

test("empty and unrelated complete censuses pass through the exported guard", () => {
  const emptyRequest = request();
  const empty = assertNoNativeProcess(emptyRequest, noResolution(() => []));
  assert.equal(empty.status, "PASS");
  assert.equal(empty.censusRowCount, 0);
  assert.equal(readReceipt(emptyRequest).status, "PASS");

  const unrelatedRequest = request();
  const unrelated = assertNoNativeProcess(unrelatedRequest, noResolution(() => [
    row({ pid: 422, name: "editor.exe", executablePath: "C:\\Program Files\\Editor\\editor.exe" }),
    row({ pid: undefined, name: "system.exe", parentPid: undefined, creationIdentity: undefined, executablePath: null, pathQueryOutcome: "unavailable", pathQueryErrorCode: "PROCESS_PATH_NOT_RETURNED" }),
  ]));
  assert.equal(unrelated.status, "PASS");
  assert.equal(unrelated.selectedRows.length, 0);
  assert.equal(unrelated.censusRowCount, 2);
  assert.equal(readReceipt(unrelatedRequest).binaryPath, binaryPath);
});

test("a pinned full image fails, including Windows path case variation", () => {
  for (const observedPath of [binaryPath, "c:\\patternwork\\BIN\\CODEX.EXE"]) {
    const requestValue = request();
    assertFailure(() => assertNoNativeProcess(requestValue, noResolution(() => [row({ executablePath: observedPath })])), NATIVE_PROCESS_ACTIVE);
    const receipt = readReceipt(requestValue);
    assert.equal(receipt.status, "FAIL");
    assert.equal(receipt.failureCode, NATIVE_PROCESS_ACTIVE);
    assert.equal(receipt.selectedRows[0]?.executablePath?.toLowerCase(), observedPath.toLowerCase());
  }

  const malformedPinnedRequest = request();
  assertFailure(() => assertNoNativeProcess(malformedPinnedRequest, noResolution(() => [row({ executablePath: binaryPath, creationIdentity: "missing" })])), NATIVE_PROCESS_ACTIVE);
  const malformedPinnedReceipt = readReceipt(malformedPinnedRequest);
  assert.equal(malformedPinnedReceipt.selectedRows[0]?.identityValidation, "invalid");
  assert.equal(malformedPinnedReceipt.selectedRows[0]?.executablePath?.toLowerCase(), binaryPath.toLowerCase());
});

test("pathless same-name rows fail without a bound resolution and preserve safe query errors", () => {
  const pathless = row({ executablePath: null, pathQueryOutcome: "unavailable", pathQueryErrorCode: "PROCESS_PATH_NOT_RETURNED" });
  const noResolverRequest = request();
  assertFailure(() => assertNoNativeProcess(noResolverRequest, noResolution(() => [pathless])), NATIVE_PROCESS_CENSUS_UNAVAILABLE);
  assert.equal(readReceipt(noResolverRequest).selectedRows[0]?.queryErrorCode, "PROCESS_PATH_NOT_RETURNED");

  const accessDeniedRequest = request();
  const dependencies: NativeProcessCensusDependencies = {
    acquireCensus: () => [pathless],
    resolveImages: (candidates) => candidates.map((candidate) => ({ ...candidate })),
  };
  assertFailure(() => assertNoNativeProcess(accessDeniedRequest, dependencies), NATIVE_PROCESS_CENSUS_UNAVAILABLE);
  const receipt = readReceipt(accessDeniedRequest);
  assert.equal(receipt.resolution.outcome, "complete");
  assert.equal(receipt.selectedRows.at(-1)?.resolutionOutcome, "unavailable");
});

test("one exact identity-bound path resolution may prove a different full image", () => {
  const initial = row({ executablePath: null, pathQueryOutcome: "unavailable", pathQueryErrorCode: "PROCESS_PATH_NOT_RETURNED" });
  const requestValue = request("provider_postflight");
  let resolverCalls = 0;
  const result = assertNoNativeProcess(requestValue, {
    acquireCensus: () => [initial],
    resolveImages: (candidates) => {
      resolverCalls += 1;
      assert.deepEqual(candidates, [initial]);
      return candidates.map((candidate) => ({ ...candidate, executablePath: otherPath, pathQueryOutcome: "available", pathQueryErrorCode: undefined }));
    },
  });
  assert.equal(resolverCalls, 1);
  assert.equal(result.status, "PASS");
  assert.equal(result.phase, "provider_postflight");
  assert.deepEqual(result.selectedRows.map((selected) => selected.resolutionOutcome), [undefined, "resolved"]);
  assert.equal(readReceipt(requestValue).status, "PASS");
});

test("an identity-bound resolution to the pinned image remains active", () => {
  const initial = row({ executablePath: null, pathQueryOutcome: "unavailable" });
  const requestValue = request();
  assertFailure(() => assertNoNativeProcess(requestValue, {
    acquireCensus: () => [initial],
    resolveImages: (candidates) => candidates.map((candidate) => ({ ...candidate, executablePath: "c:\\patternwork\\bin\\codex.exe", pathQueryOutcome: "available", pathQueryErrorCode: undefined })),
  }), NATIVE_PROCESS_ACTIVE);
  assert.equal(readReceipt(requestValue).failureCode, NATIVE_PROCESS_ACTIVE);
});

test("incomplete or device paths cannot prove a different full image", () => {
  const malformedPaths = ["\\Patternwork\\bin\\codex.exe", "/Patternwork/bin/codex.exe", "C:Patternwork\\bin\\codex.exe", "\\\\server", "\\\\?\\C:\\Patternwork\\bin\\codex.exe", "\\\\.\\C:\\Patternwork\\bin\\codex.exe"];
  for (const executablePath of malformedPaths) {
    const acquisitionRequest = request();
    assertFailure(() => assertNoNativeProcess(acquisitionRequest, noResolution(() => [row({ executablePath })])), NATIVE_PROCESS_CENSUS_UNAVAILABLE);
    assert.equal(readReceipt(acquisitionRequest).status, "FAIL");
    const resolutionRequest = request();
    const initial = row({ executablePath: null, pathQueryOutcome: "unavailable" });
    assertFailure(() => assertNoNativeProcess(resolutionRequest, {
      acquireCensus: () => [initial],
      resolveImages: (candidates) => candidates.map((candidate) => ({ ...candidate, executablePath, pathQueryOutcome: "available" })),
    }), NATIVE_PROCESS_CENSUS_UNAVAILABLE);
    assert.equal(readReceipt(resolutionRequest).status, "FAIL");
  }
});

test("fully qualified drive and UNC image paths retain their ordinary behavior", () => {
  for (const executablePath of ["C:/Tools/other/codex.exe", "\\\\server\\share\\tools\\codex.exe"]) {
    const requestValue = request();
    assert.equal(assertNoNativeProcess(requestValue, noResolution(() => [row({ executablePath })])).status, "PASS");
  }
  const uncPinned = "\\\\server\\share\\tools\\codex.exe";
  const requestValue = { ...request(), binaryPath: uncPinned };
  assertFailure(() => assertNoNativeProcess(requestValue, noResolution(() => [row({ executablePath: uncPinned })])), NATIVE_PROCESS_ACTIVE);
});

test("changed creation identity, reused PID, and missing rows cannot be treated as harmless exits", () => {
  const initial = row({ executablePath: null, pathQueryOutcome: "unavailable" });
  const changedCreationRequest = request();
  assertFailure(() => assertNoNativeProcess(changedCreationRequest, {
    acquireCensus: () => [initial],
    resolveImages: (candidates) => candidates.map((candidate) => ({ ...candidate, creationIdentity: "20261210101531.123456-300" })),
  }), NATIVE_PROCESS_CENSUS_UNAVAILABLE);
  assert.equal(readReceipt(changedCreationRequest).selectedRows.at(-1)?.resolutionErrorCode, "PROCESS_IDENTITY_CHANGED");

  const missingIdentityRequest = request();
  const missingIdentity = { ...row({ executablePath: null, pathQueryOutcome: "unavailable" }), creationIdentity: undefined };
  assertFailure(() => assertNoNativeProcess(missingIdentityRequest, noResolution(() => [missingIdentity])), NATIVE_PROCESS_CENSUS_UNAVAILABLE);
  assert.equal(readReceipt(missingIdentityRequest).resolution.errorCode, "PROCESS_IDENTITY_MISSING");
  assert.equal(readReceipt(missingIdentityRequest).selectedRows[0]?.identityValidation, "invalid");

  const disappearedRequest = request();
  assertFailure(() => assertNoNativeProcess(disappearedRequest, {
    acquireCensus: () => [initial],
    resolveImages: () => [],
  }), NATIVE_PROCESS_CENSUS_UNAVAILABLE);
  assert.equal(readReceipt(disappearedRequest).selectedRows.at(-1)?.resolutionOutcome, "not_found");
});

test("malformed, truncated, invalid, timed-out, and failed collection or resolution stays unavailable", () => {
  const malformedRequest = request();
  assertFailure(() => assertNoNativeProcess(malformedRequest, noResolution(() => ({ rows: [] }))), NATIVE_PROCESS_CENSUS_UNAVAILABLE);
  assert.equal(readReceipt(malformedRequest).acquisition.errorCode, "INVALID_CENSUS");

  const truncatedRequest = request();
  assertFailure(() => assertNoNativeProcess(truncatedRequest, noResolution(() => "{\"rows\":")), NATIVE_PROCESS_CENSUS_UNAVAILABLE);
  assert.equal(readReceipt(truncatedRequest).acquisition.errorCode, "INVALID_CENSUS");

  const invalidPidRequest = request();
  assertFailure(() => assertNoNativeProcess(invalidPidRequest, noResolution(() => [row({ pid: 0, executablePath: null, pathQueryOutcome: "unavailable" })])), NATIVE_PROCESS_CENSUS_UNAVAILABLE);
  assert.equal(readReceipt(invalidPidRequest).resolution.errorCode, "INVALID_CENSUS");

  const timedOutCollectionRequest = request();
  const collectionTimeout = Object.assign(new Error("sensitive detail is intentionally omitted"), { code: "ETIMEDOUT" });
  assertFailure(() => assertNoNativeProcess(timedOutCollectionRequest, noResolution(() => { throw collectionTimeout; })), NATIVE_PROCESS_CENSUS_UNAVAILABLE);
  assert.equal(readReceipt(timedOutCollectionRequest).acquisition.errorCode, "CENSUS_TIMEOUT");
  assert.ok(!JSON.stringify(readReceipt(timedOutCollectionRequest)).includes("sensitive detail"));

  const unresolved = row({ executablePath: null, pathQueryOutcome: "unavailable" });
  const timedOutResolutionRequest = request();
  const resolutionTimeout = Object.assign(new Error("do not record this text"), { code: "ETIMEDOUT" });
  assertFailure(() => assertNoNativeProcess(timedOutResolutionRequest, {
    acquireCensus: () => [unresolved],
    resolveImages: () => { throw resolutionTimeout; },
  }), NATIVE_PROCESS_CENSUS_UNAVAILABLE);
  assert.equal(readReceipt(timedOutResolutionRequest).resolution.errorCode, "RESOLUTION_TIMEOUT");
  assert.ok(!JSON.stringify(readReceipt(timedOutResolutionRequest)).includes("do not record this text"));
});

test("a later clean resolver result cannot erase positive pinned-path evidence", () => {
  const initialPinned = row({ pid: 421, executablePath: binaryPath });
  const ambiguous = row({ pid: 422, executablePath: null, pathQueryOutcome: "unavailable" });
  const requestValue = request();
  let resolverCalls = 0;
  assertFailure(() => assertNoNativeProcess(requestValue, {
    acquireCensus: () => [initialPinned, ambiguous],
    resolveImages: (candidates) => {
      resolverCalls += 1;
      return candidates.map((candidate) => ({ ...candidate, executablePath: otherPath, pathQueryOutcome: "available", pathQueryErrorCode: undefined }));
    },
  }), NATIVE_PROCESS_ACTIVE);
  assert.equal(resolverCalls, 1);
  assert.equal(readReceipt(requestValue).failureCode, NATIVE_PROCESS_ACTIVE);
});

test("unbound resolution rows and persistence failures fail closed before any pass", () => {
  const initial = row({ executablePath: null, pathQueryOutcome: "unavailable" });
  const unboundRequest = request();
  assertFailure(() => assertNoNativeProcess(unboundRequest, {
    acquireCensus: () => [initial],
    resolveImages: () => [row({ pid: 999, name: "other.exe" })],
  }), NATIVE_PROCESS_CENSUS_UNAVAILABLE);
  assert.equal(readReceipt(unboundRequest).resolution.errorCode, "RESOLUTION_OUTPUT_UNBOUND");

  const blockedRequest = request();
  const missingDirectoryPath = path.join(process.cwd(), ".codex-temp", `v121-census-test-missing-${randomUUID()}`, "receipt.txt");
  receiptPaths.add(missingDirectoryPath);
  let acquisitionCalls = 0;
  assertFailure(() => assertNoNativeProcess({ ...blockedRequest, receiptPath: missingDirectoryPath }, {
    acquireCensus: () => { acquisitionCalls += 1; return []; },
  }), NATIVE_PROCESS_CENSUS_UNAVAILABLE);
  assert.equal(acquisitionCalls, 0);
});
