# Build context: repository root.
# syntax=docker/dockerfile:1

# ---------- builder: compile the Flowistry runtime from the monorepo ----------
FROM node:22-bookworm AS runtime-builder
RUN corepack enable
WORKDIR /src

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/core/package.json packages/core/
COPY packages/runtime/package.json packages/runtime/
RUN pnpm install --frozen-lockfile --filter @flowistry/runtime...

COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/runtime packages/runtime
RUN pnpm --filter @flowistry/core build && pnpm --filter @flowistry/runtime build

# ---------- final runner image ----------
# All pipeline tools are baked into this one image; project stacks use the same behaviour and
# only need their specific toolchains added here. Required tools are checked by the entrypoint's
# startup self-check.
FROM node:22-bookworm-slim AS runner

ARG RUNNER_VERSION=dev
ARG TARGETARCH=amd64
ARG DOCKER_COMPOSE_VERSION=v2.29.7
LABEL org.opencontainers.image.title="Flowistry Runner" \
      org.opencontainers.image.version="${RUNNER_VERSION}"

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl git bash jq ripgrep build-essential \
      openssh-client unzip zip tar xz-utils procps \
      python3 python3-venv python3-pip \
      docker.io \
    && rm -rf /var/lib/apt/lists/*

# Docker Compose plugin for DinD jobs (the daemon itself lives in the optional sidecar).
RUN mkdir -p /usr/local/libexec/docker/cli-plugins \
    && case "${TARGETARCH}" in \
         arm64) compose_arch=aarch64 ;; \
         *) compose_arch=x86_64 ;; \
       esac \
    && curl -fsSL "https://github.com/docker/compose/releases/download/${DOCKER_COMPOSE_VERSION}/docker-compose-linux-${compose_arch}" \
         -o /usr/local/libexec/docker/cli-plugins/docker-compose \
    && chmod +x /usr/local/libexec/docker/cli-plugins/docker-compose

# Install pnpm globally into the image so no runtime corepack download is needed.
RUN npm install -g pnpm@10.34.2 && pnpm --version

COPY --from=runtime-builder /src /opt/flowistry/runner
COPY runner/entrypoint.sh /usr/local/bin/flowistry-runner
RUN chmod +x /usr/local/bin/flowistry-runner \
    && useradd --create-home --shell /bin/bash --uid 10001 flowistry \
    && mkdir -p /workspace /run/flowistry/handoff \
    && chown -R flowistry:flowistry /opt/flowistry /workspace /run/flowistry

ENV NODE_ENV=production
ENV FLOWISTRY_WORKSPACE_DIR=/workspace
ENV RUNNER_SOCKET=/run/flowistry/handoff/runner.sock

USER flowistry
WORKDIR /workspace
ENTRYPOINT ["/usr/local/bin/flowistry-runner"]
