import crypto from "node:crypto";
import type { Request, Response } from "express";
import { Brand, Category, Product } from "../../models/cms/cms.model.ts";
import {
  buildPaginatedResponse,
  paginate,
  parsePagination,
  toDto,
  toDtoList,
} from "../../utils/paginate.ts";

export async function listProducts(req: Request, res: Response) {
  const q = String(req.query.q ?? "").trim();
  const filter: Record<string, unknown> = { websiteId: req.params.id };
  if (q) {
    filter.$or = [
      { name: { $regex: q, $options: "i" } },
      { sku: { $regex: q, $options: "i" } },
      { partNumber: { $regex: q, $options: "i" } },
    ];
  }

  const { page, limit, skip } = parsePagination(req.query.page, req.query.limit);
  const [items, total] = await Promise.all([
    Product.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit).lean(),
    Product.countDocuments(filter),
  ]);
  res.json(
    buildPaginatedResponse(
      toDtoList(items as unknown as Record<string, unknown>[]),
      total,
      page,
      limit,
    ),
  );
}

export async function createProduct(req: Request, res: Response) {
  const item = await Product.create({
    ...req.body,
    websiteId: req.params.id,
  });
  res.status(201).json({ data: toDto(item.toObject() as unknown as Record<string, unknown>) });
}

export async function updateProduct(req: Request, res: Response) {
  const item = await Product.findOneAndUpdate(
    { _id: req.params.itemId, websiteId: req.params.id },
    { $set: req.body ?? {} },
    { returnDocument: "after" },
  ).lean();

  if (!item) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Product not found" } });
    return;
  }
  res.json({ data: toDto(item as unknown as Record<string, unknown>) });
}

export async function deleteProduct(req: Request, res: Response) {
  await Product.deleteOne({ _id: req.params.itemId, websiteId: req.params.id });
  res.json({ data: { ok: true } });
}

export async function importProducts(req: Request, res: Response) {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (items.length > 0) {
    const docs = items.map((raw: Record<string, unknown>) => ({
      ...raw,
      websiteId: req.params.id,
      sku: raw.sku ?? "SKU",
      partNumber: raw.partNumber ?? "PN",
      name: raw.name ?? "Imported Product",
      slug: raw.slug ?? `product-${crypto.randomUUID().slice(0, 6)}`,
      isPublished: Boolean(raw.isPublished ?? true),
    }));
    await Product.insertMany(docs);
  }
  res.json({ data: { imported: items.length } });
}

export async function listCategories(req: Request, res: Response) {
  const items = await Category.find({ websiteId: req.params.id }).sort({ createdAt: -1 }).lean();
  res.json(paginate(toDtoList(items as unknown as Record<string, unknown>[]), req.query.page, req.query.limit));
}

export async function createCategory(req: Request, res: Response) {
  const item = await Category.create({
    features: [],
    partCount: 0,
    ...req.body,
    websiteId: req.params.id,
  });
  res.status(201).json({ data: toDto(item.toObject() as unknown as Record<string, unknown>) });
}

export async function updateCategory(req: Request, res: Response) {
  const item = await Category.findOneAndUpdate(
    { _id: req.params.itemId, websiteId: req.params.id },
    { $set: req.body ?? {} },
    { returnDocument: "after" },
  ).lean();

  if (!item) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Category not found" } });
    return;
  }
  res.json({ data: toDto(item as unknown as Record<string, unknown>) });
}

export async function deleteCategory(req: Request, res: Response) {
  await Category.deleteOne({ _id: req.params.itemId, websiteId: req.params.id });
  res.json({ data: { ok: true } });
}

export async function listBrands(req: Request, res: Response) {
  const q = String(req.query.q ?? "").trim();
  const filter = q ? { name: { $regex: q, $options: "i" } } : {};
  const items = await Brand.find(filter).sort({ createdAt: -1 }).lean();
  const mapped = items.map((b) => ({
    ...toDto(b as unknown as Record<string, unknown>),
    websiteIds: (b.websiteIds ?? []).map((id: unknown) => String(id)),
  }));
  res.json(paginate(mapped, req.query.page, req.query.limit));
}

export async function createBrand(req: Request, res: Response) {
  const item = await Brand.create({
    categories: [],
    aliases: [],
    websiteIds: [],
    ...req.body,
  });
  res.status(201).json({ data: toDto(item.toObject() as unknown as Record<string, unknown>) });
}

export async function updateBrand(req: Request, res: Response) {
  const item = await Brand.findByIdAndUpdate(
    req.params.id,
    { $set: req.body ?? {} },
    { returnDocument: "after" },
  ).lean();

  if (!item) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Brand not found" } });
    return;
  }
  res.json({ data: toDto(item as unknown as Record<string, unknown>) });
}

export async function deleteBrand(req: Request, res: Response) {
  await Brand.deleteOne({ _id: req.params.id });
  res.json({ data: { ok: true } });
}
