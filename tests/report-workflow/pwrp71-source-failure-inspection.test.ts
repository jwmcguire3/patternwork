import assert from "node:assert/strict";
import test from "node:test";
import { OpenRouterTransportError, type OpenRouterTransport } from "../../lib/server/openrouter/types.ts";
import { generateCanonicalReport } from "../../lib/server/reports/generator.ts";
import { validateSourceReview } from "../../lib/server/reports/pwrp71-source-review.ts";
import { manuscript, sourceAcceptance, sourceFixture, sourceOptions, sourceResponse, sourceUsage } from "./helpers/pwrp71-source-fixture.ts";

const accepted = { ...sourceAcceptance, passage_edit: { anchor_ids: ["paragraph-1"],
  alternative: "You can call this response Pause.", reader_gain: "The reader can decide whether the name fits." } };

for (const [step, kind, stop] of [
  [4, "refusal", true], [4, "provider_error", false], [5, "invalid_json", false],
  [6, "network", false], [4, "protocol", false], [4, "cost_cap_exceeded", false], [4, "generation_error", true],
] as const) {
  test(`optional failure at call ${step} preserves approval for inspection and stops on ${kind}`, async () => {
    const input = await sourceFixture();
    let calls = 0;
    const provider: OpenRouterTransport = {
      async generate(request) {
        calls++;
        if (calls === step) {
          if (kind === "network" || kind === "protocol") throw new OpenRouterTransportError(kind, "Stopped.", { retryable: true });
          if (kind === "generation_error") throw new Error("Unverified call.");
          if (kind === "cost_cap_exceeded") return { ok: true, output: {}, usage: { ...sourceUsage, costMicros: 1_000_001 }, finishReason: "stop" };
          return { ok: false, kind, message: "No candidate.", usage: sourceUsage };
        }
        const output = calls === 3 ? accepted : calls === 4
          ? { manuscript: manuscript.replace("This portrait calls", "We can call") }
          : sourceResponse(input, request);
        return { ok: true, output, usage: sourceUsage, finishReason: "stop" };
      },
    };
    const result = await generateCanonicalReport(sourceOptions(input, provider, { stopOnUnsuccessfulProviderResponse: stop }));
    assert.equal(calls, step);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.failure.code, kind);
    assert.equal(result.failure.retryable, false);
    assert.equal("value" in result, false);
    assert.ok(result.acceptedOriginal);
    const { artifact, receipt } = result.acceptedOriginal;
    assert.equal(artifact.draft.manuscript, manuscript);
    assert.equal(receipt.verdict, "accept");
    const checked = validateSourceReview({ artifact, value: receipt.review, source: input.reportSource, packet: input.packet });
    assert.ok(checked.ok);
    assert.deepEqual(checked.value, receipt);
  });
}

test("a transport failure before acceptance retains its normal retry policy and has no approved original", async () => {
  const input = await sourceFixture();
  const result = await generateCanonicalReport(sourceOptions(input, {
    async generate() { throw new OpenRouterTransportError("network", "Unavailable.", { retryable: true }); },
  }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.failure.retryable, true);
  assert.equal(result.acceptedOriginal, undefined);
});
