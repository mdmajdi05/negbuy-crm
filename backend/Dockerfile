# syntax=docker/dockerfile:1.7
# Standalone CRM Backend Dockerfile — Multi-Stage + BuildKit Layer Caching
# Build context MUST be the repo root (so pnpm-lock.yaml is used reproducibly):
#   docker build -f backend/Dockerfile -t negbuy-crm-backend:latest .
#
# Fast incremental rebuilds:
#   - Small edits in backend/src/ skip pnpm install completely (cached deps layer).
#   - Adding 1 package only downloads the delta thanks to BuildKit pnpm store cache.

# ── Stage 1: Install pnpm once (rarely changes) ───────────────────────────────
FROM node:24-alpine AS base
WORKDIR /app
RUN npm install -g pnpm@12.29.0

# ── Stage 2: Cached production dependencies (rebuilt ONLY if lockfile/package.json changes) ──
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/

# Backend runs TypeScript natively via --experimental-strip-types (zero compile step)
RUN --mount=type=cache,id=pnpm-crm-backend,target=/pnpm/store \
    pnpm install --store-dir /pnpm/store --frozen-lockfile --prod --filter backend...

# ── Stage 3: Minimal runtime image (code-only edits rebuild in < 1-2s) ────────
FROM node:24-alpine AS runner
WORKDIR /app/backend

ENV NODE_ENV=production
ENV PORT=4000

COPY --chown=node:node --from=deps /app/package.json /app/package.json
COPY --chown=node:node --from=deps /app/node_modules /app/node_modules
COPY --chown=node:node --from=deps /app/backend/package.json ./package.json
COPY --chown=node:node --from=deps /app/backend/node_modules ./node_modules

# Keep source code copy LAST so code changes never bust dependency layers
COPY --chown=node:node backend/src ./src

USER node

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "--experimental-strip-types", "src/server.ts"]
