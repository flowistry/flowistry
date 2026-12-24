import { and, eq, sql } from "drizzle-orm";
import type { createTicketSchema, z } from "@flowistry/core";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { events, projects, tickets } from "../db/schema/index.js";
import { emit } from "../events/repository.js";
import { onTicketEvent } from "../pipelines/dispatch.js";
import { resolveBoard } from "./boards.js";
import { changeFields } from "./fields.js";
import { boardVocabulary } from "./vocabulary.js";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Author = Parameters<typeof changeFields>[3];

export async function createTicket(
  tx: Tx, projectId: string, input: z.output<typeof createTicketSchema>, author: Author,
  run?: { ancestors: string[]; dedupeKey?: string | undefined },
) {
  // Serialize numbering and duplicate lookup with every ticket creation in this project.
  await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).for("update");
  const dedupe = run?.dedupeKey === undefined ? undefined : { pipelineId: author.pipelineId, dedupeKey: run.dedupeKey };
  if (dedupe !== undefined) {
    const [existing] = await tx.select({ ticketId: sql<string>`${events.payload}->>'ticketId'` }).from(events)
      .where(and(eq(events.entityType, "project"), eq(events.entityId, projectId), eq(events.type, "ticket.created"),
        sql`${events.payload} @> ${JSON.stringify(dedupe)}::jsonb`)).limit(1);
    if (existing) {
      const [ticket] = await tx.select().from(tickets)
        .where(and(eq(tickets.id, existing.ticketId), eq(tickets.projectId, projectId)));
      if (!ticket) throw new AuthError(409, "The ticket previously created for that key was deleted.");
      return ticket;
    }
  }

  const board = await resolveBoard(tx, projectId, input.boardId);
  const statuses = await boardVocabulary(tx, projectId, board.id, "board.columns");
  const status = input.statusId === undefined ? statuses[0] : statuses.find(entry => entry.id === input.statusId);
  if (!status) throw new AuthError(input.statusId === undefined ? 500 : 400,
    input.statusId === undefined ? "This board has no columns." : "That status belongs to another board.");
  const types = await boardVocabulary(tx, projectId, board.id, "board.types");
  const type = input.typeId === undefined ? types[0] : types.find(entry => entry.id === input.typeId);
  if (!type) throw new AuthError(input.typeId === undefined ? 500 : 400,
    input.typeId === undefined ? "This board has no ticket types." : "That type belongs to another board.");
  const [next] = await tx.select({ number: sql<number>`coalesce(max(${tickets.number}), 0) + 1` })
    .from(tickets).where(eq(tickets.projectId, projectId));
  const [row] = await tx.insert(tickets).values({
    projectId, boardId: board.id, number: next?.number ?? 1, title: input.title, description: input.description,
    typeId: type.id, labels: input.labels, statusId: status.id, createdBy: author.authorId,
  }).returning();
  await changeFields(tx, row!, { values: input.fields ?? {} }, author, { initial: true });
  await emit(tx, {
    entityType: "project", entityId: projectId, type: "ticket.created",
    payload: { ticketId: row!.id, number: row!.number, title: row!.title, boardId: board.id, ...dedupe,
      ...(run && { pipelineId: author.pipelineId, runId: author.runId }) },
  });
  await onTicketEvent(tx, "ticket.created", row!, run?.ancestors);
  return row!;
}
