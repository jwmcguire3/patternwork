import assert from "node:assert/strict";
import Ajv2020 from "ajv/dist/2020.js";
import test from "node:test";
import { projectOpenRouterStrictSchemaObject } from "../../lib/server/openrouter/schema-projection.ts";
import { loadPwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";
import { SOURCE_MANUSCRIPT_SCHEMA, sourceAnnotationAuthoringSchema } from "../../lib/server/reports/pwrp71-source-annotation.ts";
import { sourceReviewAuthoringSchema } from "../../lib/server/reports/pwrp71-source-review.ts";
import type { JsonObject, ReportType } from "../../lib/question-engine/types.ts";

function assertOpenAiStrictSchema(value: unknown, path = "$", root = true): void {
  assert.ok(value && typeof value === "object" && !Array.isArray(value), `${path} must be a schema object`);
  const schema = value as Record<string, unknown>;
  if (root) assert.equal(schema.type, "object", "the strict response schema root must be an object");
  assert.ok(schema.type || schema.$ref || schema.anyOf, `${path} must declare a type or supported composition`);
  if (schema.enum !== undefined || Object.hasOwn(schema, "const")) {
    assert.ok(["string", "number", "boolean"].includes(String(schema.type)), `${path} enum/const must declare its primitive type`);
    const values = Array.isArray(schema.enum) ? schema.enum : [schema.const];
    for (const entry of values) {
      assert.equal(typeof entry, schema.type, `${path} type must match its enum/const values`);
      if (typeof entry === "string") assert.doesNotMatch(entry, /["\r\n]/u,
        "quoted or multiline literals must use a wire-compatible exact-membership pattern");
    }
  }
  if (schema.type === "object") {
    assert.equal(schema.additionalProperties, false, `${path} must close additional properties`);
    assert.ok(schema.properties && typeof schema.properties === "object" && !Array.isArray(schema.properties), `${path}.properties must be an object`);
    const properties = schema.properties as Record<string, unknown>;
    assert.deepEqual(new Set(schema.required as string[]), new Set(Object.keys(properties)), `${path} must require every property`);
    for (const [name, child] of Object.entries(properties)) assertOpenAiStrictSchema(child, `${path}.properties.${name}`, false);
  }
  if (schema.type === "array") assertOpenAiStrictSchema(schema.items, `${path}.items`, false);
  if (schema.$defs && typeof schema.$defs === "object" && !Array.isArray(schema.$defs)) {
    for (const [name, child] of Object.entries(schema.$defs as Record<string, unknown>)) assertOpenAiStrictSchema(child, `${path}.$defs.${name}`, false);
  }
  for (const key of ["anyOf", "oneOf", "prefixItems"] as const) {
    const branches = schema[key];
    if (Array.isArray(branches)) branches.forEach((child, index) => assertOpenAiStrictSchema(child, `${path}.${key}[${index}]`, false));
  }
}

function countEnumAndConstNodes(value: unknown): number {
  if (Array.isArray(value)) return value.reduce((total, child) => total + countEnumAndConstNodes(child), 0);
  if (!value || typeof value !== "object") return 0;
  const record = value as Record<string, unknown>;
  const ownNode = record.enum !== undefined || Object.hasOwn(record, "const") ? 1 : 0;
  return ownNode + Object.values(record).reduce<number>((total, child) => total + countEnumAndConstNodes(child), 0);
}

test("OpenRouter projection strips unsupported schema keywords while preserving closed nested contracts", () => {
  const fullSchema = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "Wire projection fixture",
    type: "object",
    additionalProperties: false,
    properties: {
      title: { type: "string", minLength: 1 },
      nested: {
        type: "object",
        additionalProperties: false,
        properties: { requiredValue: { type: "string" } },
        required: ["requiredValue"],
        if: { properties: { requiredValue: { const: "special" } } },
        then: { required: ["conditional"] },
        else: { required: ["fallback"] },
      },
      tags: { type: "array", items: { type: "string" }, uniqueItems: true },
    },
    required: ["title", "nested", "tags"],
    allOf: [{ properties: { nested: { required: ["requiredValue"] } } }],
  };
  const wire = projectOpenRouterStrictSchemaObject(fullSchema);
  const nested = (wire.properties as Record<string, Record<string, unknown>>).nested;
  assert.equal(wire.title, undefined);
  assert.equal(wire.allOf, undefined);
  assert.deepEqual(wire.required, ["title", "nested", "tags"]);
  assert.equal(wire.additionalProperties, false);
  assert.ok((wire.properties as Record<string, unknown>).title, "a data field named title is retained");
  assert.deepEqual(nested.required, ["requiredValue"]);
  assert.equal(nested.additionalProperties, false);
  assert.equal(nested.if, undefined);
  assert.equal(nested.then, undefined);
  assert.equal(nested.else, undefined);
  assert.equal(((wire.properties as Record<string, Record<string, unknown>>).tags).uniqueItems, undefined);

  const localValidate = new Ajv2020({ allErrors: true, strict: false }).compile(fullSchema);
  assert.equal(localValidate({ title: "ok", nested: {}, tags: ["same", "same"] }), false,
    "the full local schema remains authoritative for rules absent from the projected wire schema");
  const wireValidate = new Ajv2020({ allErrors: true, strict: false }).compile(wire);
  const projectionOnlyCase = { title: "ok", nested: { requiredValue: "special" }, tags: ["same", "same"] };
  assert.equal(localValidate(projectionOnlyCase), false, "local conditional and uniqueItems rules reject this case");
  assert.equal(wireValidate(projectionOnlyCase), true, "the provider projection may omit these rules, so local validation must run after generation");
  assert.equal(wireValidate({ title: "ok", nested: {}, tags: [] }), false, "nested required fields remain enforced by both schemas");
});

test("OpenAI strict projection declares types for primitive enum and const fields", () => {
  const wire = projectOpenRouterStrictSchemaObject({
    type: "object",
    additionalProperties: false,
    properties: { choice: { enum: ["yes", "no"] }, release: { const: "candidate.1" } },
    required: ["choice", "release"],
  });
  const properties = wire.properties as Record<string, Record<string, unknown>>;
  assert.equal(properties.choice.type, "string");
  assert.equal(properties.release.type, "string");
  assertOpenAiStrictSchema(wire);
});

test("all current PWRP 7.1 provider stage schemas project to OpenAI strict-compatible shapes", async () => {
  const source = await loadPwrp71SourcePackage();
  const packet: JsonObject = { observations: [{id:"obs-1"}], episodes: [{id:"occurrence-1"}], referent_scopes: [] };
  const acceptedLayers = Object.fromEntries(["IFS", "PV", "ATT"].map(type => [type, {
    claims: [{id: "claim-1"}], name_registry: [{name_id: "N01", name: type + ' "Pause"', author_generated: true,
      entity_kind: type === "IFS" ? "ifs_part" : "descriptive_pattern", role: type === "IFS" ? "protective_part" : "descriptive_pattern"}],
  }]));
  const anchors = [{anchor_id:"paragraph-1",kind:"paragraph" as const,section_id:"section-1",text:"A response."}];
  for (const reportType of ["MAP", "IFS", "PV", "ATT", "SYNTHESIS"] as ReportType[]) {
    const stages = {
      manuscript: SOURCE_MANUSCRIPT_SCHEMA,
      annotation: sourceAnnotationAuthoringSchema(source.schemas.reportFormulation as JsonObject, packet, reportType, anchors, acceptedLayers),
      source_review: sourceReviewAuthoringSchema(reportType),
    };
    for (const [stage, local] of Object.entries(stages)) {
      const wire = projectOpenRouterStrictSchemaObject(local as JsonObject);
      assertOpenAiStrictSchema(wire, `$.${reportType}.${stage}`);
      assert.ok(stage === "manuscript" || countEnumAndConstNodes(wire) > 0, "reference and judgment enums survive projection");
      if (reportType === "SYNTHESIS" && stage === "annotation") {
        const nameItem = (schema: JsonObject): JsonObject => {
          const registry = (schema.properties as JsonObject).name_registry as JsonObject;
          return registry.items as JsonObject;
        };
        const ajv = new Ajv2020({ allErrors: true, strict: false });
        for (const shape of [local, wire]) {
          const check = ajv.compile(nameItem(shape));
          for (const [layer, draft] of Object.entries(acceptedLayers)) {
            const row = { ...draft.name_registry[0], name_id: JSON.stringify([layer, "N01"]), supporting_claim_ids: ["C1"] };
            assert.equal(check(row), true, "retain exact inherited identity " + layer);
            assert.equal(check({ ...row, name: "Pause" }), false, "a quoted label must match exactly");
            for (const id of [JSON.stringify(["IFS", "unknown"]), '["IFS","N01"]\n', '["IFS","N01"]\r\n',
              '["IFS","N01"]\u2028', '[\\"IFS\\",\\"N01\\"]', '["IFS","N01"]suffix']) {
              assert.equal(check({ ...row, name_id: id }), false, "reject altered inherited ID " + JSON.stringify(id));
            }
          }
          assert.equal(check({ ...acceptedLayers.ATT.name_registry[0], name: "A new title", name_id: "local-name",
            supporting_claim_ids: ["C1"] }), true, "new unqualified descriptive labels remain possible");
        }
      }
    }
    assert.equal((stages.source_review.properties as JsonObject).reviewed_draft_sha256, undefined, "runtime review hashes are bound after authoring");
  }
});

test("quoted and multiline choices keep exact membership without changing local identifiers", () => {
  const values = ['["IFS","N01"]', 'a.b["x"]\\tail', "line\nbreak", "carriage\rreturn", 'emoji🙂"part"'];
  const local = { type: "string", enum: values, minLength: 1 } as JsonObject;
  const before = structuredClone(local);
  const wire = projectOpenRouterStrictSchemaObject(local);
  assert.deepEqual(local, before);
  assert.equal(wire.enum, undefined);
  assert.equal(wire.type, "string");
  assert.equal(wire.minLength, 1);
  assert.doesNotMatch(wire.pattern as string, /["\r\n]/u);
  const ajv = new Ajv2020({ strict: false });
  const validateLocal = ajv.compile(local), validateWire = ajv.compile(wire);
  for (const value of [...values, ...values.flatMap(value => [value + "\n", value + "\r", value + "\u2028",
    value + "x", "x" + value]), 'aXb["x"]\\tail', '["IFS","N02"]', "", null, 4]) {
    assert.equal(validateWire(value), validateLocal(value), JSON.stringify(value));
  }
  const constant = projectOpenRouterStrictSchemaObject({ const: 'a"b' });
  assert.equal(constant.type, "string");
  assert.equal(constant.const, undefined);
  assert.equal(ajv.compile(constant)('a"b'), true);
  assert.equal(ajv.compile(constant)('a"b\n'), false);
});

test("literal projection preserves intersecting constraints and safe enums", () => {
  const ajv = new Ajv2020({ strict: false });
  const fixtures: JsonObject[] = [
    { type: "string", enum: ['keep"x', 'drop"x'], pattern: "^keep", minLength: 3 },
    { type: "string", enum: ['keep"x', 'drop"x'], const: 'keep"x' },
    { type: "string", enum: ['keep"x', 'drop"long'], anyOf: [{ type: "string", maxLength: 6 }] },
  ];
  for (const local of fixtures) {
    const wire = projectOpenRouterStrictSchemaObject(local);
    const validateLocal = ajv.compile(local), validateWire = ajv.compile(wire);
    for (const value of ['keep"x', 'drop"x', 'drop"long', 'keep"x\n', "keep", ""]) {
      assert.equal(validateWire(value), validateLocal(value), JSON.stringify(value));
    }
  }
  assert.deepEqual(projectOpenRouterStrictSchemaObject({ type: "string", enum: ["yes", "no"] }),
    { type: "string", enum: ["yes", "no"] });
  assert.throws(() => projectOpenRouterStrictSchemaObject({
    type: "string", enum: ['a"b'], pattern: "^other",
  }), /no value satisfying/u, "an impossible intersection must not become a broader schema");
});
