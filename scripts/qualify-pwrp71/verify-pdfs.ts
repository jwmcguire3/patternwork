import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { JsonObject, ReportType } from "../../lib/question-engine/types.ts";
import { sha256Canonical } from "../../lib/report-contracts/delivery-validator.ts";
import { renderAndVerifyCanonicalPdf } from "../../lib/server/pdf/renderer.ts";
import { loadPwrp71ReviewPackets, readPwrp71QualificationRun } from "../../lib/server/reports/qualification/runner.ts";
import type { Pwrp71ReportArtifact } from "../../lib/server/reports/pwrp71-validation.ts";

// This command has no delivery or approval capability. Run it inside the worker
// image with one fictional run mounted and no provider or database credentials.
async function main() {
  const [runId, scope] = process.argv.slice(2);
  if (!runId || !["mapping", "deepening", "all"].includes(scope)) throw new Error("Provide a representative run ID and mapping, deepening or all.");
  const run = await readPwrp71QualificationRun(runId);
  if (run.runId !== runId || run.routeParity !== "representative_replay" || run.selectedProfiles.length !== 1 ||
      (run.fixtureSet !== "route-replays-v5" && run.fixtureSet !== "route-replays-v6")) throw new Error("Expected a representative replay.");
  const profile = run.selectedProfiles[0];
  if (!/^C(?:0[1-9]|1[0-6])$/u.test(profile)) throw new Error("Expected a fictional qualification profile.");
  const fixtures = await loadPwrp71ReviewPackets({ workspaceRoot: process.cwd(), fixtureSet: run.fixtureSet, profileIds: [profile] });
  if (run.sourcePins.fixtureSetSha256 !== fixtures.fixtureSetSha256) throw new Error("Fixture set changed.");
  const root = path.resolve(".qualification", "pwrp71", runId);
  const output = path.join(root, "verified-pdfs");
  await mkdir(output, { recursive: true });
  const acceptedLayers: Record<string, JsonObject> = {};
  const types: ReportType[] = ["MAP", "IFS", "PV", "ATT", "SYNTHESIS"];
  for (const reportType of types) {
    if (scope === "mapping" && reportType !== "MAP" || scope === "deepening" && reportType === "MAP") continue;
    const packet = fixtures.packets.get(`${profile}:${reportType}`);
    const result = run.results.find(r => r.profileId === profile && r.reportType === reportType);
    if (!packet || packet.issues.length || result?.status !== "accepted" || result.packetSha256 !== packet.packetSha256 ||
        result.evidenceSha256 !== packet.packet.content_sha256) throw new Error(`No accepted, source-bound ${reportType} output.`);
    const file = path.join(root, "reports", `${profile}_${reportType}.json`);
    const artifact = JSON.parse(await readFile(file, "utf8")) as Pwrp71ReportArtifact;
    const { digests, ...body } = artifact;
    if (result.artifactSha256 !== digests.artifact_sha256 || result.artifactSha256 !== sha256Canonical(body)) throw new Error("Changed artifact.");
    const pdf = await renderAndVerifyCanonicalPdf({ reportType, artifact, contractVersion: "v7.1", routerPacket: packet.packet,
      canonicalResponseEvidence: packet.canonicalResponseEvidence, snapshotId: String(packet.packet.snapshot_id),
      ...(reportType === "SYNTHESIS" ? { acceptedLayers } : {}) });
    if (reportType !== "MAP" && reportType !== "SYNTHESIS") acceptedLayers[reportType] = artifact.draft as unknown as JsonObject;
    await writeFile(path.join(output, pdf.filename), pdf.bytes);
    console.log(JSON.stringify({ reportType, pages: pdf.pageCount, bytes: pdf.bytes.length, sha256: pdf.sha256 }));
  }
}

main().catch(error => { console.error(String(error).slice(0, 300)); process.exitCode = 1; });
