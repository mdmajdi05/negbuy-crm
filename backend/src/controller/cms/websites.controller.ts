import crypto from "node:crypto";
import type { Request, Response } from "express";
import { Website } from "../../models/cms/cms.model.ts";
import { paginate, toDto, toDtoList } from "../../utils/paginate.ts";

export function uploadAsset(_req: Request, res: Response) {
  res.json({ data: { url: `/uploads/asset-${crypto.randomUUID().slice(0, 8)}.bin` } });
}

export async function listWebsites(req: Request, res: Response) {
  const items = await Website.find().sort({ createdAt: -1 }).lean();
  res.json(paginate(toDtoList(items as unknown as Record<string, unknown>[]), req.query.page, req.query.limit));
}

export async function createWebsite(req: Request, res: Response) {
  const { domain, title, metaDescription } = req.body ?? {};
  const site = await Website.create({
    domain: String(domain ?? "").trim(),
    title: String(title ?? "").trim(),
    metaDescription: metaDescription ?? null,
    isActive: true,
  });
  res.status(201).json({ data: toDto(site.toObject() as unknown as Record<string, unknown>) });
}

export async function getWebsite(req: Request, res: Response) {
  const site = await Website.findById(req.params.id).lean();
  if (!site) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Website not found" } });
    return;
  }
  res.json({ data: toDto(site as unknown as Record<string, unknown>) });
}

export async function updateWebsite(req: Request, res: Response) {
  const site = await Website.findByIdAndUpdate(
    req.params.id,
    { $set: req.body ?? {} },
    { returnDocument: "after" },
  ).lean();

  if (!site) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Website not found" } });
    return;
  }
  res.json({ data: toDto(site as unknown as Record<string, unknown>) });
}
