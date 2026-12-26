import { createHash } from "node:crypto";
import { and, desc, eq, getTableColumns, lt, notInArray, sql } from "drizzle-orm";
import { artifactLimit, artifactUpload, type FieldSettings, type TicketAuthor } from "@flowistry/core";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { projects, ticketArtifacts as artifacts, ticketArtifactVersions as versions, ticketApprovals, tickets, type TicketRow } from "../db/schema/index.js";
import { readSettings } from "./fields.js";

const { data: _data, ...summary } = getTableColumns(artifacts);
export function listArtifacts(db: Db, ticketId: string) {
  return db.select(summary).from(artifacts).where(eq(artifacts.ticketId, ticketId))
    .orderBy(desc(artifacts.createdAt), desc(artifacts.version));
}

export async function getArtifact(db: Db, ticketId: string, selector: { id: string } | { key: string; version?: number | undefined }) {
  const [row] = await db.select().from(artifacts).where(and(eq(artifacts.ticketId, ticketId),
    "id" in selector ? eq(artifacts.id, selector.id) : and(eq(artifacts.key, selector.key),
      selector.version === undefined ? undefined : eq(artifacts.version, selector.version))))
    .orderBy(desc(artifacts.version)).limit(1);
  if (!row) throw new AuthError(404, "Ticket artifact or version not found.");
  return row;
}

/** Includes archived fields so restoring a field never leaves a broken reference. */
async function artifactPins(tx: Pick<Db, "select">, config: FieldSettings, ticket: TicketRow) {
  const pins = new Map<string, string>();
  for (const f of config.fields) {
    if (f.type !== "artifact" && f.type !== "artifacts") continue;
    const value = ticket.fields[f.key];
    for (const id of Array.isArray(value) ? value : [value]) {
      if (typeof id === "string") pins.set(id.toLowerCase(), f.label);
    }
  }
  // Prior review versions also need to remain downloadable, even after retention runs.
  const reviews = await tx.select({ title: ticketApprovals.title,
    ids: sql<string[]>`jsonb_path_query_array(${ticketApprovals.items}, '$[*] ? (@.format == "artifact").versions[*].value')`,
  }).from(ticketApprovals).where(eq(ticketApprovals.ticketId, ticket.id));
  for (const review of reviews) for (const id of review.ids) pins.set(id.toLowerCase(), review.title);
  return pins;
}

export async function removeArtifact(db: Db, ticketId: string, id: string) {
  return db.transaction(async tx => {
    const [ticket] = await tx.select().from(tickets).where(eq(tickets.id, ticketId)).for("update");
    if (!ticket) throw new AuthError(404, "Ticket not found.");
    const pins = await artifactPins(tx, await readSettings(tx, ticket.projectId), ticket);
    const field = pins.get(id.toLowerCase());
    if (field) throw new AuthError(409, `This version is referenced by “${field}” and cannot be deleted.`);
    const [removed] = await tx.delete(artifacts).where(and(eq(artifacts.ticketId, ticketId), eq(artifacts.id, id)))
      .returning({ id: artifacts.id });
    if (!removed) throw new AuthError(404, "Ticket artifact not found.");
    return { status: "ok" as const };
  });
}

export async function publishArtifact(db: Db, ticketId: string, body: unknown, author: TicketAuthor) {
  const input = artifactUpload.parse(body);
  const bytes = Buffer.from(input.data, "base64");
  if (bytes.length > artifactLimit) throw new AuthError(413, "Artifacts must be 50 MiB or smaller.");
  if (JSON.stringify(input.metadata).length > 16_384) throw new AuthError(400, "Artifact metadata is too large.");
  const checksum = createHash("sha256").update(bytes).digest("hex");
  return db.transaction(async tx => {
    const [ticket] = await tx.select().from(tickets).where(eq(tickets.id, ticketId)).for("update");
    if (!ticket) throw new AuthError(404, "Ticket not found.");
    const scope = and(eq(artifacts.ticketId, ticketId), eq(artifacts.key, input.key));
    const [next] = await tx.insert(versions).values({ ticketId, key: input.key, version: 1 })
      .onConflictDoUpdate({ target: [versions.ticketId, versions.key], set: { version: sql`${versions.version} + 1` } })
      .returning({ version: versions.version });
    const version = next!.version;
    const [created] = await tx.insert(artifacts).values({
      ...input, ...author, ticketId, version, checksum, size: bytes.length,
    }).returning(summary);
    const [project] = await tx.select({ keep: projects.artifactRetention }).from(projects)
      .where(eq(projects.id, ticket.projectId));
    if (project && project.keep > 0 && version > project.keep) {
      // Count retained files rather than version numbers: manual deletion can leave gaps.
      const [oldest] = await tx.select({ version: artifacts.version }).from(artifacts).where(scope)
        .orderBy(desc(artifacts.version)).offset(project.keep - 1).limit(1);
      const config = await readSettings(tx, ticket.projectId);
      const pinned = [...(await artifactPins(tx, config, ticket)).keys()];
      if (oldest) await tx.delete(artifacts).where(and(scope, lt(artifacts.version, oldest.version),
        pinned.length ? notInArray(artifacts.id, pinned) : undefined));
    }
    return created!;
  });
}
