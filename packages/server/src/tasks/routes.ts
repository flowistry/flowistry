import type { FastifyInstance } from "fastify";
import type { TaskListResponse } from "@flowistry/core";
import type { Db } from "../db/client.js";
import { requirePermission } from "../auth/middleware.js";

/**
 * Tasks — placeholder persistence until the task CRUD milestone. The routes,
 * guards and response shapes are already the real ones.
 */
export function registerTaskRoutes(app: FastifyInstance, _db: Db): void {
  app.get("/api/tasks", { preHandler: requirePermission("task:read") }, async (): Promise<TaskListResponse> => ({
    items: [],
    nextCursor: null,
  }));
}
