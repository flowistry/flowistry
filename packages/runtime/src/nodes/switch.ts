import { compareValues } from "./shared.js";
import type { NodeContext, Ports } from "./types.js";

/** Only evaluated cases appear in the trace. Unreachable expressions must not fail the run. */
export function switchCase({ node, inputs, renderInput }: NodeContext): Ports {
  const value = inputs.input1 ?? "";
  for (const item of node.switchCases ?? []) {
    try {
      const template = node.inputValues?.[item.id];
      if (template !== undefined && renderInput) inputs[item.id] = renderInput(template);
      const right = inputs[item.id];
      if (right === undefined) throw new Error("Missing comparison value.");
      if (compareValues("equals", node.compareType ?? "text", value, right))
        return { value, route: item.id };
    } catch (err) {
      throw new Error(`${item.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { value, route: "default" };
}
