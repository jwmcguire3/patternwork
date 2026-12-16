// Read-only check for the signed event associated with a single test send.
// Only the SHA-256 of the provider receipt crosses the deployment boundary.
import { pathToFileURL } from "node:url";
import { PrismaClient } from "@prisma/client";
import { checkTarget } from "./deploy-report-worker.mjs";

export async function checkCallback(db, digest) {
  if (typeof digest !== "string" || !/^[0-9a-f]{64}$/.test(digest)) throw new Error("Expected a provider message digest.");
  const [row] = await db.$queryRaw`
    SELECT bool_or("eventType" = 'email.delivered') AS delivered,
           bool_or("eventType" IN ('email.bounced','email.failed','email.suppressed','email.complained')) AS failed
    FROM "PatternworkV31NotificationWebhookEvent"
    WHERE "receivedAt" > now() - interval '24 hours'
      AND encode(sha256(convert_to("providerMessageId", 'UTF8')), 'hex') = ${digest}`;
  return row?.failed ? "failure recorded" : row?.delivered ? "delivery recorded" : "no matching event within 24 hours";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let db;
  try {
    checkTarget(process.env);
    db = new PrismaClient();
    const result = await checkCallback(db, process.argv[2]);
    console.log("Patternwork signed mail callback check", result);
  } catch {
    console.error("Patternwork callback check could not run.");
    process.exitCode = 1;
  } finally {
    await db?.$disconnect();
  }
}
