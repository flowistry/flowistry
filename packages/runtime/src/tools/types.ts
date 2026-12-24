import type { ToolSettingsValues } from "@flowistry/core";
import type { RunData } from "../nodes/types.js";

/** What a tool call may use: the model's arguments plus the services the worker injected. */
export interface ToolContext {
  arguments: Record<string, unknown>;
  data: RunData;
  /** Resolved per-tool settings from the Tools node, including defaults. */
  config?: ToolSettingsValues | undefined;
  /** Agent-wide workspace-relative root directory; workspace tools resolve paths inside it. */
  root?: string | undefined;
  /** Run clock frozen at run start; datetime tools use it as the current time. */
  clock?: { now: string; today: string } | undefined;
}

/** Runs one tool call and returns a JSON-serialisable result. */
export type ToolHandler = (ctx: ToolContext) => unknown | Promise<unknown>;

/** Reads a required string argument, failing the call with a message the model can act on. */
export function stringArg(args: Record<string, unknown>, name: string, tool: string): string {
  const value = args[name];
  if (typeof value === "string" && value.trim() !== "") return value;
  if (typeof value === "number") return String(value);
  throw new Error(`${tool}: “${name}” must be a non-empty string.`);
}

/** Reads an optional string argument; blank means absent. */
export function optionalString(args: Record<string, unknown>, name: string): string | undefined {
  const value = args[name];
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") return value.trim() === "" ? undefined : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  throw new Error(`“${name}” must be text.`);
}

/** Reads a required string argument while allowing an empty string (file content, replacements). */
export function textArg(args: Record<string, unknown>, name: string, tool: string): string {
  const value = args[name];
  if (typeof value === "string") return value;
  throw new Error(`${tool}: “${name}” must be a string.`);
}

export function optionalBoolean(args: Record<string, unknown>, name: string): boolean | undefined {
  const value = args[name];
  if (value === undefined || value === null) return undefined;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    if (value.trim().toLowerCase() === "true") return true;
    if (value.trim().toLowerCase() === "false") return false;
  }
  throw new Error(`“${name}” must be true or false.`);
}

export function optionalNumber(args: Record<string, unknown>, name: string): number | undefined {
  const value = args[name];
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`“${name}” must be a number.`);
  return parsed;
}

export function settingString(config: ToolSettingsValues | undefined, key: string): string {
  const value = config?.[key];
  return typeof value === "string" ? value : "";
}

export function settingNumber(config: ToolSettingsValues | undefined, key: string, fallback: number): number {
  const value = config?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function settingBoolean(config: ToolSettingsValues | undefined, key: string, fallback: boolean): boolean {
  const value = config?.[key];
  return typeof value === "boolean" ? value : fallback;
}

/**
 * Joins the Agent-wide root directory with a per-tool root setting. Both are workspace-relative;
 * empty and "." mean no directory prefix. Path confinement still happens in the workspace.
 */
export function toolRoot(agentRoot: string | undefined, configuredRoot: string): string | undefined {
  const clean = (value: string) => {
    const trimmed = value.trim();
    if (trimmed === "." || trimmed === "./") return "";
    if (trimmed.startsWith("/") || trimmed.startsWith("\\")) return trimmed;
    return trimmed.replace(/^\.\/+/, "").replace(/\/+$/, "");
  };
  const outer = clean(agentRoot ?? "");
  const inner = clean(configuredRoot);
  if (outer === "") return inner === "" ? undefined : inner;
  if (inner === "") return outer;
  return `${outer}/${inner}`;
}
