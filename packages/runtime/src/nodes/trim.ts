import type { NodeContext, Ports } from "./types.js";

export const trim = ({ inputs }: NodeContext): Ports => ({ text: inputs.text!.trim() });
