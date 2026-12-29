import mongoose, { Schema } from "mongoose";

const notificationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    eventType: { type: String, required: true, index: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    entityType: { type: String, default: null },
    entityId: { type: String, default: null },
    isRead: { type: Boolean, default: false, index: true },
    createdAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false },
);

const notificationPreferenceSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    events: { type: Schema.Types.Mixed, default: {} }, // { [eventType]: { inApp: boolean, email: boolean } }
  },
  { timestamps: true },
);

const automationRuleSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    isActive: { type: Boolean, default: true, index: true },
    trigger: {
      type: String,
      enum: ["NEW_WEBSITE_LEAD", "NEW_LEAD", "LEAD_STATUS_CHANGED", "NEW_EMAIL"],
      required: true,
    },
    conditions: {
      websiteId: { type: String, default: null },
      department: { type: String, enum: ["SALES", "PURCHASE", ""], default: "" },
      statusCode: { type: String, default: null },
    },
    actions: {
      assignTeamId: { type: String, default: null },
      assignUserId: { type: String, default: null },
      notifyRole: { type: String, default: null },
      notifyUserId: { type: String, default: null },
      setPriority: { type: String, enum: ["LOW", "MEDIUM", "HIGH", "URGENT", ""], default: "" },
    },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

const automationExecutionLogSchema = new Schema(
  {
    ruleId: { type: Schema.Types.ObjectId, ref: "AutomationRule", required: true, index: true },
    ruleName: { type: String, required: true },
    trigger: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: String, required: true },
    status: { type: String, enum: ["EXECUTED", "SKIPPED", "FAILED"], required: true },
    details: { type: Schema.Types.Mixed, default: {} },
    executedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false },
);

export const Notification =
  mongoose.models.Notification || mongoose.model("Notification", notificationSchema);
export const NotificationPreference =
  mongoose.models.NotificationPreference ||
  mongoose.model("NotificationPreference", notificationPreferenceSchema);
export const AutomationRule =
  mongoose.models.AutomationRule || mongoose.model("AutomationRule", automationRuleSchema);
export const AutomationExecutionLog =
  mongoose.models.AutomationExecutionLog ||
  mongoose.model("AutomationExecutionLog", automationExecutionLogSchema);
