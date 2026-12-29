import pg from "pg";
import type { DbErrorLogEntry } from "./mongodb.ts";

const { Pool } = pg;

export interface PostgresConnectionConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  sslMode: "disable" | "require" | "no-verify";
  poolMax: number;
  poolMin: number;
  connectionTimeoutMs: number;
}

const pgErrorLogs: DbErrorLogEntry[] = [];
let activePool: pg.Pool | null = null;
let activeConfigMeta: Omit<PostgresConnectionConfig, "password"> | null = null;
let lastCheckedAt: string | null = null;

export function recordPgError(operation: string, err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  pgErrorLogs.unshift({
    timestamp: new Date().toISOString(),
    engine: "postgresql",
    operation,
    message: message.replace(/password[=:]\s*\S+/gi, "password=****").slice(0, 500),
  });
  if (pgErrorLogs.length > 50) pgErrorLogs.pop();
}

export function getPgErrorLogs(): DbErrorLogEntry[] {
  return pgErrorLogs;
}

function buildSslOption(sslMode: PostgresConnectionConfig["sslMode"]) {
  if (sslMode === "disable") return false;
  if (sslMode === "no-verify") return { rejectUnauthorized: false };
  return { rejectUnauthorized: true };
}

export function buildPoolOptions(cfg: PostgresConnectionConfig): pg.PoolConfig {
  return {
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    ssl: buildSslOption(cfg.sslMode),
    max: Math.max(1, Math.min(50, cfg.poolMax || 10)),
    min: Math.max(0, Math.min(cfg.poolMax || 10, cfg.poolMin || 0)),
    connectionTimeoutMillis: Math.max(1000, Math.min(30000, cfg.connectionTimeoutMs || 5000)),
    idleTimeoutMillis: 30000,
  };
}

export function getPgPool(): pg.Pool | null {
  return activePool;
}

export function requirePgPool(): pg.Pool {
  if (!activePool) {
    throw Object.assign(new Error("PostgreSQL is not connected. Configure and connect PostgreSQL in Settings → Database Management."), {
      statusCode: 503,
      code: "POSTGRES_NOT_CONNECTED",
    });
  }
  return activePool;
}

export async function withPgTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const pool = requirePgPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function testPostgresConfig(
  cfg: PostgresConnectionConfig,
): Promise<{ ok: boolean; latencyMs: number; serverVersion?: string; error?: string }> {
  const start = Date.now();
  const client = new pg.Client(buildPoolOptions(cfg));
  try {
    await client.connect();
    const res = await client.query("SELECT version() AS version");
    await client.end();
    return {
      ok: true,
      latencyMs: Date.now() - start,
      serverVersion: String(res.rows[0]?.version ?? "").split(",")[0],
    };
  } catch (err) {
    await client.end().catch(() => {});
    const message = err instanceof Error ? err.message : String(err);
    recordPgError("test_connection", message);
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: message.replace(/password[=:]\s*\S+/gi, "password=****").slice(0, 500),
    };
  }
}

export async function connectPostgresPool(cfg: PostgresConnectionConfig): Promise<void> {
  if (activePool) {
    await activePool.end().catch(() => {});
    activePool = null;
  }
  const pool = new Pool(buildPoolOptions(cfg));
  pool.on("error", (err) => {
    recordPgError("pool_error", err);
  });
  // Validate connection immediately before activating
  const client = await pool.connect();
  try {
    await client.query("SELECT 1");
  } finally {
    client.release();
  }
  activePool = pool;
  const { password: _unused, ...meta } = cfg;
  activeConfigMeta = meta;
  lastCheckedAt = new Date().toISOString();
}

export async function disconnectPostgresPool(): Promise<void> {
  if (activePool) {
    await activePool.end().catch(() => {});
    activePool = null;
  }
}

export async function getPostgresStatus() {
  let connected = false;
  let latencyMs: number | null = null;
  let databaseSizeBytes: number | null = null;
  let migrationCount = 0;

  if (activePool) {
    const start = Date.now();
    try {
      await activePool.query("SELECT 1");
      latencyMs = Date.now() - start;
      connected = true;
      lastCheckedAt = new Date().toISOString();
      const sizeRes = await activePool
        .query("SELECT pg_database_size(current_database())::bigint AS bytes")
        .catch(() => null);
      if (sizeRes?.rows[0]) {
        databaseSizeBytes = Number(sizeRes.rows[0].bytes ?? 0);
      }
      const migRes = await activePool
        .query("SELECT count(*)::int AS cnt FROM crm_schema_migrations")
        .catch(() => null);
      if (migRes?.rows[0]) {
        migrationCount = Number(migRes.rows[0].cnt ?? 0);
      }
    } catch (err) {
      recordPgError("health_check", err);
    }
  }

  return {
    engine: "postgresql" as const,
    configured: Boolean(activeConfigMeta),
    state: connected ? "connected" : activePool ? "error" : "disconnected",
    connected,
    host: activeConfigMeta?.host ?? null,
    port: activeConfigMeta?.port ?? null,
    database: activeConfigMeta?.database ?? null,
    user: activeConfigMeta?.user ?? null,
    sslMode: activeConfigMeta?.sslMode ?? null,
    poolMax: activeConfigMeta?.poolMax ?? null,
    poolMin: activeConfigMeta?.poolMin ?? null,
    totalCount: activePool?.totalCount ?? 0,
    idleCount: activePool?.idleCount ?? 0,
    waitingCount: activePool?.waitingCount ?? 0,
    latencyMs,
    databaseSizeBytes,
    migrationCount,
    lastCheckedAt,
    recentErrors: pgErrorLogs.slice(0, 10),
  };
}
