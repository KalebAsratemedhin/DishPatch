# syntax=docker/dockerfile:1.7
# Build context: the repository root.
#   docker build -f storefront/Dockerfile .
# API_URL is read at runtime by the /api proxy, so one image works in every environment.

FROM node:24-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NEXT_TELEMETRY_DISABLED=1
RUN corepack enable && npm install -g turbo@2.11.17
WORKDIR /repo

FROM base AS prune
COPY . .
RUN turbo prune @dishpatch/storefront --docker

FROM base AS build
COPY --from=prune /repo/out/json/ .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ .
RUN turbo run build --filter=@dishpatch/storefront...

FROM node:24-alpine AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /repo/storefront/.next/standalone ./
COPY --from=build --chown=node:node /repo/storefront/.next/static ./storefront/.next/static
COPY --from=build --chown=node:node /repo/storefront/public ./storefront/public
USER node
EXPOSE 3000
CMD ["node", "storefront/server.js"]
