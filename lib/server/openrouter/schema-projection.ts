import type { JsonObject } from "../../question-engine/types.ts";

/** JSON Schema metadata and keywords rejected by the current OpenRouter strict-output path. */
export const OPENROUTER_UNSUPPORTED_STRICT_SCHEMA_KEYS = new Set([
  "$schema", "$id", "title", "description", "allOf", "if", "then", "else", "uniqueItems",
]);

/**
 * Project a full local schema onto the currently supported OpenRouter strict-output subset.
 * This is only a wire-format transform. Callers must retain and validate against the original
 * schema locally; allOf/conditional and uniqueItems guarantees are not enforced here.
 */
export function projectOpenRouterStrictSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(projectOpenRouterStrictSchema);
  if (!value || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  const projected = Object.fromEntries(Object.entries(record)
    .filter(([key]) => !OPENROUTER_UNSUPPORTED_STRICT_SCHEMA_KEYS.has(key))
    .map(([key, child]) => [key,
      key === "properties" || key === "$defs" || key === "definitions"
        ? projectSchemaMap(child)
        : key === "items" || key === "additionalProperties" || key === "not" || key === "contains"
          ? projectOpenRouterStrictSchema(child)
          : key === "anyOf" || key === "oneOf" || key === "prefixItems"
            ? Array.isArray(child) ? child.map(projectOpenRouterStrictSchema) : child
            : child,
    ]));
  if (!("type" in projected)) {
    const inferredType = inferPrimitiveEnumType(projected);
    if (inferredType) projected.type = inferredType;
  }
  return projectQuotedStringChoices(projected);
}

/**
 * Some strict-output grammars reject quotes and newlines in enum/const literals.
 * An anchored, escaped pattern expresses the same finite string set on the wire.
 * The original schema and identifiers remain unchanged for local validation.
 */
function projectQuotedStringChoices(schema: Record<string, unknown>): Record<string, unknown> {
  const values = Array.isArray(schema.enum)
    ? schema.enum
    : Object.hasOwn(schema, "const") ? [schema.const] : undefined;
  if (schema.type !== "string" || !values?.length
    || !values.every((value): value is string => typeof value === "string")
    || !values.some(value => /["\r\n]/u.test(value))) return schema;

  // Intersect an existing pattern/const rather than overwrite its restriction.
  const priorPattern = typeof schema.pattern === "string" ? new RegExp(schema.pattern, "u") : undefined;
  const allowed = [...new Set(values)].filter(value =>
    (!Object.hasOwn(schema, "const") || value === schema.const) && (!priorPattern || priorPattern.test(value)));
  if (!allowed.length) throw new Error("Strict string choices have no value satisfying their existing constraints.");
  const escaped = allowed.map(value => value
    .replace(/[\\^$.*+?()[\]{}|]/gu, "\\$&")
    .replace(/["\u0000-\u001f\u2028\u2029]/gu, character => "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0")));
  const projected: Record<string, unknown> = { ...schema, pattern: "^(?:" + escaped.join("|") + ")$" };
  delete projected.enum;
  delete projected.const;
  return projected;
}

/** OpenAI strict Structured Outputs requires a declared type alongside enum/const. */
function inferPrimitiveEnumType(schema: Record<string, unknown>): "string" | "number" | "boolean" | undefined {
  const values = Array.isArray(schema.enum)
    ? schema.enum
    : Object.hasOwn(schema, "const") ? [schema.const] : undefined;
  if (!values?.length) return undefined;
  const primitiveTypes = new Set(values.map((value) => {
    if (typeof value === "string") return "string";
    if (typeof value === "number" && Number.isFinite(value)) return "number";
    if (typeof value === "boolean") return "boolean";
    return "unsupported";
  }));
  if (primitiveTypes.size !== 1) return undefined;
  const [type] = primitiveTypes;
  return type === "string" || type === "number" || type === "boolean" ? type : undefined;
}

function projectSchemaMap(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .map(([key, schema]) => [key, projectOpenRouterStrictSchema(schema)]));
}

export function projectOpenRouterStrictSchemaObject(value: JsonObject): JsonObject {
  return projectOpenRouterStrictSchema(value) as JsonObject;
}
