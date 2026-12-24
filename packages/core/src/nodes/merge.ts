import type { NodeDefinition } from "./types.js";

export const mergeNode = {
  kind: "merge",
  label: "Merge paths",
  group: "flow",
  icon: "merge",
  accent: "violet",
  hint: "Forwards whichever input arrives; whatever the dead path carries is skipped.",
  inputs: ["first", "second"],
  outputs: ["text"],
  // A merge runs on whichever side arrives, so it skips only when both are missing.
  skip: "noInput",
} satisfies NodeDefinition;
