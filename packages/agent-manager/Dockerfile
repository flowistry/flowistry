# Build context: repository root.
FROM node:22-bookworm AS build
RUN corepack enable
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/core/package.json packages/core/
COPY packages/agent-manager/package.json packages/agent-manager/
RUN pnpm install --frozen-lockfile --filter @flowistry/agent-manager...

COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/agent-manager packages/agent-manager
RUN pnpm --filter @flowistry/core build && pnpm --filter @flowistry/agent-manager build

FROM node:22-bookworm-slim
ARG AGENT_MANAGER_VERSION=1.0.0
ARG RUNNER_IMAGE=flowistry/runner:1.0
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl docker.io podman \
    && rm -rf /var/lib/apt/lists/* \
    && printf '#!/bin/sh\nexec podman --remote "$@"\n' > /usr/local/bin/podman-remote \
    && chmod +x /usr/local/bin/podman-remote
WORKDIR /app
ENV NODE_ENV=production
ENV AGENT_MANAGER_VERSION=${AGENT_MANAGER_VERSION}
ENV RUNNER_IMAGE=${RUNNER_IMAGE}

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/core/node_modules ./packages/core/node_modules
COPY --from=build /app/packages/agent-manager/node_modules ./packages/agent-manager/node_modules
COPY --from=build /app/packages/core/package.json ./packages/core/
COPY --from=build /app/packages/core/dist ./packages/core/dist
COPY --from=build /app/packages/agent-manager/package.json ./packages/agent-manager/
COPY --from=build /app/packages/agent-manager/dist ./packages/agent-manager/dist

ENTRYPOINT ["node", "packages/agent-manager/dist/index.js"]
