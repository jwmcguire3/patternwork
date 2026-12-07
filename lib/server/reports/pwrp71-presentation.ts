import { createHash } from "node:crypto";
import { normalizeReferenceLists, withoutRuntimeFields } from "./pwrp71-bookkeeping.ts";

export type Row = Record<string, any>;
export interface Issue { code: string; path: string; message: string }

export interface PresentationBinding {
  formulation_sha256: string;
  writer_view_sha256: string;
  input_sha256: string;
  presentation_rules_sha256: string;
  planner_admission_sha256: string;
}

export interface PresentationEnvelope {
  contract: "PWRP-PRESENTATION-ENVELOPE-2";
  binding: PresentationBinding;
  presentation: Row;
  content_sha256: string;
}

export const PRESENTATION_RUNTIME = "pwrp71-presentation-9-admitted-composition";
export const PRESENTATION_CONTRACT = "PWRP-PRESENTATION-2" as const;

/** The contract is bound by the runtime request and added after authoring. */
export function presentationAuthoringSchema(schema: Row): Row {
  return withoutRuntimeFields(schema, ["presentation_contract"]);
}

/** Normalize reference sets and attach the fixed runtime contract. */
export function preparePresentation(value: Row): Row {
  const normalized = normalizeReferenceLists(value);
  return { ...normalized, presentation_contract: PRESENTATION_CONTRACT };
}

const bindingKeys = ["formulation_sha256", "writer_view_sha256", "input_sha256", "presentation_rules_sha256", "planner_admission_sha256"] as const;
const digestPattern = /^[a-f0-9]{64}$/u;

function object(value: unknown): Row | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Row : undefined;
}

function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.map(object).filter((row): row is Row => row !== undefined) : [];
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function canonical(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Canonical JSON cannot contain a non-finite number.");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const row = object(value);
  if (row) return `{${Object.keys(row).sort().map((key) => `${JSON.stringify(key)}:${canonical(row[key])}`).join(",")}}`;
  throw new TypeError(`Canonical JSON cannot contain ${typeof value}.`);
}

function digest(value: unknown): string {
  return createHash("sha256").update(canonical(value), "utf8").digest("hex");
}

function issue(code: string, path: string, message: string): Issue {
  return { code, path, message };
}

function uniqueNonemptyStrings(value: unknown): boolean {
  const ids = strings(value);
  return Array.isArray(value) && ids.length === value.length && ids.every((id) => id.length > 0) && new Set(ids).size === ids.length;
}

/** Mechanical reference and sequencing checks only; these do not approve semantic truth. */
export function presentationIssues(view: Row, presentation: Row): Issue[] {
  const issues: Issue[] = [];
  const add = (code: string, path: string, message: string) => issues.push(issue(code, path, message));
  const units = rows(view.units);
  const unitIds = new Set(units.map((unit) => unit.id).filter((id): id is string => typeof id === "string" && id.length > 0));
  const movementRows = rows(presentation.movements);
  if (presentation.presentation_contract !== PRESENTATION_CONTRACT) add("presentation_contract", "$.presentation_contract", "Use the current presentation contract.");
  if (typeof object(presentation.portrait_account)?.text !== "string" || !presentation.portrait_account.text.trim()) add("presentation_account_text", "$.portrait_account.text", "Provide a concise, connected account of the whole approved understanding.");
  const accountIds = presentation.portrait_account?.unit_ids;
  if (!Array.isArray(accountIds) || strings(accountIds).length !== accountIds.length) add("presentation_account_refs", "$.portrait_account.unit_ids", "Account references must be an array of current narratable unit IDs.");
  for (const id of strings(accountIds)) if (!unitIds.has(id)) add("presentation_account_reference", "$.portrait_account.unit_ids", `Unknown narratable unit reference: ${id}.`);

  if (!Array.isArray(presentation.movements) || movementRows.length !== presentation.movements.length) {
    add("presentation_movements", "$.movements", "Movements must be an array of reader movements.");
  }
  for (const [index, movement] of movementRows.entries()) {
    const path = `$.movements[${index}]`;
    for (const key of ["reader_gain", "approach"] as const) {
      if (typeof movement[key] !== "string" || !movement[key].trim()) add("presentation_movement_text", `${path}.${key}`, "Explain the reader's gain and how the movement earns it.");
    }
    if (!Array.isArray(movement.unit_ids) || strings(movement.unit_ids).length !== movement.unit_ids.length) add("presentation_movement_refs", `${path}.unit_ids`, "Movement references must be an array of current narratable unit IDs.");
    for (const id of strings(movement.unit_ids)) if (!unitIds.has(id)) add("presentation_movement_reference", `${path}.unit_ids`, `Unknown narratable unit reference: ${id}.`);
  }

  const requests = presentation.formulation_requests;
  if (!Array.isArray(requests)) add("presentation_requests", "$.formulation_requests", "Provide a formulation_requests array.");
  for (const [index, request] of rows(requests).entries()) {
    const path = `$.formulation_requests[${index}]`;
    if (!uniqueNonemptyStrings(request.unit_ids)) add("presentation_request_refs", `${path}.unit_ids`, "Requests must cite one or more unique existing narratable unit IDs.");
    for (const id of strings(request.unit_ids)) if (!unitIds.has(id)) add("presentation_request_reference", `${path}.unit_ids`, `Unknown narratable unit reference: ${id}.`);
    if (typeof request.detail !== "string" || !request.detail.trim()) add("presentation_request_detail", `${path}.detail`, "Describe the specific meaning or condition that is missing.");
  }

  return issues;
}

export function sealPresentation(presentation: Row, binding: PresentationBinding): PresentationEnvelope {
  const payload = {
    contract: "PWRP-PRESENTATION-ENVELOPE-2" as const,
    binding: { ...binding },
    presentation: structuredClone(presentation),
  };
  return { ...payload, content_sha256: digest(payload) };
}

export function presentationEnvelopeIssues(value: unknown, expected: Partial<PresentationBinding>): Issue[] {
  const issues: Issue[] = [];
  const add = (code: string, path: string, message: string) => issues.push(issue(code, path, message));
  const envelope = object(value);
  if (!envelope) return [issue("presentation_envelope", "$", "Presentation envelope must be an object.")];
  const envelopeKeys = ["contract", "binding", "presentation", "content_sha256"];
  if (Object.keys(envelope).some((key) => !envelopeKeys.includes(key)) || envelopeKeys.some((key) => !(key in envelope))) {
    add("presentation_envelope_shape", "$", "Presentation envelope must contain exactly its four contract fields.");
  }
  if (envelope.contract !== "PWRP-PRESENTATION-ENVELOPE-2") add("presentation_envelope_contract", "$.contract", "Presentation envelope contract is invalid.");
  const binding = object(envelope.binding);
  if (!binding || Object.keys(binding).some((key) => !bindingKeys.includes(key as typeof bindingKeys[number])) || bindingKeys.some((key) => !binding || !(key in binding))) {
    add("presentation_envelope_binding", "$.binding", "Binding must contain exactly the current presentation and planner-admission digest fields.");
  }
  for (const key of bindingKeys) {
    const valueAtKey = binding?.[key];
    if (typeof valueAtKey !== "string" || !digestPattern.test(valueAtKey)) add("presentation_envelope_digest", `$.binding.${key}`, "Binding values must be lowercase SHA-256 digests.");
    if (Object.prototype.hasOwnProperty.call(expected, key) && valueAtKey !== expected[key]) add("presentation_envelope_binding_mismatch", `$.binding.${key}`, "Presentation envelope does not match the expected current binding.");
  }
  if (!object(envelope.presentation)) add("presentation_envelope_content", "$.presentation", "Envelope must contain a presentation object.");
  if (typeof envelope.content_sha256 !== "string" || !digestPattern.test(envelope.content_sha256)) {
    add("presentation_envelope_content_digest", "$.content_sha256", "Content digest must be a lowercase SHA-256 digest.");
  } else if (object(envelope.presentation) && binding) {
    try {
      const payload = Object.fromEntries(Object.entries(envelope).filter(([key]) => key !== "content_sha256"));
      if (digest(payload) !== envelope.content_sha256) add("presentation_envelope_content_digest", "$.content_sha256", "Content digest does not match the current envelope payload.");
    } catch {
      add("presentation_envelope_content_digest", "$.content_sha256", "Envelope payload is not canonical JSON.");
    }
  }
  return issues;
}
