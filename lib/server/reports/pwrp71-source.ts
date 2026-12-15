import { formulationAuthoringSchema } from './pwrp71-formulation-compiler.ts';
import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import type { JsonSchema } from "../../report-contracts/schema-validator.ts";
import { PWQE51_RELEASE_IDENTITY } from "../../question-engine/pwqe51-source.ts";

export const PWRP71_SOURCE_DIRECTORY = "reporting" as const;
export const PWRP71_RELEASE_MANIFEST_PATH = `${PWRP71_SOURCE_DIRECTORY}/contracts/report_release_manifest.json` as const;
export const PWRP71_RELEASE_MANIFEST_SHA256 = "896f24ade74948ebf01d3abd4bc59ad05b48d918f5153413f33ee0c0c807527f" as const;

export const PWRP71_PROMPT_FILES = {
  shared: "prompts/00_SHARED_REPORT_PROMPT_v7.md",
  formulation: "prompts/09_FORMULATION_PROMPT.md",
  narrative: "prompts/10_NARRATIVE_PROMPT.md",
  presentation: "prompts/11_PRESENTATION_PROMPT.md",
  voiceCompanion: "prompts/08_VOICE_COMPANION.md",
  mapping: "prompts/01_MAPPING_REPORT_PROMPT.md",
  ifs: "prompts/02_IFS_REPORT_PROMPT.md",
  state: "prompts/03_STATE_REPORT_PROMPT.md",
  attachment: "prompts/04_ATTACHMENT_REPORT_PROMPT.md",
  synthesis: "prompts/05_SYNTHESIS_REPORT_PROMPT.md",
  reviewer: "prompts/06_REVIEWER_PROMPT.md",
  repair: "prompts/07_REPAIR_REPORT_PROMPT.md",
  ifsAuthor: "prompts/12_IFS_AUTHOR_PROMPT.md",
  ifsAnnotation: "prompts/13_IFS_ANNOTATION_PROMPT.md",
  ifsSourceReviewer: "prompts/14_IFS_SOURCE_REVIEW_PROMPT.md",
  sourceAnnotation: "prompts/15_SOURCE_ANNOTATION_PROMPT.md",
  sourceReviewer: "prompts/16_SOURCE_REVIEW_PROMPT.md",
  sourceRepair: "prompts/17_SOURCE_REPAIR_PROMPT.md",
} as const;

export type Pwrp71PromptKey = keyof typeof PWRP71_PROMPT_FILES;

export interface Pwrp71ReleaseManifest {
  readonly report_release: string;
  readonly kind: string;
  readonly content_binding: string;
  readonly files: Readonly<Record<string, string>>;
}

export interface Pwrp71ReportPolicy {
  readonly release: string;
  readonly status: string;
  readonly compatible_router_format: string;
  readonly compatible_router_source_sha256: string;
  readonly compatible_question_release: string;
  readonly activation: string;
  readonly runtime_implementation: string;
  readonly findings_cardinality: {
    readonly minimum: number | null;
    readonly maximum: number | null;
    readonly theoretical_balance_required: boolean;
  };
  readonly prompt_composition: string;
  readonly layer_prompts: Readonly<Record<string, string>>;
  readonly shared_prompt: string;
  readonly voice_companion_prompt: string;
  readonly reviewer_prompt: string;
  readonly repair_prompt: string;
  readonly draft_schema: string;
  readonly review_schema: string;
  readonly source_pipeline: {
    readonly semantic_revision_limit: 1 | 2;
  };
  readonly provider_data_handling: {
    readonly assessment_content: "permitted_when_respondent_names_account_ids_and_emails_are_omitted";
    readonly test_assessment_content: "permitted_for_all_report_types_when_respondent_names_account_ids_and_emails_are_omitted";
    readonly respondent_full_name: "prohibited";
    readonly respondent_first_name: "prohibited";
    readonly respondent_last_name: "prohibited";
    readonly respondent_alias_or_nickname: "prohibited";
    readonly respondent_identity_fields: "prohibited";
    readonly respondent_account_id: "prohibited";
    readonly respondent_email: "prohibited";
    readonly session_identifier: "permitted_when_schema_validated_as_opaque_id";
    readonly snapshot_identifier: "permitted_when_schema_validated_as_opaque_id";
    readonly author_generated_entity_labels: "permitted_when_schema_validated";
    readonly additional_privacy_approval: "not_required_for_identity_free_test_assessment_evidence";
    readonly provider_destination: "openrouter";
    readonly provider_retention: "zdr_not_required_no_zero_retention_promise";
    readonly provider_data_collection: "deny_required";
    readonly test_dispatch_paths: "budgeted_report_dev_and_journaled_pwrp71_qualification_only";
    readonly production_activation: "separate_reviewed_qualification_and_release_approval";
  };
}

export interface Pwrp71SourcePackage {
  readonly manifest: Pwrp71ReleaseManifest;
  readonly manifestSha256: typeof PWRP71_RELEASE_MANIFEST_SHA256;
  readonly policy: Pwrp71ReportPolicy;
  readonly prompts: Readonly<Record<Pwrp71PromptKey, string>>;
  readonly constructGuide: string;
  readonly schemas: { readonly reportDraft: JsonSchema; readonly reportReview: JsonSchema; readonly reportFormulation: JsonSchema; readonly reportNarrative: JsonSchema; readonly reportPresentation: JsonSchema };
}

export interface Pwrp71SourceIssue {
  readonly code: string;
  readonly path: string;
  readonly message: string;
}

export type Pwrp71IntegrityResult =
  | { readonly ok: true; readonly value: Pwrp71ReleaseManifest; readonly issues: readonly [] }
  | { readonly ok: false; readonly issues: readonly Pwrp71SourceIssue[] };

const POLICY_FILE = "contracts/report_policy.json";
const DRAFT_SCHEMA_FILE = "schemas/report_draft.schema.json";
const REVIEW_SCHEMA_FILE = "schemas/report_review.schema.json";
const FORMULATION_SCHEMA_FILE = "schemas/report_formulation.schema.json";
const NARRATIVE_SCHEMA_FILE = "schemas/report_narrative.schema.json";
const PRESENTATION_SCHEMA_FILE = "schemas/report_presentation.schema.json";
const ALLOWED_FILES = new Set([
  ...Object.values(PWRP71_PROMPT_FILES),
  POLICY_FILE,
  DRAFT_SCHEMA_FILE,
  REVIEW_SCHEMA_FILE,
  FORMULATION_SCHEMA_FILE,
  NARRATIVE_SCHEMA_FILE,
  PRESENTATION_SCHEMA_FILE,
  "contracts/ADDED_CHANNELS.md",
  "contracts/CONSTRUCT_GUIDE.md",
  "contracts/EVIDENCE_COVERAGE.md",
  "contracts/EVIDENCE_PACKET_INTERFACE.md",
  "implementation/patternwork_reports/__init__.py",
  "implementation/patternwork_reports/pipeline.py",
  "implementation/report_cli.py",
]);

function sha256(value: Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function sourceIssue(code: string, source: string, message: string): Pwrp71SourceIssue {
  return { code, path: source, message };
}

async function walk(root: string, current = root): Promise<{ files: string[]; symlinks: string[] }> {
  const files: string[] = [];
  const symlinks: string[] = [];
  for (const entry of await readdir(current, { withFileTypes: true })) {
    const absolute = path.join(current, entry.name);
    const relative = path.relative(root, absolute).replaceAll("\\", "/");
    if (entry.isSymbolicLink()) symlinks.push(relative);
    else if (entry.isDirectory()) {
      const nested = await walk(root, absolute);
      files.push(...nested.files);
      symlinks.push(...nested.symlinks);
    } else if (entry.isFile()) files.push(relative);
  }
  return { files, symlinks };
}

export async function verifyPwrp71SourceIntegrity(workspaceRoot = process.cwd()): Promise<Pwrp71IntegrityResult> {
  const issues: Pwrp71SourceIssue[] = [];
  let rawManifest: string;
  let manifest: Pwrp71ReleaseManifest;
  try {
    rawManifest = await readFile(path.join(workspaceRoot, PWRP71_RELEASE_MANIFEST_PATH), "utf8");
    manifest = JSON.parse(rawManifest) as Pwrp71ReleaseManifest;
  } catch (error) {
    return { ok: false, issues: [sourceIssue("pwrp71_manifest_unreadable", PWRP71_RELEASE_MANIFEST_PATH, String(error))] };
  }
  if (sha256(Buffer.from(rawManifest, "utf8")) !== PWRP71_RELEASE_MANIFEST_SHA256) {
    issues.push(sourceIssue("pwrp71_manifest_pin_drift", PWRP71_RELEASE_MANIFEST_PATH, "The imported PWRP 7.1 release manifest no longer matches its content pin."));
  }
  if (manifest.report_release !== PWQE51_RELEASE_IDENTITY.reportRelease || manifest.kind !== "content_binding_not_approval"
    || !/^[a-f0-9]{64}$/u.test(manifest.content_binding) || !manifest.files || Object.keys(manifest.files).length !== ALLOWED_FILES.size) {
    issues.push(sourceIssue("pwrp71_release_binding", PWRP71_RELEASE_MANIFEST_PATH, "The PWRP 7.1 manifest has an unexpected release identity or content population."));
  }
  for (const file of Object.keys(manifest.files ?? {})) {
    if (!ALLOWED_FILES.has(file)) issues.push(sourceIssue("pwrp71_unexpected_manifest_member", file, "The report release manifest includes an unreviewed content path."));
  }
  for (const file of ALLOWED_FILES) {
    if (!(file in (manifest.files ?? {}))) issues.push(sourceIssue("pwrp71_missing_manifest_member", file, "The report release manifest is missing a required prompt, schema, or contract."));
  }

  const packageRoot = path.join(workspaceRoot, PWRP71_SOURCE_DIRECTORY);
  try {
    const observed = await walk(packageRoot);
    const expected = new Set([...ALLOWED_FILES, "contracts/report_release_manifest.json"]);
    for (const extra of observed.files) if (!expected.has(extra)) issues.push(sourceIssue("pwrp71_unexpected_file", extra, "An unpinned file was added to the active reporting source."));
    for (const missing of expected) if (!observed.files.includes(missing)) issues.push(sourceIssue("pwrp71_missing_file", missing, "A pinned active reporting source file is missing."));
    for (const link of observed.symlinks) issues.push(sourceIssue("pwrp71_symlink", link, "Symbolic links are not allowed in the active reporting source."));
    for (const [relative, expectedDigest] of Object.entries(manifest.files ?? {})) {
      if (relative.startsWith("/") || relative.split("/").some((part) => part === "." || part === "..")
        || !/^[a-f0-9]{64}$/u.test(expectedDigest)) {
        issues.push(sourceIssue("pwrp71_unsafe_manifest_entry", relative, "Manifest paths must be safe relative paths with lowercase SHA-256 values."));
        continue;
      }
      try {
        const absolute = path.join(packageRoot, ...relative.split("/"));
        const metadata = await stat(absolute);
        if (!metadata.isFile()) throw new Error("Manifest entry is not a regular file.");
        const actualDigest = sha256(await readFile(absolute));
        if (actualDigest !== expectedDigest) issues.push(sourceIssue("pwrp71_content_drift", relative, `Expected ${expectedDigest}; found ${actualDigest}.`));
      } catch (error) {
        if (!issues.some((entry) => entry.code === "pwrp71_missing_file" && entry.path === relative)) {
          issues.push(sourceIssue("pwrp71_file_unreadable", relative, String(error)));
        }
      }
    }
  } catch (error) {
    issues.push(sourceIssue("pwrp71_package_unreadable", PWRP71_SOURCE_DIRECTORY, String(error)));
  }
  return issues.length === 0 ? { ok: true, value: manifest, issues: [] } : { ok: false, issues };
}

async function readJson<T>(workspaceRoot: string, relativePath: string): Promise<T> {
  return JSON.parse(await readFile(path.join(workspaceRoot, PWRP71_SOURCE_DIRECTORY, ...relativePath.split("/")), "utf8")) as T;
}

async function loadPackage(workspaceRoot: string): Promise<Pwrp71SourcePackage> {
  const integrity = await verifyPwrp71SourceIntegrity(workspaceRoot);
  if (!integrity.ok) throw new Error(`PWRP 7.1 source integrity failed: ${JSON.stringify(integrity.issues)}`);
  const [policy, promptValues, reportDraft, reportReview, reportFormulation, reportNarrative, reportPresentation, constructGuide] = await Promise.all([
    readJson<Pwrp71ReportPolicy>(workspaceRoot, POLICY_FILE),
    Promise.all(Object.values(PWRP71_PROMPT_FILES).map((file) => readFile(path.join(workspaceRoot, PWRP71_SOURCE_DIRECTORY, ...file.split("/")), "utf8"))),
    readJson<JsonSchema>(workspaceRoot, DRAFT_SCHEMA_FILE),
    readJson<JsonSchema>(workspaceRoot, REVIEW_SCHEMA_FILE),
    readJson<JsonSchema>(workspaceRoot, FORMULATION_SCHEMA_FILE),
    readJson<JsonSchema>(workspaceRoot, NARRATIVE_SCHEMA_FILE),
    readJson<JsonSchema>(workspaceRoot, PRESENTATION_SCHEMA_FILE),
    readFile(path.join(workspaceRoot, PWRP71_SOURCE_DIRECTORY, "contracts/CONSTRUCT_GUIDE.md"), "utf8"),
  ]);
  if (policy.prompt_composition !== "source_authorship_all_lenses"
    || policy.release !== integrity.value.report_release
    || policy.shared_prompt !== PWRP71_PROMPT_FILES.shared
    || policy.voice_companion_prompt !== PWRP71_PROMPT_FILES.voiceCompanion
    || policy.compatible_question_release !== PWQE51_RELEASE_IDENTITY.questionRelease
    || policy.compatible_router_source_sha256 !== PWQE51_RELEASE_IDENTITY.sourceSha256
    || policy.compatible_router_format !== "patternwork-router-evidence-v1"
    || policy.activation !== "requires_external_provider_qualification_and_authorized_release_approval"
    || policy.runtime_implementation !== "shared_runtime_adapter"
    || policy.findings_cardinality.minimum !== null || policy.findings_cardinality.maximum !== null
    || policy.findings_cardinality.theoretical_balance_required !== false
    || policy.provider_data_handling?.assessment_content !== "permitted_when_respondent_names_account_ids_and_emails_are_omitted"
    || policy.provider_data_handling?.respondent_full_name !== "prohibited"
    || policy.provider_data_handling?.test_assessment_content !== "permitted_for_all_report_types_when_respondent_names_account_ids_and_emails_are_omitted"
    || policy.provider_data_handling?.respondent_first_name !== "prohibited"
    || policy.provider_data_handling?.respondent_last_name !== "prohibited"
    || policy.provider_data_handling?.respondent_alias_or_nickname !== "prohibited"
    || policy.provider_data_handling?.respondent_identity_fields !== "prohibited"
    || policy.provider_data_handling?.respondent_account_id !== "prohibited"
    || policy.provider_data_handling?.respondent_email !== "prohibited"
    || policy.provider_data_handling?.session_identifier !== "permitted_when_schema_validated_as_opaque_id"
    || policy.provider_data_handling?.snapshot_identifier !== "permitted_when_schema_validated_as_opaque_id"
    || policy.provider_data_handling?.author_generated_entity_labels !== "permitted_when_schema_validated"
    || policy.provider_data_handling?.additional_privacy_approval !== "not_required_for_identity_free_test_assessment_evidence"
    || policy.provider_data_handling?.provider_destination !== "openrouter"
    || policy.provider_data_handling?.provider_retention !== "zdr_not_required_no_zero_retention_promise"
    || policy.provider_data_handling?.provider_data_collection !== "deny_required"
    || policy.provider_data_handling?.test_dispatch_paths !== "budgeted_report_dev_and_journaled_pwrp71_qualification_only"
    || policy.provider_data_handling?.production_activation !== "separate_reviewed_qualification_and_release_approval") {
    throw new Error("PWRP 7.1 report policy does not match the candidate source, activation gate, or unbounded findings contract.");
  }
  const prompts = Object.fromEntries(Object.keys(PWRP71_PROMPT_FILES).map((key, index) => [key, promptValues[index]])) as Record<Pwrp71PromptKey, string>;
  for (const [key, prompt] of Object.entries(prompts)) {
    if (!prompt.trim() || (key !== "sourceRepair" && !prompt.startsWith("#"))) {
      throw new Error(`PWRP 7.1 prompt ${key} is empty or has an invalid format.`);
    }
  }
  try {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    ajv.compile(reportDraft as object);
    ajv.compile(reportReview as object);
    ajv.compile(reportFormulation as object);
    ajv.compile(formulationAuthoringSchema(reportFormulation as Record<string, any>) as object);
    ajv.compile(reportNarrative as object);
    ajv.compile(reportPresentation as object);
  } catch (error) {
    throw new Error(`PWRP 7.1 schema compilation failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return {
    manifest: integrity.value,
    manifestSha256: PWRP71_RELEASE_MANIFEST_SHA256,
    policy,
    prompts,
    constructGuide,
    schemas: { reportDraft, reportReview, reportFormulation, reportNarrative, reportPresentation },
  };
}

const packageCache = new Map<string, Promise<Pwrp71SourcePackage>>();

export async function loadPwrp71SourcePackage(workspaceRoot = process.cwd()): Promise<Pwrp71SourcePackage> {
  const root = path.resolve(workspaceRoot);
  let pending = packageCache.get(root);
  if (!pending) {
    pending = loadPackage(root);
    packageCache.set(root, pending);
    pending.catch(() => packageCache.delete(root));
  }
  return pending;
}
