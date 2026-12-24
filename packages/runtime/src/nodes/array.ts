import type { NodeContext, Ports } from "./types.js";
import { encodeValue } from "./encode.js";

/** Collects every configured field into one JSON array, in field order. */
export async function array({ node, inputs }: NodeContext): Promise<Ports> {
  const fields = node.arrayFields ?? [];
  if (fields.length === 0) throw new Error("Array has no fields yet — add at least one.");
  const values: unknown[] = [];
  for (const field of fields) {
    const value = inputs[field.name];
    if (value === undefined) throw new Error(`Array: “${field.name}” has no value.`);
    values.push(encodeValue(field.name, field.type, value));
  }
  return { json: JSON.stringify(values) };
}
