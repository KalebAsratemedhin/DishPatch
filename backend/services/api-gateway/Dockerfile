# syntax=docker/dockerfile:1.7
# Build context: the repository root.
#   docker build -f backend/services/api-gateway/Dockerfile .
# Same pattern as the other services (see backend/templates/service/Dockerfile), without Prisma.

FROM node:24-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && npm install -g turbo@2.11.17
WORKDIR /repo

FROM base AS prune
COPY . .
RUN turbo prune @dishpatch/api-gateway --docker

FROM base AS build
COPY --from=prune /repo/out/json/ .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ .
RUN turbo run build --filter=@dishpatch/api-gateway...
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --filter=@dishpatch/api-gateway deploy --prod /app

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app .
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]
