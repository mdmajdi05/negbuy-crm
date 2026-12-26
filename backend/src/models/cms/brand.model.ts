import mongoose, { Schema } from "mongoose";

const brandSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true },
    group: { type: String, default: null },
    categories: { type: [String], default: [] },
    description: { type: String, default: null },
    aliases: { type: [String], default: [] },
    websiteIds: [{ type: Schema.Types.ObjectId, ref: "Website" }],
  },
  { timestamps: true },
);

export const Brand = mongoose.models.Brand || mongoose.model("Brand", brandSchema);
