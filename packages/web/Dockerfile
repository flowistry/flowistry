# Build context: repository root.
FROM node:22-bookworm AS build
RUN corepack enable
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/core/package.json packages/core/
COPY packages/web/package.json packages/web/
RUN pnpm install --frozen-lockfile --filter @flowistry/web...

COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/web packages/web
RUN pnpm --filter @flowistry/core build && pnpm --filter @flowistry/web build

FROM nginx:1.27-alpine
COPY packages/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/packages/web/dist /usr/share/nginx/html
EXPOSE 80
