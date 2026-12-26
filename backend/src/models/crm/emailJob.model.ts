import mongoose, { Schema } from "mongoose";

const emailJobSchema = new Schema(
  {
    to: { type: String, required: true },
    cc: { type: String, default: null },
    bcc: { type: String, default: null },
    subject: { type: String, required: true },
    body: { type: String, required: true },
    replyTo: { type: String, default: null },
    attachments: { type: Schema.Types.Mixed, default: [] },
    emailId: { type: String, default: null },
    leadStatus: { type: String, default: null },
    senderName: { type: String, required: true },
    senderEmail: { type: String, required: true },
    status: {
      type: String,
      enum: ["QUEUED", "PROCESSING", "SENT", "FAILED"],
      default: "QUEUED",
      index: true,
    },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 3 },
    lastError: { type: String, default: null },
    messageId: { type: String, default: null },
    nextRunAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true },
);

emailJobSchema.index({ status: 1, nextRunAt: 1 });

export const EmailJob = mongoose.models.EmailJob || mongoose.model("EmailJob", emailJobSchema);
