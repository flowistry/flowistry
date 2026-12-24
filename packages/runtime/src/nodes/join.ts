import type { NodeContext, Ports } from "./types.js";

export const join = ({ inputs }: NodeContext): Ports => ({ text: `${inputs.first}\n${inputs.second}` });
