import { missingReader } from "../nodes/types.js";
import { stringArg, type ToolContext } from "./types.js";

/** Reads one ticket in the run's project and answers with its full field set. */
export async function ticketGet({ arguments: args, data }: ToolContext) {
  const ref = stringArg(args, "ticketId", "get_ticket");
  return (data.readTicket ?? missingReader)(ref);
}
