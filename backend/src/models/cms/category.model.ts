import mongoose, { Schema } from "mongoose";

const categorySchema = new Schema(
  {
    websiteId: { type: Schema.Types.ObjectId, ref: "Website", required: true, index: true },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true },
    group: { type: String, default: null },
    description: { type: String, default: null },
    partCount: { type: Number, default: 0 },
    imageUrl: { type: String, default: null },
    icon: { type: String, default: null },
    features: { type: [String], default: [] },
  },
  { timestamps: true },
);

export const Category = mongoose.models.Category || mongoose.model("Category", categorySchema);
