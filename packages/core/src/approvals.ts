import { z } from "zod";

export const approvalFormats = ["markdown", "text", "choice", "json", "image", "artifact"] as const;
export type ApprovalFormat = (typeof approvalFormats)[number];
/** Formats a model can generate for Human Approve Items; generated values are strings. */
export const modelApprovalFormats = ["markdown", "text", "choice"] as const;
export const approvalItemLimit = 30;
export const approvalOptionLimit = 50;
export const approvalOutputProperties = ["key", "name", "format", "required", "value", "options"] as const;

/** Model output can be empty. The approval request itself still needs a real item. */
export const approvalOutputSchema = z.object({
  formats: z.array(z.enum(modelApprovalFormats)).min(1, "Choose at least one item format.")
    .refine(values => new Set(values).size === values.length, "Choose each item format only once.").optional(),
  requireAll: z.boolean().optional(),
  minItems: z.number().int().min(0).max(approvalItemLimit).optional(),
  maxItems: z.number().int().min(1).max(approvalItemLimit).optional(),
  minOptions: z.number().int().min(2).max(approvalOptionLimit).optional(),
  maxOptions: z.number().int().min(2).max(approvalOptionLimit).optional(),
  instructions: z.partialRecord(z.enum(approvalOutputProperties), z.string().trim().max(1000)).optional(),
}).superRefine((config, ctx) => {
  if ((config.minItems ?? 0) > (config.maxItems ?? approvalItemLimit))
    ctx.addIssue({ code: "custom", path: ["minItems"], message: "Min items cannot exceed max items." });
  if ((config.minOptions ?? 2) > (config.maxOptions ?? approvalOptionLimit))
    ctx.addIssue({ code: "custom", path: ["minOptions"], message: "Min choices cannot exceed max choices." });
});
export type ApprovalOutput = z.infer<typeof approvalOutputSchema>;

/** The provider, prompt, validator and editor share the same defaults and item contract. */
export function approvalOutputRules(config: ApprovalOutput = {}) {
  const formats = config.formats ?? [...modelApprovalFormats];
  const requireAll = config.requireAll ?? false;
  const minItems = config.minItems ?? 0;
  const maxItems = config.maxItems ?? approvalItemLimit;
  const minOptions = config.minOptions ?? 2;
  const maxOptions = config.maxOptions ?? approvalOptionLimit;
  const descriptions = {
    key: "Unique key starting with a letter, up to 64 letters, digits, underscores or hyphens.",
    name: "Short title for the reviewer, at most 120 characters.",
    format: `Use one of: ${formats.join(", ")}.`,
    required: requireAll ? "Always true." : "True or false. In a non-empty list, at least one item must be required.",
    value: "Non-empty content for the reviewer, formatted according to the item format.",
    options: formats.includes("choice")
      ? `For choice, give ${minOptions === maxOptions ? `exactly ${minOptions}` : `${minOptions}–${maxOptions}`} unique plain-text answers, up to 300 characters each. Otherwise use [].`
      : "Use an empty array [].",
  };
  for (const key of approvalOutputProperties) {
    const extra = config.instructions?.[key]?.trim();
    if (extra) descriptions[key] += ` ${extra}`;
  }
  return { formats, requireAll, minItems, maxItems, minOptions, maxOptions, descriptions };
}
export const approvalKey = z.string().trim().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/,
  "Start the key with a letter and use only letters, numbers, underscores or hyphens.");
const item = z.object({
  key: approvalKey, name: z.string().trim().min(1).max(120),
  format: z.enum(approvalFormats), required: z.boolean().default(true),
  /** Answer choices for a `choice` item; reviewers select exactly one when approving. */
  options: z.array(z.string().trim().min(1).max(300)).max(approvalOptionLimit).optional(),
  /** Allow the reviewer to write an answer instead of selecting a preset choice. */
  allowCustomAnswer: z.boolean().optional(),
});
function choiceOptionsProblem(config: z.output<typeof item>, ctx: z.RefinementCtx): void {
  if (config.format !== "choice") {
    if (config.allowCustomAnswer)
      ctx.addIssue({ code: "custom", path: ["allowCustomAnswer"], message: "Custom answers require the Choice format." });
    return;
  }
  const options = config.options ?? [];
  if (options.length < 2) {
    ctx.addIssue({ code: "custom", path: ["options"], message: `Choice item “${config.name}” needs at least two answer options.` });
  } else if (new Set(options).size !== options.length) {
    ctx.addIssue({ code: "custom", path: ["options"], message: `Choice item “${config.name}” has duplicate answer options.` });
  }
}
export const reviewItemConfig = item.extend({ id: z.uuid() }).superRefine(choiceOptionsProblem);
export type ReviewItemConfig = z.infer<typeof reviewItemConfig>;
export const reviewPort = (item: ReviewItemConfig) => `review_${item.id.replaceAll("-", "")}`;
export const approvalModes = ["create", "collection", "revise"] as const;
export type ApprovalMode = typeof approvalModes[number];

export const approvalItemInput = item.extend({ value: z.json() }).superRefine(choiceOptionsProblem);
export const approvalItemsInput = z.array(approvalItemInput).min(1).max(approvalItemLimit)
  .refine(items => items.some(i => i.required), "At least one item must be required.")
  .refine(items => new Set(items.map(i => i.key)).size === items.length, "Review item keys must be unique.");

export const approvalSubmission = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("create"), key: approvalKey, title: z.string().trim().min(1).max(200),
    description: z.string().max(8000).default(""),
    items: approvalItemsInput,
  }),
  // The run's rejection snapshot supplies the target; the agent can only replace that version.
  z.object({ mode: z.literal("revise"), value: z.string().min(1), suggestion: z.string().max(4000).default("") }),
]);

const reviewComment = z.string().trim().max(16000);
export const approvalDecision = z.object({
  revision: z.number().int().positive(),
  action: z.enum(["approve", "reject", "reopen", "submit", "submitReject", "cancel"]),
  itemId: z.uuid().optional(), comment: reviewComment.optional(),
  /** Older clients send the reviewer comment as feedback. */
  feedback: reviewComment.optional(),
  /** Selected answer for approving a `choice` item. */
  answer: z.string().trim().max(2000).optional(),
  /** Use the comment as the answer when approving an item that allows custom answers. */
  customAnswer: z.boolean().optional(),
}).transform(({ feedback, ...d }) => ({ ...d, comment: d.comment ?? feedback ?? "" }))
  .refine(d => d.action === "cancel" || d.action === "submit" || d.action === "submitReject" || d.itemId, "Select a review item.")
  .refine(d => d.action !== "reject" || d.comment.length > 0, "Enter a comment explaining what needs to change.")
  .refine(d => !d.customAnswer || (d.action === "approve" && d.answer === undefined), "Custom answers apply only when approving without a preset answer.")
  .refine(d => !d.customAnswer || d.comment.length > 0, "Enter your custom answer.");
export type ApprovalDecision = z.input<typeof approvalDecision>;
export interface ApprovalSource {
  pipelineId: string; pipelineName: string; runId: string; runNumber: number;
}
export interface ApprovalActor { id: string; name: string; at: string }
export interface ApprovalVersion {
  version: number; value: z.infer<ReturnType<typeof z.json>>; createdAt: string; source: ApprovalSource;
  suggestion?: string;
  reopenedBy?: ApprovalActor;
  decision?: ApprovalActor & { action: "approve" | "reject"; feedback: string; answer?: string; customAnswer?: true };
}
export interface ReviewItem extends ReviewItemConfig { versions: ApprovalVersion[] }
export interface TicketApproval {
  id: string; ticketId: string; key: string; title: string; description: string; revision: number;
  status: "pending" | "completed" | "rejected" | "cancelled"; createdAt: string; source: ApprovalSource;
  items: ReviewItem[]; cancelledBy: ApprovalActor | null;
}

export function latestReview(item: ReviewItem): ApprovalVersion {
  return item.versions[item.versions.length - 1]!;
}
