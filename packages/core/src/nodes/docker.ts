import { z } from "zod";
import type { NodeDefinition } from "./types.js";

/** Docker network modes exposed by the Docker run node. */
export const dockerNetworkModes = ["host", "default", "none"] as const;
export type DockerNetworkMode = (typeof dockerNetworkModes)[number];

export const DOCKER_NETWORK_LABELS: Record<DockerNetworkMode, string> = {
  default: "Default bridge",
  none: "No network",
  host: "Host network",
};

/** How the Docker run node exposes the job workspace inside the container. */
export const dockerWorkspaceAccessModes = ["rw", "ro", "none"] as const;
export type DockerWorkspaceAccess = (typeof dockerWorkspaceAccessModes)[number];

export const DOCKER_WORKSPACE_ACCESS_LABELS: Record<DockerWorkspaceAccess, string> = {
  rw: "Read-write at /workspace",
  ro: "Read-only at /workspace",
  none: "Do not mount workspace",
};

const timeoutConfig = z.number().int().min(1).max(7200).optional();
const maxOutputConfig = z.number().int().min(256).max(10_000_000).optional();

/**
 * Builds a Docker image from a Dockerfile in the job workspace using the runner's Docker daemon
 * (the Docker-in-Docker sidecar). The resulting tag and image ID are emitted for a following
 * Docker run node.
 */
export const dockerBuildNode = {
  kind: "docker.build",
  label: "Docker build",
  group: "docker",
  icon: "package",
  accent: "cyan",
  hint: "Builds a Docker image from a Dockerfile in the workspace using Docker-in-Docker.",
  inputs: ["dockerfile", "context", "tag", "buildArgs", "target"],
  requiredInputs: [],
  outputs: ["image", "imageName", "imageId", "stdout", "stderr", "exitCode", "ok"],
  portType: (_node, port) => port === "exitCode" ? "number" : port === "ok" ? "boolean" : undefined,
  config: {
    noCache: z.boolean().optional(),
    pull: z.boolean().optional(),
    network: z.enum(dockerNetworkModes).optional(),
    timeoutSeconds: timeoutConfig,
    maxOutputBytes: maxOutputConfig,
  },
} satisfies NodeDefinition;

/**
 * Runs a shell command inside a fresh `--rm` container from an image, optionally mounting the
 * workspace at `/workspace`. The command is executed through `/bin/sh -lc` inside the container.
 */
export const dockerRunNode = {
  kind: "docker.run",
  label: "Docker run",
  group: "docker",
  icon: "package",
  accent: "amber",
  hint: "Runs a shell command inside a container from an image, with the workspace mounted.",
  inputs: ["image", "command", "workdir", "env"],
  requiredInputs: [],
  outputs: ["image", "stdout", "stderr", "exitCode", "ok"],
  portType: (_node, port) => port === "exitCode" ? "number" : port === "ok" ? "boolean" : undefined,
  config: {
    network: z.enum(dockerNetworkModes).optional(),
    workspaceAccess: z.enum(dockerWorkspaceAccessModes).optional(),
    timeoutSeconds: timeoutConfig,
    maxOutputBytes: maxOutputConfig,
  },
} satisfies NodeDefinition;
