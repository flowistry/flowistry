# Build context: repository root.
FROM node:22-bookworm AS build
RUN corepack enable
WORKDIR /app

# Install dependencies first for layer caching.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/core/package.json packages/core/
COPY packages/runtime/package.json packages/runtime/
RUN pnpm install --frozen-lockfile --filter @flowistry/runtime...

COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/runtime packages/runtime
RUN pnpm --filter @flowistry/core build && pnpm --filter @flowistry/runtime build

FROM node:22-bookworm-slim
RUN corepack enable && apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/core/node_modules ./packages/core/node_modules
COPY --from=build /app/packages/runtime/node_modules ./packages/runtime/node_modules
COPY --from=build /app/packages/core/package.json ./packages/core/
COPY --from=build /app/packages/core/dist ./packages/core/dist
COPY --from=build /app/packages/runtime/package.json ./packages/runtime/
COPY --from=build /app/packages/runtime/dist ./packages/runtime/dist

CMD ["node", "packages/runtime/dist/index.js"]
