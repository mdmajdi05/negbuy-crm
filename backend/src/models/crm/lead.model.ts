import mongoose, { Schema } from "mongoose";

export const LEAD_SOURCE_TYPES = [
  "WEBSITE_FORM",
  "EMAIL_ENQUIRY",
  "MANUAL",
  "EXTERNAL_API",
  "CSV_IMPORT",
  "GOOGLE_ADS",
  "LINKEDIN",
  "REFERRAL",
  "OTHER",
] as const;

export type LeadSourceType = (typeof LEAD_SOURCE_TYPES)[number];

const attributionTouchSchema = new Schema(
  {
    sourceType: { type: String, default: null },
    websiteDomain: { type: String, default: null },
    formName: { type: String, default: null },
    landingPageUrl: { type: String, default: null },
    referrerUrl: { type: String, default: null },
    utmSource: { type: String, default: null },
    utmMedium: { type: String, default: null },
    utmCampaign: { type: String, default: null },
    utmTerm: { type: String, default: null },
    utmContent: { type: String, default: null },
    capturedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const leadNoteSchema = new Schema(
  {
    authorId: { type: String, default: null },
    authorName: { type: String, required: true },
    text: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

const leadAssignmentHistorySchema = new Schema(
  {
    assignedById: { type: String, default: null },
    assignedByName: { type: String, required: true },
    previousTeamId: { type: String, default: null },
    previousUserId: { type: String, default: null },
    newTeamId: { type: String, default: null },
    newUserId: { type: String, default: null },
    newUserName: { type: String, default: null },
    reason: { type: String, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

const leadStatusHistorySchema = new Schema(
  {
    previousStatus: { type: String, default: null },
    newStatus: { type: String, required: true },
    changedById: { type: String, default: null },
    changedByName: { type: String, required: true },
    reason: { type: String, default: null },
    source: { type: String, enum: ["manual", "automation", "integration"], default: "manual" },
    changedAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

const leadSchema = new Schema(
  {
    _id: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    firstName: { type: String, default: null },
    lastName: { type: String, default: null },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    phone: { type: String, default: null },
    company: { type: String, default: null },
    website: { type: String, default: null },
    country: { type: String, default: null },
    state: { type: String, default: null },
    city: { type: String, default: null },
    product: { type: String, default: null },
    partNumber: { type: String, default: null },
    quantity: { type: Number, default: null },
    budget: { type: String, default: null },
    subject: { type: String, default: null },
    message: { type: String, default: null },
    customFields: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, default: "NEW", index: true },
    priority: { type: String, enum: ["LOW", "MEDIUM", "HIGH", "URGENT"], default: "MEDIUM" },
    department: { type: String, enum: ["SALES", "PURCHASE"], default: "SALES" },
    sourceType: { type: String, enum: LEAD_SOURCE_TYPES, default: "MANUAL", index: true },
    websiteId: { type: String, default: null, index: true },
    websiteDomain: { type: String, default: null, index: true },
    websiteName: { type: String, default: null },
    formId: { type: String, default: null, index: true },
    formName: { type: String, default: null },
    integrationId: { type: String, default: null, index: true },
    submissionId: { type: String, default: null, unique: true, sparse: true },
    landingPageUrl: { type: String, default: null },
    referrerUrl: { type: String, default: null },
    utmSource: { type: String, default: null },
    utmMedium: { type: String, default: null },
    utmCampaign: { type: String, default: null, index: true },
    utmTerm: { type: String, default: null },
    utmContent: { type: String, default: null },
    firstTouch: { type: attributionTouchSchema, default: null },
    lastTouch: { type: attributionTouchSchema, default: null },
    assignedTeamId: { type: String, default: null, index: true },
    assignedUserId: { type: String, default: null, index: true },
    followUpDate: { type: Date, default: null, index: true },
    isDuplicate: { type: Boolean, default: false },
    duplicateOfId: { type: String, default: null },
    spamScore: { type: Number, default: 0 },
    riskMetadata: { type: Schema.Types.Mixed, default: {} },
    notes: { type: [leadNoteSchema], default: [] },
    assignmentHistory: { type: [leadAssignmentHistorySchema], default: [] },
    statusHistory: { type: [leadStatusHistorySchema], default: [] },
    submittedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true, _id: false },
);

leadSchema.index({ createdAt: -1 });
leadSchema.index({ websiteId: 1, formId: 1, createdAt: -1 });
leadSchema.index({ status: 1, department: 1, createdAt: -1 });

export const Lead = mongoose.models.Lead || mongoose.model("Lead", leadSchema);
