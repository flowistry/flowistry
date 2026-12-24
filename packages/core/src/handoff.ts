import { z } from "zod";
import { ticketStatusColors, ticketStatusIcons, type TicketStatusColor, type TicketStatusIcon } from "./appearance.js";

export const DEFAULT_FIELD_GROUP = "Custom fields";
export const fieldTypes = ["text", "markdown", "number", "boolean", "image", "date", "datetime", "enum", "multi",
  "json", "url", "user", "ticket", "repository", "branch", "artifact", "artifacts"] as const;
export const fieldKey = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/, "Use letters, digits and underscores, starting with a letter.")
  .refine(key => !(key in Object.prototype), "Reserved field key.");
export const fieldDefinition = z.object({
  /** Stable identity across key/type/value edits; assigned by the server for new fields. */
  id: z.uuid().optional(),
  key: fieldKey, label: z.string().trim().min(1).max(80), type: z.enum(fieldTypes),
  icon: z.enum(ticketStatusIcons).optional(), color: z.enum(ticketStatusColors).optional(),
  description: z.string().max(500).default(""), group: z.string().trim().max(60).default(""),
  options: z.array(z.string().trim().min(1).max(100)).max(100).default([]),
  boardId: z.uuid().optional(), typeId: z.uuid().optional(),
  required: z.boolean().default(false), card: z.boolean().default(false),
  human: z.boolean().default(true), pipeline: z.boolean().default(true),
  dynamic: z.boolean().default(false), archived: z.boolean().default(false),
  defaultValue: z.json().optional(),
});
export type FieldDefinition = z.infer<typeof fieldDefinition>;
const PROJECT_IMAGE_PATH = /^\/api\/orgs\/[\w-]+\/projects\/[\w-]+\/files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
/** The file id behind a project image URL, or null when the value is not one. */
export function projectImageFileId(value: unknown): string | null {
  return typeof value === "string" ? PROJECT_IMAGE_PATH.exec(value)?.[1]?.toLowerCase() ?? null : null;
}
const defaultFieldIcons: Record<FieldDefinition["type"], TicketStatusIcon> = {
  text: "file-text", markdown: "file-text", number: "gauge", boolean: "check-check", image: "image",
  date: "timer", datetime: "timer", enum: "flag", multi: "package", json: "book", url: "send",
  user: "circle-dot", ticket: "clipboard-check", repository: "book", branch: "flag", artifact: "package", artifacts: "package",
};
export function fieldDisplayIcon(field: Pick<FieldDefinition, "type" | "icon">): TicketStatusIcon {
  return field.icon ?? defaultFieldIcons[field.type] ?? "file-text";
}
export function fieldDisplayColor(field: Pick<FieldDefinition, "color">): TicketStatusColor {
  return field.color ?? "slate";
}
/** Groups are first-class entities: fields reference them by name, edits keep their stable id. */
export const fieldGroupDefinition = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(60),
  description: z.string().max(500).default(""),
  icon: z.enum(ticketStatusIcons).default("clipboard-check"),
  color: z.enum(ticketStatusColors).default("slate"),
  sidebar: z.boolean().default(false),
  collapsed: z.boolean().default(false),
});
export type FieldGroupDefinition = z.infer<typeof fieldGroupDefinition>;
export const fieldSettings = z.object({
  revision: z.number().int().nonnegative().default(0),
  dynamic: z.boolean().default(false),
  keepVersions: z.number().int().min(0).max(1000).default(0),
  groups: z.array(fieldGroupDefinition).max(150).default([]),
  fields: z.array(fieldDefinition).max(150).default([]),
});
export type FieldSettings = z.infer<typeof fieldSettings>;
export const fieldSettingsMigrations = z.object({
  /** Old choice value -> new choice value, per field key; values are migrated on all tickets. */
  optionRenames: z.record(fieldKey, z.record(z.string(), z.string())).default({}),
  /** Removed choice values explicitly confirmed for clearing, per field key. */
  clearOptions: z.record(fieldKey, z.array(z.string())).default({}),
});
export type FieldSettingsMigrations = z.infer<typeof fieldSettingsMigrations>;
export const fieldSettingsSave = fieldSettings.extend({
  optionRenames: z.record(fieldKey, z.record(z.string(), z.string())).optional(),
  clearOptions: z.record(fieldKey, z.array(z.string())).optional(),
});
export type FieldSettingsSave = z.input<typeof fieldSettingsSave>;
export interface FieldUsage {
  tickets: Record<string, number>;
  options: Record<string, Record<string, number>>;
}
export const fieldValues = z.record(fieldKey, z.json());
export type FieldValues = z.infer<typeof fieldValues>;
export function appliesTo(field: FieldDefinition, ticket: { boardId: string; typeId: string }) {
  return !field.archived && (!field.boardId || field.boardId === ticket.boardId) && (!field.typeId || field.typeId === ticket.typeId);
}

/** Null clears a value. Stored values and defaults use the same type rules. */
export function validFieldValue(field: FieldDefinition, value: unknown): boolean {
  if (value == null) return !field.required;
  if (field.required && (value === "" || (Array.isArray(value) && !value.length))) return false;
  switch (field.type) {
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "boolean": return typeof value === "boolean";
    case "image": return projectImageFileId(value) !== null;
    case "date": return z.iso.date().safeParse(value).success;
    case "datetime": return z.iso.datetime({ offset: true, local: true }).safeParse(value).success;
    case "url": return z.url({ protocol: /^https?$/ }).safeParse(value).success;
    case "enum": return typeof value === "string" && field.options.includes(value);
    case "multi": return Array.isArray(value) && value.every(v => field.options.includes(v));
    case "json": return true;
    case "user": case "repository": case "artifact": return z.uuid().safeParse(value).success;
    case "artifacts": return z.array(z.uuid()).safeParse(value).success;
    case "ticket": return z.uuid().safeParse(value).success || (typeof value === "string" && /^#?[1-9]\d{0,8}$/.test(value));
    case "branch": return typeof value === "string" && !/[\s~^:?*[\]\\]|\.\.|@\{|^[-/]|\/$/.test(value);
    default: return typeof value === "string" && (!field.required || value.trim() !== "");
  }
}

export interface TicketAuthor {
  authorId: string; authorName: string; pipelineId: string | null; runId: string | null;
}
export const artifactLimit = 50 * 1024 * 1024;
export const artifactKey = z.string().trim().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/);
export const artifactUpload = z.object({
  key: artifactKey, name: z.string().trim().min(1).max(240).regex(/^[^/\\\x00-\x1f]+$/),
  contentType: z.string().max(120).default("application/octet-stream"),
  description: z.string().max(1000).default(""), metadata: z.record(z.string(), z.json()).default({}),
  data: z.string().max(Math.ceil(artifactLimit / 3) * 4).base64(),
});
export type ArtifactUpload = z.input<typeof artifactUpload>;
export interface TicketArtifact extends TicketAuthor {
  id: string; ticketId: string; version: number; key: string; name: string; contentType: string;
  size: number; checksum: string; createdAt: string; description: string; metadata: Record<string, unknown>;
}
export const fieldPatch = z.object({
  values: fieldValues, expectedRevision: z.number().int().nonnegative().optional(),
  create: z.boolean().default(false),
});
export type FieldPatch = z.input<typeof fieldPatch>;
export interface FieldSnapshot { fields: FieldValues; fieldRevision: number }
export interface ChildRun {
  id: string; pipelineId: string; number: number; status: string; error: string | null; output: unknown;
}
