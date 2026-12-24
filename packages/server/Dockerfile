# Build context: repository root.
FROM node:20-alpine AS build
RUN corepack enable
WORKDIR /app

# Install dependencies first for layer caching.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/core/package.json packages/core/
COPY packages/server/package.json packages/server/
RUN pnpm install --frozen-lockfile --filter @flowistry/server...

COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/server packages/server
RUN pnpm --filter @flowistry/core build && pnpm --filter @flowistry/server build

FROM node:20-alpine
RUN corepack enable && apk add --no-cache git
WORKDIR /app
ENV NODE_ENV=production

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/core/node_modules ./packages/core/node_modules
COPY --from=build /app/packages/server/node_modules ./packages/server/node_modules
COPY --from=build /app/packages/core/package.json ./packages/core/
COPY --from=build /app/packages/core/dist ./packages/core/dist
COPY --from=build /app/packages/server/package.json ./packages/server/
COPY --from=build /app/packages/server/dist ./packages/server/dist

EXPOSE 8080
CMD ["node", "packages/server/dist/index.js"]
