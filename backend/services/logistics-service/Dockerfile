# syntax=docker/dockerfile:1.7
# Build context: the repository root (shared packages and the lockfile live there).
#   docker build -f backend/services/logistics-service/Dockerfile .
#
# The final image holds /app with this service's compiled code (dist/), its Prisma schema and
# migrations, and node_modules where the shared @dishpatch/* packages are compiled copies.

FROM node:24-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && npm install -g turbo@2.11.17
WORKDIR /repo

# 1. Keep only this service, the workspace packages it depends on, and a trimmed lockfile.
FROM base AS prune
COPY . .
RUN turbo prune @dishpatch/logistics-service --docker

# 2. Install (cached separately from source changes), build packages, then the service.
FROM base AS build
COPY --from=prune /repo/out/json/ .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ .
RUN turbo run build --filter=@dishpatch/logistics-service...
# 3. Standalone production folder: workspace packages become real copies in node_modules.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --filter=@dishpatch/logistics-service deploy --prod /app

# 4. Runtime: only /app, as a non-root user.
FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app .
USER node
EXPOSE 4004
# Free Render has no pre-deploy step, so migrations run before the server starts.
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && exec node dist/main.js"]
