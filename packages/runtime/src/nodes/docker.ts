import type { CommandResult } from "@flowistry/core";
import type { GraphNode } from "@flowistry/core";
import { missingCommand, type NodeContext, type Ports } from "./types.js";

const DEFAULT_BUILD_TIMEOUT_SECONDS = 600;
const DEFAULT_RUN_TIMEOUT_SECONDS = 300;
const DEFAULT_BUILD_OUTPUT = 256 * 1024;
const DEFAULT_RUN_OUTPUT = 64 * 1024;
const BUILD_ARG_KEY = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

class DockerFailedError extends Error {
  constructor(message: string, readonly outputs: Ports) {
    super(message);
    this.name = "DockerFailedError";
  }
}

/** Single-quotes one argv token for the runner's shell command executor. */
export function shellQuote(value: string): string {
  if (value === "") return "''";
  return `'${value.replace(/'/g, "'\\''")}'`;
}

/** Shell command from argv tokens; raw tokens bypass quoting for `$FLOWISTRY_WORKSPACE` mounts. */
function commandLine(tokens: readonly { value: string; raw?: boolean }[]): string {
  return tokens.map(token => token.raw === true ? token.value : shellQuote(token.value)).join(" ");
}

function checkedRelativePath(raw: string | undefined, label: string, fallback: string): string {
  const value = (raw ?? "").trim() || fallback;
  if (value === "") return fallback;
  if (value.includes("\0")) throw new Error(`${label} contains a NUL byte.`);
  if (value.startsWith("/") || /^[A-Za-z]:/.test(value)) {
    throw new Error(`${label} must be relative to the workspace root.`);
  }
  const segments = value.replace(/\\/g, "/").split("/");
  if (segments.includes("..")) throw new Error(`${label} must stay inside the workspace.`);
  const cleaned = segments.filter(segment => segment !== "" && segment !== ".").join("/");
  return cleaned === "" ? "." : cleaned;
}

function parseKeyValues(raw: string | undefined, what: string, keyPattern: RegExp): Array<[string, string]> {
  const text = (raw ?? "").trim();
  if (text === "") return [];
  const pairs: Array<[string, string]> = [];
  if (text.startsWith("{")) {
    let parsed: unknown;
    try { parsed = JSON.parse(text); }
    catch { throw new Error(`${what} is not valid JSON. Use a JSON object or one KEY=value per line.`); }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`${what} must be a JSON object or one KEY=value per line.`);
    }
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
        throw new Error(`${what} value for “${key}” must be text, a number or a boolean.`);
      }
      pairs.push([key, String(value)]);
    }
  } else {
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed === "" || trimmed.startsWith("#")) continue;
      const at = trimmed.indexOf("=");
      if (at <= 0) throw new Error(`${what} line “${trimmed}” must be KEY=value.`);
      pairs.push([trimmed.slice(0, at).trim(), trimmed.slice(at + 1)]);
    }
  }
  const seen = new Set<string>();
  for (const [key, value] of pairs) {
    if (!keyPattern.test(key)) throw new Error(`${what} has an invalid key “${key}”.`);
    if (value.includes("\0")) throw new Error(`${what} value for “${key}” contains a NUL byte.`);
    if (seen.has(key)) throw new Error(`${what} defines “${key}” more than once.`);
    seen.add(key);
  }
  return pairs;
}

function autoImageTag(node: GraphNode): string {
  const suffix = node.id.toLowerCase().replace(/[^a-z0-9_.-]/g, "-").slice(0, 80) || "node";
  return `flowistry-build:${suffix}`;
}

function cleanTag(raw: string | undefined, node: GraphNode): string {
  const tag = (raw ?? "").trim();
  if (tag !== "") {
    if (tag.includes("\0")) throw new Error("Image tag contains a NUL byte.");
    if (/\s/.test(tag)) throw new Error("Image tag must not contain whitespace.");
    return tag;
  }
  return autoImageTag(node);
}

function failedOutputs(result: CommandResult, extra: Ports): Ports {
  const ok = result.exitCode === 0 && !result.timedOut;
  return {
    ...extra,
    stdout: result.stdout,
    stderr: result.stderr,
    exitCode: String(result.timedOut ? 124 : result.exitCode),
    ok: String(ok),
  };
}

function failureDetail(result: CommandResult): string {
  const detail = result.stderr.trim() || result.stdout.trim();
  return detail === "" ? "" : `: ${detail.slice(0, 600)}`;
}

async function invokeDocker(
  data: NodeContext["data"], command: string, timeoutMs: number, maxOutputBytes: number,
): Promise<CommandResult> {
  const runner = data.runCommand ?? missingCommand;
  return runner({
    command,
    timeoutMs,
    maxOutputBytes,
    failOnNonZero: false,
    // Docker nodes always need the runner's Docker-in-Docker sidecar socket.
    requiresDind: true,
  });
}

/** Builds an image from a workspace Dockerfile, returning its tag and image ID. */
export async function dockerBuild({ node, inputs, data, run }: NodeContext): Promise<Ports> {
  const dockerfile = checkedRelativePath(inputs.dockerfile, "Dockerfile path", "Dockerfile");
  const context = checkedRelativePath(inputs.context, "Build context", ".");
  if (dockerfile === ".") throw new Error("Dockerfile path must point to a Dockerfile, not the workspace root.");
  const tag = cleanTag(inputs.tag, node);
  const target = (inputs.target ?? "").trim();
  if (target.includes("\0") || /\s/.test(target)) throw new Error("Build target must be a single stage name without whitespace.");
  const buildArgs = parseKeyValues(inputs.buildArgs, "Build arguments", BUILD_ARG_KEY);
  const tokens: Array<{ value: string; raw?: boolean }> = [
    { value: "docker" }, { value: "build" },
    { value: "-f" }, { value: dockerfile },
    { value: "-t" }, { value: tag },
  ];
  const network = node.network ?? "host";
  if (network === "host" || network === "none") tokens.push({ value: "--network" }, { value: network });
  if (node.noCache === true) tokens.push({ value: "--no-cache" });
  if (node.pull === true) tokens.push({ value: "--pull" });
  for (const [key, value] of buildArgs) tokens.push({ value: "--build-arg" }, { value: `${key}=${value}` });
  if (target !== "") tokens.push({ value: "--target" }, { value: target });
  tokens.push({ value: context });
  const timeoutMs = (node.timeoutSeconds ?? DEFAULT_BUILD_TIMEOUT_SECONDS) * 1000;
  const maxOutputBytes = node.maxOutputBytes ?? DEFAULT_BUILD_OUTPUT;
  const result = await invokeDocker(data, commandLine(tokens), timeoutMs, maxOutputBytes);
  const baseOutputs = failedOutputs(result, { image: tag, imageName: tag, imageId: "" });
  if (result.timedOut) {
    throw new DockerFailedError(
      `Docker build timed out after ${Math.round((result.durationMs ?? 0) / 1000)}s.`, baseOutputs,
    );
  }
  if (result.exitCode !== 0) {
    throw new DockerFailedError(`Docker build exited with code ${result.exitCode}${failureDetail(result)}`, baseOutputs);
  }
  let imageId = "";
  try {
    const inspect = await invokeDocker(
      data,
      commandLine([{ value: "docker" }, { value: "image" }, { value: "inspect" }, { value: "--format" }, { value: "{{.Id}}" }, { value: tag }]),
      30_000, 4096,
    );
    if (inspect.exitCode === 0) imageId = inspect.stdout.trim().split(/\r?\n/)[0] ?? "";
  } catch { /* the build succeeded; the ID is best-effort metadata */ }
  // Remember the tag so a later Docker run can use it even with intermediate steps.
  if (run !== undefined) run.dockerImage = tag;
  return { ...baseOutputs, imageId };
}

/** Runs a shell command in a fresh container from an image, optionally mounting the workspace. */
export async function dockerRun({ node, inputs, data, run }: NodeContext): Promise<Ports> {
  const image = (inputs.image ?? "").trim() || (run?.dockerImage ?? "");
  if (image === "") throw new Error("Docker run needs an image. Add a Docker build earlier in the flow or set the image input.");
  if (image.includes("\0") || /\s/.test(image)) throw new Error("Docker run image must be a single image reference without whitespace.");
  const command = (inputs.command ?? "").trim();
  if (command === "") throw new Error("Docker run needs a command to execute inside the container.");
  const workspaceAccess = node.workspaceAccess ?? "rw";
  const network = node.network ?? "host";
  const workdirRaw = (inputs.workdir ?? "").trim();
  if (workdirRaw.includes("\0")) throw new Error("Working directory contains a NUL byte.");
  const env = parseKeyValues(inputs.env, "Environment variables", ENV_KEY);
  const tokens: Array<{ value: string; raw?: boolean }> = [
    { value: "docker" }, { value: "run" }, { value: "--rm" },
  ];
  if (network === "host" || network === "none") tokens.push({ value: "--network" }, { value: network });
  if (workspaceAccess !== "none") {
    tokens.push(
      { value: "-v" },
      { value: `"$FLOWISTRY_WORKSPACE":/workspace${workspaceAccess === "ro" ? ":ro" : ":rw"}`, raw: true },
    );
  }
  if (workdirRaw !== "") {
    const cleaned = workdirRaw.replace(/\\/g, "/").replace(/^\.\/+/, "").replace(/\/+$/, "");
    const containerWorkdir = workdirRaw.startsWith("/")
      ? workdirRaw
      : workspaceAccess !== "none" ? `/workspace/${cleaned}` : `/${cleaned}`;
    tokens.push({ value: "--workdir" }, { value: containerWorkdir });
  }
  for (const [key, value] of env) tokens.push({ value: "-e" }, { value: `${key}=${value}` });
  tokens.push(
    { value: "--entrypoint" }, { value: "/bin/sh" },
    { value: image },
    { value: "-lc" }, { value: command },
  );
  const timeoutMs = (node.timeoutSeconds ?? DEFAULT_RUN_TIMEOUT_SECONDS) * 1000;
  const maxOutputBytes = node.maxOutputBytes ?? DEFAULT_RUN_OUTPUT;
  const result = await invokeDocker(data, commandLine(tokens), timeoutMs, maxOutputBytes);
  const outputs = failedOutputs(result, { image });
  if (result.timedOut) {
    throw new DockerFailedError(
      `Docker run timed out after ${Math.round((result.durationMs ?? 0) / 1000)}s.`, outputs,
    );
  }
  if (result.exitCode !== 0) {
    throw new DockerFailedError(`Command in container exited with code ${result.exitCode}${failureDetail(result)}`, outputs);
  }
  return outputs;
}
