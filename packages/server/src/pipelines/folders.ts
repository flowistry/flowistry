import { and, asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  createPipelineFolderSchema, updatePipelineFolderSchema, z,
  type PipelineFolder, type PipelineFolderColor,
} from "@flowistry/core";
import { requirePermission } from "../auth/middleware.js";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { pipelineFolders, pipelines, type PipelineFolderRow } from "../db/schema/index.js";
import { resolveOrganization, resolveProject } from "../orgs/service.js";

const base = "/api/orgs/:org/projects/:project/pipeline-folders";
const MAX_FOLDER_DEPTH = 4;

function toFolder(row: PipelineFolderRow): PipelineFolder {
  return {
    id: row.id,
    projectId: row.projectId,
    parentId: row.parentId,
    name: row.name,
    description: row.description,
    color: row.color as PipelineFolderColor,
    icon: row.icon,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function folderDepth(folders: Map<string, PipelineFolderRow>, id: string): number {
  let depth = 0;
  let cursor: string | null = id;
  const seen = new Set<string>();
  while (cursor !== null) {
    if (seen.has(cursor)) throw new AuthError(400, "Folder hierarchy contains a cycle.");
    seen.add(cursor);
    const folder = folders.get(cursor);
    if (folder === undefined) throw new AuthError(400, "Parent folder was not found in this project.");
    depth += 1;
    cursor = folder.parentId;
  }
  return depth;
}

function subtreeHeight(folders: Map<string, PipelineFolderRow>, rootId: string): number {
  let height = 1;
  for (const folder of folders.values()) {
    if (folder.parentId !== rootId) continue;
    height = Math.max(height, 1 + subtreeHeight(folders, folder.id));
  }
  return height;
}

function assertParentAllowed(
  folders: Map<string, PipelineFolderRow>,
  folderId: string | null,
  parentId: string | null,
): void {
  if (parentId === null) return;
  if (!folders.has(parentId)) throw new AuthError(400, "Parent folder was not found in this project.");
  let cursor: string | null = parentId;
  const seen = new Set<string>();
  while (cursor !== null) {
    if (cursor === folderId) throw new AuthError(400, "A folder cannot be moved inside itself or one of its subfolders.");
    if (seen.has(cursor)) throw new AuthError(400, "Folder hierarchy contains a cycle.");
    seen.add(cursor);
    const folder = folders.get(cursor);
    if (folder === undefined) throw new AuthError(400, "Parent folder was not found in this project.");
    cursor = folder.parentId;
  }
  const parentDepth = folderDepth(folders, parentId);
  const height = folderId === null ? 1 : subtreeHeight(folders, folderId);
  if (parentDepth + height > MAX_FOLDER_DEPTH) {
    throw new AuthError(400, `Folders can be nested at most ${MAX_FOLDER_DEPTH} levels deep.`);
  }
}

export function registerPipelineFolderRoutes(app: FastifyInstance, db: Db): void {
  const projectId = async (params: unknown): Promise<string> => {
    const { org, project } = z.object({ org: z.string(), project: z.string() }).parse(params);
    const owner = await resolveOrganization(db, org);
    return (await resolveProject(db, owner.id, project)).id;
  };
  const folderIdOf = (params: unknown): string => z.object({ id: z.uuid() }).parse(params).id;
  const read = { preHandler: requirePermission("project:read") };
  const write = { preHandler: requirePermission("project:write") };

  const foldersOf = (project: string) => db.select().from(pipelineFolders)
    .where(eq(pipelineFolders.projectId, project))
    .orderBy(asc(pipelineFolders.name), asc(pipelineFolders.id));

  app.get(base, read, async (req): Promise<PipelineFolder[]> => {
    const rows = await foldersOf(await projectId(req.params));
    return rows.map(toFolder);
  });

  app.post(base, write, async (req, reply): Promise<PipelineFolder> => {
    const project = await projectId(req.params);
    const input = createPipelineFolderSchema.parse(req.body);
    const rows = await foldersOf(project);
    const byId = new Map(rows.map(row => [row.id, row]));
    const parentId = input.parentId ?? null;
    assertParentAllowed(byId, null, parentId);
    const [row] = await db.insert(pipelineFolders).values({
      projectId: project,
      parentId,
      name: input.name,
      description: input.description ?? "",
      color: input.color ?? "indigo",
      icon: input.icon?.trim() || "📁",
    }).returning();
    reply.code(201);
    return toFolder(row!);
  });

  app.patch(`${base}/:id`, write, async (req): Promise<PipelineFolder> => {
    const project = await projectId(req.params);
    const id = folderIdOf(req.params);
    const input = updatePipelineFolderSchema.parse(req.body);
    const rows = await foldersOf(project);
    const byId = new Map(rows.map(row => [row.id, row]));
    const existing = byId.get(id);
    if (existing === undefined) throw new AuthError(404, "Folder not found.");
    const patch: Partial<typeof pipelineFolders.$inferInsert> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.description !== undefined) patch.description = input.description;
    if (input.color !== undefined) patch.color = input.color;
    if (input.icon !== undefined) patch.icon = input.icon.trim() || "📁";
    if (input.parentId !== undefined) {
      assertParentAllowed(byId, id, input.parentId);
      patch.parentId = input.parentId;
    }
    patch.updatedAt = new Date().toISOString();
    const [row] = await db.update(pipelineFolders).set(patch)
      .where(and(eq(pipelineFolders.id, id), eq(pipelineFolders.projectId, project))).returning();
    if (row === undefined) throw new AuthError(404, "Folder not found.");
    return toFolder(row);
  });

  app.delete(`${base}/:id`, write, async (req): Promise<{ status: "ok" }> => {
    const project = await projectId(req.params);
    const id = folderIdOf(req.params);
    return db.transaction(async tx => {
      const [folder] = await tx.select().from(pipelineFolders)
        .where(and(eq(pipelineFolders.id, id), eq(pipelineFolders.projectId, project)));
      if (folder === undefined) throw new AuthError(404, "Folder not found.");
      // Deleting a folder never deletes its content: subfolders and pipelines move up one level.
      await tx.update(pipelineFolders)
        .set({ parentId: folder.parentId, updatedAt: new Date().toISOString() })
        .where(and(eq(pipelineFolders.projectId, project), eq(pipelineFolders.parentId, id)));
      await tx.update(pipelines)
        .set({ folderId: folder.parentId })
        .where(and(eq(pipelines.projectId, project), eq(pipelines.folderId, id)));
      await tx.delete(pipelineFolders)
        .where(and(eq(pipelineFolders.id, id), eq(pipelineFolders.projectId, project)));
      return { status: "ok" as const };
    });
  });
}
