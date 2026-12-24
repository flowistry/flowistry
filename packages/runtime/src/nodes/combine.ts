import type { NodeContext, Ports } from "./types.js";
import { encodeValue } from "./encode.js";

/** Packs every configured field into one JSON object on the `json` port. */
export async function combine({ node, inputs }: NodeContext): Promise<Ports> {
  const fields = node.jsonFields ?? [];
  if (fields.length === 0) throw new Error("Combine fields has no fields yet — add at least one.");
  const packed: Record<string, unknown> = {};
  for (const field of fields) {
    const value = inputs[field.name];
    if (value === undefined) throw new Error(`Combine fields: “${field.name}” has no value.`);
    packed[field.name] = encodeValue(field.name, field.type, value);
  }
  return { json: JSON.stringify(packed) };
}
