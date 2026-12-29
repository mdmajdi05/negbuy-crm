import mongoose, { Schema } from "mongoose";

const databaseConfigSchema = new Schema(
  {
    engine: { type: String, enum: ["postgresql"], required: true, unique: true },
    host: { type: String, required: true, trim: true },
    port: { type: Number, required: true, default: 5432 },
    database: { type: String, required: true, trim: true },
    username: { type: String, required: true, trim: true },
    passwordEncrypted: { type: String, required: true },
    sslMode: { type: String, enum: ["disable", "require", "no-verify"], default: "require" },
    poolMax: { type: Number, default: 10 },
    poolMin: { type: Number, default: 0 },
    connectionTimeoutMs: { type: Number, default: 5000 },
    autoConnect: { type: Boolean, default: false },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

const moduleDatabaseMappingSchema = new Schema(
  {
    moduleKey: { type: String, required: true, unique: true, trim: true },
    activeDb: { type: String, enum: ["mongodb", "postgresql"], required: true },
    previousDb: { type: String, enum: ["mongodb", "postgresql"], default: null },
    migrationStatus: {
      type: String,
      enum: ["none", "previewed", "migrating", "verified", "failed", "rolled_back"],
      default: "none",
    },
    lastMigrationId: { type: Schema.Types.ObjectId, ref: "MigrationHistory", default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

const migrationHistorySchema = new Schema(
  {
    moduleKey: { type: String, required: true, index: true },
    sourceDb: { type: String, enum: ["mongodb", "postgresql"], required: true },
    targetDb: { type: String, enum: ["mongodb", "postgresql"], required: true },
    status: {
      type: String,
      enum: ["started", "completed", "verified", "failed", "rolled_back"],
      default: "started",
    },
    sourceCount: { type: Number, default: 0 },
    migratedCount: { type: Number, default: 0 },
    targetCountAfter: { type: Number, default: 0 },
    skippedCount: { type: Number, default: 0 },
    errorMessage: { type: String, default: null },
    actorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    actorName: { type: String, default: "System" },
    rollbackNotes: { type: String, default: "" },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export const DatabaseConfig =
  mongoose.models.DatabaseConfig || mongoose.model("DatabaseConfig", databaseConfigSchema);
export const ModuleDatabaseMapping =
  mongoose.models.ModuleDatabaseMapping ||
  mongoose.model("ModuleDatabaseMapping", moduleDatabaseMappingSchema);
export const MigrationHistory =
  mongoose.models.MigrationHistory || mongoose.model("MigrationHistory", migrationHistorySchema);
