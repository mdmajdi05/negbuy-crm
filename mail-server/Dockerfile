# syntax=docker/dockerfile:1.7
# Standalone Mail Server Dockerfile — Multi-Stage + BuildKit Layer Caching
# Build context is ./mail-server (completely independent of CRM workspace):
#   docker build -t negbuy-mail-server:latest ./mail-server
#
# Fast incremental rebuilds:
#   - Small edits in *.ts skip both npm ci stages completely (cached deps layers).
#   - BuildKit npm cache avoids re-downloading unchanged packages on lockfile bumps.

# ── Stage 1: Cached full deps for TypeScript compilation ──────────────────────
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,id=npm-mail-server,target=/root/.npm \
    npm ci

# ── Stage 2: Compile TypeScript only (rebuilt when *.ts or tsconfig.json changes) ──
FROM deps AS builder
COPY tsconfig.json ./
COPY *.ts ./
RUN npm run build

# ── Stage 3: Cached production-only deps (rebuilt ONLY if package*.json changes) ──
FROM node:24-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,id=npm-mail-server,target=/root/.npm \
    npm ci --omit=dev

# ── Stage 4: Minimal runtime image ────────────────────────────────────────────
FROM node:24-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV API_HOST=127.0.0.1
ENV API_PORT=3000
ENV LMTP_HOST=127.0.0.1
ENV LMTP_PORT=2424

COPY --chown=node:node --from=prod-deps /app/package.json ./package.json
COPY --chown=node:node --from=prod-deps /app/node_modules ./node_modules
COPY --chown=node:node schema.sql ./schema.sql
COPY --chown=node:node migrations ./migrations

# Keep compiled output LAST so code-only changes rebuild the final stage instantly
COPY --chown=node:node --from=builder /app/dist ./dist

USER node

EXPOSE 3000 2424

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://' + (process.env.API_HOST === '0.0.0.0' ? '127.0.0.1' : (process.env.API_HOST || '127.0.0.1')) + ':' + (process.env.API_PORT || 3000) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/index.js"]
