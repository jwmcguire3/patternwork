import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { bccConfigurationFingerprint, dispatchDeliveryParts, reportDeliveryBaseUrl, reportDeliveryIdempotencyKey, splitAttachments } from "../../lib/server/email/delivery.ts";
import { deliveryStatusForResendEvent, latestDeliveryEvent, verifyResendWebhook } from "../../lib/server/email/webhook.ts";

test("report delivery keys and BCC fingerprints are deterministic", () => {
  const input = { assessmentSessionId: "session-1", completedPass: 2 as const, invocationKey: "snapshot-7" };
  assert.equal(reportDeliveryIdempotencyKey(input, 1, 2), reportDeliveryIdempotencyKey(input, 1, 2));
  assert.notEqual(reportDeliveryIdempotencyKey(input, 1, 2), reportDeliveryIdempotencyKey(input, 2, 2));
  assert.equal(bccConfigurationFingerprint(" Audit@Example.com "), bccConfigurationFingerprint("audit@example.com"));
});

test("attachments approaching 40 MB split into exactly two messages", () => {
  const attachments = Array.from({ length: 4 }, (_, index) => ({ filename: `${index}.pdf`, content: Buffer.alloc(8 * 1024 * 1024), contentType: "application/pdf" as const }));
  const parts = splitAttachments(attachments);
  assert.equal(parts.length, 2);
  assert.deepEqual(parts.flat().map((item) => item.filename), attachments.map((item) => item.filename));
});

test("webhook state changes require a valid timestamped signature", () => {
  const secretBytes = Buffer.alloc(32, 7); const secret = `whsec_${secretBytes.toString("base64")}`;
  const payload = JSON.stringify({ type: "email.delivered", data: { email_id: "em_123" } });
  const id = "msg_1"; const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", secretBytes).update(`${id}.${timestamp}.${payload}`).digest("base64");
  const event = verifyResendWebhook(payload, new Headers({ "svix-id": id, "svix-timestamp": timestamp, "svix-signature": `v1,${signature}` }), secret);
  assert.equal(event.id, id);
  assert.equal(deliveryStatusForResendEvent(event.type), "DELIVERED");
  assert.throws(() => verifyResendWebhook(payload, new Headers({ "svix-id": id, "svix-timestamp": timestamp, "svix-signature": "v1,bad" }), secret), /invalid/u);
});

test("delivery retries reuse one idempotency key and skip completed PDFs", async () => {
  const message = { from: "reports@example.test", to: "person@example.test", subject: "Reports", html: "<a href=\"https://patternwork.test/reports?token=t\">View</a>", attachments: [{ filename: "fake-report.pdf", content: Buffer.from("%PDF-1.7\nfake"), contentType: "application/pdf" as const }] };
  const parts = [{ idempotencyKey: "report:s1:pass-1:snap-1:part-1-of-1", message }];
  const records = new Map<string, { id: string; status: "PENDING" | "SENDING" | "SENT" | "DELIVERED" | "BOUNCED" | "FAILED" }>();
  const calls: string[] = [];
  const persistence = {
    async prepare(part: { idempotencyKey: string }) { const item = records.get(part.idempotencyKey) ?? { id: "delivery-1", status: "PENDING" as const }; records.set(part.idempotencyKey, item); return item; },
    async markSending(record: { id: string }) { records.set(parts[0]!.idempotencyKey, { ...records.get(parts[0]!.idempotencyKey)!, status: "SENDING" }); },
    async markSent(_record: { id: string }, _providerId: string) { records.set(parts[0]!.idempotencyKey, { id: "delivery-1", status: "SENT" }); },
    async markFailed(_record: { id: string }, _error: unknown) { records.set(parts[0]!.idempotencyKey, { id: "delivery-1", status: "FAILED" }); },
  };
  const transport = { async send(_message: typeof message, key: string) { calls.push(key); return { id: "resend-1" }; } };
  await dispatchDeliveryParts(parts, persistence, transport);
  await dispatchDeliveryParts(parts, persistence, transport);
  assert.deepEqual(calls, [parts[0]!.idempotencyKey]);
  assert.equal(message.attachments?.[0]?.filename, "fake-report.pdf");
});

test("delivery URL follows preflight environment fallback and HTTPS policy", () => {
  assert.equal(reportDeliveryBaseUrl({ PATTERNWORK_APP_URL: "https://patternwork.example/path" }), "https://patternwork.example");
  assert.throws(() => reportDeliveryBaseUrl({ PATTERNWORK_APP_URL: "http://patternwork.example" }), /HTTPS/u);
  assert.equal(reportDeliveryBaseUrl({ NEXT_PUBLIC_APP_URL: "http://localhost:3000" }), "http://localhost:3000");
});

test("verified delivery webhooks are safe to replay and expose delivery state", () => {
  const secretBytes = Buffer.alloc(32, 8); const secret = `whsec_${secretBytes.toString("base64")}`;
  const payload = JSON.stringify({ type: "email.delivered", data: { email_id: "resend-1" } });
  const id = "evt_1"; const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", secretBytes).update(`${id}.${timestamp}.${payload}`).digest("base64");
  const headers = new Headers({ "svix-id": id, "svix-timestamp": timestamp, "svix-signature": `v1,${signature}` });
  assert.equal(verifyResendWebhook(payload, headers, secret).data.email_id, "resend-1");
  assert.equal(deliveryStatusForResendEvent("email.delivered"), "DELIVERED");
  assert.equal(deliveryStatusForResendEvent("email.bounced"), "BOUNCED");
});

test("an event received before the provider ID is saved can be reconciled by latest event", () => {
  const events = [
    { eventType: "email.delivered", receivedAt: new Date("2026-12-15T10:00:00Z") },
    { eventType: "email.bounced", receivedAt: new Date("2026-12-15T10:01:00Z") },
  ];
  assert.equal(latestDeliveryEvent(events)?.status, "BOUNCED");
  assert.equal(latestDeliveryEvent([events[0]!])?.status, "DELIVERED");
});

test("terminal delivery states are not resent and a SENDING replay keeps its idempotency key", async () => {
  const part = { idempotencyKey: "report:session:pass-1:snapshot:part-1-of-1", message: { from: "reports@example.test", to: "person@example.test", subject: "Reports", html: "view", attachments: [{ filename: "report.pdf", content: Buffer.from("fake pdf"), contentType: "application/pdf" as const }] } };
  const attempts: string[] = [];
  const transport = { async send(_message: typeof part.message, key: string) { attempts.push(key); return { id: "resend-1" }; } };
  const persistence = (initial: "BOUNCED" | "SENDING", allow = true) => ({
    async prepare() { return { id: "d1", status: initial }; },
    async markSending() { return allow; },
    async markSent() {}, async markFailed() {},
  });
  await dispatchDeliveryParts([part], persistence("BOUNCED"), transport);
  assert.deepEqual(attempts, []);
  await dispatchDeliveryParts([part], persistence("SENDING"), transport);
  assert.deepEqual(attempts, [part.idempotencyKey]);
  await dispatchDeliveryParts([part], persistence("SENDING", false), transport);
  assert.deepEqual(attempts, [part.idempotencyKey]);
});
