import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { loadPwrp71ReportPrompt } from "../../lib/server/reports/prompts.ts";
import {
  loadPwrp71SourcePackage,
  PWRP71_RELEASE_MANIFEST_SHA256,
  PWRP71_RELEASE_MANIFEST_PATH,
  PWRP71_SOURCE_DIRECTORY,
  verifyPwrp71SourceIntegrity,
} from "../../lib/server/reports/pwrp71-source.ts";

test("PWRP 7.1 binds active prompts, schemas and the PWQE 5.1 evidence source", async () => {
  const integrity = await verifyPwrp71SourceIntegrity();
  assert.equal(integrity.ok, true, integrity.ok ? undefined : JSON.stringify(integrity.issues, null, 2));
  assert.equal(PWRP71_RELEASE_MANIFEST_PATH, "reporting/contracts/report_release_manifest.json");
  assert.match(PWRP71_RELEASE_MANIFEST_SHA256, /^[a-f0-9]{64}$/u);
  const loaded = await loadPwrp71SourcePackage();
  assert.equal(loaded.manifest.report_release, "PWRP-7.1.0-candidate.1");
  assert.equal(loaded.policy.compatible_question_release, "PWQE-5.1.0-candidate.1");
  assert.equal(loaded.policy.compatible_router_source_sha256, "a1ec5e1aae86f28086ac84a42e33bfdca953870631b5d8dbec2a76cd0985f832");
  assert.equal(loaded.policy.runtime_implementation, "shared_runtime_adapter");
  assert.equal(loaded.policy.findings_cardinality.minimum, null);
  assert.equal(loaded.policy.findings_cardinality.maximum, null);
  assert.equal(loaded.prompts.ifsAuthor, await readFile(path.join(process.cwd(), "reporting/prompts/12_IFS_AUTHOR_PROMPT.md"), "utf8"));
  assert.equal(loaded.prompts.ifsAnnotation, await readFile(path.join(process.cwd(), "reporting/prompts/13_IFS_ANNOTATION_PROMPT.md"), "utf8"));
  assert.equal(loaded.prompts.ifsSourceReviewer, await readFile(path.join(process.cwd(), "reporting/prompts/14_IFS_SOURCE_REVIEW_PROMPT.md"), "utf8"));
  assert.ok(loaded.schemas.reportFormulation);
  assert.ok(loaded.schemas.reportNarrative);
  assert.ok(loaded.schemas.reportPresentation);
  assert.equal(loaded.schemas.reportDraft !== false, true);
  assert.equal(loaded.schemas.reportReview !== false, true);

  const semanticCases = JSON.parse(await readFile(path.join(process.cwd(), "qualification/pwrp71/SEMANTIC_CASES.json"), "utf8"));
  assert.equal(semanticCases.report_release, loaded.policy.release);
  assert.equal(semanticCases.question_release, loaded.policy.compatible_question_release);
  assert.equal(semanticCases.source_binding.source_sha256, loaded.policy.compatible_router_source_sha256);
  assert.equal(semanticCases.cases.length, 14);
  assert.equal(new Set(semanticCases.cases.map((entry: {id:string}) => entry.id)).size, 14);
  assert.ok(semanticCases.cases.every((entry: {grade_exact_names_or_counts:boolean}) => entry.grade_exact_names_or_counts === false));

});

test("an edit to an active PWRP 7.1 prompt invalidates the source package", async () => {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "pwrp71-source-drift-"));
  try {
    const packageRoot = path.join(temporaryRoot, PWRP71_SOURCE_DIRECTORY);
    await cp(path.join(process.cwd(), PWRP71_SOURCE_DIRECTORY), packageRoot, { recursive: true });
    const promptPath = path.join(packageRoot, "prompts/00_SHARED_REPORT_PROMPT_v7.md");
    await writeFile(promptPath, `${await readFile(promptPath, "utf8")}\n`, "utf8");
    const result = await verifyPwrp71SourceIntegrity(temporaryRoot);
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(result.issues.some((entry) => entry.code === "pwrp71_content_drift"));
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("PWRP 7.1 first-stage binding combines analytical contracts and the selected layer", async () => {
  const mapping = await loadPwrp71ReportPrompt("MAP");
  assert.equal(mapping.schemaName, "patternwork_map_pwrp_7_1_formulation");
  assert.ok(mapping.system.includes(mapping.source.prompts.shared));
  assert.equal(mapping.system.includes(mapping.source.prompts.voiceCompanion), false);
  assert.ok(mapping.system.includes(mapping.source.prompts.formulation));
  assert.ok(mapping.system.includes(mapping.source.constructGuide));
  assert.ok(mapping.system.includes(mapping.source.prompts.mapping));
  assert.equal(mapping.system.includes(mapping.source.prompts.ifs), false);
  assert.equal(mapping.schema, mapping.source.schemas.reportFormulation);
});
