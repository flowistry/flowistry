import { missingCommentWriter, missingCommentsReader } from "../nodes/types.js";
import { stringArg, type ToolContext } from "./types.js";

/** Reads a ticket's comment thread in chronological order. */
export async function ticketGetComments({ arguments: args, data }: ToolContext) {
  const ref = stringArg(args, "ticketId", "get_ticket_comments");
  return (data.readTicketComments ?? missingCommentsReader)(ref);
}

/** Posts a comment on a ticket as this pipeline run. */
export async function ticketAddComment({ arguments: args, data }: ToolContext) {
  const ticketId = stringArg(args, "ticketId", "add_ticket_comment");
  const body = stringArg(args, "body", "add_ticket_comment");
  return (data.addTicketComment ?? missingCommentWriter)({ ticketId, body });
}
