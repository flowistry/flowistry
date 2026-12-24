import { z } from "zod";
import { memoryRequirementSchema } from "../memory.js";
import type { NodeDefinition } from "./types.js";

/**
 * The project's memory, cut to what this pipeline asks for. It resolves facts, pages and searches
 * into one cited bundle, and refuses to run when something it needs is missing or too old to trust —
 * a factory step should not guess the test command.
 */
export const memoryNode = {
  kind: "memory",
  label: "Project memory",
  group: "data",
  icon: "book",
  accent: "cyan",
  hint: "Pulls the project facts and pages this pipeline needs, with citations.",
  inputs: [],
  outputs: ["json", "text"],
  config: {
    /** What to resolve; omitted means the factory defaults (stack, test command, refinement process). */
    memoryRequirements: z.array(memoryRequirementSchema).max(20).optional(),
  },
} satisfies NodeDefinition;
