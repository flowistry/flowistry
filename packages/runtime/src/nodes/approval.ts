import { approvalFormats, approvalKey, approvalSubmission, reviewPort } from "@flowistry/core";
import { encodeValue } from "./encode.js";
import type { NodeContext, Ports } from "./types.js";

function parse(text: string, label: string): unknown {
  try { return JSON.parse(text); }
  catch { throw new Error(`Human Approve: ${label} must be valid JSON.`); }
}

/**
 * Collection mode accepts one item object, an array of item objects, or an array of JSON item strings
 * collected by a For each loop whose body ends in an Approval item node.
 */
function parseReviewItems(text: string): unknown[] {
  const raw = parse(text, "Review items");
  const entries = Array.isArray(raw) ? raw : [raw];
  return entries.map((entry, index) => {
    const item = typeof entry === "string" ? parse(entry, `Review item ${index + 1}`) : entry;
    if (item === null || typeof item !== "object" || Array.isArray(item))
      throw new Error(`Human Approve: review item ${index + 1} must be an object.`);
    return item;
  });
}

/** Builds one review item in the shape Human Approve collection mode expects. */
export async function approvalItem({ inputs }: NodeContext): Promise<Ports> {
  const key = (inputs.key ?? "").trim();
  const name = (inputs.name ?? "").trim();
  const formatInput = (inputs.format ?? "").trim() || "markdown";
  const requiredInput = (inputs.required ?? "").trim();
  if (!approvalKey.safeParse(key).success)
    throw new Error("Approval item: key must start with a letter and use only letters, numbers, underscores or hyphens.");
  if (name === "") throw new Error("Approval item: name is required.");
  if (name.length > 120) throw new Error("Approval item: name must be at most 120 characters.");
  if (!(approvalFormats as readonly string[]).includes(formatInput))
    throw new Error(`Approval item: format must be one of ${approvalFormats.join(", ")}.`);
  const format = formatInput as typeof approvalFormats[number];
  const required = requiredInput === "" ? true : encodeValue("Required", "boolean", requiredInput);
  const rawValue = inputs.value ?? "";
  if (format === "json") {
    const value = parse(rawValue, "Value");
    return { json: JSON.stringify({ key, name, format, required, value }) };
  }
  if (rawValue.trim() === "") throw new Error("Approval item: value is required.");
  if (format === "choice") {
    const rawOptions = (inputs.options ?? "").trim();
    let options: string[];
    if (rawOptions.startsWith("[")) {
      let parsed: unknown;
      try { parsed = JSON.parse(rawOptions); }
      catch { throw new Error("Approval item: options must be a JSON array of strings or a comma-separated list."); }
      if (!Array.isArray(parsed) || parsed.some(option => typeof option !== "string"))
        throw new Error("Approval item: options must be a JSON array of strings or a comma-separated list.");
      options = parsed.map(option => option.trim()).filter(Boolean);
    } else {
      options = rawOptions.split(/[\n,]/).map(option => option.trim()).filter(Boolean);
    }
    if (options.length < 2) throw new Error("Approval item: a choice item needs at least two answer options.");
    if (new Set(options).size !== options.length) throw new Error("Approval item: answer options must be unique.");
    const allowCustom = inputs.allowCustomAnswer?.trim();
    const allowCustomAnswer = allowCustom ? encodeValue("Allow custom answer", "boolean", allowCustom) : undefined;
    return { json: JSON.stringify({ key, name, format, required, value: rawValue, options, allowCustomAnswer }) };
  }
  return { json: JSON.stringify({ key, name, format, required, value: rawValue }) };
}

export async function humanApprove({ node, inputs, data }: NodeContext): Promise<Ports> {
  const revise = node.approvalMode === "revise";
  // Revisions stay bound to the original approval's ticket; creates must choose one explicitly.
  const ticket = revise ? data.ticketId : inputs.ticketId?.trim();
  if (!ticket || !data.handoff)
    throw new Error(revise ? "Human Approve revision requires the triggering approval's ticket." : "Human Approve: choose a ticket.");
  const submission = approvalSubmission.parse(revise
    ? { mode: "revise", value: inputs.revisedValue, suggestion: inputs.suggestion }
    : {
      mode: "create", key: inputs.approvalKey, title: inputs.approvalTitle, description: inputs.description,
      items: node.approvalMode === "collection" ? parseReviewItems(inputs.reviewCollection ?? "")
        : node.reviewItems?.map(item => {
          const value = inputs[reviewPort(item)] ?? "";
          return { ...item, value: item.format === "json" ? parse(value, item.name) : value };
        }),
    });
  return data.handoff(ticket, "approval", submission);
}
