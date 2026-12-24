import type { PortType } from "@flowistry/core";

/** Converts one wired value into the JSON value its field kind promises. */
export function encodeValue(name: string, type: PortType, value: string): unknown {
  const text = value.trim();
  if (type === "number") {
    const parsed = text === "" ? Number.NaN : Number(text);
    if (!Number.isFinite(parsed)) throw new Error(`“${name}” is not a number: “${value}”.`);
    return parsed;
  }
  if (type === "boolean") {
    if (text === "" || text === "false" || text === "no") return false;
    if (text === "true" || text === "yes") return true;
    throw new Error(`“${name}” must be true or false, not “${value}”.`);
  }
  if (type === "json" || type === "array" || type === "approval_items") {
    let parsed: unknown;
    try { parsed = JSON.parse(value); }
    catch { throw new Error(`“${name}” is not valid JSON.`); }
    if ((type === "array" || type === "approval_items") && !Array.isArray(parsed))
      throw new Error(`“${name}” must be a JSON array.`);
    return parsed;
  }
  return value;
}
