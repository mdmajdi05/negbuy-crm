import mongoose, { Schema } from "mongoose";

const contactSchema = new Schema(
  {
    websiteId: { type: Schema.Types.ObjectId, ref: "Website", required: true, unique: true },
    socialLinks: {
      type: [{ platform: String, url: String }],
      default: [],
    },
    emails: { type: [String], default: [] },
    phoneNumbers: { type: [String], default: [] },
    addresses: { type: [String], default: [] },
  },
  { timestamps: true },
);

export const Contact = mongoose.models.Contact || mongoose.model("Contact", contactSchema);
