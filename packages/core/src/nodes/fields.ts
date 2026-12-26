import { z } from "zod";
import { approvalOutputSchema, type ApprovalOutput } from "../approvals.js";
import { keySchema } from "./types.js";

/** Value kinds a run can supply through the manual input node. Markdown is text with rich editing. */
export const TRIGGER_FIELD_TYPES = ["text", "markdown", "number", "boolean", "image", "date"] as const;
export type TriggerFieldType = (typeof TRIGGER_FIELD_TYPES)[number];

/** Array ports carry JSON lists; the Run dialog still offers just the trigger types. */
export const PORT_TYPES = [...TRIGGER_FIELD_TYPES, "json", "enum", "array", "approval_items"] as const;
export type PortType = (typeof PORT_TYPES)[number];

/** Top-level structured-output field types offered by the editor. */
export const STRUCTURED_FIELD_TYPES = ["text", "markdown", "number", "boolean", "enum", "array", "approval_items", "json"] as const;
export type StructuredFieldType = (typeof STRUCTURED_FIELD_TYPES)[number];

/** Array items and nested object properties can also be structured objects. */
export const STRUCTURED_ITEM_TYPES = [...STRUCTURED_FIELD_TYPES, "object"] as const;
export type StructuredItemType = (typeof STRUCTURED_ITEM_TYPES)[number];
/** Includes legacy top-level trigger-style fields that map to JSON strings. */
export type JsonSchemaValueType = StructuredItemType | "date" | "image";

export const STRUCTURED_FIELD_LIMITS = { topLevel: 12, nested: 30, depth: 5, total: 200 } as const;

export interface TriggerField {
  id: string;
  name: string;
  type: TriggerFieldType;
  /** Optional value pre-filled in the Run dialog (and used when a caller omits the field). */
  default?: string | undefined;
  /** When true, callers must provide a non-empty value (unless a default fills it). */
  required?: boolean | undefined;
}

/** Schema for one array element or nested object property, used for strict model output. */
export interface JsonFieldItem {
  type: JsonSchemaValueType;
  approval?: ApprovalOutput | undefined;
  /** Optional instructions for the model when generating this value. */
  description?: string | undefined;
  /** Allowed values for an `enum` value, in display order. */
  options?: string[] | undefined;
  /** Element schema when `type` is `array`; omitted keeps a legacy untyped array. */
  items?: JsonFieldItem | undefined;
  /** Properties when `type` is `object`; all are required. */
  fields?: JsonField[] | undefined;
}

/** One entry of a Combine fields node or structured model output: key, port and value kind. */
export interface JsonField {
  id: string;
  name: string;
  type: PortType;
  approval?: ApprovalOutput | undefined;
  /** Optional instructions for the model when generating this field. */
  description?: string | undefined;
  /** Allowed values for an `enum` field, in display order. */
  options?: string[] | undefined;
  /** Element schema when `type` is `array`. */
  items?: JsonFieldItem | undefined;
}

export const triggerFieldSchema = z.object({
  id: keySchema,
  name: keySchema,
  type: z.enum(TRIGGER_FIELD_TYPES),
  default: z.string().max(8000).optional(),
  required: z.boolean().optional(),
});

const jsonFieldItemSchema: z.ZodType<JsonFieldItem> = z.lazy(() => z.object({
  type: z.enum(STRUCTURED_ITEM_TYPES),
  approval: approvalOutputSchema.optional(),
  description: z.string().trim().max(2000).optional(),
  options: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  items: jsonFieldItemSchema.optional(),
  fields: z.array(jsonFieldSchema).max(STRUCTURED_FIELD_LIMITS.nested).optional(),
}));

export const jsonFieldSchema: z.ZodType<JsonField> = z.lazy(() => z.object({
  id: keySchema,
  name: keySchema,
  type: z.enum(PORT_TYPES),
  approval: approvalOutputSchema.optional(),
  description: z.string().trim().max(2000).optional(),
  options: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  items: jsonFieldItemSchema.optional(),
}));

/** Shared config shape for nodes that carry manual or ticket-trigger fields. */
export const triggerFieldsConfig = { fields: z.array(triggerFieldSchema).max(12).optional() } as const;
