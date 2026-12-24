import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "@flowistry/core";
import { requirePermission } from "../auth/middleware.js";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { runArtifacts } from "../db/schema/index.js";
import { resolveOrganization, resolveProject } from "../orgs/service.js";

/** Authenticated downloads for artifacts uploaded by runners (diffs, logs, reports). */
export function registerRunArtifactRoutes(app: FastifyInstance, db: Db): void {
  app.get("/api/orgs/:org/projects/:project/artifacts/:artifactId", { preHandler: requirePermission("project:read") }, async (req, reply) => {
    const { org, project } = z.object({ org: z.string(), project: z.string() }).parse(req.params);
    const { artifactId } = z.object({ artifactId: z.uuid() }).parse(req.params);
    const owner = await resolveOrganization(db, org);
    const projectRow = await resolveProject(db, owner.id, project);
    const [row] = await db.select().from(runArtifacts).where(and(
      eq(runArtifacts.id, artifactId), eq(runArtifacts.projectId, projectRow.id),
    )).limit(1);
    if (row === undefined) throw new AuthError(404, "Artifact not found.");
    return reply.type(row.contentType)
      .header("content-disposition", `attachment; filename="${row.name.replace(/["\r\n]/g, "")}"`)
      .send(Buffer.from(row.data, "base64"));
  });
}
