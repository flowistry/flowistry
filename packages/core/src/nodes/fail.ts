import { z } from "zod";
import { dynamicTextSchema } from "../dynamic.js";
import type { NodeDefinition } from "./types.js";

/**
 * Stops the run immediately and marks it failed with the rendered message. Like the Output node it
 * ends the flow, but instead of returning a result it surfaces the message as the run error.
 */
export const failNode = {
  kind: "pipeline.fail",
  label: "Exit with error",
  group: "outputs",
  icon: "error",
  accent: "rose",
  hint: "Stops the run immediately and marks it failed with the error message below.",
  inputs: ["message"],
  requiredInputs: ["message"],
  outputs: [],
  terminal: true,
  dynamicFields: [{ key: "message", label: "Error message", multiline: true }],
  config: {
    message: dynamicTextSchema.optional(),
  },
} satisfies NodeDefinition;
