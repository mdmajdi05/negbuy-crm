import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { getLeadsRepository, type LeadRecord } from "../../database/repositories/leads.repository.ts";
import type { AuthedRequest } from "../../middleware/auth.ts";
import { recordAuditLog } from "../../models/auditLog.model.ts";
import { Website } from "../../models/cms/website.model.ts";
import { LEAD_SOURCE_TYPES, type LeadSourceType } from "../../models/crm/lead.model.ts";
import {
  FORM_FIELD_TYPES,
  LeadFormIntegration,
  LeadSubmissionLog,
  WebhookDeliveryLog,
} from "../../models/crm/leadIntegration.model.ts";
import { StatusHistory } from "../../models/crm/statusConfig.model.ts";
import { Team } from "../../models/crm/team.model.ts";
import { User } from "../../models/user.model.ts";
import { createNotification, dispatchLeadWebhook, retryWebhookLogById, runLeadAutomations } from "../../services/automation.ts";
import { generateIntegrationSnippets } from "../../services/codeGenerator.ts";
import {
  encryptSecret,
  generatePrivateKey,
  generatePublicFormKey,
  hashSecret,
  verifySecretHash,
} from "../../utils/crypto.ts";
import { assertSafeWebhookUrl } from "../../utils/ssrf.ts";

// Lightweight in-memory sliding window per integration+IP (supplemented by express-rate-limit)
const rateBuckets = new Map<string, number[]>();

function checkRateLimit(key: string, maxPerMin: number): boolean {
  const now = Date.now();
  const windowStart = now - 60_000;
  const list = (rateBuckets.get(key) ?? []).filter((ts) => ts > windowStart);
  if (list.length >= maxPerMin) {
    rateBuckets.set(key, list);
    return false;
  }
  list.push(now);
  rateBuckets.set(key, list);
  return true;
}

function getBaseOrigin(req: Request): string {
  const proto = String(req.headers["x-forwarded-proto"] ?? req.protocol ?? "http").split(",")[0];
  const host = String(req.headers["x-forwarded-host"] ?? req.get("host") ?? "localhost:4000").split(",")[0];
  return process.env.PUBLIC_CRM_BASE_URL?.trim() || `${proto}://${host}`;
}

function normalizeOrigin(raw?: string): string {
  if (!raw) return "";
  try {
    return new URL(raw).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
  }
}

function sanitizeIntegrationDto(doc: Record<string, unknown>, req: Request) {
  const copy = { ...doc };
  copy.id = String(doc._id ?? doc.id);
  delete copy._id;
  delete copy.privateKeyHash;
  delete copy.webhookSecretEncrypted;
  copy.hasWebhookSecret = Boolean(doc.webhookSecretEncrypted);
  const endpointUrl = `${getBaseOrigin(req)}/api/public/v1/leads/submit/${String(doc.publicFormKey)}`;
  copy.endpointUrl = endpointUrl;
  copy.snippets = generateIntegrationSnippets({
    endpointUrl,
    publicFormKey: String(doc.publicFormKey),
    integrationMode: (doc.integrationMode as "browser" | "server") ?? "browser",
    honeypotField: String(doc.honeypotField ?? "_gotcha"),
    fields: Array.isArray(doc.fields) ? (doc.fields as Parameters<typeof generateIntegrationSnippets>[0]["fields"]) : [],
  });
  return copy;
}

const fieldDefSchema = z.object({
  label: z.string().min(1).max(100),
  name: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/),
  type: z.enum(FORM_FIELD_TYPES),
  required: z.boolean().default(false),
  placeholder: z.string().max(200).optional(),
  maxLength: z.coerce.number().int().min(1).max(10000).default(500),
  options: z.array(z.string().max(100)).max(100).optional(),
  displayOrder: z.coerce.number().int().min(0).default(0),
  mapTo: z.string().max(64).default("customFields"),
});

// ── Public Lead Submission Endpoint ──────────────────────────────────────────
export async function submitPublicLead(req: Request, res: Response, next: NextFunction) {
  const submissionId = `sub_${randomUUID()}`;
  try {
    const publicFormKey = String(req.params.publicFormKey ?? "").trim();
    const integration = await LeadFormIntegration.findOne({ publicFormKey }).lean();
    if (!integration) {
      res.status(404).json({ success: false, message: "Invalid lead form key" });
      return;
    }

    const originHeader = String(req.headers.origin ?? req.headers.referer ?? "");
    const ipHash = hashSecret(String(req.ip ?? "unknown")).slice(0, 16);

    const logAttempt = async (result: "SUCCESS" | "REJECTED" | "SPAM" | "DUPLICATE" | "RATE_LIMITED", reason?: string, leadId?: string) => {
      const statField =
        result === "SUCCESS" ? "stats.success"
          : result === "SPAM" ? "stats.spam"
            : result === "DUPLICATE" ? "stats.duplicate"
              : "stats.rejected";
      await LeadFormIntegration.updateOne(
        { _id: integration._id },
        { $inc: { "stats.total": 1, [statField]: 1 }, $set: { "stats.lastSubmissionAt": new Date() } },
      ).catch(() => {});
      await LeadSubmissionLog.create({
        submissionId,
        integrationId: integration._id,
        websiteId: integration.websiteId,
        websiteDomain: integration.websiteDomain,
        formName: integration.formName,
        result,
        reason: reason ?? null,
        origin: originHeader ? normalizeOrigin(originHeader) : null,
        ipHash,
        leadId: leadId ?? null,
      }).catch(() => {});
    };

    if (!integration.isActive) {
      await logAttempt("REJECTED", "Integration disabled");
      res.status(403).json({ success: false, message: "This form integration is disabled" });
      return;
    }

    // Server-to-server private key check (only when mode is 'server')
    if (integration.integrationMode === "server") {
      const secret = String(req.headers["x-lead-secret"] ?? "");
      if (!secret || !integration.privateKeyHash || !verifySecretHash(secret, String(integration.privateKeyHash))) {
        await logAttempt("REJECTED", "Invalid server secret");
        res.status(401).json({ success: false, message: "Authentication failed" });
        return;
      }
    }

    // Origin allowlist check (note: CORS/Origin is defense-in-depth, NOT sole auth)
    const allowedOrigins = (integration.allowedOrigins ?? []) as string[];
    if (originHeader && allowedOrigins.length > 0) {
      const reqHost = normalizeOrigin(originHeader);
      const allowed = allowedOrigins.some((o) => normalizeOrigin(o) === reqHost);
      if (!allowed) {
        await logAttempt("REJECTED", `Origin not allowed: ${reqHost}`);
        res.status(403).json({ success: false, message: "Origin not permitted for this form" });
        return;
      }
    }

    // Rate limit per integration + IP
    const limit = Number(integration.rateLimitPerMinute ?? 20);
    if (!checkRateLimit(`${publicFormKey}:${ipHash}`, limit)) {
      await logAttempt("RATE_LIMITED", `Exceeded ${limit}/min`);
      res.status(429).json({ success: false, message: "Too many submissions. Please wait and retry." });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;

    // Honeypot spam trap
    const honeypot = String(integration.honeypotField ?? "_gotcha");
    if (body[honeypot] && String(body[honeypot]).trim() !== "") {
      await logAttempt("SPAM", "Honeypot triggered");
      // Return generic success to avoid tipping off bots
      res.status(200).json({ success: true, message: "Lead submitted successfully", submissionId });
      return;
    }

    // Validate configured fields
    const configuredFields = (integration.fields ?? []) as Array<{
      label: string;
      name: string;
      type: string;
      required?: boolean;
      maxLength?: number;
      mapTo?: string;
    }>;
    const mapped: Record<string, unknown> = {};
    const customFields: Record<string, unknown> = {};
    const errors: string[] = [];

    for (const f of configuredFields) {
      const rawVal = body[f.name];
      const strVal = rawVal === undefined || rawVal === null ? "" : String(rawVal).trim();
      if (f.required && !strVal) {
        errors.push(`${f.label} is required`);
        continue;
      }
      if (!strVal) continue;
      if (f.maxLength && strVal.length > f.maxLength) {
        errors.push(`${f.label} exceeds max length (${f.maxLength})`);
        continue;
      }
      if (f.type === "email" && !z.string().email().safeParse(strVal).success) {
        errors.push(`${f.label} must be a valid email address`);
        continue;
      }
      const target = f.mapTo || "customFields";
      if (target === "customFields") customFields[f.name] = rawVal;
      else mapped[target] = f.type === "number" ? Number(rawVal) : rawVal;
    }

    // Always accept standard aliases when field builder is minimal
    const email = String(mapped.email ?? body.email ?? "").trim().toLowerCase();
    const firstName = String(mapped.firstName ?? body.firstName ?? "").trim() || null;
    const lastName = String(mapped.lastName ?? body.lastName ?? "").trim() || null;
    const name = String(mapped.name ?? body.name ?? (`${firstName ?? ""} ${lastName ?? ""}`.trim() || email.split("@")[0] || "")).trim();

    if (!email || !z.string().email().safeParse(email).success) {
      errors.push("A valid email address is required");
    }
    if (!name) errors.push("Name is required");

    if (errors.length > 0) {
      await logAttempt("REJECTED", errors.join("; "));
      res.status(400).json({ success: false, message: "Validation failed", errors });
      return;
    }

    // Basic spam scoring
    const msgText = String(mapped.message ?? body.message ?? "");
    const urlCount = (msgText.match(/https?:\/\//gi) ?? []).length;
    const spamScore = urlCount >= 4 ? 80 : urlCount >= 2 ? 35 : 0;
    const isSpam = spamScore >= 80;

    // Duplicate detection within configured window
    const repo = await getLeadsRepository();
    const dupWindowMs = Number(integration.duplicateWindowMinutes ?? 10) * 60_000;
    const existingDup = await repo.findRecentDuplicate(
      email,
      String(integration.websiteId),
      new Date(Date.now() - dupWindowMs),
    );

    const attribution = {
      sourceType: String(integration.defaultSourceType ?? "WEBSITE_FORM"),
      websiteDomain: String(integration.websiteDomain),
      formName: String(integration.formName),
      landingPageUrl: body.landingPageUrl ? String(body.landingPageUrl).slice(0, 1000) : null,
      referrerUrl: body.referrerUrl ? String(body.referrerUrl).slice(0, 1000) : null,
      utmSource: body.utmSource ? String(body.utmSource).slice(0, 200) : null,
      utmMedium: body.utmMedium ? String(body.utmMedium).slice(0, 200) : null,
      utmCampaign: body.utmCampaign ? String(body.utmCampaign).slice(0, 200) : null,
      utmTerm: body.utmTerm ? String(body.utmTerm).slice(0, 200) : null,
      utmContent: body.utmContent ? String(body.utmContent).slice(0, 200) : null,
      capturedAt: new Date().toISOString(),
    };

    const initialStatus = isSpam ? "SPAM" : "NEW";
    const lead = await repo.create({
      name,
      firstName,
      lastName,
      email,
      phone: mapped.phone || body.phone ? String(mapped.phone ?? body.phone).slice(0, 50) : null,
      company: mapped.company || body.company ? String(mapped.company ?? body.company).slice(0, 200) : null,
      website: mapped.website || body.website ? String(mapped.website ?? body.website).slice(0, 300) : null,
      country: mapped.country || body.country ? String(mapped.country ?? body.country).slice(0, 100) : null,
      state: mapped.state || body.state ? String(mapped.state ?? body.state).slice(0, 100) : null,
      city: mapped.city || body.city ? String(mapped.city ?? body.city).slice(0, 100) : null,
      product: mapped.product || body.product ? String(mapped.product ?? body.product).slice(0, 200) : null,
      partNumber: mapped.partNumber || body.partNumber ? String(mapped.partNumber ?? body.partNumber).slice(0, 120) : null,
      quantity: mapped.quantity !== undefined ? Number(mapped.quantity) : body.quantity !== undefined ? Number(body.quantity) : null,
      budget: mapped.budget || body.budget ? String(mapped.budget ?? body.budget).slice(0, 120) : null,
      subject: mapped.subject || body.subject ? String(mapped.subject ?? body.subject).slice(0, 250) : null,
      message: msgText.slice(0, 5000) || null,
      customFields,
      status: initialStatus,
      department: (integration.defaultDepartment as "SALES" | "PURCHASE") ?? "SALES",
      sourceType: (integration.defaultSourceType as LeadSourceType) ?? "WEBSITE_FORM",
      websiteId: String(integration.websiteId),
      websiteDomain: String(integration.websiteDomain),
      websiteName: String(integration.websiteName),
      formId: String(integration._id),
      formName: String(integration.formName),
      integrationId: String(integration._id),
      submissionId,
      landingPageUrl: attribution.landingPageUrl,
      referrerUrl: attribution.referrerUrl,
      utmSource: attribution.utmSource,
      utmMedium: attribution.utmMedium,
      utmCampaign: attribution.utmCampaign,
      utmTerm: attribution.utmTerm,
      utmContent: attribution.utmContent,
      firstTouch: attribution,
      lastTouch: attribution,
      assignedTeamId: integration.autoAssignTeamId ? String(integration.autoAssignTeamId) : null,
      assignedUserId: integration.autoAssignUserId ? String(integration.autoAssignUserId) : null,
      isDuplicate: Boolean(existingDup),
      duplicateOfId: existingDup?.id ?? null,
      spamScore,
      riskMetadata: { ipHash, origin: originHeader ? normalizeOrigin(originHeader) : null },
      statusHistory: [
        {
          previousStatus: null,
          newStatus: initialStatus,
          changedByName: `Form: ${integration.formName}`,
          reason: isSpam ? "Auto-flagged as spam" : existingDup ? "Duplicate submission detected" : "Initial website submission",
          source: "integration",
          changedAt: new Date().toISOString(),
        },
      ],
      submittedAt: new Date().toISOString(),
    });

    await StatusHistory.create({
      entityType: "LEAD",
      entityId: lead.id,
      previousStatus: null,
      newStatus: initialStatus,
      changedByName: `Form: ${integration.formName}`,
      reason: "Website form submission",
      source: "integration",
    }).catch(() => {});

    await logAttempt(
      isSpam ? "SPAM" : existingDup ? "DUPLICATE" : "SUCCESS",
      isSpam ? "Spam score threshold reached" : existingDup ? `Duplicate of ${existingDup.id}` : undefined,
      lead.id,
    );

    if (!isSpam) {
      // Async automations, notifications, and outgoing webhook
      void (async () => {
        const autoPatch = await runLeadAutomations("NEW_WEBSITE_LEAD", lead);
        if (autoPatch.assignedTeamId || autoPatch.assignedUserId || autoPatch.priority) {
          await repo.update(lead.id, {
            ...(autoPatch.assignedTeamId ? { assignedTeamId: autoPatch.assignedTeamId } : {}),
            ...(autoPatch.assignedUserId ? { assignedUserId: autoPatch.assignedUserId } : {}),
            ...(autoPatch.priority ? { priority: autoPatch.priority as LeadRecord["priority"] } : {}),
          });
        }
        await createNotification({
          userId: autoPatch.assignedUserId ?? lead.assignedUserId,
          role: !autoPatch.assignedUserId && !lead.assignedUserId ? "ADMIN" : null,
          eventType: "NEW_LEAD",
          title: `New lead from ${integration.websiteDomain}`,
          message: `${lead.name} submitted "${integration.formName}"`,
          entityType: "LEAD",
          entityId: lead.id,
        });
        if (integration.webhookUrl) {
          await dispatchLeadWebhook({
            integrationId: String(integration._id),
            url: String(integration.webhookUrl),
            secretEncrypted: (integration.webhookSecretEncrypted as string) ?? null,
            lead,
          });
        }
      })();
    }

    // Never expose internal DB IDs or secrets in public responses!
    res.status(201).json({
      success: true,
      message: "Lead submitted successfully",
      submissionId,
    });
  } catch (err) {
    next(err);
  }
}

// ── Authenticated Lead Management ────────────────────────────────────────────
export async function listLeads(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const repo = await getLeadsRepository();
    const user = req.user!;
    let allowedTeamIds: string[] | undefined;
    let onlyAssignedUserId: string | undefined;

    if (user.role === "MEMBER") {
      onlyAssignedUserId = String(user._id);
    } else if (user.role === "TEAM_LEADER") {
      const teams = await Team.find({ $or: [{ leaderId: user._id }, { memberIds: user._id }] })
        .select("_id")
        .lean();
      allowedTeamIds = teams.map((t) => String(t._id));
    }

    const result = await repo.list({
      q: typeof req.query.q === "string" ? req.query.q : undefined,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      websiteId: typeof req.query.websiteId === "string" ? req.query.websiteId : undefined,
      formId: typeof req.query.formId === "string" ? req.query.formId : undefined,
      sourceType: typeof req.query.sourceType === "string" ? req.query.sourceType : undefined,
      utmCampaign: typeof req.query.utmCampaign === "string" ? req.query.utmCampaign : undefined,
      department: typeof req.query.department === "string" ? req.query.department : undefined,
      assignedTeamId: typeof req.query.assignedTeamId === "string" ? req.query.assignedTeamId : undefined,
      assignedUserId: typeof req.query.assignedUserId === "string" ? req.query.assignedUserId : undefined,
      allowedTeamIds,
      onlyAssignedUserId,
      from: typeof req.query.from === "string" ? req.query.from : undefined,
      to: typeof req.query.to === "string" ? req.query.to : undefined,
      page: Number(req.query.page ?? 1),
      limit: Number(req.query.limit ?? 25),
    });

    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25)));
    res.json({
      data: {
        items: result.items,
        engine: repo.engine,
        meta: { page, limit, total: result.total, totalPages: Math.max(1, Math.ceil(result.total / limit)) },
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getLeadDetail(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const repo = await getLeadsRepository();
    const lead = await repo.findById(String(req.params.id));
    if (!lead) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Lead not found" } });
      return;
    }
    const user = req.user!;
    if (user.role === "MEMBER" && lead.assignedUserId !== String(user._id)) {
      res.status(403).json({ error: { code: "FORBIDDEN", message: "Access denied" } });
      return;
    }
    res.json({ data: { ...lead, engine: repo.engine } });
  } catch (err) {
    next(err);
  }
}

export async function createManualLeadRecord(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const body = z.object({
      name: z.string().min(1).max(200),
      email: z.string().email(),
      phone: z.string().max(50).optional(),
      company: z.string().max(200).optional(),
      country: z.string().max(100).optional(),
      product: z.string().max(200).optional(),
      partNumber: z.string().max(120).optional(),
      quantity: z.coerce.number().int().min(1).optional(),
      message: z.string().max(5000).optional(),
      sourceType: z.enum(LEAD_SOURCE_TYPES).default("MANUAL"),
      department: z.enum(["SALES", "PURCHASE"]).default("SALES"),
      priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
      status: z.string().default("NEW"),
      websiteId: z.string().optional(),
      utmSource: z.string().optional(),
      utmCampaign: z.string().optional(),
      followUpDate: z.string().optional(),
    }).parse(req.body ?? {});

    let websiteDomain: string | null = null;
    let websiteName: string | null = null;
    if (body.websiteId) {
      const site = await Website.findById(body.websiteId).select("domain title").lean();
      if (site) {
        websiteDomain = String(site.domain);
        websiteName = String(site.title);
      }
    }

    const repo = await getLeadsRepository();
    const touch = {
      sourceType: body.sourceType,
      websiteDomain,
      utmSource: body.utmSource ?? null,
      utmCampaign: body.utmCampaign ?? null,
      capturedAt: new Date().toISOString(),
    };
    const lead = await repo.create({
      ...body,
      websiteDomain,
      websiteName,
      firstTouch: touch,
      lastTouch: touch,
      assignedUserId: req.user!.role === "MEMBER" ? String(req.user!._id) : null,
      statusHistory: [
        {
          previousStatus: null,
          newStatus: body.status,
          changedById: String(req.user!._id),
          changedByName: req.user!.name,
          reason: "Created manually",
          source: "manual",
          changedAt: new Date().toISOString(),
        },
      ],
    });
    await StatusHistory.create({
      entityType: "LEAD",
      entityId: lead.id,
      previousStatus: null,
      newStatus: body.status,
      changedById: String(req.user!._id),
      changedByName: req.user!.name,
      reason: "Created manually",
      source: "manual",
    });
    await recordAuditLog(req, { action: "lead.created", targetType: "lead", targetId: lead.id, details: { email: lead.email, engine: repo.engine } });
    res.status(201).json({ data: lead });
  } catch (err) {
    next(err);
  }
}

export async function updateLeadRecord(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const repo = await getLeadsRepository();
    const id = String(req.params.id);
    const existing = await repo.findById(id);
    if (!existing) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Lead not found" } });
      return;
    }

    const body = z.object({
      status: z.string().optional(),
      statusReason: z.string().max(300).optional(),
      priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
      assignedTeamId: z.string().nullable().optional(),
      assignedUserId: z.string().nullable().optional(),
      assignReason: z.string().max(300).optional(),
      followUpDate: z.string().nullable().optional(),
      note: z.string().min(1).max(2000).optional(),
    }).parse(req.body ?? {});

    const patch: Partial<LeadRecord> = {};
    if (body.priority) patch.priority = body.priority;
    if ("followUpDate" in body) patch.followUpDate = body.followUpDate ?? null;

    if (body.status && body.status !== existing.status) {
      patch.status = body.status;
      patch.statusHistory = [
        ...existing.statusHistory,
        {
          previousStatus: existing.status,
          newStatus: body.status,
          changedById: String(req.user!._id),
          changedByName: req.user!.name,
          reason: body.statusReason ?? null,
          source: "manual",
          changedAt: new Date().toISOString(),
        },
      ];
      await StatusHistory.create({
        entityType: "LEAD",
        entityId: id,
        previousStatus: existing.status,
        newStatus: body.status,
        changedById: String(req.user!._id),
        changedByName: req.user!.name,
        reason: body.statusReason ?? null,
        source: "manual",
      });
    }

    if ("assignedTeamId" in body || "assignedUserId" in body) {
      let newUserName: string | null = null;
      if (body.assignedUserId) {
        const u = await User.findById(body.assignedUserId).select("name").lean();
        newUserName = u ? String(u.name) : null;
      }
      if ("assignedTeamId" in body) patch.assignedTeamId = body.assignedTeamId ?? null;
      if ("assignedUserId" in body) patch.assignedUserId = body.assignedUserId ?? null;
      patch.assignmentHistory = [
        ...existing.assignmentHistory,
        {
          assignedById: String(req.user!._id),
          assignedByName: req.user!.name,
          previousTeamId: existing.assignedTeamId ?? null,
          previousUserId: existing.assignedUserId ?? null,
          newTeamId: patch.assignedTeamId ?? existing.assignedTeamId ?? null,
          newUserId: patch.assignedUserId ?? existing.assignedUserId ?? null,
          newUserName,
          reason: body.assignReason ?? null,
          createdAt: new Date().toISOString(),
        },
      ];
      if (body.assignedUserId) {
        await createNotification({
          userId: body.assignedUserId,
          eventType: existing.assignedUserId ? "LEAD_REASSIGNED" : "LEAD_ASSIGNED",
          title: `Lead assigned: ${existing.name}`,
          message: `Assigned by ${req.user!.name}${body.assignReason ? ` — ${body.assignReason}` : ""}`,
          entityType: "LEAD",
          entityId: id,
        });
      }
    }

    if (body.note) {
      patch.notes = [
        ...existing.notes,
        {
          authorId: String(req.user!._id),
          authorName: req.user!.name,
          text: body.note,
          createdAt: new Date().toISOString(),
        },
      ];
    }

    const updated = await repo.update(id, patch);
    await recordAuditLog(req, { action: "lead.updated", targetType: "lead", targetId: id, details: { fields: Object.keys(patch) } });
    res.json({ data: updated });
  } catch (err) {
    next(err);
  }
}

export async function deleteLeadRecord(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const repo = await getLeadsRepository();
    const ok = await repo.deleteById(String(req.params.id));
    if (!ok) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Lead not found" } });
      return;
    }
    await recordAuditLog(req, { action: "lead.deleted", targetType: "lead", targetId: String(req.params.id) });
    res.json({ data: { ok: true } });
  } catch (err) {
    next(err);
  }
}

// ── Lead API Integrations Management ─────────────────────────────────────────
export async function listLeadIntegrations(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = {};
    if (typeof req.query.websiteId === "string" && req.query.websiteId) {
      filter.websiteId = req.query.websiteId;
    }
    const items = await LeadFormIntegration.find(filter).sort({ createdAt: -1 }).lean();
    res.json({
      data: {
        items: items.map((doc) => sanitizeIntegrationDto(doc as unknown as Record<string, unknown>, req)),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function createLeadIntegration(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const body = z.object({
      websiteId: z.string().min(1),
      formName: z.string().min(1).max(150),
      description: z.string().max(500).optional(),
      integrationMode: z.enum(["browser", "server"]).default("browser"),
      allowedOrigins: z.array(z.string()).default([]),
      honeypotField: z.string().max(50).default("_gotcha"),
      rateLimitPerMinute: z.coerce.number().int().min(1).max(500).default(20),
      duplicateWindowMinutes: z.coerce.number().int().min(0).max(1440).default(10),
      defaultDepartment: z.enum(["SALES", "PURCHASE"]).default("SALES"),
      defaultSourceType: z.enum(LEAD_SOURCE_TYPES).default("WEBSITE_FORM"),
      autoAssignTeamId: z.string().optional(),
      autoAssignUserId: z.string().optional(),
      webhookUrl: z.string().url().optional().or(z.literal("")),
      webhookSecret: z.string().optional(),
      fields: z.array(fieldDefSchema).default([
        { label: "Full Name", name: "name", type: "text", required: true, placeholder: "John Smith", maxLength: 150, displayOrder: 0, mapTo: "name" },
        { label: "Email", name: "email", type: "email", required: true, placeholder: "john@example.com", maxLength: 200, displayOrder: 1, mapTo: "email" },
        { label: "Phone", name: "phone", type: "phone", required: false, placeholder: "+1234567890", maxLength: 50, displayOrder: 2, mapTo: "phone" },
        { label: "Company", name: "company", type: "text", required: false, placeholder: "Company Name", maxLength: 200, displayOrder: 3, mapTo: "company" },
        { label: "Message", name: "message", type: "textarea", required: true, placeholder: "How can we help?", maxLength: 5000, displayOrder: 4, mapTo: "message" },
      ]),
    }).parse(req.body ?? {});

    if (body.webhookUrl) assertSafeWebhookUrl(body.webhookUrl);
    if (body.webhookUrl) assertSafeWebhookUrl(body.webhookUrl);
    const site = await Website.findById(body.websiteId).select("domain title").lean();
    if (!site) {
      res.status(404).json({ error: { code: "WEBSITE_NOT_FOUND", message: "Registered website not found" } });
      return;
    }

    const publicFormKey = generatePublicFormKey();
    const privateKeyPlain = body.integrationMode === "server" ? generatePrivateKey() : null;
    const verificationToken = `crm-verify=${randomUUID()}`;

    const created = await LeadFormIntegration.create({
      websiteId: site._id,
      websiteDomain: String(site.domain).toLowerCase(),
      websiteName: String(site.title),
      formName: body.formName,
      description: body.description ?? "",
      publicFormKey,
      integrationMode: body.integrationMode,
      privateKeyHash: privateKeyPlain ? hashSecret(privateKeyPlain) : null,
      hasPrivateKey: Boolean(privateKeyPlain),
      allowedOrigins: body.allowedOrigins.length ? body.allowedOrigins : [String(site.domain)],
      domainVerificationToken: verificationToken,
      honeypotField: body.honeypotField,
      rateLimitPerMinute: body.rateLimitPerMinute,
      duplicateWindowMinutes: body.duplicateWindowMinutes,
      defaultDepartment: body.defaultDepartment,
      defaultSourceType: body.defaultSourceType,
      autoAssignTeamId: body.autoAssignTeamId || null,
      autoAssignUserId: body.autoAssignUserId || null,
      webhookUrl: body.webhookUrl || null,
      webhookSecretEncrypted: body.webhookSecret ? encryptSecret(body.webhookSecret) : null,
      fields: body.fields,
      createdBy: req.user!._id,
    });

    await recordAuditLog(req, {
      action: "lead_integration.created",
      targetType: "lead_integration",
      targetId: String(created._id),
      details: { websiteDomain: site.domain, formName: body.formName, mode: body.integrationMode },
    });

    const dto = sanitizeIntegrationDto(created.toObject() as unknown as Record<string, unknown>, req);
    res.status(201).json({
      data: {
        ...dto,
        // Shown ONCE on creation for server-to-server mode — never stored plaintext!
        ...(privateKeyPlain ? { oneTimePrivateKey: privateKeyPlain } : {}),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function updateLeadIntegration(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = String(req.params.id);
    const body = z.object({
      formName: z.string().min(1).max(150).optional(),
      description: z.string().max(500).optional(),
      isActive: z.boolean().optional(),
      allowedOrigins: z.array(z.string()).optional(),
      honeypotField: z.string().max(50).optional(),
      rateLimitPerMinute: z.coerce.number().int().min(1).max(500).optional(),
      duplicateWindowMinutes: z.coerce.number().int().min(0).max(1440).optional(),
      defaultDepartment: z.enum(["SALES", "PURCHASE"]).optional(),
      webhookUrl: z.string().url().optional().or(z.literal("")),
      webhookSecret: z.string().optional(),
      fields: z.array(fieldDefSchema).optional(),
    }).parse(req.body ?? {});

    if (body.webhookUrl) assertSafeWebhookUrl(body.webhookUrl);
    const patch: Record<string, unknown> = { ...body };
    delete patch.webhookSecret;
    if (body.webhookSecret) patch.webhookSecretEncrypted = encryptSecret(body.webhookSecret);

    const updated = await LeadFormIntegration.findByIdAndUpdate(
      id,
      { $set: patch },
      { returnDocument: "after" },
    ).lean();
    if (!updated) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Integration not found" } });
      return;
    }
    await recordAuditLog(req, { action: "lead_integration.updated", targetType: "lead_integration", targetId: id, details: { fields: Object.keys(patch) } });
    res.json({ data: sanitizeIntegrationDto(updated as unknown as Record<string, unknown>, req) });
  } catch (err) {
    next(err);
  }
}

export async function regenerateIntegrationKey(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = String(req.params.id);
    const existing = await LeadFormIntegration.findById(id);
    if (!existing) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Integration not found" } });
      return;
    }
    existing.publicFormKey = generatePublicFormKey();
    let oneTimePrivateKey: string | null = null;
    if (existing.integrationMode === "server") {
      oneTimePrivateKey = generatePrivateKey();
      existing.privateKeyHash = hashSecret(oneTimePrivateKey);
      existing.hasPrivateKey = true;
    }
    await existing.save();
    await recordAuditLog(req, { action: "lead_integration.key_regenerated", targetType: "lead_integration", targetId: id });
    const dto = sanitizeIntegrationDto(existing.toObject() as unknown as Record<string, unknown>, req);
    res.json({ data: { ...dto, ...(oneTimePrivateKey ? { oneTimePrivateKey } : {}) } });
  } catch (err) {
    next(err);
  }
}

export async function listSubmissionLogs(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = {};
    if (typeof req.query.integrationId === "string" && req.query.integrationId) {
      filter.integrationId = req.query.integrationId;
    }
    if (typeof req.query.result === "string" && req.query.result) {
      filter.result = req.query.result;
    }
    const items = await LeadSubmissionLog.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ data: { items } });
  } catch (err) {
    next(err);
  }
}

export async function listWebhookLogs(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const items = await WebhookDeliveryLog.find({}).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ data: { items } });
  } catch (err) {
    next(err);
  }
}

export async function retryWebhookLog(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const updated = await retryWebhookLogById(String(req.params.id));
    await recordAuditLog(req, {
      action: "webhook.manual_retry",
      targetType: "webhook_log",
      targetId: String(req.params.id),
      details: { status: updated.status, attempts: updated.attempts },
    });
    res.json({ data: updated });
  } catch (err) {
    next(err);
  }
}

function csvCell(val: unknown): string {
  let s = val === null || val === undefined ? "" : String(val);
  // Neutralize CSV formula injection (Excel / Google Sheets)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export async function exportLeadsCsv(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const repo = await getLeadsRepository();
    const user = req.user!;
    let allowedTeamIds: string[] | undefined;
    let onlyAssignedUserId: string | undefined;
    if (user.role === "MEMBER") onlyAssignedUserId = String(user._id);
    else if (user.role === "TEAM_LEADER") {
      const teams = await Team.find({ $or: [{ leaderId: user._id }, { memberIds: user._id }] }).select("_id").lean();
      allowedTeamIds = teams.map((t) => String(t._id));
    }

    const { items } = await repo.list({
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      sourceType: typeof req.query.sourceType === "string" ? req.query.sourceType : undefined,
      websiteId: typeof req.query.websiteId === "string" ? req.query.websiteId : undefined,
      allowedTeamIds,
      onlyAssignedUserId,
      limit: 100,
    });

    const header = [
      "ID", "Name", "Email", "Phone", "Company", "Product", "PartNumber", "Quantity",
      "Status", "Priority", "Source", "WebsiteDomain", "FormName", "UTMSource", "UTMMedium",
      "UTMCampaign", "LandingPageURL", "Duplicate", "SubmittedAt",
    ].join(",");

    const lines = items.map((l) =>
      [
        l.id, l.name, l.email, l.phone, l.company, l.product, l.partNumber, l.quantity,
        l.status, l.priority, l.sourceType, l.websiteDomain, l.formName, l.utmSource,
        l.utmMedium, l.utmCampaign, l.landingPageUrl, l.isDuplicate, l.submittedAt,
      ].map(csvCell).join(","),
    );

    await recordAuditLog(req, { action: "lead.exported", targetType: "lead_export", details: { count: items.length, engine: repo.engine } });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="crm-leads-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send([header, ...lines].join("\n"));
  } catch (err) {
    next(err);
  }
}

export async function bulkAssignLeads(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const body = z.object({
      leadIds: z.array(z.string().min(1)).min(1).max(100),
      assignedTeamId: z.string().nullable().optional(),
      assignedUserId: z.string().nullable().optional(),
      reason: z.string().max(300).optional(),
    }).parse(req.body ?? {});

    let newUserName: string | null = null;
    if (body.assignedUserId) {
      const u = await User.findById(body.assignedUserId).select("name").lean();
      newUserName = u ? String(u.name) : null;
    }

    const repo = await getLeadsRepository();
    let updatedCount = 0;
    for (const id of body.leadIds) {
      const existing = await repo.findById(id);
      if (!existing) continue;
      await repo.update(id, {
        ...(body.assignedTeamId !== undefined ? { assignedTeamId: body.assignedTeamId } : {}),
        ...(body.assignedUserId !== undefined ? { assignedUserId: body.assignedUserId } : {}),
        assignmentHistory: [
          ...existing.assignmentHistory,
          {
            assignedById: String(req.user!._id),
            assignedByName: req.user!.name,
            previousTeamId: existing.assignedTeamId ?? null,
            previousUserId: existing.assignedUserId ?? null,
            newTeamId: body.assignedTeamId ?? existing.assignedTeamId ?? null,
            newUserId: body.assignedUserId ?? existing.assignedUserId ?? null,
            newUserName,
            reason: body.reason ?? "Bulk assignment",
            createdAt: new Date().toISOString(),
          },
        ],
      });
      updatedCount += 1;
    }

    if (body.assignedUserId && updatedCount > 0) {
      await createNotification({
        userId: body.assignedUserId,
        eventType: "LEAD_ASSIGNED",
        title: `${updatedCount} lead(s) assigned`,
        message: `Bulk assigned by ${req.user!.name}`,
        entityType: "LEAD_BATCH",
      });
    }

    await recordAuditLog(req, {
      action: "lead.bulk_assigned",
      targetType: "lead_batch",
      details: { updatedCount, assignedTeamId: body.assignedTeamId ?? null, assignedUserId: body.assignedUserId ?? null },
    });
    res.json({ data: { ok: true, updatedCount } });
  } catch (err) {
    next(err);
  }
}
