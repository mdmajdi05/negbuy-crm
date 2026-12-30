import mongoose, { Schema } from "mongoose";

const mailAssignmentHistorySchema = new Schema(
  {
    assignedById: { type: String, default: null },
    assignedByName: { type: String, required: true },
    assignedToTeamId: { type: String, default: null },
    assignedToUserId: { type: String, default: null },
    department: { type: String, enum: ["SALES", "PURCHASE"], default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

/**
 * Lightweight CRM workflow overlay keyed by the standalone Mail Server's message UUID.
 * Does NOT duplicate email bodies, HTML, headers, or attachments — the Mail Server
 * PostgreSQL database remains the single authoritative store for email content.
 */
const mailMetaSchema = new Schema(
  {
    mailMessageId: { type: String, required: true, unique: true, index: true },
    mailboxAddress: { type: String, required: true, lowercase: true, trim: true, index: true },
    domain: { type: String, required: true, lowercase: true, trim: true, index: true },
    department: { type: String, enum: ["SALES", "PURCHASE"], default: null },
    assignedTeamId: { type: String, default: null, index: true },
    assignedUserId: { type: String, default: null, index: true },
    convertedLeadId: { type: String, default: null, index: true },
    assignmentHistory: { type: [mailAssignmentHistorySchema], default: [] },
    updatedBy: { type: String, default: null },
  },
  { timestamps: true },
);

export const MailMeta = mongoose.models.MailMeta || mongoose.model("MailMeta", mailMetaSchema);
