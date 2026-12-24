import type { TicketComment } from "@flowistry/core";
import { missingCommentWriter, missingCommentsReader, type NodeContext, type Ports } from "./types.js";

/** Puts the ticket's comment thread on `comments` as JSON, plus a readable transcript on `text`. */
export async function ticketComments({ inputs, data }: NodeContext): Promise<Ports> {
  const ref = inputs.ticketId?.trim() ?? "";
  if (ref === "") throw new Error("Get ticket comments needs a ticket ID or number on its input.");
  const comments = await (data.readTicketComments ?? missingCommentsReader)(ref);
  const label = (comment: TicketComment) => comment.authorType === "pipeline"
    ? `${comment.authorName} (pipeline)` : comment.authorName;
  const text = comments.map(comment => `${label(comment)} [${comment.createdAt}]:\n${comment.body}`).join("\n\n");
  return {
    comments: JSON.stringify(comments),
    text,
    count: String(comments.length),
  };
}

/** Adds a comment to a ticket as this pipeline run. */
export async function ticketComment({ inputs, data }: NodeContext): Promise<Ports> {
  const ref = inputs.ticketId?.trim() ?? "";
  if (ref === "") throw new Error("Add ticket comment needs a ticket ID or number on its input.");
  const body = (inputs.body ?? "").trim();
  if (body === "") throw new Error("Add ticket comment needs a non-empty comment body.");
  const comment = await (data.addTicketComment ?? missingCommentWriter)({ ticketId: ref, body });
  return {
    commentId: comment.id,
    ticketId: comment.ticketId,
    createdAt: comment.createdAt,
    text: comment.body,
  };
}
