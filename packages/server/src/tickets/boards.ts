import { and, asc, eq } from "drizzle-orm";
import type { Board } from "@flowistry/core";
import type { Db } from "../db/client.js";
import { AuthError } from "../auth/service.js";
import { boards, type BoardRow } from "../db/schema/index.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Query = Pick<Db, "select" | "insert">;

export function toBoard(row: BoardRow, ticketCount?: number): Board {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    icon: row.icon,
    color: row.color,
    ...(ticketCount !== undefined && { ticketCount }),
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

/** Every project owns at least one board; lazily create the starter one when needed. */
export async function ensureDefaultBoard(db: Query, projectId: string): Promise<BoardRow> {
  const listFirst = () => db.select().from(boards)
    .where(eq(boards.projectId, projectId))
    .orderBy(asc(boards.createdAt), asc(boards.id)).limit(1);
  const [existing] = await listFirst();
  if (existing !== undefined) return existing;
  await db.insert(boards).values({ projectId, name: "Board" }).onConflictDoNothing();
  const [created] = await listFirst();
  if (created === undefined) throw new AuthError(500, "Could not create the default board.");
  return created;
}

/** Resolves an explicit board id inside the project, or the project's default board when omitted. */
export async function resolveBoard(db: Query, projectId: string, boardId?: string): Promise<BoardRow> {
  const id = (boardId ?? "").trim();
  if (id === "") return ensureDefaultBoard(db, projectId);
  if (!UUID_RE.test(id)) throw new AuthError(400, "That board id is not valid.");
  const [row] = await db.select().from(boards)
    .where(and(eq(boards.id, id), eq(boards.projectId, projectId))).limit(1);
  if (row === undefined) throw new AuthError(404, "Board not found in this project.");
  return row;
}
