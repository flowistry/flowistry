import { z } from "zod";
import { reviewTriggers, ticketLockConfig, ticketPorts } from "./ticket-source.js";
import type { NodeDefinition } from "./types.js";
import type { ReviewOperation } from "../reviews.js";

const reviewPorts = ["reviewId", "reviewNumber", "revision", "branchId", "repository", "target", "sourceBranch",
  "base", "head", "status", "checks", "ready", "feedback", "summary"] as const;

export const reviewSources = reviewTriggers.map(kind => ({
  kind, label: "Review " + kind.slice(7).replaceAll("_", " "), group: "triggers", icon: "clipboardCheck",
  accent: "emerald", role: "ticketSource", config: { ...ticketLockConfig, boardId: z.uuid().optional() },
  hint: "Triggered by a code review event. The revision and commit are pinned to this event.",
  inputs: [], outputs: [...ticketPorts, ...reviewPorts],
  outputsFor: () => [...ticketPorts, ...reviewPorts],
  portType: (_node, port) => port === "checks" ? "json" : port === "ready" ? "boolean" : undefined,
} satisfies NodeDefinition));

const branchPorts = ["branchId", "repository", "sourceBranch", "base", "head", "target"];
const pinned = ["reviewId", "revision", "head"];
function operation<K extends ReviewOperation>(key: K, label: string, hint: string, inputs: string[],
  requiredInputs: string[] = [], outputs: readonly string[] = reviewPorts) {
  return { kind: `review.${key}` as const, label, hint, group: "reviews", icon: "clipboardCheck", accent: "indigo",
    inputs, requiredInputs, outputs,
    portType: (_node, port) => ["branches", "checks", "entries"].includes(port) ? "json" : port === "ready" ? "boolean" : undefined,
  } satisfies NodeDefinition;
}
export const reviewNodes = [
  operation("checkout_branch", "Checkout ticket branch", "Use the linked ticket by default. Creates or resumes a branch for the repository and target.",
    ["ticketId", "repository", "target", "destination"], [], [...branchPorts, "directory"]),
  operation("publish", "Push to ticket", "Publish the current commit from Checkout ticket branch. An open review gets a new revision.",
    ["summary"], [], [...branchPorts, "reviewId"]),
  operation("branches", "Get ticket branches", "List the branches of a ticket.", ["ticketId"], [], ["branches"]),
  operation("create", "Create review", 'Checks is a JSON array, e.g. [{"name":"Build"},{"name":"Tests"}]. Branch and head default to the last ticket push.',
    ["branchId", "head", "title", "summary", "checks"], ["checks"]),
  operation("get", "Get review", "Defaults to the triggering review and revision.", pinned, [], [...reviewPorts, "entries"]),
  operation("diff", "Get review diff", "Read the exact base to head patch for a revision.", pinned, [], ["diff", "stat", "commits"]),
  operation("checkout", "Checkout review", "Clone the pinned revision before running checks.", [...pinned, "destination"], [], [...reviewPorts, "directory"]),
  operation("start_check", "Start check", "Claim one named check for this run.", [...pinned, "name"], ["name"]),
  operation("complete_check", "Complete check", "Set status to passed or failed. Artifacts is a JSON array of ticket artifact IDs.",
    [...pinned, "name", "status", "summary", "details", "artifacts"], ["name", "status"]),
  operation("comment", "Add review comment", "Post a comment. Optionally specify a file path, line and side (old or new).",
    [...pinned, "text", "path", "line", "side"], ["text"]),
  operation("request_changes", "Request changes", "Return this revision to the author with feedback.", [...pinned, "text"], ["text"]),
  operation("merge", "Merge review", "Publish the approved commit only if all required checks passed and the target has not moved.", pinned),
] as const;
