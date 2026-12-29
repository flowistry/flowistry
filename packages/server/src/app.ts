import Fastify from "fastify";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import { ZodError } from "zod";
import type { HealthResponse } from "@flowistry/core";
import { loadConfig, type ServerConfig } from "./config.js";
import { createDb, type Db } from "./db/client.js";
import { runMigrations } from "./db/migrate.js";
import { authenticateUser, SESSION_COOKIE } from "./auth/middleware.js";
import { AuthError } from "./auth/service.js";
import { registerFileRoutes } from "./files/routes.js";
import { startFileReaper } from "./files/reaper.js";
import { registerAuthRoutes } from "./auth/routes.js";
import { registerUserRoutes } from "./users/routes.js";
import { registerRoleRoutes } from "./roles/routes.js";
import { registerOrgRoutes } from "./orgs/routes.js";
import { registerPipelineRoutes } from "./pipelines/routes.js";
import { registerPipelineFolderRoutes } from "./pipelines/folders.js";
import { registerTemplateRoutes } from "./pipelines/templates.js";
import { registerMemoryRoutes } from "./memory/routes.js";
import { registerRepositoryRoutes } from "./repositories/routes.js";
import { startRepositorySyncScheduler } from "./repositories/scheduler.js";
import { registerSecretRoutes } from "./secrets/routes.js";
import { SecretCipher } from "./secrets/crypto.js";
import { registerSettingsRoutes } from "./settings/routes.js";
import { LlmProviders } from "./settings/llm-providers.js";
import { registerTicketRoutes } from "./tickets/routes.js";
import { seedDefaultOrganization } from "./orgs/seed.js";
import { registerTaskRoutes } from "./tasks/routes.js";
import { authenticateManager, registerAgentRoutes } from "./agents/routes.js";
import { authenticateRunner, registerRunnerRoutes, runnerJobsBase } from "./runners/routes.js";
import { registerReviewRoutes } from "./reviews/routes.js";
import { registerRunArtifactRoutes } from "./runners/artifacts.js";
import { startRunnerReaper } from "./runners/reaper.js";
import { seedAdminUser, seedRoles } from "./roles/seed.js";

/**
 * Composition root. The server is the source of truth: REST API, auth/RBAC,
 * persistence, event log. Runtime workers join later through the job queue.
 */
export async function buildServer(
  config: ServerConfig = loadConfig(),
  db: Db = createDb(config.databaseUrl),
) {
  // Body limit covers base64 image uploads for pipeline runs (see files/routes.ts).
  const app = Fastify({
    logger: true, bodyLimit: 72 * 1024 * 1024,
    trustProxy: config.trustedProxies?.length ? config.trustedProxies : false,
  });

  await app.register(cookie);
  await app.register(rateLimit, { global: false, max: 300, timeWindow: "1 minute" });

  await runMigrations(db);
  await seedRoles(db);
  await seedDefaultOrganization(db);
  if (config.secretsKeySource === "generated") {
    app.log.warn(
      `Generated a new secret-store master key at ${config.secretsKeyPath ?? "(unknown)"}. ` +
      "Back it up with the database: losing it makes stored secrets unreadable.",
    );
  }
  if (await seedAdminUser(db, config)) {
    app.log.info(`seeded bootstrap admin: ${config.admin.email}`);
  }

  app.setErrorHandler((err, request, reply) => {
    if (err instanceof AuthError) return reply.code(err.status).send({ error: err.message });
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: "invalid request", details: err.flatten().fieldErrors });
    }
    // Plugin errors (e.g. rate-limit's 429) carry their own statusCode.
    const status = (err as { statusCode?: unknown }).statusCode;
    if (typeof status === "number" && status >= 400 && status < 500)
      return reply.code(status).send({ error: err instanceof Error ? err.message : "Request failed." });
    request.log.error(err);
    return reply.code(500).send({ error: "internal error" });
  });

  // Public infra routes.
  const health = async (): Promise<HealthResponse> => ({ status: "ok", uptime: process.uptime() });
  app.get("/health", health);
  app.get("/api/health", health);

  // Charge verified identities, never a caller-supplied token or run ID. Keep the login
  // route's own onRequest IP limit independent of sessions and background traffic.
  const byIp = app.rateLimit();
  const byUser = app.rateLimit({ max: 2_000, keyGenerator: req => req.auth!.user.id });
  const byManager = app.rateLimit({ max: 10_000, keyGenerator: req => req.manager!.id });
  const byJob = app.rateLimit({ max: 10_000, keyGenerator: req => req.runnerJob!.run.id });
  // Requests without credentials can be limited before parsing an upload.
  app.addHook("onRequest", async function (req, reply) {
    if (!req.headers.authorization && !req.cookies[SESSION_COOKIE] && req.routeOptions.config.rateLimit === undefined)
      await byIp.call(this, req, reply);
  });
  app.addHook("preHandler", async function (req, reply) {
    if (!req.headers.authorization && !req.cookies[SESSION_COOKIE]) return;
    const route = req.routeOptions.url ?? "";
    try {
      if (route.startsWith(`${runnerJobsBase}/`)) await authenticateRunner(db, req);
      else if (route.startsWith("/api/agents/managers/")) await authenticateManager(db, req);
      else await authenticateUser(db, req);
    } catch (err) {
      if (err instanceof AuthError) await byIp.call(this, req, reply);
      throw err;
    }
    if (req.routeOptions.config.rateLimit !== undefined) return;
    const limit = req.runnerJob ? byJob : req.manager ? byManager : req.auth ? byUser : byIp;
    await limit.call(this, req, reply);
  });

  registerAuthRoutes(app, db, config);
  registerUserRoutes(app, db);
  registerRoleRoutes(app, db);
  registerOrgRoutes(app, db, config.repositoryCacheDir);
  registerPipelineRoutes(app, db);
  registerPipelineFolderRoutes(app, db);
  registerTemplateRoutes(app, db);
  registerMemoryRoutes(app, db);
  const cipher = new SecretCipher(config.secretsKey);
  registerFileRoutes(app, db);
  registerSecretRoutes(app, db, cipher);
  registerRepositoryRoutes(app, db, cipher, config.repositoryCacheDir);
  const llmProviders = new LlmProviders(db, cipher);
  registerSettingsRoutes(app, llmProviders);
  registerTicketRoutes(app, db);
  registerTaskRoutes(app, db);
  registerAgentRoutes(app, db);
  registerRunnerRoutes(app, db, cipher, config.repositoryCacheDir, llmProviders);
  registerRunArtifactRoutes(app, db);
  registerReviewRoutes(app, db, cipher, config.repositoryCacheDir);

  const stopRunnerReaper = startRunnerReaper(db, app.log);
  app.addHook("onClose", async () => { stopRunnerReaper(); });

  const stopFileReaper = startFileReaper(db, app.log);
  app.addHook("onClose", async () => { stopFileReaper(); });

  const stopRepositorySync = startRepositorySyncScheduler({
    db, cipher, cacheDir: config.repositoryCacheDir, intervalMs: config.repositorySyncIntervalMs, log: app.log,
  });
  app.addHook("onClose", async () => { stopRepositorySync(); });

  return app;
}
