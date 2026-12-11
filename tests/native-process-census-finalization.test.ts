import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import test, { mock } from "node:test";
import {
  assertNoNativeProcess,
  NATIVE_PROCESS_ACTIVE,
  NATIVE_PROCESS_CENSUS_UNAVAILABLE,
  type NativeProcessCensusReceiptFinalization,
  type NativeProcessCensusRequest,
  type NativeProcessCensusRow,
} from "../scripts/report-dev/native-process-census.ts";

const paths = new Set<string>();
const binaryPath = "C:\\Patternwork\\bin\\codex.exe";
const originalFsync = fs.fsyncSync;
const originalClose = fs.closeSync;

function request(): NativeProcessCensusRequest {
  const receiptPath = path.resolve(".codex-temp", `v132-finalization-test-${randomUUID()}.json`);
  paths.add(receiptPath);
  return { receiptPath, binaryPath, phase: "finalization_test" };
}

function pathlessRow(): NativeProcessCensusRow {
  return {
    pid: 421, name: "codex.exe", parentPid: 99,
    creationIdentity: "20261210101530.123456-300",
    executablePath: null, pathQueryOutcome: "unavailable",
    pathQueryErrorCode: "PROCESS_PATH_NOT_RETURNED",
  };
}

type CensusError = Error & { code: string; receiptFinalization?: NativeProcessCensusReceiptFinalization };

function failure(run: () => unknown, code: string = NATIVE_PROCESS_CENSUS_UNAVAILABLE): CensusError {
  let observed: CensusError | undefined;
  assert.throws(run, (error: unknown) => {
    observed = error as CensusError;
    assert.equal(observed.code, code);
    return true;
  });
  return observed!;
}

function recordedBytes(req: NativeProcessCensusRequest): Buffer {
  return fs.readFileSync(req.receiptPath);
}

test.afterEach(() => {
  mock.restoreAll();
  syncBuiltinESMExports();
  for (const p of paths) fs.rmSync(p, { force: true });
  paths.clear();
});

test("a completed UNKNOWN failure carries the exact flushed and closed receipt binding", () => {
  const req = request();
  let acquisitions = 0, resolutions = 0;
  const error = failure(() => assertNoNativeProcess(req, {
    acquireCensus: () => { acquisitions++; return [pathlessRow()]; },
    resolveImages: () => { resolutions++; return []; },
  }));
  const bytes = recordedBytes(req);
  assert.deepEqual(error.receiptFinalization, {
    path: req.receiptPath, sha256: createHash("sha256").update(bytes).digest("hex"),
  });
  assert.equal(JSON.parse(bytes.toString("utf8")).failureCode, "PROCESS_NOT_FOUND");
  assert.equal(JSON.parse(bytes.toString("utf8")).status, "FAIL");
  assert.deepEqual([acquisitions, resolutions], [1, 1]);
});

test("a completed positive-image veto carries its receipt without changing the strict verdict", () => {
  const req = request();
  const error = failure(() => assertNoNativeProcess(req, {
    acquireCensus: () => [{ ...pathlessRow(), executablePath: binaryPath, pathQueryOutcome: "available" }],
  }), NATIVE_PROCESS_ACTIVE);
  assert.equal(error.receiptFinalization?.sha256, createHash("sha256").update(recordedBytes(req)).digest("hex"));
  assert.equal(JSON.parse(recordedBytes(req).toString("utf8")).failureCode, NATIVE_PROCESS_ACTIVE);
});

test("readable final bytes after final fsync failure have no completion witness", () => {
  const req = request();
  let syncs = 0;
  mock.method(fs, "fsyncSync", (fd: number) => {
    syncs++;
    if (syncs === 2) throw Object.assign(new Error("injected final fsync failure"), { code: "EIO" });
    originalFsync(fd);
  });
  syncBuiltinESMExports();
  const error = failure(() => assertNoNativeProcess(req, {
    acquireCensus: () => [pathlessRow()], resolveImages: () => [],
  }));
  assert.equal(syncs, 2);
  assert.equal(error.receiptFinalization, undefined);
  assert.equal(JSON.parse(recordedBytes(req).toString("utf8")).failureCode, "PROCESS_NOT_FOUND");
});

test("readable final bytes after close failure have no completion witness", () => {
  const req = request();
  let closes = 0;
  mock.method(fs, "closeSync", (fd: number) => {
    closes++;
    originalClose(fd);
    throw Object.assign(new Error("injected final close failure"), { code: "EIO" });
  });
  syncBuiltinESMExports();
  const error = failure(() => assertNoNativeProcess(req, {
    acquireCensus: () => [pathlessRow()], resolveImages: () => [],
  }));
  mock.restoreAll();
  syncBuiltinESMExports();
  assert.equal(closes, 1);
  assert.equal(error.receiptFinalization, undefined);
  assert.equal(JSON.parse(recordedBytes(req).toString("utf8")).failureCode, "PROCESS_NOT_FOUND");
});

test("a preexisting complete receipt cannot acquire a new finalization witness", () => {
  const req = request();
  failure(() => assertNoNativeProcess(req, {
    acquireCensus: () => [pathlessRow()], resolveImages: () => [],
  }));
  const before = recordedBytes(req);
  let acquisitions = 0;
  const error = failure(() => assertNoNativeProcess(req, {
    acquireCensus: () => { acquisitions++; return []; },
  }));
  assert.equal(acquisitions, 0);
  assert.equal(error.receiptFinalization, undefined);
  assert.deepEqual(recordedBytes(req), before);
});

test("successful strict return preserves the existing receipt schema", () => {
  const req = request();
  const result = assertNoNativeProcess(req, { acquireCensus: () => [] });
  assert.equal(result.status, "PASS");
  assert.equal(result.schema, "native-process-census-receipt/1");
  assert.deepEqual(JSON.parse(recordedBytes(req).toString("utf8")), result);
  assert.equal("receiptFinalization" in result, false);
});
