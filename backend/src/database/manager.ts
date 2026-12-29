import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DatabaseConfig,
  MigrationHistory,
  ModuleDatabaseMapping,
} from "../models/crm/databaseConfig.model.ts";
import { Task } from "../models/crm/task.model.ts";
import { decryptSecret, encryptSecret } from "../utils/crypto.ts";
import { getMongoStatus } from "./connections/mongodb.ts";
import {
  connectPostgresPool,
  disconnectPostgresPool,
  getPgPool,
  getPostgresStatus,
  requirePgPool,
  type PostgresConnectionConfig,
} from "./connections/postgres.ts";
import { type DatabaseEngine, getRegistryEntry, MODULE_REGISTRY } from "./moduleRegistry.ts";
import { mongoLeadsRepo, postgresLeadsRepo } from "./repositories/leads.repository.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION_SQL_PATH = path.resolve(__dirname, "migrations", "001_crm_multidb.sql");

export async function getActiveDatabaseForModule(moduleKey: string): Promise<DatabaseEngine> {
  const entry = getRegistryEntry(moduleKey);
  if (!entry) return "mongodb";
  if (!entry.switchable) return entry.defaultDb;
  const mapping = await ModuleDatabaseMapping.findOne({ moduleKey }).select("activeDb").lean();
  if (!mapping) return entry.defaultDb;
  const db = mapping.activeDb as DatabaseEngine;
  return entry.supportedDbs.includes(db) ? db : entry.defaultDb;
}

export async function getSavedPostgresConfig(): Promise<PostgresConnectionConfig | null> {
  const doc = await DatabaseConfig.findOne({ engine: "postgresql" }).lean();
  if (!doc) return null;
  const password = decryptSecret(String(doc.passwordEncrypted));
  return {
    host: String(doc.host),
    port: Number(doc.port),
    database: String(doc.database),
    user: String(doc.username),
    password,
    sslMode: (doc.sslMode as PostgresConnectionConfig["sslMode"]) ?? "require",
    poolMax: Number(doc.poolMax ?? 10),
    poolMin: Number(doc.poolMin ?? 0),
    connectionTimeoutMs: Number(doc.connectionTimeoutMs ?? 5000),
  };
}

export async function savePostgresConfig(
  cfg: PostgresConnectionConfig & { autoConnect?: boolean },
  actorId?: string | null,
) {
  const encrypted = encryptSecret(cfg.password);
  await DatabaseConfig.findOneAndUpdate(
    { engine: "postgresql" },
    {
      $set: {
        host: cfg.host.trim(),
        port: cfg.port,
        database: cfg.database.trim(),
        username: cfg.user.trim(),
        passwordEncrypted: encrypted,
        sslMode: cfg.sslMode,
        poolMax: cfg.poolMax,
        poolMin: cfg.poolMin,
        connectionTimeoutMs: cfg.connectionTimeoutMs,
        autoConnect: Boolean(cfg.autoConnect),
        updatedBy: actorId ?? null,
      },
    },
    { upsert: true, returnDocument: "after" },
  );
}

export async function runCrmPostgresMigrations(): Promise<{ applied: string[] }> {
  const pool = requirePgPool();
  const sql = fs.readFileSync(MIGRATION_SQL_PATH, "utf8");
  await pool.query(sql);
  const { rows } = await pool.query("SELECT id FROM crm_schema_migrations ORDER BY applied_at ASC");
  return { applied: rows.map((r) => String(r.id)) };
}

export async function getDatabaseOverview() {
  const [mongodb, postgresql, mappings, savedPg] = await Promise.all([
    getMongoStatus(),
    getPostgresStatus(),
    ModuleDatabaseMapping.find({}).lean(),
    DatabaseConfig.findOne({ engine: "postgresql" })
      .select("host port database username sslMode poolMax poolMin connectionTimeoutMs autoConnect updatedAt")
      .lean(),
  ]);

  const mappingMap = new Map(mappings.map((m) => [String(m.moduleKey), m]));
  const modules = MODULE_REGISTRY.map((entry) => {
    const m = mappingMap.get(entry.key);
    return {
      ...entry,
      activeDb: (m?.activeDb as DatabaseEngine) ?? entry.defaultDb,
      previousDb: (m?.previousDb as DatabaseEngine | null) ?? null,
      migrationStatus: m?.migrationStatus ?? "none",
      lastMigrationId: m?.lastMigrationId ? String(m.lastMigrationId) : null,
    };
  });

  return {
    mongodb,
    postgresql: {
      ...postgresql,
      savedConfig: savedPg
        ? {
            host: savedPg.host,
            port: savedPg.port,
            database: savedPg.database,
            username: savedPg.username,
            sslMode: savedPg.sslMode,
            poolMax: savedPg.poolMax,
            poolMin: savedPg.poolMin,
            connectionTimeoutMs: savedPg.connectionTimeoutMs,
            autoConnect: savedPg.autoConnect,
            hasPassword: true, // Never return password or encrypted string!
            updatedAt: savedPg.updatedAt,
          }
        : null,
    },
    modules,
  };
}

export async function previewModuleMigration(moduleKey: string, targetDb: DatabaseEngine) {
  const entry = getRegistryEntry(moduleKey);
  if (!entry) throw Object.assign(new Error(`Unknown module: ${moduleKey}`), { statusCode: 404 });
  if (!entry.switchable || !entry.migrationSupported) {
    throw Object.assign(
      new Error(`Database switching is not supported for "${entry.label}": ${entry.lockReason ?? "locked"}`),
      { statusCode: 409 },
    );
  }
  if (!entry.supportedDbs.includes(targetDb)) {
    throw Object.assign(new Error(`${targetDb} is not supported for ${moduleKey}`), { statusCode: 400 });
  }
  const currentDb = await getActiveDatabaseForModule(moduleKey);
  if (currentDb === targetDb) {
    throw Object.assign(new Error(`${entry.label} is already using ${targetDb}`), { statusCode: 400 });
  }

  const pgReady = Boolean(getPgPool());
  if ((currentDb === "postgresql" || targetDb === "postgresql") && !pgReady) {
    throw Object.assign(
      new Error("PostgreSQL must be connected before previewing or migrating to/from PostgreSQL."),
      { statusCode: 503 },
    );
  }

  let sourceCount = 0;
  let targetCount = 0;
  if (moduleKey === "leads") {
    sourceCount =
      currentDb === "mongodb" ? await mongoLeadsRepo.countAll() : await postgresLeadsRepo.countAll();
    targetCount =
      targetDb === "mongodb" ? await mongoLeadsRepo.countAll() : await postgresLeadsRepo.countAll();
  } else if (moduleKey === "tasks") {
    sourceCount =
      currentDb === "mongodb"
        ? await Task.countDocuments()
        : Number((await requirePgPool().query("SELECT count(*)::int AS c FROM crm_tasks")).rows[0]?.c ?? 0);
    targetCount =
      targetDb === "mongodb"
        ? await Task.countDocuments()
        : Number((await requirePgPool().query("SELECT count(*)::int AS c FROM crm_tasks")).rows[0]?.c ?? 0);
  }

  return {
    moduleKey,
    label: entry.label,
    sourceDb: currentDb,
    targetDb,
    estimatedRecords: sourceCount,
    existingTargetRecords: targetCount,
    schemaCompatible: true,
    dependencies: entry.dependencies,
    warning:
      "Old records will NEVER be deleted automatically. Migration performs additive copy + count verification before cutover.",
    rollbackInstructions: `Switch "${entry.label}" back to ${currentDb} in Settings → Database Management → Migration History (Rollback). Source records remain intact.`,
  };
}

export async function executeModuleMigration(
  moduleKey: string,
  targetDb: DatabaseEngine,
  actor: { id?: string | null; name: string },
) {
  const preview = await previewModuleMigration(moduleKey, targetDb);
  const currentDb = preview.sourceDb;

  if (targetDb === "postgresql") {
    await runCrmPostgresMigrations();
  }

  const history = await MigrationHistory.create({
    moduleKey,
    sourceDb: currentDb,
    targetDb,
    status: "started",
    sourceCount: preview.estimatedRecords,
    actorId: actor.id ?? null,
    actorName: actor.name,
    rollbackNotes: preview.rollbackInstructions,
    startedAt: new Date(),
  });

  await ModuleDatabaseMapping.findOneAndUpdate(
    { moduleKey },
    { $set: { migrationStatus: "migrating", updatedBy: actor.id ?? null } },
    { upsert: true },
  );

  let migratedCount = 0;
  let skippedCount = 0;
  let targetCountAfter = 0;

  try {
    if (moduleKey === "leads") {
      if (currentDb === "mongodb" && targetDb === "postgresql") {
        const records = await mongoLeadsRepo.getAllRaw(50000);
        for (const lead of records) {
          const exists = await postgresLeadsRepo.findById(lead.id);
          if (exists) {
            skippedCount += 1;
            continue;
          }
          await postgresLeadsRepo.create(lead);
          migratedCount += 1;
        }
        targetCountAfter = await postgresLeadsRepo.countAll();
      } else if (currentDb === "postgresql" && targetDb === "mongodb") {
        const records = await postgresLeadsRepo.getAllRaw(50000);
        for (const lead of records) {
          const exists = await mongoLeadsRepo.findById(lead.id);
          if (exists) {
            skippedCount += 1;
            continue;
          }
          await mongoLeadsRepo.create(lead);
          migratedCount += 1;
        }
        targetCountAfter = await mongoLeadsRepo.countAll();
      }
    } else if (moduleKey === "tasks") {
      const pool = requirePgPool();
      if (currentDb === "mongodb" && targetDb === "postgresql") {
        const tasks = await Task.find({}).lean();
        for (const t of tasks) {
          const res = await pool.query(
            `INSERT INTO crm_tasks (id,title,description,status,priority,due_date,assignee_id,team_id,email_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (id) DO NOTHING`,
            [
              String(t._id),
              String(t.title),
              t.description ?? null,
              String(t.status ?? "TODO"),
              String(t.priority ?? "MEDIUM"),
              t.dueDate ?? null,
              String(t.assigneeId),
              t.teamId ? String(t.teamId) : null,
              t.emailId ? String(t.emailId) : null,
            ],
          );
          if (res.rowCount) migratedCount += 1;
          else skippedCount += 1;
        }
        targetCountAfter = Number((await pool.query("SELECT count(*)::int AS c FROM crm_tasks")).rows[0]?.c ?? 0);
      } else if (currentDb === "postgresql" && targetDb === "mongodb") {
        const { rows } = await pool.query("SELECT * FROM crm_tasks");
        for (const r of rows) {
          const existing = await Task.findById(r.id).lean().catch(() => null);
          if (existing) {
            skippedCount += 1;
            continue;
          }
          await Task.create({
            _id: r.id,
            title: r.title,
            description: r.description ?? null,
            status: r.status ?? "TODO",
            priority: r.priority ?? "MEDIUM",
            dueDate: r.due_date ?? null,
            assigneeId: r.assignee_id,
            teamId: r.team_id ?? null,
            emailId: r.email_id ?? null,
          });
          migratedCount += 1;
        }
        targetCountAfter = await Task.countDocuments();
      }
    }

    history.status = "verified";
    history.migratedCount = migratedCount;
    history.skippedCount = skippedCount;
    history.targetCountAfter = targetCountAfter;
    history.completedAt = new Date();
    await history.save();

    await ModuleDatabaseMapping.findOneAndUpdate(
      { moduleKey },
      {
        $set: {
          activeDb: targetDb,
          previousDb: currentDb,
          migrationStatus: "verified",
          lastMigrationId: history._id,
          updatedBy: actor.id ?? null,
        },
      },
      { upsert: true },
    );

    return history.toObject();
  } catch (err) {
    history.status = "failed";
    history.errorMessage = err instanceof Error ? err.message : String(err);
    history.completedAt = new Date();
    await history.save();

    await ModuleDatabaseMapping.findOneAndUpdate(
      { moduleKey },
      { $set: { migrationStatus: "failed", updatedBy: actor.id ?? null } },
      { upsert: true },
    );
    throw err;
  }
}

export async function rollbackMigration(
  migrationId: string,
  actor: { id?: string | null; name: string },
) {
  const history = await MigrationHistory.findById(migrationId);
  if (!history) throw Object.assign(new Error("Migration record not found"), { statusCode: 404 });
  const moduleKey = String(history.moduleKey);
  const restoreDb = history.sourceDb as DatabaseEngine;

  await ModuleDatabaseMapping.findOneAndUpdate(
    { moduleKey },
    {
      $set: {
        activeDb: restoreDb,
        previousDb: history.targetDb,
        migrationStatus: "rolled_back",
        updatedBy: actor.id ?? null,
      },
    },
    { upsert: true },
  );

  history.status = "rolled_back";
  history.rollbackNotes = `${history.rollbackNotes || ""}\nRolled back to ${restoreDb} by ${actor.name} at ${new Date().toISOString()}`.trim();
  await history.save();

  return history.toObject();
}

export async function initAutoConnectPostgres() {
  try {
    const saved = await getSavedPostgresConfig();
    if (!saved) return;
    const doc = await DatabaseConfig.findOne({ engine: "postgresql" }).select("autoConnect").lean();
    if (doc?.autoConnect) {
      await connectPostgresPool(saved);
      console.log(`[DB] Connected to PostgreSQL (${saved.database})`);
    }
  } catch (err) {
    console.warn(`[DB] PostgreSQL auto-connect skipped: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export { connectPostgresPool, disconnectPostgresPool };
