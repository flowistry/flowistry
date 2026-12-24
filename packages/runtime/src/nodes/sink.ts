import type { NodeContext, Ports } from "./types.js";

/** Terminal output step: whatever value was configured (or inherited) becomes its visible result. */
export const sink = ({ inputs }: NodeContext): Ports => {
  const outputs: Ports = {};
  if (inputs.text !== undefined) outputs.text = inputs.text;
  if (inputs.json !== undefined) outputs.json = inputs.json;
  return outputs;
};
