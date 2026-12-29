import mongoose, { Schema } from "mongoose";

const featurePermissionOverrideSchema = new Schema(
  {
    targetType: { type: String, enum: ["ROLE", "USER"], required: true, index: true },
    targetKey: { type: String, required: true, index: true }, // e.g. "TEAM_LEADER" or user ObjectId string
    featureKey: { type: String, required: true, index: true },
    granted: { type: Boolean, required: true },
    updatedById: { type: Schema.Types.ObjectId, ref: "User", default: null },
    updatedByName: { type: String, default: "System" },
  },
  { timestamps: true },
);

featurePermissionOverrideSchema.index(
  { targetType: 1, targetKey: 1, featureKey: 1 },
  { unique: true },
);

const permissionChangeLogSchema = new Schema(
  {
    targetType: { type: String, enum: ["ROLE", "USER"], required: true },
    targetKey: { type: String, required: true },
    featureKey: { type: String, required: true },
    previousValue: { type: Boolean, default: null },
    newValue: { type: Boolean, default: null },
    changedById: { type: Schema.Types.ObjectId, ref: "User", default: null },
    changedByName: { type: String, required: true },
    changedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false },
);

const dashboardPreferenceSchema = new Schema(
  {
    scopeType: { type: String, enum: ["ROLE", "USER"], required: true },
    scopeKey: { type: String, required: true },
    widgets: {
      type: [
        {
          id: { type: String, required: true },
          visible: { type: Boolean, default: true },
          order: { type: Number, default: 0 },
        },
      ],
      default: [],
    },
    defaultRangeDays: { type: Number, default: 30 },
  },
  { timestamps: true },
);

dashboardPreferenceSchema.index({ scopeType: 1, scopeKey: 1 }, { unique: true });

export const FeaturePermissionOverride =
  mongoose.models.FeaturePermissionOverride ||
  mongoose.model("FeaturePermissionOverride", featurePermissionOverrideSchema);
export const PermissionChangeLog =
  mongoose.models.PermissionChangeLog ||
  mongoose.model("PermissionChangeLog", permissionChangeLogSchema);
export const DashboardPreference =
  mongoose.models.DashboardPreference ||
  mongoose.model("DashboardPreference", dashboardPreferenceSchema);
