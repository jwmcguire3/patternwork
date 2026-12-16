-- Existing workflows remain unclaimed. A non-null timestamp opts an attempt into worker processing.
ALTER TABLE "PatternworkV31ReportWorkflowAttempt"
  ADD COLUMN "workerReadyAt" TIMESTAMP(3),
  ADD COLUMN "workerLeaseId" TEXT,
  ADD COLUMN "workerDeliveryTries" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "PatternworkV31ReportWorkflowAttempt_workerReadyAt_idx"
  ON "PatternworkV31ReportWorkflowAttempt"("workerReadyAt");
