import { boardList } from "../tools/board-list.js";
import { handoffTool } from "../nodes/handoff.js";
import { datetimeAdd, datetimeDiff, datetimeFormat, datetimeNow, datetimeParse } from "../tools/datetime.js";
import {
  fileCreate, fileDelete, fileEdit, fileList, fileRead, fileWrite, grepSearch,
} from "../tools/files.js";
import { repositoryListFiles, repositoryReadFile, repositorySearch } from "../tools/repositories.js";
import { runCommand } from "../tools/run-command.js";
import { ticketAddComment, ticketGetComments } from "../tools/ticket-comments.js";
import { ticketGet } from "../tools/ticket-get.js";
import { ticketUpdate } from "../tools/ticket-update.js";
import type { ToolHandler } from "../tools/types.js";
import type { ToolKind } from "@flowistry/core";

/**
 * One handler per tool. The `Record<ToolKind, …>` is the completeness check: adding a tool to the
 * core catalog without a handler does not compile.
 */
export const toolHandlers: Record<ToolKind, ToolHandler> = {
  "fields.definitions": handoffTool("fields.definitions"),
  "fields.options": handoffTool("fields.options"),
  "fields.get": handoffTool("fields.get"),
  "fields.set": handoffTool("fields.set"),
  "fields.clear": handoffTool("fields.clear"),
  "artifact.publish": handoffTool("artifact.publish"),
  "artifact.list": handoffTool("artifact.list"),
  "artifact.get": handoffTool("artifact.get"),
  "artifact.download": handoffTool("artifact.download"),
  "ticket.get": ticketGet,
  "ticket.update": ticketUpdate,
  "ticket.comments": ticketGetComments,
  "ticket.comment": ticketAddComment,
  "board.list": boardList,
  "file.list": fileList,
  "file.read": fileRead,
  "file.create": fileCreate,
  "file.write": fileWrite,
  "file.edit": fileEdit,
  "file.delete": fileDelete,
  "grep": grepSearch,
  "repository.list_files": repositoryListFiles,
  "repository.read_file": repositoryReadFile,
  "repository.search": repositorySearch,
  "datetime.now": datetimeNow,
  "datetime.parse": datetimeParse,
  "datetime.format": datetimeFormat,
  "datetime.add": datetimeAdd,
  "datetime.diff": datetimeDiff,
  "run_command": runCommand,
};

export * from "../tools/types.js";
