import {
  approvalItemsInput, approvalOutputProperties, approvalOutputRules, buildStructuredJsonSchema, llmUsesFields, structuredDescription,
  structuredSchemaName, type GraphNode, type JsonField, type JsonFieldItem, type LlmResponseFormat,
} from "@flowistry/core";
import type { Ports } from "./types.js";

const FIELD_TYPE_HINTS: Partial<Record<string, string>> = {
  text: "string",
  date: "string (YYYY-MM-DD)",
  image: "string (image URL)",
  number: "number",
  boolean: "true or false",
  json: "any JSON value (object, array, string, number or boolean)",
  array: "JSON array (use [] for an empty list, never a quoted string)",
};

function enumOptions(options: readonly string[] | undefined): string[] {
  return (options ?? []).map(option => option.trim()).filter(Boolean);
}

function enumHint(options: readonly string[] | undefined): string {
  return `one of ${enumOptions(options).map(option => JSON.stringify(option)).join(", ")} (use the exact value)`;
}

function itemHint(item: JsonFieldItem): string {
  if (item.type === "enum") return enumHint(item.options);
  if (item.type === "array") return FIELD_TYPE_HINTS.array!;
  if (item.type === "object") return "JSON object";
  return FIELD_TYPE_HINTS[item.type] ?? "string";
}

function approvalItemsLines(item: JsonFieldItem, prefix: string, suffix: string, indent: string): string[] {
  const { minItems, maxItems, descriptions } = approvalOutputRules(item.approval);
  const count = minItems === maxItems ? `exactly ${minItems}` : `${minItems}–${maxItems}`;
  return [
    `${indent}- ${prefix}JSON array of ${count} Human Approval Items${minItems === 0 ? " (use [] for none)" : ""}${suffix}. Each item is an object with:`,
    ...approvalOutputProperties.map(key => `${indent}  - ${key}: ${descriptions[key]}`),
  ];
}

function describeItem(item: JsonFieldItem, indent: string): string[] {
  const description = structuredDescription(item);
  const suffix = description ? ` — ${description}` : "";
  if (item.type === "approval_items") return approvalItemsLines(item, "", suffix, indent);
  if (item.type === "object") {
    const fields = item.fields ?? [];
    return [
      `${indent}- object with these fields${suffix}:`,
      ...fields.flatMap(field => describeField(field, `${indent}  `)),
    ];
  }
  if (item.type === "array") {
    return [
      `${indent}- JSON array${suffix}${item.items === undefined ? " (items may be any JSON value)" : ":"}`,
      ...(item.items === undefined ? [] : describeItem(item.items, `${indent}  `)),
    ];
  }
  return [`${indent}- ${itemHint(item)}${suffix}`];
}

function describeField(field: JsonField, indent = ""): string[] {
  const description = structuredDescription(field);
  const suffix = description ? ` — ${description}` : "";
  if (field.type === "approval_items")
    return approvalItemsLines(field, `${field.name}: `, suffix, indent);
  if (field.type === "array") {
    return [
      `${indent}- ${field.name}: JSON array${suffix}${field.items === undefined ? " (items may be any JSON value)" : "; items:"}`,
      ...(field.items === undefined ? [] : describeItem(field.items, `${indent}  `)),
    ];
  }
  if (field.type === "enum") return [`${indent}- ${field.name}: ${enumHint(field.options)}${suffix}`];
  return [`${indent}- ${field.name}: ${FIELD_TYPE_HINTS[field.type] ?? "string"}${suffix}`];
}

function convertEnum(label: string, options: readonly string[] | undefined, value: unknown): string {
  const values = enumOptions(options);
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean")
    throw new Error(`structured enum ${label} must be one of ${values.map(option => JSON.stringify(option)).join(", ")}.`);
  const text = String(value).trim();
  const exact = values.find(option => option === text);
  if (exact !== undefined) return exact;
  const folded = values.find(option => option.toLowerCase() === text.toLowerCase());
  if (folded !== undefined) return folded;
  throw new Error(`structured enum ${label} must be one of ${values.map(option => JSON.stringify(option)).join(", ")}; got ${JSON.stringify(value)}.`);
}

function normalizeApprovalItems(field: JsonFieldItem, label: string, value: unknown): unknown[] {
  if (!Array.isArray(value))
    throw new Error(`structured ${label} must be a JSON array of Human Approve items.`);
  const { minItems, maxItems, formats, requireAll, minOptions, maxOptions } = approvalOutputRules(field.approval);
  if (value.length < minItems) throw new Error(`structured ${label} needs at least ${minItems} item(s).`);
  if (value.length > maxItems) throw new Error(`structured ${label} allows at most ${maxItems} items.`);
  if (value.length === 0) return [];
  const parsed = approvalItemsInput.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.length ? ` (${issue.path.map(String).join(".")})` : "";
    throw new Error(`structured ${label}${path}: ${issue?.message ?? "invalid Human Approve items"}.`);
  }
  for (const [index, item] of parsed.data.entries()) {
    if (!formats.some(format => format === item.format))
      throw new Error(`structured ${label}[${index}].format must be one of ${formats.join(", ")}.`);
    if (requireAll && !item.required)
      throw new Error(`structured ${label}[${index}].required must be true.`);
    if (item.format === "choice" && (item.options!.length < minOptions || item.options!.length > maxOptions))
      throw new Error(`structured ${label}[${index}].options needs ${minOptions}–${maxOptions} choices.`);
    if (item.format !== "choice" && item.options?.length)
      throw new Error(`structured ${label}[${index}].options must be [] for ${item.format}.`);
    if (typeof item.value !== "string" || item.value.trim() === "")
      throw new Error(`structured ${label}[${index}].value must be a non-empty string.`);
  }
  return parsed.data.map(({ options, ...item }) => item.format === "choice" ? { ...item, options } : item);
}

function convertItem(item: JsonFieldItem, value: unknown, label: string): unknown {
  if (item.type === "approval_items") return normalizeApprovalItems(item, label, value);
  if (item.type === "enum") return convertEnum(label, item.options, value);
  if (item.type === "text" || item.type === "markdown" || item.type === "date" || item.type === "image") {
    if (typeof value !== "string") throw new Error(`structured ${label} must be a string.`);
    return value;
  }
  if (item.type === "number") {
    const parsed = typeof value === "number" ? value
      : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
    if (!Number.isFinite(parsed)) throw new Error(`structured ${label} must be a number.`);
    return parsed;
  }
  if (item.type === "boolean") {
    if (typeof value === "boolean") return value;
    if (typeof value === "string") {
      const text = value.trim().toLowerCase();
      if (text === "true" || text === "yes" || text === "1") return true;
      if (text === "false" || text === "no" || text === "0") return false;
    }
    throw new Error(`structured ${label} must be true or false.`);
  }
  if (item.type === "array") {
    if (!Array.isArray(value)) throw new Error(`structured ${label} must be a JSON array.`);
    if (item.items === undefined) return value;
    return value.map((entry, index) => convertItem(item.items!, entry, `${label}[${index}]`));
  }
  if (item.type === "object") {
    if (value === null || typeof value !== "object" || Array.isArray(value))
      throw new Error(`structured ${label} must be a JSON object.`);
    const object = value as Record<string, unknown>;
    const normalized: Record<string, unknown> = {};
    for (const field of item.fields ?? []) {
      if (!Object.hasOwn(object, field.name))
        throw new Error(`structured ${label} is missing field “${field.name}”.`);
      normalized[field.name] = convertItem(field, object[field.name], `${label}.${field.name}`);
    }
    return normalized;
  }
  return value;
}

function convertField(field: JsonField, value: unknown): string {
  const name = `field “${field.name}”`;
  if (field.type === "approval_items") return JSON.stringify(normalizeApprovalItems(field, name, value));
  if (field.type === "enum") return convertEnum(name, field.options, value);
  if (field.type === "markdown" && typeof value !== "string")
    throw new Error(`structured ${name} must be a string.`);
  if (field.type === "text") {
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    return JSON.stringify(value);
  }
  if (field.type === "number") {
    const parsed = typeof value === "number" ? value
      : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
    if (!Number.isFinite(parsed)) throw new Error(`structured ${name} must be a number.`);
    return String(parsed);
  }
  if (field.type === "boolean") {
    if (typeof value === "boolean") return String(value);
    if (typeof value === "string") {
      const text = value.trim().toLowerCase();
      if (text === "true" || text === "yes" || text === "1") return "true";
      if (text === "false" || text === "no" || text === "0") return "false";
    }
    throw new Error(`structured ${name} must be true or false.`);
  }
  if (field.type === "array") {
    if (!Array.isArray(value)) throw new Error(`structured ${name} must be a JSON array.`);
    const normalized = field.items === undefined
      ? value
      : value.map((entry, index) => convertItem(field.items!, entry, `${name}[${index}]`));
    return JSON.stringify(normalized);
  }
  if (field.type === "json")
    return typeof value === "string" ? value : JSON.stringify(value);
  return typeof value === "string" ? value : String(value);
}

/** Parses a structured reply, tolerating Markdown fences and surrounding prose if a provider adds them. */
function parseStructured(raw: string): Record<string, unknown> {
  let text = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text);
  if (fenced !== null) text = fenced[1]!.trim();
  const parse = (candidate: string): unknown => JSON.parse(candidate);
  let parsed: unknown;
  try { parsed = parse(text); }
  catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try { parsed = parse(text.slice(start, end + 1)); }
      catch { throw new Error("structured response is not valid JSON."); }
    } else throw new Error("structured response is not valid JSON.");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error("structured response must be a JSON object.");
  return parsed as Record<string, unknown>;
}

function readStructured(raw: string, fields: JsonField[]): Ports {
  const parsed = parseStructured(raw);
  // Fields mode has no text port: the named fields and the parsed object on json are the outputs.
  const outputs: Ports = { json: JSON.stringify(parsed) };
  for (const field of fields) {
    if (!Object.hasOwn(parsed, field.name))
      throw new Error(`structured response is missing field “${field.name}”.`);
    outputs[field.name] = convertField(field, parsed[field.name]);
  }
  return outputs;
}

/** Both model nodes validate only the final answer. A retry can request text, never execute tools. */
export function structuredOutput(node: GraphNode) {
  if (!llmUsesFields(node)) return undefined;
  const label = node.kind === "agent" ? "Agent" : "LLM Call";
  const fields = node.jsonFields ?? [];
  if (fields.length === 0)
    throw new Error(`${label} output is set to fields, but no output fields are configured.`);
  const jsonSchema = buildStructuredJsonSchema(fields);
  const responseFormat: LlmResponseFormat = jsonSchema === undefined
    ? "json"
    : { type: "json_schema", name: structuredSchemaName(node.kind, node.id), strict: true, schema: jsonSchema };
  const instructions = [
    "# Structured output",
    "Return a single valid JSON object. Do not wrap the object in Markdown fences. Escape newlines inside strings as \\n. Include these fields:",
    ...fields.flatMap(field => describeField(field)),
  ].join("\n");
  async function validate(raw: string, retry: (previous: string, feedback: string) => Promise<string>): Promise<Ports> {
    const retries = node.retries ?? 0;
    for (let attempt = 1; ; attempt++) {
      try {
        return readStructured(raw, fields);
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        if (attempt > retries)
          throw new Error(`${label}: ${reason} (after ${attempt} attempt${attempt === 1 ? "" : "s"})`);
        raw = await retry(raw, `Validation error: ${reason}\nCorrect only the final answer. Reply with just the JSON object.`);
      }
    }
  }
  return { instructions, responseFormat, validate };
}
