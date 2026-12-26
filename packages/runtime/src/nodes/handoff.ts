import { basename } from "node:path";
import { createHash } from "node:crypto";
import { fieldValues, nodePreventsManualChanges, z, type ActionForm, type FieldDefinition, type FieldSnapshot, type TicketArtifact } from "@flowistry/core";
import { combine } from "./combine.js";
import type { NodeContext, Ports, RunData } from "./types.js";
import type { ToolHandler } from "../tools/types.js";

const split = (raw = "") => raw.split(",").map(s => s.trim()).filter(Boolean);
function object(raw?: string, fields = false) {
  if (!raw?.trim()) return {};
  try { return (fields ? fieldValues : z.record(z.string(), z.json())).parse(JSON.parse(raw)); }
  catch { throw new Error("Values must be a JSON object with valid field keys."); }
}
function stringValue(value: unknown) {
  return typeof value === "string" ? value : JSON.stringify(value);
}

async function perform(kind: string, inputs: Ports, data: RunData, root?: string | undefined, form?: ActionForm,
  presetValues?: Record<string, string>): Promise<Record<string, unknown>> {
  if (kind.startsWith("ticket.action_")) {
    const ref = inputs.ticketId?.trim() || data.ticketId;
    if (!ref || !data.handoff) throw new Error("Link this run to a ticket or supply a ticket ID.");
    if (kind === "ticket.action_get") return data.handoff(ref, "getActions", {});
    const key = inputs.key?.trim();
    if (kind === "ticket.action_remove") return data.handoff(ref, "removeAction", { key });
    return data.handoff(ref, "addAction", {
      key, form, label: inputs.label, pipelineId: inputs.pipelineId?.trim(), inputNodeId: inputs.inputNode,
      description: inputs.description, icon: inputs.icon?.trim() || undefined, color: inputs.color?.trim() || undefined,
      repeat: inputs.repeat?.trim() || undefined, order: inputs.order?.trim() ? Number(inputs.order) : undefined,
      confirmation: inputs.confirmation,
      ...(presetValues && Object.keys(presetValues).length > 0 ? { presetValues } : {}),
    });
  }
  if (kind === "pipeline.execute") {
    const targets = split(inputs.pipelineId);
    const mode = inputs.mode?.trim() || "wait";
    const seconds = Number(inputs.waitSeconds || 900);
    if (!targets.length || !data.executeChildren) throw new Error("Choose a pipeline to execute.");
    if (!["queue", "wait"].includes(mode) || !Number.isInteger(seconds) || seconds < 1 || seconds > 7200)
      throw new Error("Choose wait or queue and a timeout between 1 and 7200 seconds.");
    const values = Object.fromEntries(Object.entries(object(inputs.values)).map(([k, v]) => [k, stringValue(v)]));
    const inputNodeId = inputs.inputNode?.trim() || undefined;
    const runs = await data.executeChildren(targets, values, mode === "wait", seconds, inputNodeId);
    const output = runs.length === 1 ? runs[0]!.output : runs.map(r => r.output);
    const failed = runs.find(r => r.status !== "succeeded");
    if (failed && mode === "wait") throw Object.assign(new Error(`Child run #${failed.number} ${failed.status}: ${failed.error ?? failed.id}`),
      { outputs: { runs: JSON.stringify(runs) } });
    return { runs, output, runId: runs[0]!.id };
  }
  const keys = split(inputs.fieldKey);
  if (kind === "fields.definitions" || kind === "fields.options") {
    if (!data.readFieldDefinitions) throw new Error("Field definitions are unavailable in this worker.");
    let definitions = await data.readFieldDefinitions();
    if (kind === "fields.options") {
      if (keys.length !== 1) throw new Error("Choose exactly one field key to read its allowed values.");
      const field = definitions.find(definition => definition.key === keys[0]);
      if (!field) throw new Error(`Unknown ticket field: ${keys[0]}.`);
      if (!["enum", "multi", "boolean"].includes(field.type))
        throw new Error(`Field “${field.key}” is ${field.type} and has no preset options.`);
      const options = field.type === "boolean" ? ["true", "false"] : field.options;
      return { options, text: options.join(", "), field, count: options.length };
    }
    if (keys.length) {
      const missing = keys.filter(key => !definitions.some(field => field.key === key));
      if (missing.length) throw new Error(`Unknown ticket field${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}.`);
      definitions = definitions.filter(field => keys.includes(field.key));
    }
    const fields: FieldDefinition[] = definitions;
    const options = Object.fromEntries(fields.map(field => [field.key, field.options]));
    return { fields, options, count: fields.length };
  }
  const ref = inputs.ticketId?.trim();
  if (!ref || !data.handoff) throw new Error("A ticket ID or number is required.");
  if (kind.startsWith("fields.")) {
    if (kind === "fields.get") {
      if (!data.readTicket) throw new Error("Ticket reading is unavailable.");
      const ticket = await data.readTicket(ref);
      const values = ticket.fields ?? {};
      return { ticketId: ticket.id, fieldRevision: ticket.fieldRevision ?? 0,
        fields: keys.length ? Object.fromEntries(keys.map(key => [key, Object.hasOwn(values, key) ? values[key] : null])) : values };
    }
    const values = kind === "fields.clear" ? Object.fromEntries(keys.map(k => [k, null])) : object(inputs.values, true);
    let single;
    if (kind === "fields.set" && keys.length) {
      if (keys.length !== 1 || inputs.fieldValue === undefined) throw new Error("Supply a single field key and value or use Values JSON.");
      single = { key: keys[0]!, raw: inputs.fieldValue };
    }
    if (!single && !Object.keys(values).length) throw new Error("Specify the ticket fields to change.");
    const snapshot = await data.handoff<FieldSnapshot>(ref, "fields", { values, single,
      expectedRevision: inputs.expectedRevision ? Number(inputs.expectedRevision) : undefined });
    return { ...snapshot, ticketId: ref };
  }
  if (kind === "artifact.list") {
    const artifacts = await data.handoff<TicketArtifact[]>(ref, "list");
    return { artifacts, count: artifacts.length };
  }
  const key = inputs.key?.trim();
  if (!key) throw new Error("An artifact key is required.");
  const path = inputs.path?.trim();
  let artifact: TicketArtifact;
  const extra: Record<string, unknown> = {};
  if (kind === "artifact.publish") {
    if (path && inputs.content) throw new Error("Choose either a file path or text content.");
    if (!path && inputs.content === undefined) throw new Error("Provide a workspace path or content to publish.");
    const bytes = path ? await data.readArtifactFile!(path, root) : Buffer.from(inputs.content!, "utf8");
    artifact = await data.handoff(ref, "publish", { key, data: bytes.toString("base64"),
      name: inputs.name?.trim() || (path ? basename(path) : `${key}.txt`), description: inputs.description,
      metadata: object(inputs.metadata), contentType: path ? "application/octet-stream" : "text/plain" });
  } else {
    const file = await data.handoff<TicketArtifact & { data: string }>(ref, "get", {
      key, version: inputs.version && inputs.version !== "latest" ? Number(inputs.version) : undefined,
    });
    const { data: encoded, ...metadata } = file;
    artifact = metadata;
    const bytes = Buffer.from(encoded, "base64");
    if (createHash("sha256").update(bytes).digest("hex") !== file.checksum) throw new Error("Artifact checksum mismatch.");
    if (kind === "artifact.download") {
      if (!path) throw new Error("Choose a destination workspace path.");
      await data.writeArtifactFile!(path, bytes, root);
      extra.path = path;
    } else if (inputs.readText === "true") {
      if (bytes.length > 262144) throw new Error("Use Download artifact for files larger than 256 KiB.");
      extra.text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    }
  }
  return { artifact, artifactId: artifact.id, key, version: artifact.version, name: artifact.name,
    size: artifact.size, checksum: artifact.checksum, ...extra };
}

async function linkRun({ node, inputs, data }: NodeContext) {
  const ref = inputs.ticketId?.trim();
  if (!ref || !data.handoff) throw new Error("A ticket ID or number is required.");
  const link = await data.handoff<{ ticketId: string; ticketNumber: number; pipelineId: string; runId: string; runNumber: number }>(
    ref, "linkRun", { preventManualChanges: nodePreventsManualChanges(node) },
  );
  data.ticketId = link.ticketId;
  return link;
}

function actionPresetValues(ctx: NodeContext): Record<string, string> | undefined {
  if (ctx.node.kind !== "ticket.action_add" || ctx.node.actionInputs === undefined) return undefined;
  const values: Record<string, string> = {};
  for (const [name, config] of Object.entries(ctx.node.actionInputs)) {
    if (config.mode === "text") {
      values[name] = config.value;
      continue;
    }
    if (!ctx.renderInput) throw new Error(`Action input “${name}”: expressions are unavailable in this worker.`);
    try {
      values[name] = ctx.renderInput({ text: config.value, dynamic: true });
    } catch (err) {
      throw new Error(`Action input “${name}”: ${err instanceof Error ? err.message : "expression failed."}`);
    }
  }
  return values;
}

export async function handoff(ctx: NodeContext) {
  const result = ctx.node.kind === "ticket.link_run" ? await linkRun(ctx)
    : await perform(ctx.node.kind, ctx.inputs, ctx.data, undefined, ctx.node.actionForm, actionPresetValues(ctx));
  return { ...Object.fromEntries(Object.entries(result).map(([key, value]) => [key, stringValue(value)])), json: JSON.stringify(result) };
}

export const handoffTool = (kind: string): ToolHandler => ({ arguments: args, data, root }) =>
  perform(kind, Object.fromEntries(Object.entries(args).map(([k, v]) => [k, stringValue(v)])), data, root);

export async function pipelineOutput(ctx: NodeContext) {
  if (!ctx.node.jsonFields?.length) return { json: JSON.stringify(JSON.parse(ctx.inputs.json || "{}")) };
  return combine(ctx);
}
