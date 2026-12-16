import { createHmac } from "node:crypto";
import { render } from "@react-email/render";
import ReportDeliveryEmail from "../../../emails/report-delivery.tsx";
import { prisma } from "../../prisma.ts";
import { decryptBytes, decryptString, emailLookupHash, encryptString, encryptionKeyringFromEnv, normalizeEmail, scopedAccessTokenHash, sha256 } from "../security/index.ts";
import type { EmailAttachment, EmailTransport, ReportDeliveryBoundary } from "./types.ts";
import { ResendEmailTransport } from "./resend.ts";
import { latestDeliveryEvent } from "./webhook.ts";

const SINGLE_EMAIL_BASE64_LIMIT = 38 * 1024 * 1024;
const HARD_EMAIL_BASE64_LIMIT = 40 * 1024 * 1024;

export function reportDeliveryIdempotencyKey(input: { readonly assessmentSessionId: string; readonly completedPass: 1 | 2; readonly invocationKey: string }, partIndex: number, partCount: number): string {
  return `report:${input.assessmentSessionId}:pass-${input.completedPass}:${input.invocationKey}:part-${partIndex}-of-${partCount}`;
}

export function bccConfigurationFingerprint(value: string): string { return sha256(normalizeEmail(value)); }

/** Use the same public URL setting and HTTPS rules as report preflight. */
export function reportDeliveryBaseUrl(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const configured = env.NEXT_PUBLIC_APP_URL ?? env.PATTERNWORK_APP_URL;
  let url: URL;
  try { url = new URL(configured ?? ""); } catch { throw new Error("A valid public app URL is required for report delivery."); }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) {
    throw new Error("The public app URL must use HTTPS for report delivery.");
  }
  return url.origin;
}

interface DeliveryArtifact {
  readonly id: string;
  readonly reportType: string;
  readonly pdfCiphertext: Uint8Array;
  readonly pdfNonce: Uint8Array;
  readonly encryptionKeyVersion: string;
  readonly pdfSha256: string;
}

export type DeliveryDispatchStatus = "PENDING" | "SENDING" | "SENT" | "DELIVERED" | "BOUNCED" | "FAILED";

export interface DeliveryDispatchRecord {
  readonly id: string;
  readonly status: DeliveryDispatchStatus;
}

export interface DeliveryDispatchPart {
  readonly idempotencyKey: string;
  readonly message: Parameters<EmailTransport["send"]>[0];
}

export interface DeliveryDispatchPersistence {
  prepare(part: DeliveryDispatchPart): Promise<DeliveryDispatchRecord>;
  markSending(record: DeliveryDispatchRecord): Promise<boolean | void>;
  markSent(record: DeliveryDispatchRecord, providerMessageId: string): Promise<void>;
  markFailed(record: DeliveryDispatchRecord, error: unknown): Promise<void>;
}

export async function dispatchDeliveryParts(
  parts: readonly DeliveryDispatchPart[],
  persistence: DeliveryDispatchPersistence,
  transport: EmailTransport,
): Promise<void> {
  for (const part of parts) {
    const record = await persistence.prepare(part);
    if (record.status === "SENT" || record.status === "DELIVERED" || record.status === "BOUNCED") continue;
    if (await persistence.markSending(record) === false) continue;
    let sent: Awaited<ReturnType<EmailTransport["send"]>>;
    try {
      sent = await transport.send(part.message, part.idempotencyKey);
    } catch (error) {
      await persistence.markFailed(record, error);
      throw error;
    }
    // A provider acceptance and its database acknowledgement are separate events.
    // If this write fails, replay uses the same provider idempotency key and record.
    await persistence.markSent(record, sent.id);
  }
}

export function base64AttachmentSize(bytes: number): number { return Math.ceil(bytes / 3) * 4; }

export function splitAttachments(attachments: readonly EmailAttachment[]): readonly (readonly EmailAttachment[])[] {
  const total = attachments.reduce((sum, attachment) => sum + base64AttachmentSize(attachment.content.byteLength), 0);
  if (total <= SINGLE_EMAIL_BASE64_LIMIT) return [attachments];
  if (attachments.length < 2) throw new Error("A single PDF exceeds the safe Resend attachment size.");
  let bestIndex = 1;
  let bestDelta = Number.POSITIVE_INFINITY;
  for (let index = 1; index < attachments.length; index += 1) {
    const left = attachments.slice(0, index).reduce((sum, item) => sum + base64AttachmentSize(item.content.byteLength), 0);
    const delta = Math.abs(total - left * 2);
    if (delta < bestDelta) { bestDelta = delta; bestIndex = index; }
  }
  const parts = [attachments.slice(0, bestIndex), attachments.slice(bestIndex)] as const;
  if (parts.some((part) => part.reduce((sum, item) => sum + base64AttachmentSize(item.content.byteLength), 0) >= HARD_EMAIL_BASE64_LIMIT)) throw new Error("The report PDFs cannot fit within exactly two Resend messages.");
  return parts;
}

function deterministicViewToken(idempotencyKey: string): string {
  const secret = process.env.ASSESSMENT_COOKIE_SECRET;
  if (!secret || secret.length < 32) throw new Error("ASSESSMENT_COOKIE_SECRET must contain at least 32 characters.");
  return createHmac("sha256", secret).update(`patternwork:report-delivery:${idempotencyKey}`, "utf8").digest("base64url");
}

function filename(reportType: string): string {
  return ({ MAP: "patternwork-mapping-summary.pdf", IFS: "patternwork-ifs-report.pdf", PV: "patternwork-polyvagal-report.pdf", ATT: "patternwork-attachment-report.pdf", SYNTHESIS: "patternwork-synthesis-report.pdf" } as Record<string, string>)[reportType] ?? "patternwork-report.pdf";
}

export class PrismaResendReportDelivery implements ReportDeliveryBoundary {
  constructor(private readonly transport: EmailTransport = new ResendEmailTransport()) {}

  async deliverReleased(input: { readonly assessmentSessionId: string; readonly completedPass: 1 | 2; readonly invocationKey: string }): Promise<void> {
    const expected = input.completedPass === 1 ? ["MAP"] : ["IFS", "PV", "ATT", "SYNTHESIS"];
    const session = await prisma.patternworkV31AssessmentSession.findUnique({
      where: { id: input.assessmentSessionId },
      include: { snapshots: { where: { completedPass: input.completedPass }, include: { reportRuns: { include: { artifact: true } } } } },
    });
    if (!session?.contactEmailCiphertext || !session.contactEmailNonce) throw new Error("Report recipient is unavailable.");
    const snapshot = session.snapshots[0];
    const rows = snapshot?.reportRuns.filter((run) => expected.includes(run.reportType) && run.status === "SUCCEEDED" && run.artifact?.artifactStatus === "ACTIVE" && run.artifact.pdfStatus === "READY" && run.artifact.pdfCiphertext && run.artifact.pdfNonce && run.artifact.pdfSha256) ?? [];
    if (rows.length !== expected.length || expected.some((type) => !rows.some((row) => row.reportType === type))) throw new Error("Complete active PDF set is required before delivery.");
    const keyring = encryptionKeyringFromEnv();
    const email = normalizeEmail(decryptString({ ciphertext: Buffer.from(session.contactEmailCiphertext), nonce: Buffer.from(session.contactEmailNonce), keyVersion: session.encryptionKeyVersion }, `patternwork:assessment-email:${session.id}`, keyring));
    const artifacts: DeliveryArtifact[] = rows.map((run) => ({ id: run.artifact!.id, reportType: run.reportType, pdfCiphertext: run.artifact!.pdfCiphertext!, pdfNonce: run.artifact!.pdfNonce!, encryptionKeyVersion: run.artifact!.encryptionKeyVersion, pdfSha256: run.artifact!.pdfSha256! })).sort((a, b) => expected.indexOf(a.reportType) - expected.indexOf(b.reportType));
    const attachments = artifacts.map((artifact) => {
      const content = decryptBytes({ ciphertext: Buffer.from(artifact.pdfCiphertext), nonce: Buffer.from(artifact.pdfNonce), keyVersion: artifact.encryptionKeyVersion }, `patternwork:report-pdf:${artifact.id}`, keyring);
      if (sha256(content) !== artifact.pdfSha256) throw new Error("Stored PDF digest binding failed before delivery.");
      return { filename: filename(artifact.reportType), content, contentType: "application/pdf" as const };
    });
    const parts = splitAttachments(attachments);
    const from = process.env.EMAIL_FROM;
    const bcc = process.env.REPORT_BCC_EMAIL;
    const baseUrl = reportDeliveryBaseUrl();
    if (!from || !bcc) throw new Error("EMAIL_FROM and REPORT_BCC_EMAIL are required for report delivery.");
    const bccFingerprint = bccConfigurationFingerprint(bcc);
    const dispatchParts: DeliveryDispatchPart[] = [];
    const records = new Map<string, {
      readonly artifactId: string;
      readonly recipient: ReturnType<typeof encryptString>;
    }>();
    for (const [partIndex, part] of parts.entries()) {
      const key = reportDeliveryIdempotencyKey(input, partIndex + 1, parts.length);
      const token = deterministicViewToken(key);
      const expiresAt = new Date(Math.min(session.retentionExpiresAt?.getTime() ?? Date.now() + 30 * 86400000, Date.now() + 30 * 86400000));
      await prisma.patternworkV31AccessToken.upsert({ where: { tokenHash: scopedAccessTokenHash(token, "VIEW_REPORT") }, create: { assessmentSessionId: session.id, tokenHash: scopedAccessTokenHash(token, "VIEW_REPORT"), purpose: "VIEW_REPORT", expiresAt }, update: {} });
      const bundleUrl = new URL("/reports", baseUrl); bundleUrl.searchParams.set("token", token);
      const deliveryId = `pwrd_${sha256(key).slice(0, 28)}`;
      const recipient = encryptString(email, `patternwork:report-delivery-email:${deliveryId}`, keyring);
      records.set(key, { artifactId: artifacts[Math.min(partIndex, artifacts.length - 1)].id, recipient });
      const html = await render(ReportDeliveryEmail({ pass: input.completedPass, bundleUrl: bundleUrl.toString(), ...(parts.length === 2 ? { part: { index: (partIndex + 1) as 1 | 2, total: 2 as const } } : {}) }));
      dispatchParts.push({
        idempotencyKey: key,
        message: { from, to: email, bcc, subject: input.completedPass === 1 ? "Your Patternwork Mapping Summary" : parts.length === 2 ? `Your Patternwork reports (${partIndex + 1} of 2)` : "Your Patternwork reports are ready", html, attachments: part },
      });
    }
    await dispatchDeliveryParts(dispatchParts, {
      async prepare(part) {
        const prepared = records.get(part.idempotencyKey);
        if (!prepared) throw new Error("Delivery part metadata is unavailable.");
        const deliveryId = `pwrd_${sha256(part.idempotencyKey).slice(0, 28)}`;
        const record = await prisma.patternworkV31ReportDelivery.upsert({ where: { idempotencyKey: part.idempotencyKey }, create: {
          id: deliveryId, reportArtifactId: prepared.artifactId, idempotencyKey: part.idempotencyKey, status: "PENDING",
          recipientEmailHash: emailLookupHash(email), recipientEmailCiphertext: Uint8Array.from(prepared.recipient.ciphertext), emailNonce: Uint8Array.from(prepared.recipient.nonce),
          encryptionKeyVersion: prepared.recipient.keyVersion, bccConfigured: true, bccConfigurationFingerprint: bccFingerprint,
        }, update: {} });
        return { id: record.id, status: record.status };
      },
      async markSending(record) {
        const changed = await prisma.patternworkV31ReportDelivery.updateMany({ where: { id: record.id, status: { in: ["PENDING", "FAILED", "SENDING"] } }, data: { status: "SENDING", attemptCount: { increment: 1 }, failureCode: null, failureMessage: null } });
        return changed.count > 0;
      },
      async markSent(record, providerMessageId) {
        // A signed delivered/bounced webhook can win the race with this DB ack.
        await prisma.patternworkV31ReportDelivery.updateMany({ where: { id: record.id, status: "SENDING" }, data: { status: "SENT", providerMessageId, resendMessageId: providerMessageId, sentAt: new Date() } });
        // If the provider webhook beat the message ID write, replay the latest
        // stored event now that the delivery row can be matched to that ID.
        const priorEvents = await prisma.patternworkV31NotificationWebhookEvent.findMany({ where: { providerMessageId }, orderBy: { receivedAt: "desc" } });
        const priorEvent = latestDeliveryEvent(priorEvents);
        if (priorEvent?.status === "DELIVERED") await prisma.patternworkV31ReportDelivery.updateMany({ where: { id: record.id, status: "SENT" }, data: { status: "DELIVERED", deliveredAt: priorEvent.receivedAt, failureCode: null, failureMessage: null } });
        else if (priorEvent) await prisma.patternworkV31ReportDelivery.updateMany({ where: { id: record.id, status: "SENT" }, data: { status: priorEvent.status, failureCode: priorEvent.eventType.slice(0, 120), failureMessage: `Verified Resend event: ${priorEvent.eventType}` } });
      },
      async markFailed(record, error) {
        await prisma.patternworkV31ReportDelivery.updateMany({ where: { id: record.id, status: "SENDING" }, data: { status: "FAILED", failureCode: "resend_send_failed", failureMessage: (error instanceof Error ? error.message : String(error)).slice(0, 1000) } });
      },
    }, this.transport);
  }
}

let testDelivery: ReportDeliveryBoundary | undefined;
export function setReportDeliveryBoundaryForTests(value: ReportDeliveryBoundary | undefined): void {
  if (process.env.NODE_ENV !== "test") throw new Error("Report delivery override is test-only.");
  testDelivery = value;
}
export function getReportDeliveryBoundary(): ReportDeliveryBoundary { return testDelivery ?? new PrismaResendReportDelivery(); }
