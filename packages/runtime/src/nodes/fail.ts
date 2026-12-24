import type { NodeContext, Ports } from "./types.js";

/** Fail the run with the rendered message; execute() records it on the step and stops the flow. */
export async function fail({ inputs }: NodeContext): Promise<Ports> {
  const message = (inputs.message ?? "").trim();
  throw new Error(message === "" ? "Pipeline exited with an error." : message);
}
