import type { Request, Response } from "express";
import { Website } from "../models/cms/cms.model.ts";
import { Email } from "../models/crm/email.model.ts";
import { toDto } from "../utils/paginate.ts";

export async function submitPublicEnquiry(req: Request, res: Response) {
  const { domain, name, email, subject, message, department } = req.body ?? {};
  if (!domain || !email || !message) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "domain, email, and message are required",
      },
    });
    return;
  }

  const normalizedDomain = String(domain).trim().toLowerCase();
  const website = await Website.findOne({ domain: normalizedDomain, isActive: true }).lean();
  if (!website) {
    res.status(404).json({
      error: { code: "WEBSITE_NOT_FOUND", message: `Website not found for domain: ${normalizedDomain}` },
    });
    return;
  }

  const dept = department === "PURCHASE" ? "PURCHASE" : "SALES";
  const routedLeaderId =
    dept === "PURCHASE"
      ? (website.purchaseLeaderId ?? website.defaultLeaderId ?? null)
      : (website.salesLeaderId ?? website.defaultLeaderId ?? null);
  const routedTeamId =
    dept === "PURCHASE"
      ? (website.purchaseTeamId ?? website.defaultTeamId ?? null)
      : (website.salesTeamId ?? website.defaultTeamId ?? null);

  const created = await Email.create({
    websiteId: website._id,
    fromName: name ? String(name).trim() : null,
    fromEmail: String(email).trim().toLowerCase(),
    toEmail: `enquiries@${normalizedDomain}`,
    subject: subject ? String(subject).trim() : `Website enquiry from ${name || email}`,
    snippet: String(message).slice(0, 120),
    bodyText: String(message),
    category: "ENQUIRY",
    department: dept,
    label: "UNREVIEWED",
    leadStatus: "NEW",
    assigneeId: routedLeaderId,
    teamId: routedTeamId,
    source: "EMAIL",
  });

  res.status(201).json({
    data: toDto(created.toObject() as unknown as Record<string, unknown>),
  });
}
