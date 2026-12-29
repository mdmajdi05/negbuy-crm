import type { NextFunction, Response } from "express";
import { z } from "zod";
import { testMongoUri } from "../../database/connections/mongodb.ts";
import { testPostgresConfig } from "../../database/connections/postgres.ts";
import {
  connectPostgresPool,
  disconnectPostgresPool,
  executeModuleMigration,
  getDatabaseOverview,
  getSavedPostgresConfig,
  previewModuleMigration,
  rollbackMigration,
  runCrmPostgresMigrations,
  savePostgresConfig,
} from "../../database/manager.ts";
import type { DatabaseEngine } from "../../database/moduleRegistry.ts";
import type { AuthedRequest } from "../../middleware/auth.ts";
import { recordAuditLog } from "../../models/auditLog.model.ts";
import { MigrationHistory } from "../../models/crm/databaseConfig.model.ts";

const pgConfigSchema = z.object({
  host: z.string().min(1).max(255),
  port: z.coerce.number().int().min(1).max(65535).default(5432),
  database: z.string().min(1).max(128),
  user: z.string().min(1).max(128),
  password: z.string().optional(),
  sslMode: z.enum(["disable", "require", "no-verify"]).default("require"),
  poolMax: z.coerce.number().int().min(1).max(50).default(10),
  poolMin: z.coerce.number().int().min(0).max(50).default(0),
  connectionTimeoutMs: z.coerce.number().int().min(1000).max(30000).default(5000),
  autoConnect: z.boolean().optional(),
});

function handleErr(err: unknown, res: Response, next: NextFunction) {
  const e = err as { statusCode?: number; code?: string; message?: string; name?: string };
  if (e.name === "ZodError") {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: e.message ?? "Invalid input" } });
    return;
  }
  if (e.statusCode) {
    res.status(e.statusCode).json({ error: { code: e.code ?? "DB_ERROR", message: e.message ?? "Error" } });
    return;
  }
  next(err);
}

export async function getDbManagementOverview(_req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const overview = await getDatabaseOverview();
    res.json({ data: overview });
  } catch (err) {
    handleErr(err, res, next);
  }
}

export async function testMongoConnection(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const { uri } = z.object({ uri: z.string().min(1).optional() }).parse(req.body ?? {});
    const targetUri = uri?.trim() || process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/erp_crm";
    const result = await testMongoUri(targetUri);
    await recordAuditLog(req, {
      action: "database.mongo_tested",
      targetType: "database",
      targetId: "mongodb",
      details: { ok: result.ok, latencyMs: result.latencyMs },
    });
    res.json({ data: result });
  } catch (err) {
    handleErr(err, res, next);
  }
}

export async function testPostgresConnection(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = pgConfigSchema.parse(req.body ?? {});
    const saved = await getSavedPostgresConfig();
    const password = parsed.password || saved?.password;
    if (!password) {
      res.status(400).json({ error: { code: "PASSWORD_REQUIRED", message: "PostgreSQL password is required" } });
      return;
    }
    const result = await testPostgresConfig({ ...parsed, password });
    await recordAuditLog(req, {
      action: "database.postgres_tested",
      targetType: "database",
      targetId: "postgresql",
      details: { ok: result.ok, host: parsed.host, database: parsed.database, latencyMs: result.latencyMs },
    });
    res.json({ data: result });
  } catch (err) {
    handleErr(err, res, next);
  }
}

export async function saveAndConnectPostgres(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const parsed = pgConfigSchema.parse(req.body ?? {});
    const saved = await getSavedPostgresConfig();
    const password = parsed.password || saved?.password;
    if (!password) {
      res.status(400).json({ error: { code: "PASSWORD_REQUIRED", message: "PostgreSQL password is required" } });
      return;
    }

    // Always validate before activating or persisting!
    const test = await testPostgresConfig({ ...parsed, password });
    if (!test.ok) {
      res.status(400).json({
        error: { code: "CONNECTION_FAILED", message: `PostgreSQL test failed: ${test.error}` },
      });
      return;
    }

    await savePostgresConfig({ ...parsed, password }, String(req.user!._id));
    await connectPostgresPool({ ...parsed, password });

    await recordAuditLog(req, {
      action: "database.postgres_connected",
      targetType: "database",
      targetId: "postgresql",
      details: { host: parsed.host, port: parsed.port, database: parsed.database, sslMode: parsed.sslMode },
    });

    const overview = await getDatabaseOverview();
    res.json({ data: { ok: true, serverVersion: test.serverVersion, overview } });
  } catch (err) {
    handleErr(err, res, next);
  }
}

export async function reconnectPostgres(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const saved = await getSavedPostgresConfig();
    if (!saved) {
      res.status(404).json({ error: { code: "NOT_CONFIGURED", message: "No saved PostgreSQL configuration found" } });
      return;
    }
    await connectPostgresPool(saved);
    await recordAuditLog(req, {
      action: "database.postgres_reconnected",
      targetType: "database",
      targetId: "postgresql",
      details: { host: saved.host, database: saved.database },
    });
    res.json({ data: { ok: true } });
  } catch (err) {
    handleErr(err, res, next);
  }
}

export async function disconnectPostgres(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    await disconnectPostgresPool();
    await recordAuditLog(req, {
      action: "database.postgres_disconnected",
      targetType: "database",
      targetId: "postgresql",
    });
    res.json({ data: { ok: true } });
  } catch (err) {
    handleErr(err, res, next);
  }
}

export async function applyPostgresMigrations(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const result = await runCrmPostgresMigrations();
    await recordAuditLog(req, {
      action: "database.postgres_migrated",
      targetType: "database",
      targetId: "postgresql",
      details: { applied: result.applied },
    });
    res.json({ data: result });
  } catch (err) {
    handleErr(err, res, next);
  }
}

export async function previewMigrationHandler(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const body = z.object({
      moduleKey: z.string().min(1),
      targetDb: z.enum(["mongodb", "postgresql"]),
    }).parse(req.body ?? {});
    const preview = await previewModuleMigration(body.moduleKey, body.targetDb as DatabaseEngine);
    res.json({ data: preview });
  } catch (err) {
    handleErr(err, res, next);
  }
}

export async function executeMigrationHandler(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const body = z.object({
      moduleKey: z.string().min(1),
      targetDb: z.enum(["mongodb", "postgresql"]),
      confirm: z.literal("MIGRATE_MODULE"),
    }).parse(req.body ?? {});
    const result = await executeModuleMigration(body.moduleKey, body.targetDb as DatabaseEngine, {
      id: String(req.user!._id),
      name: req.user!.name,
    });
    await recordAuditLog(req, {
      action: "database.module_migrated",
      targetType: "module_database",
      targetId: body.moduleKey,
      details: { sourceDb: result.sourceDb, targetDb: result.targetDb, migratedCount: result.migratedCount, status: result.status },
    });
    res.json({ data: result });
  } catch (err) {
    handleErr(err, res, next);
  }
}

export async function listMigrationHistory(_req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const items = await MigrationHistory.find({}).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ data: { items } });
  } catch (err) {
    handleErr(err, res, next);
  }
}

export async function rollbackMigrationHandler(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = String(req.params.id);
    const result = await rollbackMigration(id, { id: String(req.user!._id), name: req.user!.name });
    await recordAuditLog(req, {
      action: "database.migration_rolled_back",
      targetType: "module_database",
      targetId: String(result.moduleKey),
      details: { migrationId: id, restoredDb: result.sourceDb },
    });
    res.json({ data: result });
  } catch (err) {
    handleErr(err, res, next);
  }
}
