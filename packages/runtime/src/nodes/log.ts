import type { LogLevel } from "@flowistry/core";
import type { NodeContext, Ports } from "./types.js";

const LOG_LEVELS: readonly LogLevel[] = ["debug", "info", "warn", "error"];

function levelOf(node: NodeContext["node"]): LogLevel {
  const value = node.logLevel;
  return value !== undefined && (LOG_LEVELS as readonly string[]).includes(value) ? value : "info";
}

function emitLog(node: NodeContext["node"], data: NodeContext["data"], level: LogLevel, text: string): void {
  if (data.log === undefined) return;
  const lines = text.replace(/\r\n/g, "\n").replace(/\n+$/, "").split("\n");
  const prefix = `[${level.toUpperCase()}] ${node.label}:`;
  const body = lines.length <= 1 ? `${prefix} ${lines[0] ?? ""}` : `${prefix}\n${lines.join("\n")}`;
  data.log(`${body}\n`, level);
}

/** Writes the rendered message to the run log and passes the message downstream. */
export async function logMessage({ node, inputs, data }: NodeContext): Promise<Ports> {
  const message = inputs.message ?? "";
  const level = levelOf(node);
  emitLog(node, data, level, message);
  return { text: message };
}

/** Pretty-prints the incoming value when it is JSON, writes it to the log, and forwards it. */
export async function logValue(ctx: NodeContext): Promise<Ports> {
  const raw = ctx.inputs.value ?? "";
  let formatted = raw;
  try { formatted = JSON.stringify(JSON.parse(raw), null, 2); }
  catch { /* plain text is logged as-is */ }
  emitLog(ctx.node, ctx.data, levelOf(ctx.node), formatted);
  return { text: raw };
}
