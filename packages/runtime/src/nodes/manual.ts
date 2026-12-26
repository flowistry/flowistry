import { sourceOutputs } from "./shared.js";
import type { NodeContext, Ports } from "./types.js";

/** Always derive system fields from the dispatch snapshot, never from caller-supplied values. */
export function manual(ctx: NodeContext): Ports {
  const action = ctx.data.action;
  return {
    ...sourceOutputs(ctx),
    isCalledFromAction: String(action != null),
    actionTicketId: action?.ticketId ?? "",
    actionKey: action?.key ?? "",
  };
}
