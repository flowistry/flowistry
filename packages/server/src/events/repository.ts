import type { EventEntityType, EventTypeName } from "@flowistry/core";
import type { Db } from "../db/client.js";
import { events } from "../db/schema/index.js";

/** Append a row to the event log. Mirrors core's FlowistryEvent (cursor assigned by db). */
export async function emit(
  db: Pick<Db, "insert">,
  ev: { entityType: EventEntityType; entityId: string; type: EventTypeName; payload?: Record<string, unknown> },
): Promise<void> {
  await db.insert(events).values({
    entityType: ev.entityType,
    entityId: ev.entityId,
    type: ev.type,
    payload: ev.payload ?? {},
  });
}
