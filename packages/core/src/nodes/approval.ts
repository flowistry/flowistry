import { z } from "zod";
import { approvalKey, approvalModes, reviewItemConfig, reviewPort } from "../approvals.js";
import { ticketLockConfig, ticketPorts } from "./ticket-source.js";
import type { NodeDefinition } from "./types.js";

const common = [...ticketPorts, "approvalId", "approvalKey", "approvalTitle", "items", "reviewer", "reviewedAt", "comment"];
const source = {
  group: "triggers", role: "ticketSource", inputs: [],
  config: { ...ticketLockConfig, watchApproval: approvalKey.optional() },
  portType: (_node, port) => ["items", "item", "history", "rejectedItems"].includes(port) ? "json"
    : port === "version" ? "number" : undefined,
} satisfies Partial<NodeDefinition>;

export const approvalCompletedNode = {
  ...source, kind: "approval.completed", label: "Approval Completed", icon: "clipboardCheck", accent: "emerald",
  hint: "Starts when a reviewer submits the set with all required items approved. Comment is the final required item's note. Items includes each approved version and its comment.",
  outputs: common, outputsFor: () => common,
} satisfies NodeDefinition;

const rejected = [...common, "itemId", "itemKey", "version", "feedback", "item", "history", "rejectedItems"];
export const approvalRejectedNode = {
  ...source, kind: "approval.rejected", label: "Approval Rejected", icon: "error", accent: "rose",
  hint: "Starts when a reviewer submits the approval set as rejected. Includes the rejected items, their comments and history.",
  outputs: rejected, outputsFor: () => rejected,
} satisfies NodeDefinition;

export const approvalItemNode = {
  kind: "approval.item", label: "Approval item", group: "outputs", icon: "clipboardCheck", accent: "amber",
  inputs: ["key", "name", "format", "required", "value", "options", "allowCustomAnswer"],
  requiredInputs: ["key", "name", "value"],
  outputs: ["json"],
  portType: (_node, port) => port === "json" ? "json" : port === "allowCustomAnswer" ? "boolean" : undefined,
  hint: "Builds one Human Approve item as JSON. Use Choice with comma-separated or JSON array Options for a multiple-choice answer item. Feed it directly to Human Approve, collect several in an Array node, or build a dynamic list with a For each loop.",
} satisfies NodeDefinition;

export const humanApproveNode = {
  kind: "approval.request", label: "Human Approve", group: "outputs", icon: "clipboardCheck", accent: "amber",
  terminal: true, inputs: [], outputs: ["approvalId"],
  hint: "Send items to a ticket for human review, or submit a new version of a rejected item. Ends this path.",
  config: { approvalMode: z.enum(approvalModes).optional(), reviewItems: z.array(reviewItemConfig).max(30).optional() },
  extraInputs: node => node.approvalMode === "revise" ? ["revisedValue", "suggestion"]
    : ["ticketId", "approvalKey", "approvalTitle", "description", ...(node.approvalMode === "collection"
      ? ["reviewCollection"] : (node.reviewItems ?? []).map(reviewPort))],
} satisfies NodeDefinition;
