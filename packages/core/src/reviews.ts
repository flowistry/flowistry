import { z } from "zod";

export const checkPlan = z.array(z.object({
  name: z.string().trim().min(1).max(100),
  required: z.boolean().default(true),
})).min(1).max(50)
  .refine(items => items.some(item => item.required), "Choose at least one required check.")
  .refine(items => new Set(items.map(item => item.name)).size === items.length, "Check names must be unique.");

export type CheckPlan = z.output<typeof checkPlan>;
export interface ReviewCheck {
  name: string;
  required: boolean;
  status: "pending" | "running" | "passed" | "failed" | "error";
  summary?: string;
  details?: string;
  pipelineId?: string;
  runId?: string;
  artifacts?: string[];
  startedAt?: string;
  finishedAt?: string;
}
export interface ReviewEntry {
  at: string;
  author: string;
  authorId: string;
  action: "comment" | "request_changes" | "approve" | "close" | "merge" | "retry" | "submit";
  text: string;
  path?: string | undefined;
  line?: number | undefined;
  side?: "old" | "new" | undefined;
  runId?: string;
}
export interface ReviewRevision {
  number: number;
  base: string;
  head: string;
  createdAt: string;
  checks: ReviewCheck[];
  entries: ReviewEntry[];
  summary: string;
}
export interface TicketBranch {
  id: string;
  ticketId: string;
  repositoryId: string;
  repository: string;
  ticketNumber: number;
  target: string;
  base: string;
  head: string;
  sourceBranch: string;
  merged: boolean;
}
export interface CodeReview {
  id: string;
  number: number;
  title: string;
  status: "open" | "changes_requested" | "approved" | "merged" | "closed";
  branch: TicketBranch;
  revision: ReviewRevision;
  updatedAt: string;
}
export interface ReviewDetail extends CodeReview {
  revisions: ReviewRevision[];
}
export interface ReviewDiff {
  diff: string;
  stat: string;
  commits: string[];
}
export const checkComplete = (check: ReviewCheck) => check.status === "passed" || check.status === "failed" || check.status === "error";
export function reviewReady(checks: ReviewCheck[]) {
  return checks.some(check => check.required) && checks.every(checkComplete)
    && checks.every(check => !check.required || check.status === "passed");
}

export const reviewOperation = z.enum(["checkout_branch", "publish", "create", "branches", "get", "diff", "checkout",
  "start_check", "complete_check", "comment", "request_changes", "merge"]);
export type ReviewOperation = z.infer<typeof reviewOperation>;
export type ReviewPorts = Record<string, string>;
export const reviewRequest = z.object({ operation: reviewOperation, inputs: z.record(z.string(), z.string()) });
export const reviewDecision = z.object({
  action: z.enum(["comment", "request_changes", "approve", "close", "merge", "approve_merge", "retry", "refresh"]),
  revision: z.number().int().positive(), head: z.string().regex(/^[0-9a-f]{40,64}$/),
  text: z.string().trim().max(16000).default(""),
  path: z.string().min(1).max(4096).optional(), line: z.number().int().positive().optional(),
  side: z.enum(["old", "new"]).optional(),
});
export type ReviewDecision = z.input<typeof reviewDecision>;
export const openReview = z.object({
  branchId: z.uuid(), head: z.string().regex(/^[0-9a-f]{40,64}$/),
  title: z.string().trim().max(200).default(""), summary: z.string().trim().max(16000).default(""),
  checks: checkPlan,
});
export type OpenReview = z.input<typeof openReview>;
