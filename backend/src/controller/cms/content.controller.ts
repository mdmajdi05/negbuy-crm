import type { Request, Response } from "express";
import { Blog, Contact, Mailbox, PageSeo } from "../../models/cms/cms.model.ts";
import { paginate, toDto, toDtoList } from "../../utils/paginate.ts";

export async function listPagesSeo(req: Request, res: Response) {
  const items = await PageSeo.find({ websiteId: req.params.id }).sort({ updatedAt: -1 }).lean();
  res.json(paginate(toDtoList(items as unknown as Record<string, unknown>[]), req.query.page, req.query.limit));
}

export async function createPageSeo(req: Request, res: Response) {
  const entry = await PageSeo.create({
    ...req.body,
    websiteId: req.params.id,
  });
  res.status(201).json({ data: toDto(entry.toObject() as unknown as Record<string, unknown>) });
}

export async function updatePageSeo(req: Request, res: Response) {
  const entry = await PageSeo.findOneAndUpdate(
    { _id: req.params.itemId, websiteId: req.params.id },
    { $set: req.body ?? {} },
    { returnDocument: "after" },
  ).lean();

  if (!entry) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Page SEO not found" } });
    return;
  }
  res.json({ data: toDto(entry as unknown as Record<string, unknown>) });
}

export async function deletePageSeo(req: Request, res: Response) {
  await PageSeo.deleteOne({ _id: req.params.itemId, websiteId: req.params.id });
  res.json({ data: { ok: true } });
}

export async function listBlogs(req: Request, res: Response) {
  const items = await Blog.find({ websiteId: req.params.id }).sort({ updatedAt: -1 }).lean();
  res.json(paginate(toDtoList(items as unknown as Record<string, unknown>[]), req.query.page, req.query.limit));
}

export async function createBlog(req: Request, res: Response) {
  const item = await Blog.create({
    ...req.body,
    websiteId: req.params.id,
    publishedAt: req.body?.status === "PUBLISHED" ? new Date() : null,
  });
  res.status(201).json({ data: toDto(item.toObject() as unknown as Record<string, unknown>) });
}

export async function updateBlog(req: Request, res: Response) {
  const patch = {
    ...(req.body ?? {}),
    ...(req.body?.status === "PUBLISHED" ? { publishedAt: new Date() } : {}),
  };
  const item = await Blog.findOneAndUpdate(
    { _id: req.params.itemId, websiteId: req.params.id },
    { $set: patch },
    { returnDocument: "after" },
  ).lean();

  if (!item) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Blog not found" } });
    return;
  }
  res.json({ data: toDto(item as unknown as Record<string, unknown>) });
}

export async function deleteBlog(req: Request, res: Response) {
  await Blog.deleteOne({ _id: req.params.itemId, websiteId: req.params.id });
  res.json({ data: { ok: true } });
}

export async function getContacts(req: Request, res: Response) {
  const entry = await Contact.findOne({ websiteId: req.params.id }).lean();
  if (!entry) {
    res.json({
      data: {
        websiteId: String(req.params.id),
        socialLinks: [],
        emails: [],
        phoneNumbers: [],
        addresses: [],
      },
    });
    return;
  }
  res.json({ data: toDto(entry as unknown as Record<string, unknown>) });
}

export async function saveContacts(req: Request, res: Response) {
  const websiteId = String(req.params.id);
  const updated = await Contact.findOneAndUpdate(
    { websiteId },
    {
      $set: {
        websiteId,
        socialLinks: req.body?.socialLinks ?? [],
        emails: req.body?.emails ?? [],
        phoneNumbers: req.body?.phoneNumbers ?? [],
        addresses: req.body?.addresses ?? [],
      },
    },
    { upsert: true, returnDocument: "after" },
  ).lean();

  res.json({ data: toDto(updated as unknown as Record<string, unknown>) });
}

export async function listMailboxes(req: Request, res: Response) {
  const items = await Mailbox.find({ websiteId: req.params.id }).lean();
  res.json({ data: toDtoList(items as unknown as Record<string, unknown>[]) });
}

export async function createMailbox(req: Request, res: Response) {
  const item = await Mailbox.create({
    websiteId: String(req.params.id),
    address: String(req.body?.address ?? "").trim(),
    department: req.body?.department ?? "SALES",
    isActive: true,
  });
  res.status(201).json({ data: toDto(item.toObject() as unknown as Record<string, unknown>) });
}

export async function deleteMailbox(req: Request, res: Response) {
  await Mailbox.deleteOne({ _id: req.params.itemId, websiteId: req.params.id });
  res.json({ data: { ok: true } });
}
