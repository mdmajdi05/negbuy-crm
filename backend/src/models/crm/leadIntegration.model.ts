import mongoose, { Schema } from "mongoose";

export const FORM_FIELD_TYPES = [
  "text",
  "email",
  "phone",
  "textarea",
  "number",
  "select",
  "checkbox",
  "radio",
  "url",
  "file",
] as const;

const formFieldSchema = new Schema(
  {
    label: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: FORM_FIELD_TYPES, required: true },
    required: { type: Boolean, default: false },
    placeholder: { type: String, default: "" },
    maxLength: { type: Number, default: 500 },
    options: { type: [String], default: [] },
    displayOrder: { type: Number, default: 0 },
    mapTo: { type: String, default: "customFields" },
  },
  { _id: false },
);

const leadFormIntegrationSchema = new Schema(
  {
    websiteId: { type: Schema.Types.ObjectId, ref: "Website", required: true, index: true },
    websiteDomain: { type: String, required: true, lowercase: true, trim: true },
    websiteName: { type: String, required: true, trim: true },
    formName: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    publicFormKey: { type: String, required: true, unique: true, index: true },
    integrationMode: { type: String, enum: ["browser", "server"], default: "browser" },
    privateKeyHash: { type: String, default: null },
    hasPrivateKey: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true, index: true },
    allowedOrigins: { type: [String], default: [] },
    domainVerified: { type: Boolean, default: false },
    domainVerificationToken: { type: String, default: null },
    honeypotField: { type: String, default: "_gotcha" },
    rateLimitPerMinute: { type: Number, default: 20 },
    duplicateWindowMinutes: { type: Number, default: 10 },
    defaultDepartment: { type: String, enum: ["SALES", "PURCHASE"], default: "SALES" },
    defaultSourceType: { type: String, default: "WEBSITE_FORM" },
    autoAssignTeamId: { type: Schema.Types.ObjectId, ref: "Team", default: null },
    autoAssignUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    webhookUrl: { type: String, default: null },
    webhookSecretEncrypted: { type: String, default: null },
    fields: { type: [formFieldSchema], default: [] },
    stats: {
      total: { type: Number, default: 0 },
      success: { type: Number, default: 0 },
      rejected: { type: Number, default: 0 },
      spam: { type: Number, default: 0 },
      duplicate: { type: Number, default: 0 },
      lastSubmissionAt: { type: Date, default: null },
    },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

const leadSubmissionLogSchema = new Schema(
  {
    submissionId: { type: String, required: true, index: true },
    integrationId: { type: Schema.Types.ObjectId, ref: "LeadFormIntegration", required: true, index: true },
    websiteId: { type: Schema.Types.ObjectId, ref: "Website", required: true },
    websiteDomain: { type: String, required: true },
    formName: { type: String, required: true },
    result: { type: String, enum: ["SUCCESS", "REJECTED", "SPAM", "DUPLICATE", "RATE_LIMITED"], required: true, index: true },
    reason: { type: String, default: null },
    origin: { type: String, default: null },
    ipHash: { type: String, default: null },
    leadId: { type: String, default: null },
    createdAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false },
);

const webhookDeliveryLogSchema = new Schema(
  {
    integrationId: { type: Schema.Types.ObjectId, ref: "LeadFormIntegration", default: null, index: true },
    leadId: { type: String, default: null, index: true },
    idempotencyKey: { type: String, required: true, unique: true },
    url: { type: String, required: true },
    status: { type: String, enum: ["PENDING", "DELIVERED", "FAILED"], default: "PENDING" },
    attempts: { type: Number, default: 0 },
    lastStatusCode: { type: Number, default: null },
    lastError: { type: String, default: null },
    nextRetryAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export const LeadFormIntegration =
  mongoose.models.LeadFormIntegration ||
  mongoose.model("LeadFormIntegration", leadFormIntegrationSchema);
export const LeadSubmissionLog =
  mongoose.models.LeadSubmissionLog ||
  mongoose.model("LeadSubmissionLog", leadSubmissionLogSchema);
export const WebhookDeliveryLog =
  mongoose.models.WebhookDeliveryLog ||
  mongoose.model("WebhookDeliveryLog", webhookDeliveryLogSchema);
