import { randomUUID } from "node:crypto";
import { prisma } from "../../prisma.ts";
import { passReportWorkflow } from "../../../workflows/pass-report.ts";
import { getReportDeliveryBoundary } from "../email/delivery.ts";
import { failReportAttempt, failureFromUnknown } from "./attempts.ts";
import type { PassReportWorkflowInput } from "./types.ts";

export interface WorkerJob {
  input: PassReportWorkflowInput & { attemptId: string; attemptNumber: number; workerLeaseId: string };
  status: "RUNNING" | "SUCCEEDED";
  deliveryTries: number;
}

const leaseSeconds = 180;
const deliveryDelays = [60, 300, 1800, 7200];
const attempts = prisma.patternworkV31ReportWorkflowAttempt;

// One short transaction claims a job. No row or connection is held during model calls.
// A crash leaves the same invocation key available after expiry, including completed
// encrypted provider responses. An uncertain charge is never dispatched again.
export async function claimNextReportJob(): Promise<WorkerJob | null> {
  const lease = randomUUID();
  const [row] = await prisma.$queryRaw<Array<Omit<WorkerJob, "input"> & WorkerJob["input"]>>`
    WITH candidate AS (
      SELECT a.id, s."assessmentSessionId", s."snapshotId", s."completedPass"
      FROM "PatternworkV31ReportWorkflowAttempt" a
      JOIN "PatternworkV31AssessmentSnapshot" s ON s.id = a."assessmentSnapshotId"
      WHERE a."workerReadyAt" <= (now() AT TIME ZONE 'UTC')
        AND a."attemptNumber" = s."currentReportAttemptNumber"
        AND a.status IN ('QUEUED','RUNNING','SUCCEEDED')
      ORDER BY (a.status = 'SUCCEEDED') DESC, a."workerReadyAt", a.id
      LIMIT 1 FOR UPDATE OF a SKIP LOCKED
    )
    UPDATE "PatternworkV31ReportWorkflowAttempt" a
    SET "workerLeaseId" = ${lease}, "workerReadyAt" = (now() AT TIME ZONE 'UTC') + ${leaseSeconds} * interval '1 second',
        status = CASE WHEN a.status = 'QUEUED' THEN 'RUNNING'::"PatternworkV31ReportAttemptStatus" ELSE a.status END,
        "startedAt" = coalesce(a."startedAt", now() AT TIME ZONE 'UTC'),
        "heartbeatAt" = now() AT TIME ZONE 'UTC', "updatedAt" = now() AT TIME ZONE 'UTC'
    FROM candidate c WHERE a.id = c.id
    RETURNING a.id AS "attemptId", a."attemptNumber", a."invocationKey", a."workerLeaseId",
      a.status::text AS status, a."workerDeliveryTries" AS "deliveryTries",
      c."assessmentSessionId", c."snapshotId", c."completedPass"`;
  if (!row) return null;
  const { status, deliveryTries, ...input } = row;
  return { input: { ...input, background: true }, status, deliveryTries };
}

function owner({ input }: WorkerJob) {
  return {
    id: input.attemptId, workerLeaseId: input.workerLeaseId, attemptNumber: input.attemptNumber,
    assessmentSnapshot: { currentReportAttemptNumber: input.attemptNumber },
  };
}

export async function renewReportJob(job: WorkerJob): Promise<boolean> {
  const updated = await prisma.$executeRaw`
    UPDATE "PatternworkV31ReportWorkflowAttempt" a
    SET "workerReadyAt" = (now() AT TIME ZONE 'UTC') + ${leaseSeconds} * interval '1 second',
        "heartbeatAt" = now() AT TIME ZONE 'UTC', "updatedAt" = now() AT TIME ZONE 'UTC'
    FROM "PatternworkV31AssessmentSnapshot" s
    WHERE a.id = ${job.input.attemptId} AND a."workerLeaseId" = ${job.input.workerLeaseId}
      AND a.status IN ('RUNNING','SUCCEEDED') AND a."assessmentSnapshotId" = s.id
      AND a."attemptNumber" = s."currentReportAttemptNumber"`;
  return updated === 1;
}

interface Operations {
  generate(input: PassReportWorkflowInput): Promise<unknown>;
  deliver(input: PassReportWorkflowInput): Promise<void>;
}

const production: Operations = {
  generate: passReportWorkflow,
  deliver: input => getReportDeliveryBoundary().deliverReleased(input),
};

export async function runClaimedReportJob(job: WorkerJob, operations: Operations = production) {
  let renewing = false;
  const timer = setInterval(async () => {
    if (renewing) return;
    renewing = true;
    try { if (!await renewReportJob(job)) clearInterval(timer); }
    catch { console.warn("Report worker heartbeat unavailable"); }
    finally { renewing = false; }
  }, 30_000);
  timer.unref();
  try {
    if (!await renewReportJob(job)) return "lost_lease";
    if (job.status === "RUNNING") {
      try { await operations.generate(job.input); }
      catch (error) {
        // A stale worker cannot fail a replacement lease or undo a completed release.
        await failReportAttempt(job.input, failureFromUnknown(error));
        return "generation_failed";
      }
    }
    const where = { ...owner(job), status: "SUCCEEDED" as const };
    if (!await attempts.findFirst({ where, select: { id: true } })) return "lost_lease";
    let result: "delivered" | "delivery_deferred" | "delivery_failed" = "delivered";
    let retryAt: Date | null = null;
    try { await operations.deliver(job.input); }
    catch {
      const delay = deliveryDelays[job.deliveryTries];
      retryAt = delay ? new Date(Date.now() + delay * 1000) : null;
      result = retryAt ? "delivery_deferred" : "delivery_failed";
    }
    const settled = await attempts.updateMany({
      where, data: { workerReadyAt: retryAt, workerLeaseId: null, workerDeliveryTries: { increment: 1 } },
    });
    return settled.count === 1 ? result : "lost_lease";
  } finally {
    clearInterval(timer);
  }
}
