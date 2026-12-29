import { Router } from "express";
import {
  applyPostgresMigrations,
  disconnectPostgres,
  executeMigrationHandler,
  getDbManagementOverview,
  listMigrationHistory,
  previewMigrationHandler,
  reconnectPostgres,
  rollbackMigrationHandler,
  saveAndConnectPostgres,
  testMongoConnection,
  testPostgresConnection,
} from "../../controller/crm/database.controller.ts";
import { requireAuth, requireRole } from "../../middleware/auth.ts";
import { requireFeature } from "../../middleware/featureAuth.ts";

export const databaseRouter = Router();

// Strictly SUPER_ADMIN + database:manage feature permission.
databaseRouter.use(requireAuth, requireRole("SUPER_ADMIN"), requireFeature("database:manage"));

databaseRouter.get("/overview", getDbManagementOverview);
databaseRouter.post("/mongodb/test", testMongoConnection);
databaseRouter.post("/postgresql/test", testPostgresConnection);
databaseRouter.post("/postgresql/connect", saveAndConnectPostgres);
databaseRouter.post("/postgresql/reconnect", reconnectPostgres);
databaseRouter.post("/postgresql/disconnect", disconnectPostgres);
databaseRouter.post("/postgresql/migrate", applyPostgresMigrations);
databaseRouter.post("/migrations/preview", previewMigrationHandler);
databaseRouter.post("/migrations/execute", executeMigrationHandler);
databaseRouter.get("/migrations/history", listMigrationHistory);
databaseRouter.post("/migrations/:id/rollback", rollbackMigrationHandler);
