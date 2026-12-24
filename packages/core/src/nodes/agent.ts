import { z } from "zod";
import { llmNode } from "./llm.js";
import { MIN_AGENT_MESSAGE_LIMIT } from "../settings.js";
import { toolKindSchema, toolSettingsSchema } from "../tools/index.js";
import type { NodeDefinition } from "./types.js";

/**
 * An Agent shares the LLM Call's prompt and final output contract, adding a tool loop before it answers.
 */
export const agentNode = {
  ...llmNode,
  kind: "agent",
  label: "Agent",
  icon: "bot",
  accent: "violet",
  hint: "Uses tools and an optional checklist, then returns text or structured fields.",
  requiredInputs: ["prompt"],
  config: {
    ...llmNode.config,
    /** How many model↔tool turns to allow before answering with what it has; 0 means no limit. */
    maxSteps: z.number().int().min(0).optional(),
    /** Maximum number of messages sent in one Agent request, including tool results. */
    maxMessages: z.number().int().min(MIN_AGENT_MESSAGE_LIMIT).optional(),
    /** Workspace-relative directory used as the base for the Agent's command, file, grep and artifact operations. */
    rootDirectory: z.string().max(1000).optional(),
    /** Required completion items; while any item is open, the agent must keep working. */
    checklist: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
    /** Tool ids the Agent may call, configured in its settings popup. */
    tools: z.array(toolKindSchema).max(20).optional(),
    /** Pipeline tool preset ids the Agent may call. */
    pipelineTools: z.array(z.uuid()).max(20).optional(),
    /** Per-tool settings keyed by tool kind, edited in the tool settings popup. */
    toolSettings: toolSettingsSchema.optional(),
  },
} satisfies NodeDefinition;
