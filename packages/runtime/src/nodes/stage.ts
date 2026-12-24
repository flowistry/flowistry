import type { NodeContext, Ports } from "./types.js";

export const stage = ({ inputs }: NodeContext): Ports => ({ text: inputs.text!.toUpperCase() });
