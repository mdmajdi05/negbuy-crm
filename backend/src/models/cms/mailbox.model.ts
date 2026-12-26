import mongoose, { Schema } from "mongoose";

const mailboxSchema = new Schema(
  {
    websiteId: { type: Schema.Types.ObjectId, ref: "Website", required: true, index: true },
    address: { type: String, required: true, trim: true },
    department: { type: String, enum: ["SALES", "PURCHASE"], default: "SALES" },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export const Mailbox = mongoose.models.Mailbox || mongoose.model("Mailbox", mailboxSchema);
