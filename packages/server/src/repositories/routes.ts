import type { FastifyInstance } from "fastify";
import {
  createRepositoryRequestSchema, discoverRepositoryBranchesRequestSchema,
  setRepositoryBranchesRequestSchema, updateRepositoryRequestSchema, z,
  type RemoteBranchesResponse, type Repository, type RepositoryFileResponse, type RepositorySearchResponse,
  type RepositorySyncResponse, type RepositoryTreeResponse,
} from "@flowistry/core";
import { authOf, requirePermission } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { resolveOrganization, resolveProject } from "../orgs/service.js";
import type { SecretCipher } from "../secrets/crypto.js";
import {
  createRepository, deleteRepository, discoverRemoteBranches, getRepository, listRepositories,
  remoteBranchesForRepository, setRepositoryBranches, syncRepository, updateRepository,
  type RepositoryOwner,
} from "./service.js";
import { readRepositoryFile, readRepositoryTree, searchRepositoryCode } from "./code.js";

const base = "/api/orgs/:org/projects/:project/repositories";
const detail = `${base}/:repositoryId`;

/** Project repository connectors: config CRUD, remote branch discovery, tracking and cache sync. */
export function registerRepositoryRoutes(
  app: FastifyInstance,
  db: Db,
  cipher: SecretCipher,
  cacheDir: string,
): void {
  const read = { preHandler: requirePermission("repo:read") };
  const write = { preHandler: requirePermission("repo:write") };

  const ownerOf = async (params: unknown): Promise<RepositoryOwner> => {
    const { org, project } = z.object({ org: z.string(), project: z.string() }).parse(params);
    const orgRow = await resolveOrganization(db, org);
    const projectRow = await resolveProject(db, orgRow.id, project);
    return { orgId: orgRow.id, projectId: projectRow.id };
  };
  const repositoryId = (params: unknown): string => {
    const { repositoryId: id } = z.object({ repositoryId: z.uuid() }).parse(params);
    return id;
  };

  app.get(base, read, async (req): Promise<Repository[]> => {
    return listRepositories(db, cacheDir, await ownerOf(req.params));
  });

  app.post(base, write, async (req, reply): Promise<Repository> => {
    const owner = await ownerOf(req.params);
    const input = createRepositoryRequestSchema.parse(req.body);
    const created = await createRepository(db, cipher, cacheDir, owner, authOf(req).user.id, input);
    reply.code(201);
    return created;
  });

  // Remote branch discovery before a connector exists, so the create dialog stays a single form.
  app.post(`${base}/remote-branches`, write, async (req): Promise<RemoteBranchesResponse> => {
    const owner = await ownerOf(req.params);
    const input = discoverRepositoryBranchesRequestSchema.parse(req.body);
    return discoverRemoteBranches(db, cipher, cacheDir, owner, input);
  });

  app.get(detail, read, async (req): Promise<Repository> => {
    return getRepository(db, cacheDir, await ownerOf(req.params), repositoryId(req.params));
  });

  app.patch(detail, write, async (req): Promise<Repository> => {
    const owner = await ownerOf(req.params);
    const input = updateRepositoryRequestSchema.parse(req.body);
    return updateRepository(db, cipher, cacheDir, owner, authOf(req).user.id, repositoryId(req.params), input);
  });

  app.delete(detail, write, async (req): Promise<{ status: "ok" }> => {
    return deleteRepository(db, cacheDir, await ownerOf(req.params), repositoryId(req.params));
  });

  app.get(`${detail}/remote-branches`, write, async (req): Promise<RemoteBranchesResponse> => {
    return remoteBranchesForRepository(db, cipher, cacheDir, await ownerOf(req.params), repositoryId(req.params));
  });

  app.put(`${detail}/branches`, write, async (req): Promise<Repository> => {
    const owner = await ownerOf(req.params);
    const input = setRepositoryBranchesRequestSchema.parse(req.body);
    return setRepositoryBranches(db, cipher, cacheDir, owner, authOf(req).user.id, repositoryId(req.params), input);
  });

  app.post(`${detail}/sync`, write, async (req): Promise<RepositorySyncResponse> => {
    return syncRepository(db, cipher, cacheDir, await ownerOf(req.params), repositoryId(req.params));
  });

  // ---------- Read-only code browser over the local mirror cache ----------

  app.get(`${detail}/code/tree`, read, async (req): Promise<RepositoryTreeResponse> => {
    const query = z.object({
      branch: z.string().max(255).optional(),
      path: z.string().max(2000).optional(),
      offset: z.coerce.number().int().min(0).max(100_000).optional(),
    }).parse(req.query);
    return readRepositoryTree(db, cacheDir, await ownerOf(req.params), repositoryId(req.params), query);
  });

  app.get(`${detail}/code/file`, read, async (req): Promise<RepositoryFileResponse> => {
    const query = z.object({
      branch: z.string().max(255).optional(),
      path: z.string().min(1).max(2000),
    }).parse(req.query);
    return readRepositoryFile(db, cacheDir, await ownerOf(req.params), repositoryId(req.params), query);
  });

  app.get(`${detail}/code/search`, read, async (req): Promise<RepositorySearchResponse> => {
    const query = z.object({
      branch: z.string().max(255).optional(),
      query: z.string().min(1).max(200),
      mode: z.enum(["name", "content"]).default("name"),
    }).parse(req.query);
    return searchRepositoryCode(db, cacheDir, await ownerOf(req.params), repositoryId(req.params), query);
  });
}
