import type { FastifyInstance } from "fastify";
import {
  createSecretRequestSchema, rotateSecretRequestSchema, updateSecretRequestSchema, z,
  type Secret, type SecretVersion,
} from "@flowistry/core";
import { authOf, requirePermission } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { resolveOrganization, resolveProject } from "../orgs/service.js";
import type { SecretCipher } from "./crypto.js";
import {
  createSecret, deleteSecret, listSecrets, listSecretVersions, rotateSecret, updateSecret,
  type SecretOwner,
} from "./service.js";

const orgBase = "/api/orgs/:org/secrets";
const orgDetail = `${orgBase}/:secretId`;
const projectBase = "/api/orgs/:org/projects/:project/secrets";
const projectDetail = `${projectBase}/:secretId`;

/**
 * Write-only secret storage. List/detail responses never include values; creation and rotation
 * accept a value exactly once. Values are encrypted at rest with the instance master key.
 */
export function registerSecretRoutes(app: FastifyInstance, db: Db, cipher: SecretCipher): void {
  const read = { preHandler: requirePermission("secret:read") };
  const write = { preHandler: requirePermission("secret:write") };

  const orgOwner = async (params: unknown): Promise<SecretOwner> => {
    const { org } = z.object({ org: z.string() }).parse(params);
    const row = await resolveOrganization(db, org);
    return { orgId: row.id, projectId: null };
  };
  const projectOwner = async (params: unknown): Promise<SecretOwner> => {
    const { org, project } = z.object({ org: z.string(), project: z.string() }).parse(params);
    const orgRow = await resolveOrganization(db, org);
    const projectRow = await resolveProject(db, orgRow.id, project);
    return { orgId: orgRow.id, projectId: projectRow.id };
  };
  const secretId = (params: unknown): string => {
    const { secretId } = z.object({ secretId: z.uuid() }).parse(params);
    return secretId;
  };

  const register = (
    base: string,
    detail: string,
    ownerOf: (params: unknown) => Promise<SecretOwner>,
  ): void => {
    app.get(base, read, async (req): Promise<Secret[]> => listSecrets(db, await ownerOf(req.params)));

    app.post(base, write, async (req, reply): Promise<Secret> => {
      const owner = await ownerOf(req.params);
      const input = createSecretRequestSchema.parse(req.body);
      const created = await createSecret(db, cipher, owner, authOf(req).user.id, input);
      reply.code(201);
      return created;
    });

    app.patch(detail, write, async (req): Promise<Secret> => {
      const owner = await ownerOf(req.params);
      const input = updateSecretRequestSchema.parse(req.body);
      return updateSecret(db, owner, authOf(req).user.id, secretId(req.params), input);
    });

    app.post(`${detail}/rotate`, write, async (req): Promise<Secret> => {
      const owner = await ownerOf(req.params);
      const input = rotateSecretRequestSchema.parse(req.body);
      return rotateSecret(db, cipher, owner, authOf(req).user.id, secretId(req.params), input);
    });

    app.get(`${detail}/versions`, read, async (req): Promise<SecretVersion[]> => {
      const owner = await ownerOf(req.params);
      return listSecretVersions(db, owner, secretId(req.params));
    });

    app.delete(detail, write, async (req): Promise<{ status: "ok" }> => {
      const owner = await ownerOf(req.params);
      return deleteSecret(db, owner, secretId(req.params));
    });
  };

  register(orgBase, orgDetail, orgOwner);
  register(projectBase, projectDetail, projectOwner);
}
