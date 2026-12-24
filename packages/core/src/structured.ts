import { approvalOutputProperties, approvalOutputRules, approvalOutputSchema } from "./approvals.js";
import {
  STRUCTURED_FIELD_LIMITS, STRUCTURED_ITEM_TYPES, type JsonField, type JsonFieldItem,
} from "./nodes/fields.js";

const FIELD_NAME = /^[a-zA-Z0-9_-]{1,80}$/;
const RESERVED_FIELDS = new Set(["text", "json", "__proto__"]);
const ALLOWED_TYPES = new Set<string>([...STRUCTURED_ITEM_TYPES, "date", "image"]);

function enumOptions(options: readonly string[] | undefined): string[] {
  return (options ?? []).map(option => option.trim()).filter(Boolean);
}

/** Validates configured structured fields, including recursively nested array item schemas. */
export function structuredFieldsProblem(fields: readonly JsonField[], options: { label?: string } = {}): string | null {
  const subject = options.label === undefined ? "Structured output" : `${options.label} structured output`;
  if (fields.length === 0) return `${subject} needs at least one field.`;
  const total = { count: 0 };
  const problem = checkFieldList(fields, "", 0, true, total, subject);
  return problem === null ? null : `${subject}: ${problem}`;
}

function checkFieldList(
  fields: readonly JsonField[], path: string, depth: number, topLevel: boolean, total: { count: number }, subject: string,
): string | null {
  const max = topLevel ? STRUCTURED_FIELD_LIMITS.topLevel : STRUCTURED_FIELD_LIMITS.nested;
  if (fields.length > max) {
    return topLevel
      ? `Add at most ${STRUCTURED_FIELD_LIMITS.topLevel} output fields.`
      : `Add at most ${max} fields inside one object.`;
  }
  const seen = new Set<string>();
  for (const field of fields) {
    const label = topLevel ? `field “${field.name}”` : `field “${path}${field.name}”`;
    if (!FIELD_NAME.test(field.name))
      return `${label} needs a name with 1–80 letters, digits, “_” or “-”.`;
    if (topLevel && RESERVED_FIELDS.has(field.name))
      return `field name “${field.name}” is reserved.`;
    if (seen.has(field.name)) return `field “${path}${field.name}” appears more than once.`;
    seen.add(field.name);
    const problem = checkSchemaNode(field, label, `${path}${field.name}`, depth, total, subject);
    if (problem !== null) return problem;
  }
  return null;
}

function checkSchemaNode(
  node: JsonFieldItem, label: string, path: string, depth: number, total: { count: number }, subject: string,
): string | null {
  total.count += 1;
  if (total.count > STRUCTURED_FIELD_LIMITS.total)
    return `${subject} has more than ${STRUCTURED_FIELD_LIMITS.total} fields in total.`;
  if (!ALLOWED_TYPES.has(node.type)) return `${label} uses unsupported type “${node.type}”.`;
  if (depth > STRUCTURED_FIELD_LIMITS.depth)
    return `fields are nested more than ${STRUCTURED_FIELD_LIMITS.depth} levels deep.`;
  if (node.type === "approval_items" && node.approval !== undefined) {
    const config = approvalOutputSchema.safeParse(node.approval);
    if (!config.success) return `${label}: ${config.error.issues[0]?.message}`;
  }
  if (node.type === "enum") {
    const values = enumOptions(node.options);
    if (values.length === 0) return `enum ${label} needs at least one option.`;
    if (new Set(values).size !== values.length) return `enum ${label} has duplicate options.`;
    return null;
  }
  if (node.type === "array" && node.items !== undefined) {
    return checkSchemaNode(node.items, `items of ${label}`, `${path}[]`, depth + 1, total, subject);
  }
  if (node.type === "object") {
    const fields = node.fields ?? [];
    if (fields.length === 0) return `object ${label} needs at least one field.`;
    return checkFieldList(fields, `${path}.`, depth, false, total, subject);
  }
  return null;
}

/** Keep provider schema and prompt instructions aligned, including in JSON-only mode. */
export function structuredDescription(node: Pick<JsonFieldItem, "type" | "description">): string {
  const description = node.description?.trim() ?? "";
  if (node.type !== "markdown") return description;
  return [description, "Format this string as Markdown. Use backticks for inline code and fenced code blocks with a language tag for multiline code. Preserve code indentation."].filter(Boolean).join(" ");
}

function withDescription(schema: Record<string, unknown>, description: string | undefined): Record<string, unknown> {
  const text = description?.trim();
  return text ? { ...schema, description: text } : schema;
}

function buildSchemaNode(node: JsonFieldItem): Record<string, unknown> | undefined {
  switch (node.type) {
    case "markdown":
      return withDescription({ type: "string" }, structuredDescription(node));
    case "text":
    case "date":
    case "image":
      return withDescription({ type: "string" }, node.description);
    case "number":
      return withDescription({ type: "number" }, node.description);
    case "boolean":
      return withDescription({ type: "boolean" }, node.description);
    case "enum":
      return withDescription({ type: "string", enum: enumOptions(node.options) }, node.description);
    case "approval_items": {
      const { formats, requireAll, minItems, maxItems, minOptions, maxOptions, descriptions } = approvalOutputRules(node.approval);
      return withDescription({
        type: "array", minItems, maxItems,
        items: {
          type: "object",
          properties: {
            key: { type: "string", description: descriptions.key },
            name: { type: "string", description: descriptions.name },
            format: { type: "string", enum: formats, description: descriptions.format },
            required: { type: "boolean", ...(requireAll && { enum: [true] }), description: descriptions.required },
            value: { type: "string", description: descriptions.value },
            options: {
              type: "array", items: { type: "string" },
              // Mixed-format lists also accept text/Markdown items, whose options must be [].
              minItems: formats.every(format => format === "choice") ? minOptions : 0,
              maxItems: formats.includes("choice") ? maxOptions : 0, description: descriptions.options,
            },
          },
          required: [...approvalOutputProperties],
          additionalProperties: false,
        },
      }, node.description);
    }
    case "array": {
      // Arbitrary arrays have no strict element schema; the caller falls back to JSON mode.
      if (node.items === undefined) return undefined;
      const items = buildSchemaNode(node.items);
      if (items === undefined) return undefined;
      return withDescription({ type: "array", items }, node.description);
    }
    case "object": {
      const fields = node.fields ?? [];
      const properties: Record<string, unknown> = {};
      const required: string[] = [];
      for (const field of fields) {
        const property = buildSchemaNode(field);
        if (property === undefined) return undefined;
        properties[field.name] = property;
        required.push(field.name);
      }
      return withDescription({
        type: "object", properties, required, additionalProperties: false,
      }, node.description);
    }
    case "json":
      return undefined;
  }
}

/**
 * Strict JSON Schema for a structured model reply. Returns undefined when a field accepts arbitrary
 * JSON, because strict providers need a concrete schema for every value; callers then use JSON mode.
 */
export function buildStructuredJsonSchema(fields: readonly JsonField[]): Record<string, unknown> | undefined {
  if (fields.length === 0) return undefined;
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const field of fields) {
    const property = buildSchemaNode(field);
    if (property === undefined) return undefined;
    properties[field.name] = property;
    required.push(field.name);
  }
  return { type: "object", properties, required, additionalProperties: false };
}

/** Provider-safe schema name (letters, digits, `_` or `-`, at most 64 characters). */
export function structuredSchemaName(kind: string, nodeId: string): string {
  return `flowistry_${kind}_${nodeId}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
}
