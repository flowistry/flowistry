import type { NodeDefinition } from "./types.js";

export const stageNode = {
  kind: "stage", label: "Uppercase", group: "text", icon: "caseUpper", accent: "indigo",
  hint: "Converts everything that flows through to UPPERCASE.",
  inputs: ["text"], outputs: ["text"],
} satisfies NodeDefinition;

export const lowercaseNode = {
  kind: "lowercase", label: "Lowercase", group: "text", icon: "caseLower", accent: "indigo",
  hint: "Converts everything that flows through to lowercase.",
  inputs: ["text"], outputs: ["text"],
} satisfies NodeDefinition;

export const trimNode = {
  kind: "trim", label: "Trim whitespace", group: "text", icon: "scissors", accent: "indigo",
  hint: "Strips leading and trailing whitespace from the text.",
  inputs: ["text"], outputs: ["text"],
} satisfies NodeDefinition;

export const joinNode = {
  kind: "join", label: "Join text", group: "text", icon: "combine", accent: "indigo",
  hint: "Stitches two inputs into a single text — first over second, line by line.",
  inputs: ["first", "second"], outputs: ["text"],
} satisfies NodeDefinition;
