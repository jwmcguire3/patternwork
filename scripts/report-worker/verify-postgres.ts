import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const TEST_DATABASE = "patternwork_worker_test";

function requireIsolatedDatabase(): void {
  if (!process.argv.includes("--isolated-test")) {
    throw new Error("Refusing to run without the explicit --isolated-test flag.");
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL must point to the isolated test database.");
  let databaseName = "";
  try {
    databaseName = decodeURIComponent(new URL(connectionString).pathname.replace(/^\//, ""));
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL.");
  }
  if (databaseName !== TEST_DATABASE) {
    throw new Error(`Refusing database '${databaseName}'; expected '${TEST_DATABASE}'.`);
  }
}

function unique(prefix: string): string {
  return `${prefix}_${randomUUID().replaceAll("-", "")}`;
}

async function main(): Promise<void> {
  requireIsolatedDatabase();
  const [{ prisma }, { createReportAttemptWithClient }, worker] = await Promise.all([
    import("../../lib/prisma.ts"),
    import("../../lib/server/reports/attempts.ts"),
    import("../../lib/server/reports/background-worker.ts"),
  ]);
  const { claimNextReportJob, renewReportJob, runClaimedReportJob } = worker;

  async function seedAttempt(background = true) {
    const suffix = randomUUID().replaceAll("-", "");
    const sessionId = unique("worker_session");
    const sourceReleaseId = unique("worker_release");
    const snapshotDbId = unique("worker_snapshot_db");
    const snapshotId = unique("worker_snapshot");
    const timestamp = new Date();
    await prisma.patternworkV31SourceRelease.create({ data: {
      id: sourceReleaseId, contractId: "worker-test", integrityContractId: "worker-test",
      packageVersion: suffix, promptRelease: "test", sourceManifestSha256: suffix.padEnd(64, "0").slice(0, 64), sourceManifestJson: {},
    } });
    await prisma.patternworkV31AssessmentSession.create({ data: {
      id: sessionId, sourceReleaseId, consentVersion: "test", consentedAt: timestamp,
      stateCiphertext: Buffer.from("test"), stateNonce: Buffer.from("test"), encryptionKeyVersion: "test",
    } });
    await prisma.patternworkV31AssessmentSnapshot.create({ data: {
      id: snapshotDbId, assessmentSessionId: sessionId, snapshotId, snapshotRevision: "test",
      completedPass: 1, completionMode: "pass1_complete", lastCompletedStage: "S2", safeResumeStage: "S3", contractId: "worker-test",
      integrityContractId: "worker-test", packetVersion: "test", evidenceSha256: suffix.padEnd(64, "0").slice(0, 64),
      scopeSha256: suffix.padEnd(64, "1").slice(0, 64), canonicalJsonSha256: suffix.padEnd(64, "2").slice(0, 64),
      canonicalJsonCiphertext: Buffer.from("test"), canonicalJsonNonce: Buffer.from("test"),
      encryptionKeyVersion: "test", completedAt: timestamp,
    } });
    const input = await prisma.$transaction((tx) => createReportAttemptWithClient(tx as unknown as import("../../lib/server/reports/attempts.ts").AttemptTransaction, {
      snapshotDatabaseId: snapshotDbId, assessmentSessionId: sessionId, snapshotId,
      completedPass: 1, requestedBy: "COMPLETION", background, now: timestamp,
    }));
    assert.ok(input.attemptId);
    return { input, snapshotDbId };
  }

  // Concurrent claimers must never receive the same live lease.
  const mutual = await seedAttempt();
  const [claimA, claimB] = await Promise.all([claimNextReportJob(), claimNextReportJob()]);
  const mutualClaims = [claimA, claimB].filter((job) => job?.input.attemptId === mutual.input.attemptId);
  assert.equal(mutualClaims.length, 1, "only one concurrent worker may claim an attempt");
  const originalLease = mutualClaims[0]!;

  // Expire the lease in storage and verify reclaim keeps attempt/invocation identity but fences old lease.
  await prisma.patternworkV31ReportWorkflowAttempt.update({
    where: { id: mutual.input.attemptId }, data: { workerReadyAt: new Date(Date.now() - 60_000) },
  });
  const reclaimed = await claimNextReportJob();
  assert.ok(reclaimed, "expired job should be reclaimable");
  assert.equal(reclaimed.input.attemptId, originalLease.input.attemptId);
  assert.equal(reclaimed.input.invocationKey, originalLease.input.invocationKey);
  assert.notEqual(reclaimed.input.workerLeaseId, originalLease.input.workerLeaseId);
  assert.equal(await renewReportJob(originalLease), false, "old lease heartbeat must be rejected");
  const { failReportAttempt, classifyReportFailure, heartbeatReportAttempt } = await import("../../lib/server/reports/attempts.ts");
  assert.equal(await failReportAttempt(originalLease.input, classifyReportFailure("workflow_stalled", "")), false);
  await assert.rejects(heartbeatReportAttempt(originalLease.input, "GENERATION"));
  let staleGenerateCalled = false;
  await runClaimedReportJob(originalLease, { generate: async () => { staleGenerateCalled = true; throw new Error("stale lease ran"); }, deliver: async () => {} });
  assert.equal(staleGenerateCalled, false, "old lease must not execute or fail the attempt");
  const persistedAfterStale = await prisma.patternworkV31ReportWorkflowAttempt.findUniqueOrThrow({ where: { id: mutual.input.attemptId } });
  assert.equal(persistedAfterStale.status, "RUNNING", "old lease must not change current attempt status");
  assert.equal(await failReportAttempt(reclaimed.input, classifyReportFailure("workflow_stalled", "")), true);

  // A released report retries delivery after a transient delivery failure, then acknowledges success.
  const delivery = await seedAttempt();
  let deliveryCalls = 0;
  const generation = async () => {
    await prisma.patternworkV31ReportWorkflowAttempt.update({ where: { id: delivery.input.attemptId }, data: { status: "SUCCEEDED", phase: "RELEASE", finishedAt: new Date() } });
    return { released: true };
  };
  const deliver = async () => { deliveryCalls += 1; if (deliveryCalls === 1) throw new Error("test transient delivery failure"); };
  const firstDeliveryLease = await claimNextReportJob();
  assert.equal(firstDeliveryLease?.input.attemptId, delivery.input.attemptId);
  assert.equal(await runClaimedReportJob(firstDeliveryLease!, { generate: generation, deliver }), "delivery_deferred");
  assert.equal(await claimNextReportJob(), null, "deferred delivery must wait for backoff");
  await prisma.patternworkV31ReportWorkflowAttempt.update({ where: { id: delivery.input.attemptId }, data: { workerReadyAt: new Date(Date.now() - 60_000) } });
  const retryLease = await claimNextReportJob();
  assert.equal(retryLease?.input.attemptId, delivery.input.attemptId, "released delivery should be retried");
  assert.equal(await runClaimedReportJob(retryLease!, { generate: async () => assert.fail("delivery retry regenerated"), deliver }), "delivered");
  assert.equal(deliveryCalls, 2, "delivery should be acknowledged on retry");
  const delivered = await prisma.patternworkV31ReportWorkflowAttempt.findUniqueOrThrow({ where: { id: delivery.input.attemptId } });
  assert.equal(delivered.status, "SUCCEEDED");
  assert.equal(delivered.workerReadyAt, null);
  assert.equal(delivered.workerDeliveryTries, 2);

  // Legacy queued attempts have no worker eligibility timestamp and must remain invisible.
  const legacy = await seedAttempt(false);
  const legacyRow = await prisma.patternworkV31ReportWorkflowAttempt.findUniqueOrThrow({ where: { id: legacy.input.attemptId } });
  assert.equal(legacyRow.workerReadyAt, null);
  const legacyClaim = await claimNextReportJob();
  assert.notEqual(legacyClaim?.input.attemptId, legacy.input.attemptId, "legacy attempt must not be claimed");

  console.log("Postgres report worker integration checks passed.");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
