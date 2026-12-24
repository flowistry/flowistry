import { asc, eq } from "drizzle-orm";
import { defaultTicketStatuses, defaultTicketTypes, type BoardLookupKind } from "@flowistry/core";
import type { Db } from "../db/client.js";
import { ticketStatuses, ticketTypes } from "../db/schema/index.js";

/** Initialise only an empty board vocabulary; renamed or removed defaults must stay that way. */
export async function boardVocabulary(
  db: Pick<Db, "select" | "insert">, projectId: string, boardId: string, kind: BoardLookupKind,
) {
  const columns = kind === "board.columns";
  const table = columns ? ticketStatuses : ticketTypes;
  const list = () => db.select().from(table).where(eq(table.boardId, boardId))
    .orderBy(asc(table.sortOrder), asc(table.id));
  const rows = await list();
  if (rows.length) return rows;
  const defaults = columns ? defaultTicketStatuses : defaultTicketTypes;
  await db.insert(table).values(defaults.map((item, sortOrder) => ({
    ...item, projectId, boardId, sortOrder,
  }))).onConflictDoNothing();
  return list();
}
