import mongoose, { Schema } from "mongoose";

const statusConfigSchema = new Schema(
  {
    entityType: { type: String, enum: ["LEAD", "EMAIL_WORKFLOW"], required: true, index: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    label: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    bgColor: { type: String, required: true, default: "#F1F5F9" },
    textColor: { type: String, required: true, default: "#0F172A" },
    borderColor: { type: String, default: "#CBD5E1" },
    order: { type: Number, default: 0 },
    isDefault: { type: Boolean, default: false },
    isTerminal: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    allowedTransitions: { type: [String], default: [] },
    isSystem: { type: Boolean, default: false },
  },
  { timestamps: true },
);

statusConfigSchema.index({ entityType: 1, code: 1 }, { unique: true });

const statusHistorySchema = new Schema(
  {
    entityType: { type: String, enum: ["LEAD", "EMAIL_WORKFLOW"], required: true, index: true },
    entityId: { type: String, required: true, index: true },
    previousStatus: { type: String, default: null },
    newStatus: { type: String, required: true },
    changedById: { type: String, default: null },
    changedByName: { type: String, required: true },
    reason: { type: String, default: null },
    source: { type: String, enum: ["manual", "automation", "integration"], default: "manual" },
    changedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false },
);

export const StatusConfig =
  mongoose.models.StatusConfig || mongoose.model("StatusConfig", statusConfigSchema);
export const StatusHistory =
  mongoose.models.StatusHistory || mongoose.model("StatusHistory", statusHistorySchema);
