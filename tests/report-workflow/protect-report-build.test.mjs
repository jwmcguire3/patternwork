import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { isLocalReportFile, protectReportBuild } from "../../scripts/protect-report-build.mjs";

for (const paths of [path.win32, path.posix]) {
  const windows = paths === path.win32;
  test(`report packaging resolves ${windows ? "Windows" : "POSIX"} traces by directory`, () => {
    const root = paths.normalize(windows ? "C:/AI Projects/Patternwork" : "/tmp/AI Projects/Patternwork");
    const trace = paths.join(root, ".next/server/app/api/[...path]/route.js.nft.json");
    const local = file => isLocalReportFile(root, trace, file, paths);
    for (const folder of [".codex-temp", ".qualification", ".report-dev", ".tmp", "tmp", "output", "report-runs"]) {
      assert.equal(local(`../../../../../${folder}/case/attempts.json`), true);
    }
    if (windows) assert.equal(local(paths.join(root, ".Qualification", "test.pdf")), true);
    for (const file of ["node_modules/tmp/index.js", "reporting/prompts/example.md", "qualification/pwrp71/fixture.json",
      "specs/patternwork/question-engine-v5.1/assessment_runtime/manifest.json", "tmp-other/test.json", ".next/server/runtime.js"]) {
      assert.equal(local(paths.join(root, file)), false);
    }
    assert.equal(local(paths.resolve(root, "../output/unrelated.js")), false);
  });
}

test("build removes only local references, preserves source files and is idempotent", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "patternwork-build-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const trace = path.join(root, ".next/server/app/route.js.nft.json");
  const local = path.join(root, "output/report.pdf");
  await mkdir(path.dirname(trace), { recursive: true });
  await mkdir(path.dirname(local));
  await writeFile(local, "fictional");
  const kept = { version: 1, files: ["../../../reporting/prompts/a.md", "../runtime.js"] };
  await writeFile(trace, JSON.stringify({ ...kept, files: [...kept.files, "../../../output/report.pdf"] }));
  assert.deepEqual(await protectReportBuild(root), { checked: 1, removed: 1 });
  assert.deepEqual(JSON.parse(await readFile(trace, "utf8")), kept);
  assert.equal(await readFile(local, "utf8"), "fictional");
  assert.deepEqual(await protectReportBuild(root), { checked: 1, removed: 0 });
});
