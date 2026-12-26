import { actionFormSchema, actionInputConfigs } from "../actions.js";
import { combineNode } from "./combine.js";
import { ticketLockConfig } from "./ticket-source.js";
import type { NodeDefinition } from "./types.js";

const fieldPorts = ["ticketId", "fields", "fieldRevision"] as const;
const artifactPorts = ["artifactId", "key", "version", "name", "size", "checksum", "artifact"] as const;
const ticket = {
  group: "tickets", accent: "cyan", icon: "braces", requiredInputs: ["ticketId"],
  portType: (_node, port) => ["fields", "options", "artifact", "artifacts", "runs", "output"].includes(port) ? "json"
    : ["fieldRevision", "size", "version", "count"].includes(port) ? "number" : undefined,
} satisfies Partial<NodeDefinition>;
const fields = { ...ticket, subgroup: "fields" } as const;
const artifact = { ...ticket, subgroup: "artifacts", icon: "package", accent: "indigo", requiredInputs: ["ticketId", "key"] } as const;
// Only graph nodes can create or remove actions. They are not registered as agent tools.
export const ticketActionNodes = [
  { ...ticket, kind: "ticket.action_get", label: "Get Ticket Actions", subgroup: "actions", icon: "ticket", accent: "cyan",
    inputs: ["ticketId"], requiredInputs: [], outputs: ["ticketId", "actions", "count"],
    portType: (_node, port) => port === "actions" ? "array" : port === "count" ? "number" : undefined,
    hint: "Read matching board and ticket actions, including overrides. Leave Ticket blank to use the linked ticket." },
  { ...ticket, config: { actionForm: actionFormSchema.optional(), actionInputs: actionInputConfigs.optional() }, kind: "ticket.action_add", label: "Add Ticket Action", subgroup: "actions", icon: "plus", accent: "emerald",
    inputs: ["key", "label", "pipelineId", "inputNode", "ticketId", "description", "icon", "color", "order", "confirmation", "repeat"],
    requiredInputs: ["key", "label", "pipelineId", "inputNode"], outputs: ["ticketId", "key", "actionId"],
    hint: "Add or replace one button by key. Inputs can be asked when clicked or provided by this action." },
  { ...ticket, kind: "ticket.action_remove", label: "Remove Ticket Action", subgroup: "actions", icon: "edit", accent: "violet",
    inputs: ["key", "ticketId"], requiredInputs: ["key"], outputs: ["ticketId", "key", "removed"],
    hint: "Remove a ticket-specific button by key. A board default with that key becomes visible again. Leave Ticket blank for the linked ticket." },
] as const satisfies readonly NodeDefinition[];

export const handoffNodes = [
  { ...ticket, kind: "ticket.link_run", label: "Link pipeline run to ticket", subgroup: "general", icon: "ticket", accent: "indigo",
    config: ticketLockConfig,
    inputs: ["ticketId"], outputs: ["ticketId", "ticketNumber", "pipelineId", "runId", "runNumber"],
    portType: (_node, port) => port === "ticketNumber" || port === "runNumber" ? "number" : undefined,
    hint: "Show this run and its full LLM usage on a ticket. Choose a ticket or supply its number or ID. Each run can link to one ticket." },
  { ...fields, kind: "fields.definitions", label: "Get ticket field definitions", icon: "book", requiredInputs: [],
    inputs: ["fieldKey"], outputs: ["fields", "options", "count"],
    hint: "List active project custom fields, their types and allowed choices. Returns fields JSON, options by key and count." },
  { ...fields, kind: "fields.options", label: "Get ticket field options", icon: "list", requiredInputs: ["fieldKey"],
    inputs: ["fieldKey"], outputs: ["options", "text", "field", "count"],
    portType: (_node, port) => port === "options" || port === "field" ? "json" : port === "count" ? "number" : undefined,
    hint: "List the allowed values of one enum or multi project field, ready to pass to an LLM prompt or expression." },
  { ...fields, kind: "fields.get", label: "Get ticket fields", inputs: ["ticketId", "fieldKey"], outputs: fieldPorts,
    hint: "Read all custom fields or select one key. Multiple keys can be separated by commas." },
  { ...fields, kind: "fields.set", label: "Set ticket fields", accent: "fuchsia",
    inputs: ["ticketId", "fieldKey", "fieldValue", "values", "expectedRevision"], outputs: fieldPorts,
    hint: 'Update existing ticket fields with one key and value or a JSON object like {"qa_passed":true}. Use Get ticket field definitions to find valid keys.' },
  { ...fields, kind: "fields.clear", label: "Clear ticket fields", accent: "fuchsia",
    inputs: ["ticketId", "fieldKey", "expectedRevision"], requiredInputs: ["ticketId", "fieldKey"], outputs: fieldPorts,
    hint: "Clear one or more custom fields by comma-separated keys." },
  { ...artifact, kind: "artifact.publish", label: "Publish artifact",
    inputs: ["ticketId", "key", "path", "content", "name", "description", "metadata"], outputs: artifactPorts,
    hint: "Publish a workspace file or text content under a stable ticket key. Each publish creates a new version." },
  { ...artifact, kind: "artifact.list", label: "List artifacts", requiredInputs: ["ticketId"],
    inputs: ["ticketId"], outputs: ["artifacts", "count"], hint: "List ticket artifact metadata, newest versions first." },
  { ...artifact, kind: "artifact.get", label: "Get artifact",
    inputs: ["ticketId", "key", "version", "readText"], outputs: [...artifactPorts, "text"],
    hint: "Get artifact metadata and optionally UTF-8 text (up to 256 KiB). Leave version blank for latest." },
  { ...artifact, kind: "artifact.download", label: "Download artifact",
    inputs: ["ticketId", "key", "version", "path"], requiredInputs: ["ticketId", "key", "path"], outputs: [...artifactPorts, "path"],
    hint: "Save the selected version to a new workspace file. Leave version blank for latest." },
  { ...ticket, kind: "pipeline.execute", label: "Execute pipeline", group: "flow", accent: "violet", icon: "run",
    inputs: ["pipelineId", "inputNode", "values", "mode", "waitSeconds"], requiredInputs: ["pipelineId"], outputs: ["runId", "output", "runs"],
    hint: "Call project pipelines by ID or name with JSON inputs. Optionally choose which Pipeline input node starts each target. Wait for results or queue without waiting. Separate multiple IDs with commas." },
] as const satisfies readonly NodeDefinition[];

export const pipelineOutputNode = {
  ...combineNode, kind: "pipeline.output", label: "Pipeline output", group: "outputs", icon: "flag", terminal: true,
  hint: "Return typed fields to a calling pipeline. Without fields, return the previous step’s JSON.",
  extraInputs: node => node.jsonFields?.length ? node.jsonFields.map(f => f.name) : ["json"],
  outputs: [],
} satisfies NodeDefinition;
