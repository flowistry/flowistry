import { z } from "zod";
import { fieldValues, type FieldSnapshot } from "./handoff.js";

// Boards belong to a project; each board owns its status columns and ticket
// types (seeded with defaults on first use), so workflows and item kinds differ
// per board without schema changes. Names are unique per project per board.
export interface Board {
  id: string;
  name: string;
  description: string;
  icon: TicketStatusIcon;
  color: TicketStatusColor;
  /** Number of tickets on this board, filled by board listings. */
  ticketCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

/** Icon vocabulary shared by boards, board columns and ticket types; web maps names to components. */
export const ticketStatusIcons = [
  "kanban", "circle-dashed", "circle-dot", "circle-play", "circle-pause", "circle-check", "circle-x",
  "rocket", "eye", "hourglass", "archive", "flag", "zap", "star",
  "search", "microscope", "flask", "lightbulb", "book", "clipboard-check", "pencil-ruler",
  "file-text", "timer", "send", "package", "shield-check", "sparkles", "bug", "gauge", "check-check",
] as const;
export type TicketStatusIcon = (typeof ticketStatusIcons)[number];

/** Fixed palette shared by boards, board columns and ticket types; names map to Tailwind classes in web. */
export const ticketStatusColors = [
  "slate", "red", "orange", "amber", "green", "teal", "cyan", "blue", "indigo", "violet", "pink",
] as const;
export type TicketStatusColor = (typeof ticketStatusColors)[number];

export const boardNameSchema = z.string().trim().min(1).max(60);
export const boardDescriptionSchema = z.string().trim().max(2000);
export const boardIconSchema = z.enum(ticketStatusIcons);
export const boardColorSchema = z.enum(ticketStatusColors);
export const createBoardSchema = z.object({
  name: boardNameSchema,
  description: boardDescriptionSchema.optional(),
  icon: boardIconSchema.optional(),
  color: boardColorSchema.optional(),
});
export const editBoardSchema = z.object({
  name: boardNameSchema.optional(),
  description: boardDescriptionSchema.optional(),
  icon: boardIconSchema.optional(),
  color: boardColorSchema.optional(),
}).refine(v => v.name !== undefined || v.description !== undefined || v.icon !== undefined || v.color !== undefined,
  "Supply a board change.");

export interface TicketType {
  id: string;
  boardId: string;
  name: string;
  sortOrder: number;
  icon: TicketStatusIcon;
  color: TicketStatusColor;
}

export interface TicketStatus {
  id: string;
  boardId: string;
  name: string;
  sortOrder: number;
  icon: TicketStatusIcon;
  color: TicketStatusColor;
}

export interface Ticket extends Partial<FieldSnapshot> {
  id: string;
  /** The board this ticket lives on; statuses and types belong to the same board. */
  boardId: string;
  /** Human-facing sequence, 1-based per project: "Ticket #42". */
  number: number;
  title: string;
  description: string;
  statusId: string;
  /** One of this board's own types; the vocabulary is per-board data. */
  typeId: string;
  labels: string[];
  createdBy: string;
  /** Creator display name, included on ticket detail reads. */
  createdByName?: string | null;
  createdAt: string;
  updatedAt: string;
  /** Active run preventing manual edits and approval decisions; only reads fill it in. */
  lockedBy?: TicketLock | null;
  /** Newest queued or running run linked to this ticket, whether or not it locks manual changes. */
  activeRun?: TicketLock | null;
  /** A matching board or ticket action exists. Load the full list on demand. */
  hasActions?: boolean;
  /** Board summary of current item versions in open approvals. */
  approvalSummary?: { pending: number; rejected: number } | null;
}

/** An in-flight run attached to a ticket: manual edits wait for it when it holds the lock. */
export interface TicketLock {
  runId: string;
  number: number;
  pipelineId: string;
  pipelineName: string;
  status: "queued" | "running";
}

/** A ticket read by the board or the ticket page: its own columns plus its run state. */
export type LockedTicket = Ticket & { lockedBy: TicketLock | null; activeRun: TicketLock | null };

/** Who wrote a ticket comment: a Flowistry user or a pipeline run. */
export const ticketCommentAuthorTypes = ["user", "pipeline"] as const;
export type TicketCommentAuthorType = typeof ticketCommentAuthorTypes[number];

/** One message in a ticket's comment thread, oldest first. */
export interface TicketComment {
  id: string;
  ticketId: string;
  body: string;
  authorType: TicketCommentAuthorType;
  /** User id for manual comments; null for pipeline-written comments. */
  authorId: string | null;
  /** Display name captured when the comment was written (user name or pipeline name). */
  authorName: string;
  pipelineId: string | null;
  runId: string | null;
  createdAt: string;
  updatedAt: string;
}

export const ticketCommentBodySchema = z.string().trim().min(1).max(30_000);
export const createTicketCommentSchema = z.object({ body: ticketCommentBodySchema });
export const editTicketCommentSchema = z.object({ body: ticketCommentBodySchema });

/** Columns every project starts with; rename/extend per project. */
export const defaultTicketStatuses: { name: string; icon: TicketStatusIcon; color: TicketStatusColor }[] = [
  { name: "Backlog", icon: "circle-dashed", color: "slate" },
  { name: "In Progress", icon: "circle-play", color: "indigo" },
  { name: "Done", icon: "circle-check", color: "green" },
];

/** Types every project starts with; the first is the default for new tickets. */
export const defaultTicketTypes: { name: string; icon: TicketStatusIcon; color: TicketStatusColor }[] = [
  { name: "Task", icon: "clipboard-check", color: "slate" },
  { name: "Bug", icon: "bug", color: "red" },
  { name: "Feature", icon: "sparkles", color: "indigo" },
  { name: "Chore", icon: "package", color: "teal" },
];

export const ticketLabelsSchema = z.array(z.string().trim().min(1).max(40)).max(10);

export const createTicketSchema = z.object({
  fields: fieldValues.optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(20000).default(""),
  /** Omitted → the project's default board (or its first board). */
  boardId: z.uuid().optional(),
  /** Omitted → the board's first type. */
  typeId: z.uuid().optional(),
  labels: ticketLabelsSchema.default([]),
  statusId: z.uuid().optional(),
});
export const editTicketSchema = z.object({
  fields: fieldValues.optional(),
  expectedRevision: z.number().int().nonnegative().optional(),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(20000).optional(),
  typeId: z.uuid().optional(),
  labels: ticketLabelsSchema.optional(),
  statusId: z.uuid().optional(),
});
