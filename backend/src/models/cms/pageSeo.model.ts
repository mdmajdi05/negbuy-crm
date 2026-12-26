import mongoose, { Schema } from "mongoose";

const pageSeoSchema = new Schema(
  {
    websiteId: { type: Schema.Types.ObjectId, ref: "Website", required: true, index: true },
    path: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    metaDescription: { type: String, default: null },
    ogImageUrl: { type: String, default: null },
  },
  { timestamps: true },
);

export const PageSeo = mongoose.models.PageSeo || mongoose.model("PageSeo", pageSeoSchema);
