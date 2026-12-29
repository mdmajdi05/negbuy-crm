import mongoose, { Schema } from "mongoose";

const assignmentHistorySchema = new Schema(
  {
    assignedByName: { type: String, required: true },
    assignedToTeamName: { type: String, default: null },
    assignedToUserName: { type: String, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

const replySchema = new Schema(
  {
    senderName: { type: String, required: true },
    senderEmail: { type: String, required: true },
    subject: { type: String, required: true },
    bodyText: { type: String, required: true },
    status: { type: String, enum: ["SENT", "REJECTED"], default: "SENT" },
    messageId: { type: String, default: null },
    error: { type: String, default: null },
    sentAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

const emailSchema = new Schema(
  {
    messageId: { type: String, index: true, sparse: true, default: null },
    websiteId: { type: Schema.Types.ObjectId, ref: "Website", required: true },
    fromName: { type: String, default: null },
    fromEmail: { type: String, required: true, index: true },
    toEmail: { type: String, required: true },
    subject: { type: String, required: true },
    snippet: { type: String, default: "" },
    sanitizedHtml: { type: String, default: "" },
    bodyText: { type: String, default: "" },
    category: { type: String, enum: ["LEAD", "ENQUIRY", "UNCLASSIFIED"], default: "UNCLASSIFIED" },
    department: { type: String, enum: ["SALES", "PURCHASE"], default: "SALES" },
    label: { type: String, enum: ["VALID", "SPAM", "UNREVIEWED"], default: "UNREVIEWED" },
    leadStatus: {
      type: String,
      enum: ["NEW", "CONTACTED", "QUOTED", "WON", "LOST"],
      default: "NEW",
    },
    replyStatus: {
      type: String,
      enum: ["PENDING", "SENT", "REJECTED"],
      default: "PENDING",
    },
    replyError: { type: String, default: null },
    lastRepliedAt: { type: Date, default: null },
    // Separate business workflow status (independent from technical replyStatus & read/unread)
    workflowStatus: { type: String, default: "UNREAD", index: true },
    followUpDate: { type: Date, default: null },
    internalNotes: {
      type: [
        {
          authorId: { type: String, default: null },
          authorName: { type: String, required: true },
          text: { type: String, required: true },
          createdAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    teamId: { type: Schema.Types.ObjectId, ref: "Team", default: null },
    assigneeId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    receivedAt: { type: Date, default: Date.now },
    source: { type: String, enum: ["EMAIL", "PHONE", "IN_PERSON"], default: "EMAIL" },
    assignmentHistory: { type: [assignmentHistorySchema], default: [] },
    replies: { type: [replySchema], default: [] },
  },
  { timestamps: true },
);

emailSchema.index({ receivedAt: -1 });
emailSchema.index({ websiteId: 1, department: 1, receivedAt: -1 });
emailSchema.index({ assigneeId: 1, receivedAt: -1 });
emailSchema.index({ teamId: 1, receivedAt: -1 });
emailSchema.index({ label: 1, replyStatus: 1, receivedAt: -1 });

export const Email = mongoose.models.Email || mongoose.model("Email", emailSchema);
