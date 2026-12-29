import mongoose from "mongoose";
import { env } from "../../config/env.ts";
import { maskConnectionUri } from "../../utils/crypto.ts";

export interface DbErrorLogEntry {
  timestamp: string;
  engine: "mongodb" | "postgresql";
  operation: string;
  message: string;
}

const mongoErrorLogs: DbErrorLogEntry[] = [];

export function recordMongoError(operation: string, err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  mongoErrorLogs.unshift({
    timestamp: new Date().toISOString(),
    engine: "mongodb",
    operation,
    message: message.replace(/:\/\/([^:]+):([^@]+)@/, "://$1:****@").slice(0, 500),
  });
  if (mongoErrorLogs.length > 50) mongoErrorLogs.pop();
}

export function getMongoErrorLogs(): DbErrorLogEntry[] {
  return mongoErrorLogs;
}

export async function getMongoStatus() {
  const stateMap: Record<number, string> = {
    0: "disconnected",
    1: "connected",
    2: "connecting",
    3: "disconnecting",
  };
  const state = mongoose.connection.readyState;
  let latencyMs: number | null = null;
  let pingOk = false;
  let storageBytes: number | null = null;
  let collectionsCount: number | null = null;

  if (state === 1 && mongoose.connection.db) {
    const start = Date.now();
    try {
      await mongoose.connection.db.admin().ping();
      latencyMs = Date.now() - start;
      pingOk = true;
      const stats = await mongoose.connection.db.stats().catch(() => null);
      if (stats) {
        storageBytes = Number(stats.storageSize ?? stats.dataSize ?? 0);
        collectionsCount = Number(stats.collections ?? 0);
      }
    } catch (err) {
      recordMongoError("ping", err);
    }
  }

  return {
    engine: "mongodb" as const,
    state: stateMap[state] ?? "unknown",
    connected: state === 1 && pingOk,
    databaseName: mongoose.connection.name || null,
    maskedUri: maskConnectionUri(env.mongodbUri),
    latencyMs,
    storageBytes,
    collectionsCount,
    role: "primary" as const,
    recentErrors: mongoErrorLogs.slice(0, 10),
  };
}

export async function testMongoUri(uri: string): Promise<{ ok: boolean; latencyMs: number; databaseName?: string; error?: string }> {
  const start = Date.now();
  const conn = mongoose.createConnection(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    await conn.asPromise();
    await conn.db?.admin().ping();
    const databaseName = conn.name;
    await conn.close();
    return { ok: true, latencyMs: Date.now() - start, databaseName };
  } catch (err) {
    await conn.close().catch(() => {});
    const message = err instanceof Error ? err.message : String(err);
    recordMongoError("test_connection", message);
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: message.replace(/:\/\/([^:]+):([^@]+)@/, "://$1:****@").slice(0, 500),
    };
  }
}
