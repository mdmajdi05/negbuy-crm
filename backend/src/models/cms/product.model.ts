import mongoose, { Schema } from "mongoose";

const productSchema = new Schema(
  {
    websiteId: { type: Schema.Types.ObjectId, ref: "Website", required: true, index: true },
    sku: { type: String, required: true, trim: true },
    partNumber: { type: String, required: true, trim: true },
    nsn: { type: String, default: null },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true },
    categorySlug: { type: String, default: null },
    brandSlug: { type: String, default: null },
    shortDescription: { type: String, default: null },
    description: { type: String, default: null },
    imageUrl: { type: String, default: null },
    datasheetUrl: { type: String, default: null },
    isPublished: { type: Boolean, default: true },
  },
  { timestamps: true },
);

productSchema.index({ websiteId: 1, updatedAt: -1 });
productSchema.index({ websiteId: 1, partNumber: 1 });
productSchema.index({ websiteId: 1, sku: 1 });

export const Product = mongoose.models.Product || mongoose.model("Product", productSchema);
