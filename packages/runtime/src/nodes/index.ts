import type { NodeKind } from "@flowistry/core";
import { agent } from "./agent.js";
import { approvalItem, humanApprove } from "./approval.js";
import { array } from "./array.js";
import { board } from "./board.js";
import { branch } from "./branch.js";
import { combine } from "./combine.js";
import { handoff, pipelineOutput } from "./handoff.js";
import { command } from "./command.js";
import { dockerBuild, dockerRun } from "./docker.js";
import { fail } from "./fail.js";
import { gitClone, gitCommit, gitDiff, gitMerge, gitPush, gitPushUpstream } from "./git.js";
import { httpRequest } from "./http.js";
import { join } from "./join.js";
import { llm } from "./llm.js";
import { logMessage, logValue } from "./log.js";
import { forEachLoop, forEachOutput, whileLoop } from "./loops.js";
import { lowercase } from "./lowercase.js";
import { manual } from "./manual.js";
import { memory } from "./memory.js";
import { merge } from "./merge.js";
import { review } from "./review.js";
import { sink } from "./sink.js";
import { sleep } from "./sleep.js";
import { stage } from "./stage.js";
import { switchCase } from "./switch.js";
import { ticketComment, ticketComments } from "./ticket-comments.js";
import { ticketDetails } from "./ticket-details.js";
import { ticketCreate, ticketEdit } from "./ticket-edit.js";
import { ticketSource } from "./ticket-source.js";
import { trim } from "./trim.js";
import type { NodeHandler } from "./types.js";

/**
 * One handler per graph kind. The `Record<NodeKind, …>` is the completeness check: adding a kind
 * to the core catalog without a runtime handler does not compile. A kind that shares behaviour
 * with a sibling still names its own entry, so removing one node is a local edit.
 */
export const nodeHandlers: Record<NodeKind, NodeHandler> = {
  trigger: manual,
  "review.created": ticketSource,
  "review.updated": ticketSource,
  "review.checks_completed": ticketSource,
  "review.changes_requested": ticketSource,
  "review.approved": ticketSource,
  "review.merged": ticketSource,
  "review.closed": ticketSource,
  "review.checkout_branch": review,
  "review.publish": review,
  "review.create": review,
  "review.branches": review,
  "review.get": review,
  "review.diff": review,
  "review.checkout": review,
  "review.start_check": review,
  "review.complete_check": review,
  "review.comment": review,
  "review.request_changes": review,
  "review.merge": review,
  "approval.completed": ticketSource,
  "approval.rejected": ticketSource,
  "approval.item": approvalItem,
  "approval.request": humanApprove,
  "ticket.any": ticketSource,
  "ticket.created": ticketSource,
  "ticket.updated": ticketSource,
  "ticket.moved": ticketSource,
  "ticket.deleted": ticketSource,
  "ticket.fields_changed": ticketSource,
  "fields.definitions": handoff,
  "fields.options": handoff,
  "fields.get": handoff,
  "fields.set": handoff,
  "fields.clear": handoff,
  "artifact.publish": handoff,
  "artifact.list": handoff,
  "artifact.get": handoff,
  "artifact.download": handoff,
  "pipeline.execute": handoff,
  "pipeline.output": pipelineOutput,
  "pipeline.fail": fail,
  "ticket.edit": ticketEdit,
  "ticket.action_get": handoff,
  "ticket.action_add": handoff,
  "ticket.action_remove": handoff,
  "ticket.create": ticketCreate,
  "ticket.details": ticketDetails,
  "ticket.link_run": handoff,
  "ticket.comments": ticketComments,
  "ticket.comment": ticketComment,
  "board.types": board,
  "board.columns": board,
  branch,
  switch: switchCase,
  merge,
  "loop.for": forEachLoop,
  "loop.result": forEachOutput,
  "loop.while": whileLoop,
  sleep,
  stage,
  lowercase,
  trim,
  join,
  combine,
  array,
  memory,
  "git.clone": gitClone,
  "git.commit": gitCommit,
  "git.merge": gitMerge,
  "git.diff": gitDiff,
  "git.push": gitPush,
  "git.push_upstream": gitPushUpstream,
  command,
  "http.request": httpRequest,
  "docker.build": dockerBuild,
  "docker.run": dockerRun,
  log: logMessage,
  "log.value": logValue,
  llm,
  agent,
  sink,
};

export * from "./types.js";
