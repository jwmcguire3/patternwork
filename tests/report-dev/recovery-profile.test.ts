import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
const entry = "scripts/report-dev/index.ts";
const { OPENROUTER_API_KEY: omitted, ...env } = process.env;
void omitted;

test("CLI help documents fresh generation and formulation reuse after recovery retirement", async () => {
  const { stdout } = await run(process.execPath, ["--import", "tsx", entry, "--help"], { env, windowsHide: true });
  assert.match(stdout, /Legacy continue\/review-retry\/review-closure dispatch is retired/u);
  assert.match(stdout, /--formulation <formulation.json> reuses one source-bound interpretation/u);
  assert.match(stdout, /--mode inspect/u);
  assert.doesNotMatch(stdout, /--(?:recovery-profile|continue-from|review-retry-from|review-closure-from)\b/u);
});

test("CLI refuses retired modes and recovery options before reading missing inputs or creating output", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pw-retired-recovery-cli-"));
  const profile = "report-dev-luna-high-128k-bounded-structure-v1";
  try {
    const missing = path.join(root, "missing-source");
    const identity = path.join(root, "missing-identities.json");
    const cases = [
      ...[["continue", "continue-from"], ["review-retry", "review-retry-from"], ["review-closure", "review-closure-from"]].map(([mode, flag]) => ({
        args: ["--mode", mode, `--${flag}`, missing, "--identity-file", identity],
        error: /Legacy recovery cannot dispatch under formulation-first.*Use generate and optionally --formulation/u,
      })),
      { args: ["--mode", "prepare", "--continue-from", missing], error: /--continue-from is required only with --mode continue/u },
      { args: ["--mode", "prepare", "--review-retry-from", missing], error: /--review-retry-from is required only with --mode review-retry/u },
      { args: ["--mode", "prepare", "--review-closure-from", missing], error: /--review-closure-from is required only with --mode review-closure/u },
      { args: ["--mode", "prepare", "--recovery-profile", profile], error: /--recovery-profile requires --mode continue and the current fixed 128k candidate/u },
      { args: ["--mode", "prepare", "--recovery-profile", "invented"], error: /Unknown fixed report-dev recovery profile/u },
      { args: ["--mode", "continue", "--continue-from", missing, "--identity-file", identity,
          "--candidate", "report-dev-luna-high-128k-v2", "--recovery-profile", profile],
        error: /Legacy recovery cannot dispatch under formulation-first/u },
    ];
    for (const [index, scenario] of cases.entries()) {
      await assert.rejects(run(process.execPath, ["--import", "tsx", entry, ...scenario.args, "--output", path.join(root, `output-${index}`)], { env, windowsHide: true }),
        (error: unknown) => {
          const result = error as Error & { code?: number; stderr?: string };
          assert.equal(result.code, 1);
          assert.match(result.stderr ?? "", scenario.error);
          assert.doesNotMatch(result.stderr ?? "", /ENOENT|OPENROUTER_API_KEY/u);
          return true;
        });
    }
    assert.deepEqual(await readdir(root), []);
  } finally { await rm(root, { recursive: true, force: true }); }
});
