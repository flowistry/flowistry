import type { NodeContext, Ports } from "./types.js";

/** The first live path wins; the dead path has no value and was skipped. */
export const merge = ({ inputs }: NodeContext): Ports => ({ text: inputs.first ?? inputs.second! });
