import type { z } from "zod";
import { reviewNodes, reviewSources } from "./review.js";
import { agentNode } from "./agent.js";
import { approvalCompletedNode, approvalItemNode, approvalRejectedNode, humanApproveNode } from "./approval.js";
import { arrayNode } from "./array.js";
import { boardColumnsNode, boardTypesNode } from "./board.js";
import { branchNode } from "./branch.js";
import { combineNode } from "./combine.js";
import { commandNode } from "./command.js";
import { dockerBuildNode, dockerRunNode } from "./docker.js";
import { failNode } from "./fail.js";
import { gitCloneNode, gitCommitNode, gitDiffNode, gitMergeNode, gitPushNode, gitPushUpstreamNode } from "./git.js";
import { httpRequestNode } from "./http.js";
import { llmNode } from "./llm.js";
import { logNode, logValueNode } from "./log.js";
import { forNode, loopResultNode, whileNode } from "./loop.js";
import { manualNode } from "./manual.js";
import { memoryNode } from "./memory.js";
import { mergeNode } from "./merge.js";
import { sinkNode } from "./sink.js";
import { sleepNode } from "./sleep.js";
import { switchNode } from "./switch.js";
import { joinNode, lowercaseNode, stageNode, trimNode } from "./text.js";
import { handoffNodes, pipelineOutputNode, ticketActionNodes } from "./handoff.js";
import { fieldsChangedNode } from "./ticket-source.js";
import { ticketDetailsNode } from "./ticket-details.js";
import { ticketCreateNode, ticketEditNode } from "./ticket-edit.js";
import { ticketCommentNode, ticketCommentsNode } from "./ticket-comments.js";
import { ticketActionsChangedNode, ticketAnyNode, ticketCreatedNode, ticketDeletedNode, ticketMovedNode, ticketUpdatedNode } from "./ticket-source.js";
import type { NodeDefinition } from "./types.js";

/**
 * Every node kind, in menu order. A node lives in its own file; this list is the only thing new
 * code has to add. The `satisfies` keeps each kind literal, so `NodeKind` and the graph schema
 * derive from here instead of a hand-maintained enum.
 */
export const nodeDefinitions = [
  manualNode,
  ticketAnyNode,
  ticketCreatedNode,
  ticketUpdatedNode,
  ticketMovedNode,
  ticketDeletedNode,
  fieldsChangedNode,
  ticketActionsChangedNode,
  ...reviewSources, ...reviewNodes,
  approvalCompletedNode,
  approvalRejectedNode,
  ticketCreateNode, ticketEditNode,
  ticketDetailsNode,
  ticketCommentsNode,
  ticketCommentNode,
  ...ticketActionNodes,
  ...handoffNodes,
  pipelineOutputNode,
  approvalItemNode,
  humanApproveNode,
  failNode,
  boardTypesNode,
  boardColumnsNode,
  branchNode,
  switchNode,
  mergeNode,
  forNode,
  loopResultNode,
  whileNode,
  sleepNode,
  stageNode,
  lowercaseNode,
  trimNode,
  joinNode,
  combineNode,
  arrayNode,
  memoryNode,
  gitCloneNode,
  gitCommitNode,
  gitDiffNode,
  gitMergeNode,
  gitPushNode,
  gitPushUpstreamNode,
  commandNode,
  httpRequestNode,
  dockerBuildNode,
  dockerRunNode,
  logNode,
  logValueNode,
  llmNode,
  agentNode,
  sinkNode,
] as const satisfies readonly NodeDefinition[];

export type NodeKind = typeof nodeDefinitions[number]["kind"];

/** Non-empty tuple, which is what `z.enum` wants. */
export const nodeKinds = nodeDefinitions.map(definition => definition.kind) as unknown as
  readonly [NodeKind, ...NodeKind[]];

export const nodeCatalog = Object.fromEntries(
  nodeDefinitions.map(definition => [definition.kind, definition]),
) as Record<NodeKind, NodeDefinition>;

/**
 * Node-specific graph fields merged into one shape. Keeping the graph node flat means old graphs
 * stay valid when a new kind adds a field, and `GraphNode` remains a single convenient type.
 */
export const nodeConfigShape = Object.assign(
  {}, ...nodeDefinitions.map(definition => (definition as NodeDefinition).config ?? {}),
) as z.ZodRawShape;

/** True for a saved kind, so callers can index the catalog after checking. */
export function isNodeKind(kind: string): kind is NodeKind {
  return kind in nodeCatalog;
}

/** A node's definition; unknown kinds during migration are read as plain text nodes. */
export function definitionOf(kind: string): NodeDefinition | undefined {
  return isNodeKind(kind) ? nodeCatalog[kind] : undefined;
}

export * from "./agent.js";
export * from "./approval.js";
export * from "./array.js";
export * from "./board.js";
export * from "./branch.js";
export * from "./combine.js";
export * from "./command.js";
export * from "./docker.js";
export * from "./fail.js";
export * from "./fields.js";
export * from "./git.js";
export * from "./http.js";
export * from "./llm.js";
export * from "./log.js";
export * from "./loop.js";
export * from "./manual.js";
export * from "./memory.js";
export * from "./merge.js";
export * from "./sink.js";
export * from "./sleep.js";
export * from "./switch.js";
export * from "./text.js";
export * from "./ticket-comments.js";
export * from "./ticket-details.js";
export * from "./ticket-edit.js";
export * from "./ticket-source.js";
export * from "./types.js";
