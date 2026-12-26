import mongoose, { Schema } from "mongoose";

const websiteSchema = new Schema(
  {
    domain: { type: String, required: true, unique: true, trim: true },
    title: { type: String, required: true, trim: true },
    metaDescription: { type: String, default: null },
    logoUrl: { type: String, default: null },
    isActive: { type: Boolean, default: true },
    defaultLeaderId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    defaultTeamId: { type: Schema.Types.ObjectId, ref: "Team", default: null },
    salesLeaderId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    salesTeamId: { type: Schema.Types.ObjectId, ref: "Team", default: null },
    purchaseLeaderId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    purchaseTeamId: { type: Schema.Types.ObjectId, ref: "Team", default: null },
  },
  { timestamps: true },
);

export const Website = mongoose.models.Website || mongoose.model("Website", websiteSchema);
