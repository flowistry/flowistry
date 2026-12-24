import type { NodeContext, Ports } from "./types.js";

export const lowercase = ({ inputs }: NodeContext): Ports => ({ text: inputs.text!.toLowerCase() });
