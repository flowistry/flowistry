import { z } from "zod";

// ---------- Task ----------

export const taskStatusSchema = z.enum([
  "draft",
  "queued",
  "in_progress",
  "in_review",
  "done",
  "cancelled",
  "failed",
]);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const taskSchema = z.object({
  id: z.string(),
  type: z.string(),
  title: z.string(),
  description: z.string(),
  repoId: z.string().nullable(),
  status: taskStatusSchema,
  currentStage: z.string().nullable(),
  skills: z.array(z.string()),
  createdBy: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Task = z.infer<typeof taskSchema>;

export const createTaskRequestSchema = z.object({
  type: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  repoId: z.string().optional(),
  skills: z.array(z.string()).optional(),
});
export type CreateTaskRequest = z.infer<typeof createTaskRequestSchema>;

export const taskListResponseSchema = z.object({
  items: z.array(taskSchema),
  nextCursor: z.string().nullable(),
});
export type TaskListResponse = z.infer<typeof taskListResponseSchema>;

// ---------- Stage / agent runs ----------

export const stageRunStatusSchema = z.enum([
  "pending",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);
export type StageRunStatus = z.infer<typeof stageRunStatusSchema>;

export const stageRunSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  stageKey: z.string(),
  status: stageRunStatusSchema,
  model: z.string().nullable(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
  verdict: z.string().nullable(),
});
export type StageRun = z.infer<typeof stageRunSchema>;

// ---------- Skill ----------

export const skillSchema = z.object({
  id: z.string(),
  slug: z.string(),
  latestVersion: z.string(),
  ownerId: z.string(),
  createdAt: z.iso.datetime(),
});
export type Skill = z.infer<typeof skillSchema>;

// ---------- Repo ----------

export const repoSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  defaultBranch: z.string(),
});
export type Repo = z.infer<typeof repoSchema>;
