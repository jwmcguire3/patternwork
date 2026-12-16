import test from "node:test";
import assert from "node:assert/strict";
import { checkCallback } from "../../scripts/verify-report-callback.mjs";

test("callback lookup uses only an exact digest and does not infer delivery from missing events", async () => {
  const digest = "1".repeat(64);
  let calls = 0;
  const query = row => ({ async $queryRaw(sql, ...args) {
    calls++;
    assert.deepEqual(args, [digest]);
    assert.match(sql.join("?"), /encode\(sha256/);
    return [row];
  } });
  await assert.rejects(checkCallback(query({}), "raw-id"), /digest/);
  assert.equal(calls, 0);
  assert.equal(await checkCallback(query({ delivered: null, failed: null }), digest), "no matching event within 24 hours");
  assert.equal(await checkCallback(query({ delivered: true, failed: false }), digest), "delivery recorded");
  assert.equal(await checkCallback(query({ delivered: true, failed: true }), digest), "failure recorded");
});
