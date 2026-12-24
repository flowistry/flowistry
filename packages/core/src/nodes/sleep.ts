import type { NodeDefinition } from "./types.js";

/** Hard ceiling for Sleep so an expression cannot park a run for hours by mistake. */
export const SLEEP_MAX_SECONDS = 3600;

/** Waits for the configured number of seconds, then forwards the previous step unchanged. */
export const sleepNode = {
  kind: "sleep",
  label: "Sleep",
  group: "flow",
  icon: "hourglass",
  accent: "amber",
  hint: `Waits for the given number of seconds before continuing the flow (maximum ${SLEEP_MAX_SECONDS} seconds).`,
  inputs: ["seconds"],
  requiredInputs: ["seconds"],
  outputs: [],
  passthrough: true,
} satisfies NodeDefinition;
