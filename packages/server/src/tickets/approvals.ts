import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import {
  approvalDecision, approvalSubmission, latestReview, z, type ApprovalSource,
  type ApprovalVersion, type ReviewItem, type TicketApproval,
} from "@flowistry/core";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { files, ticketApprovals as approvals, ticketArtifacts, tickets, type TicketRow } from "../db/schema/index.js";
import { onTicketEvent } from "../pipelines/dispatch.js";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export function listApprovals(db: Db, ticketId: string) {
  return db.select().from(approvals).where(eq(approvals.ticketId, ticketId)).orderBy(desc(approvals.createdAt));
}

// All writes hold the ticket lock, including artifact retention and decision-triggered dispatch.
async function load(tx: Tx, ticketId: string, id: string) {
  const [set] = await tx.select().from(approvals).where(and(eq(approvals.ticketId, ticketId), eq(approvals.id, id)));
  if (!set) throw new AuthError(404, "Approval not found on this ticket.");
  return set;
}

async function save(tx: Tx, set: TicketApproval) {
  const [updated] = await tx.update(approvals).set({
    items: set.items, status: set.status, cancelledBy: set.cancelledBy, revision: set.revision + 1,
  }).where(eq(approvals.id, set.id)).returning();
  return updated!;
}

async function checkValue(tx: Tx, ticket: TicketRow, item: Pick<ReviewItem, "format" | "name">, value: ApprovalVersion["value"]) {
  if (item.format === "json") return;
  if (typeof value !== "string" || !value.trim()) throw new AuthError(400, `“${item.name}” needs a non-empty string.`);
  if (item.format === "artifact") {
    const id = z.uuid().parse(value);
    const [file] = await tx.select({ id: ticketArtifacts.id }).from(ticketArtifacts)
      .where(and(eq(ticketArtifacts.ticketId, ticket.id), eq(ticketArtifacts.id, id)));
    if (!file) throw new AuthError(400, `“${item.name}” needs an artifact version ID from this ticket.`);
  }
  if (item.format === "image") {
    const id = /^\/api\/orgs\/[\w-]+\/projects\/[\w-]+\/files\/([a-f0-9-]{36})$/i.exec(value)?.[1];
    const [file] = id && z.uuid().safeParse(id).success ? await tx.select({ id: files.id }).from(files)
      .where(and(eq(files.projectId, ticket.projectId), eq(files.id, id))) : [];
    if (!file) throw new AuthError(400, `“${item.name}” needs an uploaded project image URL.`);
  }
}

export async function submitApproval(db: Db, ticketId: string, body: unknown, source: ApprovalSource,
  rejection: Record<string, string> | null) {
  const input = approvalSubmission.parse(body);
  return db.transaction(async tx => {
    const [ticket] = await tx.select().from(tickets).where(eq(tickets.id, ticketId)).for("update");
    if (!ticket) throw new AuthError(404, "Ticket not found.");
    const createdAt = new Date().toISOString();
    if (input.mode === "create") {
      const { key, title, description } = input;
      const items: ReviewItem[] = [];
      for (const { value, ...item } of input.items) {
        await checkValue(tx, ticket, item, value);
        items.push({ ...item, id: randomUUID(), versions: [{ version: 1, value, createdAt, source }] });
      }
      const [row] = await tx.insert(approvals).values({ ticketId, key, title, description, source, items })
        .returning({ approvalId: approvals.id });
      return row!;
    }
    if (!rejection?.approvalId || rejection.ticketId !== ticketId)
      throw new AuthError(409, "Revision mode requires an Approval Rejected run for this ticket.");
    const set = await load(tx, ticketId, rejection.approvalId);
    const item = set.items.find(i => i.id === rejection.itemId);
    if ((set.status !== "pending" && set.status !== "rejected") || !item
      || latestReview(item).decision?.action !== "reject"
      || latestReview(item).version !== Number(rejection.version))
      throw new AuthError(409, "This rejected version is no longer awaiting revision.");
    let value: ApprovalVersion["value"] = input.value;
    if (item.format === "json") {
      try { value = JSON.parse(input.value); }
      catch { throw new AuthError(400, "The revised value must be valid JSON."); }
    }
    await checkValue(tx, ticket, item, value);
    item.versions.push({ version: latestReview(item).version + 1, value, source, createdAt, suggestion: input.suggestion });
    // A rejected set re-enters review once a revised version is submitted.
    if (set.status === "rejected") set.status = "pending";
    await save(tx, set);
    return { approvalId: set.id };
  });
}

function snapshot(item: ReviewItem) {
  const { versions, ...meta } = item;
  const latest = latestReview(item);
  return {
    ...meta, ...latest,
    ...(latest.decision && { comment: latest.decision.feedback }),
    ...(latest.decision?.answer !== undefined ? { answer: latest.decision.answer } : {}),
  };
}

async function dispatchRejected(tx: Tx, ticket: TicketRow, set: TicketApproval, actor: { name: string; at: string }) {
  const rejected = set.items.filter(i => latestReview(i).decision?.action === "reject");
  const primary = rejected
    .map(item => ({ item, decision: latestReview(item).decision! }))
    .sort((a, b) => a.decision.at.localeCompare(b.decision.at))
    .at(-1)!;
  // Revision runs also receive the full set and every rejected item alongside the primary item.
  const approvalValues = {
    approvalId: set.id, approvalKey: set.key, approvalTitle: set.title,
    reviewer: actor.name, reviewedAt: actor.at, comment: primary.decision.feedback,
    items: JSON.stringify(Object.fromEntries(set.items.map(i => [i.key, snapshot(i)]))),
    rejectedItems: JSON.stringify(Object.fromEntries(rejected.map(i => [i.key,
      { ...snapshot(i), history: i.versions.slice(0, -1) }]))),
    itemId: primary.item.id, itemKey: primary.item.key, version: String(latestReview(primary.item).version),
    feedback: primary.decision.feedback, item: JSON.stringify(snapshot(primary.item)),
    history: JSON.stringify(primary.item.versions.slice(0, -1)),
  };
  await onTicketEvent(tx, "approval.rejected", { ...ticket, approvalKey: set.key, approvalValues });
}

async function dispatchCompleted(tx: Tx, ticket: TicketRow, set: TicketApproval, actor: { name: string; at: string }) {
  // Downstream work receives only approved content.
  const items = set.items.filter(i => latestReview(i).decision?.action === "approve");
  const finalRequiredDecision = set.items
    .filter(i => i.required)
    .map(i => latestReview(i).decision!)
    .filter(decision => decision?.action === "approve")
    .sort((a, b) => a.at.localeCompare(b.at))
    .at(-1);
  const approvalValues = {
    approvalId: set.id, approvalKey: set.key, approvalTitle: set.title,
    reviewer: actor.name, reviewedAt: actor.at, comment: finalRequiredDecision?.feedback ?? "",
    items: JSON.stringify(Object.fromEntries(items.map(i => [i.key, snapshot(i)]))),
  };
  await onTicketEvent(tx, "approval.completed", { ...ticket, approvalKey: set.key, approvalValues });
}

export async function decideApproval(tx: Tx, ticket: TicketRow, id: string, body: unknown, user: { id: string; name: string }) {
  const input = approvalDecision.parse(body);
  const set = await load(tx, ticket.id, id);
  if (set.status !== "pending") throw new AuthError(409, "This approval is closed and cannot be changed.");
  if (set.revision !== input.revision)
    throw new AuthError(409, "This approval changed. Review the latest version before deciding.");
  const actor = { id: user.id, name: user.name, at: new Date().toISOString() };
  if (input.action === "cancel") {
    set.status = "cancelled";
    set.cancelledBy = actor;
    return save(tx, set);
  }
  if (input.action === "submit") {
    if (set.items.some(i => latestReview(i).decision?.action === "reject"))
      throw new AuthError(409, "This approval set has a rejected item. Submit it as rejected instead.");
    if (!set.items.every(i => !i.required || latestReview(i).decision?.action === "approve"))
      throw new AuthError(409, "Approve all required items before submitting.");
    set.status = "completed";
    await dispatchCompleted(tx, ticket, set, actor);
    return save(tx, set);
  }
  if (input.action === "submitReject") {
    if (!set.items.some(i => latestReview(i).decision?.action === "reject"))
      throw new AuthError(409, "Reject at least one item before submitting the rejection.");
    set.status = "rejected";
    await dispatchRejected(tx, ticket, set, actor);
    return save(tx, set);
  }
  const item = set.items.find(i => i.id === input.itemId);
  if (!item) throw new AuthError(404, "Review item not found.");
  const current = latestReview(item);
  if (input.action === "reopen") {
    if (!current.decision) throw new AuthError(409, "This item cannot be reopened.");
    item.versions.push({ version: current.version + 1, value: current.value, source: current.source,
      createdAt: actor.at, reopenedBy: actor });
  } else {
    if (current.decision) throw new AuthError(409, "This review has already been decided.");
    let answer: string | undefined;
    if (input.customAnswer) {
      if (item.format !== "choice" || !item.allowCustomAnswer)
        throw new AuthError(400, `“${item.name}” does not allow a custom answer.`);
      answer = input.comment;
    } else if (input.action === "approve" && item.format === "choice") {
      const options = item.options ?? [];
      if (input.answer === undefined || !input.answer.trim())
        throw new AuthError(400, `Choose an answer option for “${item.name}”.`);
      const chosen = input.answer.trim();
      if (!options.includes(chosen))
        throw new AuthError(400, `Choose one of the configured answer options for “${item.name}”.`);
      answer = chosen;
    }
    current.decision = {
      ...actor, action: input.action, feedback: input.customAnswer ? "" : input.comment,
      ...(answer !== undefined ? { answer } : {}),
      ...(input.customAnswer ? { customAnswer: true } : {}),
    };
  }
  return save(tx, set);
}
