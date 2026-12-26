import mongoose, { Schema } from "mongoose";

const syncStateSchema = new Schema(
  {
    accountKey: { type: String, required: true, unique: true, trim: true },
    lastSyncedUid: { type: Number, default: 0 },
    uidValidity: { type: Number, default: null },
    lastSyncedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

export const SyncState =
  mongoose.models.SyncState || mongoose.model("SyncState", syncStateSchema);
