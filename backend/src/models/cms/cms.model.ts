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

const blogSchema = new Schema(
  {
    websiteId: { type: Schema.Types.ObjectId, ref: "Website", required: true, index: true },
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true },
    excerpt: { type: String, default: null },
    content: { type: String, required: true },
    coverUrl: { type: String, default: null },
    status: { type: String, enum: ["DRAFT", "PUBLISHED"], default: "DRAFT" },
    publishedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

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

const mailboxSchema = new Schema(
  {
    websiteId: { type: Schema.Types.ObjectId, ref: "Website", required: true, index: true },
    address: { type: String, required: true, trim: true },
    department: { type: String, enum: ["SALES", "PURCHASE"], default: "SALES" },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export const Website = mongoose.models.Website || mongoose.model("Website", websiteSchema);
export const PageSeo = mongoose.models.PageSeo || mongoose.model("PageSeo", pageSeoSchema);
export const Product = mongoose.models.Product || mongoose.model("Product", productSchema);
export const Category = mongoose.models.Category || mongoose.model("Category", categorySchema);
export const Brand = mongoose.models.Brand || mongoose.model("Brand", brandSchema);
export const Blog = mongoose.models.Blog || mongoose.model("Blog", blogSchema);
export const Contact = mongoose.models.Contact || mongoose.model("Contact", contactSchema);
export const Mailbox = mongoose.models.Mailbox || mongoose.model("Mailbox", mailboxSchema);
