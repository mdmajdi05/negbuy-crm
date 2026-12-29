# syntax=docker/dockerfile:1.7
# Standalone CRM Frontend Dockerfile — Multi-Stage + BuildKit Layer Caching
# Build context MUST be the repo root (so pnpm-lock.yaml is used reproducibly):
#   docker build -f frontend/Dockerfile \
#     --build-arg API_INTERNAL_URL=https://api.crm.negbuy.tech \
#     --build-arg NEXT_PUBLIC_APP_NAME=ERP \
#     -t negbuy-crm-frontend:latest .
#
# Fast incremental rebuilds:
#   - Small UI edits in frontend/src/ skip pnpm install completely (cached deps layer).
#   - BuildKit cache mount preserves .next/cache so Next.js only recompiles changed routes.

# ── Stage 1: Base runtime with Alpine libc compatibility ──────────────────────
FROM node:24-alpine AS base
RUN apk add --no-cache libc6-compat
WORKDIR /app

# ── Stage 2: Cached dependencies (rebuilt ONLY if lockfile/package.json changes) ──
FROM base AS deps
RUN npm install -g pnpm@12.29.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY frontend/package.json ./frontend/
COPY backend/package.json ./backend/

RUN --mount=type=cache,id=pnpm-crm-frontend,target=/pnpm/store \
    pnpm install --store-dir /pnpm/store --frozen-lockfile --filter frontend...

# ── Stage 3: Incremental Next.js standalone build ─────────────────────────────
FROM base AS builder
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV NEXT_STANDALONE=1

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/frontend/node_modules ./frontend/node_modules
COPY package.json pnpm-workspace.yaml .npmrc ./
COPY frontend ./frontend

# Place build args AFTER COPY so updating the backend URL keeps COPY and deps layers cached
# NOTE: Next.js rewrites() evaluates API_INTERNAL_URL at build time.
ARG API_INTERNAL_URL=http://negbuy-crm-backend:4000
ARG NEXT_PUBLIC_APP_NAME=ERP
ENV API_INTERNAL_URL=$API_INTERNAL_URL
ENV NEXT_PUBLIC_APP_NAME=$NEXT_PUBLIC_APP_NAME

RUN --mount=type=cache,id=next-build-cache,target=/app/frontend/.next/cache \
    cd frontend && ./node_modules/.bin/next build

# ── Stage 4: Minimal production runner (no node_modules bloat) ────────────────
FROM node:24-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 nextjs

# Monorepo standalone output nests server.js under /app/frontend/server.js
COPY --from=builder --chown=nextjs:nodejs /app/frontend/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/frontend/.next/static ./frontend/.next/static

USER nextjs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/login').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "frontend/server.js"]
