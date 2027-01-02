import type { NextFunction, Response } from "express";
import { getLeadsRepository } from "../../database/repositories/leads.repository.ts";
import type { AuthedRequest } from "../../middleware/auth.ts";
import { recordAuditLog } from "../../models/auditLog.model.ts";
import { Mailbox } from "../../models/cms/mailbox.model.ts";
import { Website } from "../../models/cms/website.model.ts";
import { Lead } from "../../models/crm/lead.model.ts";
import { MailMeta } from "../../models/crm/mailMeta.model.ts";
import { Team } from "../../models/crm/team.model.ts";
import { User } from "../../models/user.model.ts";
import {
  getMailServerConnectionSummary,
  MailServerError,
  mailApiFetch,
  mailServerHealthz,
  mapCrmRoleToMailRole,
  type MailServerActor,
} from "../../services/mailServerClient.ts";

function getActor(req: AuthedRequest): MailServerActor {
  const user = req.user!;
  return {
    id: String(user._id),
    role: mapCrmRoleToMailRole(user.role),
  };
}

function isAdminLike(req: AuthedRequest): boolean {
  return req.user?.role === "SUPER_ADMIN" || req.user?.role === "ADMIN";
}

function handleMailError(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof MailServerError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }
  next(err);
}

function buildQuery(params: Record<string, unknown>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    sp.set(k, String(v));
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

async function getScopedMailboxAddresses(req: AuthedRequest): Promise<Set<string> | null> {
  if (isAdminLike(req)) return null; // null = unrestricted (admin / super_admin)
  const dept = req.user?.department;
  if (!dept) return new Set();
  const rows = await Mailbox.find({ isActive: true, department: dept }).select("address").lean();
  return new Set(rows.map((r) => String(r.address).toLowerCase()));
}

function assertMailboxAllowed(allowed: Set<string> | null, address: string): boolean {
  if (!allowed) return true;
  return allowed.has(address.toLowerCase());
}

// ── Connection & Health ───────────────────────────────────────────────────────
export async function getMailConnectionStatus(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const summary = getMailServerConnectionSummary();
    const healthz = summary.configured ? await mailServerHealthz() : null;
    res.json({
      data: {
        ...summary,
        healthz,
      },
    });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function getMailReadiness(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const summary = getMailServerConnectionSummary();
    if (!summary.configured) {
      res.json({
        data: {
          status: "not_configured",
          externalMailDelivery: "not_verified",
          connection: summary,
          checks: {
            api_connection: {
              status: "not_configured",
              detail: "Set MAIL_API_BASE_URL, MAIL_API_TOKEN, and MAIL_CRM_IDENTITY_SECRET in backend/.env.",
            },
          },
          checkedAt: new Date().toISOString(),
        },
      });
      return;
    }

    const ready = await mailApiFetch<Record<string, unknown>>(
      "/v1/health/ready",
      { method: "GET" },
      getActor(req),
    );
    res.json({
      data: {
        ...ready,
        connection: summary,
      },
    });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

// ── Domains & DNS ─────────────────────────────────────────────────────────────
export async function listMailDomains(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const allowed = await getScopedMailboxAddresses(req);
    const data = await mailApiFetch<{ domains: Array<{ id: string; domain: string; [k: string]: unknown }> }>(
      "/v1/domains",
      { method: "GET" },
      getActor(req),
    );
    if (!allowed) {
      res.json({ data });
      return;
    }
    const allowedDomains = new Set(Array.from(allowed).map((a) => a.split("@")[1]).filter(Boolean));
    res.json({
      data: {
        domains: (data.domains ?? []).filter((d) => allowedDomains.has(String(d.domain).toLowerCase())),
      },
    });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function createMailDomain(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch("/v1/domains", { method: "POST", body: req.body }, getActor(req));
    res.status(201).json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function provisionMailDomain(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(`/v1/domains/${id}/provision`, { method: "POST" }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function getMailDomainDns(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(`/v1/domains/${id}/dns-records`, { method: "GET" }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function addMailDomainDns(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(
      `/v1/domains/${id}/dns-records`,
      { method: "POST", body: req.body },
      getActor(req),
    );
    res.status(201).json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function deleteMailDomainDns(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const recordId = encodeURIComponent(String(req.params.recordId));
    const data = await mailApiFetch(
      `/v1/domains/${id}/dns-records/${recordId}`,
      { method: "DELETE" },
      getActor(req),
    );
    await recordAuditLog(req, {
      action: "mail.dns_record_deleted",
      targetType: "mail_domain",
      targetId: String(req.params.id),
      details: { recordId: String(req.params.recordId) },
    });
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function verifyMailDomainDns(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(`/v1/domains/${id}/verify`, { method: "POST" }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function activateMailDomain(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(`/v1/domains/${id}/activate`, { method: "POST" }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function disableMailDomain(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(
      `/v1/domains/${id}`,
      { method: "PATCH", body: { active: false } },
      getActor(req),
    );
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function getMailDomainReadiness(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(`/v1/domains/${id}/readiness`, { method: "GET" }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

// ── Centralized Amazon SES Settings & Domain-Wise Outbound Routing ────────────
export async function getMailSesSettings(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch("/v1/ses/settings", { method: "GET" }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function saveMailSesSettings(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const body = (req.body ?? {}) as {
      awsRegion?: string;
      smtpUsername?: string;
      smtpPassword?: string;
    };
    const awsRegion = typeof body.awsRegion === "string" ? body.awsRegion.trim() : "";
    const smtpUsername = typeof body.smtpUsername === "string" ? body.smtpUsername.trim() : "";
    const smtpPassword = typeof body.smtpPassword === "string" ? body.smtpPassword : "";
    const data = await mailApiFetch(
      "/v1/ses/settings",
      {
        method: "PUT",
        body: {
          awsRegion,
          ...(smtpUsername ? { smtpUsername } : {}),
          ...(smtpPassword ? { smtpPassword } : {}),
        },
      },
      getActor(req),
    );
    // Audit without ever logging SMTP username or password.
    await recordAuditLog(req, {
      action: "mail.ses_settings_updated",
      targetType: "mail_ses_settings",
      details: {
        awsRegion: awsRegion || null,
        credentialsUpdated: Boolean(smtpUsername && smtpPassword),
      },
    });
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function testMailSesConnection(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch("/v1/ses/test-connection", { method: "POST" }, getActor(req));
    await recordAuditLog(req, {
      action: "mail.ses_connection_tested",
      targetType: "mail_ses_settings",
      details: { ok: true },
    });
    res.json({ data });
  } catch (err) {
    await recordAuditLog(req, {
      action: "mail.ses_connection_tested",
      targetType: "mail_ses_settings",
      details: { ok: false },
    }).catch(() => {});
    handleMailError(err, res, next);
  }
}

export async function saveMailSesAwsCredentials(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const body = (req.body ?? {}) as {
      awsRegion?: string;
      awsAccessKeyId?: string;
      awsSecretAccessKey?: string;
    };
    const awsRegion = typeof body.awsRegion === "string" ? body.awsRegion.trim() : "";
    const awsAccessKeyId = typeof body.awsAccessKeyId === "string" ? body.awsAccessKeyId.trim() : "";
    const awsSecretAccessKey = typeof body.awsSecretAccessKey === "string" ? body.awsSecretAccessKey.trim() : "";
    const data = await mailApiFetch(
      "/v1/ses/aws-credentials",
      {
        method: "PUT",
        body: {
          ...(awsRegion ? { awsRegion } : {}),
          ...(awsAccessKeyId ? { awsAccessKeyId } : {}),
          ...(awsSecretAccessKey ? { awsSecretAccessKey } : {}),
        },
      },
      getActor(req),
    );
    // Audit without ever logging AWS Access Key ID or Secret Access Key.
    await recordAuditLog(req, {
      action: "mail.ses_aws_credentials_updated",
      targetType: "mail_ses_settings",
      details: {
        awsRegion: awsRegion || null,
        credentialsUpdated: Boolean(awsAccessKeyId && awsSecretAccessKey),
      },
    });
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function testMailSesAwsCredentials(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch("/v1/ses/aws-credentials/test", { method: "POST" }, getActor(req));
    await recordAuditLog(req, {
      action: "mail.ses_aws_api_connection_tested",
      targetType: "mail_ses_settings",
      details: { ok: true },
    });
    res.json({ data });
  } catch (err) {
    await recordAuditLog(req, {
      action: "mail.ses_aws_api_connection_tested",
      targetType: "mail_ses_settings",
      details: { ok: false },
    }).catch(() => {});
    handleMailError(err, res, next);
  }
}

export async function deleteMailSesAwsCredentials(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch("/v1/ses/aws-credentials", { method: "DELETE" }, getActor(req));
    await recordAuditLog(req, {
      action: "mail.ses_aws_credentials_deleted",
      targetType: "mail_ses_settings",
      details: { removed: true },
    });
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function getMailDomainSes(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(`/v1/domains/${id}/ses`, { method: "GET" }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function getMailDomainRouting(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(`/v1/domains/${id}/routing`, { method: "GET" }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function setupMailDomainSes(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(`/v1/domains/${id}/ses/setup`, { method: "POST" }, getActor(req));
    await recordAuditLog(req, {
      action: "mail.ses_domain_setup",
      targetType: "mail_domain",
      targetId: String(req.params.id),
    });
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function verifyMailDomainSes(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(`/v1/domains/${id}/ses/verify`, { method: "POST" }, getActor(req));
    await recordAuditLog(req, {
      action: "mail.ses_domain_verified",
      targetType: "mail_domain",
      targetId: String(req.params.id),
    });
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function enableMailDomainSes(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(`/v1/domains/${id}/ses/enable`, { method: "POST" }, getActor(req));
    await recordAuditLog(req, {
      action: "mail.ses_domain_enabled",
      targetType: "mail_domain",
      targetId: String(req.params.id),
    });
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function disableMailDomainSes(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(`/v1/domains/${id}/ses/disable`, { method: "POST" }, getActor(req));
    await recordAuditLog(req, {
      action: "mail.ses_domain_disabled",
      targetType: "mail_domain",
      targetId: String(req.params.id),
    });
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

// ── Mailboxes ─────────────────────────────────────────────────────────────────
export async function listMailMailboxes(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const allowed = await getScopedMailboxAddresses(req);
    if (allowed && allowed.size === 0) {
      res.json({ data: { mailboxes: [] } });
      return;
    }
    const qs = buildQuery({
      domainId: req.query.domainId,
      domain: req.query.domain,
      mailboxes: allowed ? Array.from(allowed).join(",") : undefined,
    });
    const data = await mailApiFetch<{ mailboxes: Array<{ address: string; [k: string]: unknown }> }>(
      `/v1/mailboxes${qs}`,
      { method: "GET" },
      getActor(req),
    );
    if (!allowed) {
      res.json({ data });
      return;
    }
    res.json({
      data: {
        mailboxes: (data.mailboxes ?? []).filter((b) =>
          allowed.has(String(b.address).toLowerCase()),
        ),
      },
    });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

function normalizeDomain(raw: string): string {
  return raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
}

function inferDepartment(address: string, fallback: "SALES" | "PURCHASE" = "SALES"): "SALES" | "PURCHASE" {
  const local = (address.split("@")[0] ?? "").toLowerCase();
  if (local.includes("purchase") || local.includes("procure") || local.includes("vendor") || local.includes("buy")) {
    return "PURCHASE";
  }
  if (local.includes("sales") || local.includes("rfq") || local.includes("quote")) {
    return "SALES";
  }
  return fallback;
}

/**
 * Safe one-way additive synchronization from Mail Server PostgreSQL mailboxes into CRM MongoDB Mailbox records.
 * NEVER deletes mailboxes or emails, and NEVER overwrites existing CRM department assignments.
 */
export async function syncMailboxesWithCrm(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const defaultDeptRaw = String((req.body as { defaultDepartment?: string } | undefined)?.defaultDepartment ?? "SALES").toUpperCase();
    const defaultDepartment: "SALES" | "PURCHASE" = defaultDeptRaw === "PURCHASE" ? "PURCHASE" : "SALES";

    const mailData = await mailApiFetch<{
      mailboxes: Array<{ address: string; active: boolean; domain?: string; display_name?: string | null }>;
    }>("/v1/mailboxes", { method: "GET" }, getActor(req));

    const [websites, crmMailboxes] = await Promise.all([
      Website.find({}).select("_id domain isActive").lean(),
      Mailbox.find({}).select("_id address websiteId department isActive").lean(),
    ]);

    const websiteByDomain = new Map<string, { _id: unknown; domain: string }>();
    for (const w of websites) {
      websiteByDomain.set(normalizeDomain(String(w.domain)), { _id: w._id, domain: String(w.domain) });
    }

    const crmByAddress = new Map<string, { _id: unknown; address: string; isActive: boolean; department: string }>();
    for (const mb of crmMailboxes) {
      crmByAddress.set(String(mb.address).toLowerCase(), {
        _id: mb._id,
        address: String(mb.address).toLowerCase(),
        isActive: Boolean(mb.isActive),
        department: String(mb.department ?? "SALES"),
      });
    }

    const createdInCrm: Array<{ address: string; domain: string; department: string }> = [];
    const alreadyMatched: Array<{ address: string; activeMismatch: boolean }> = [];
    const skippedNoMatchingWebsite: Array<{ address: string; domain: string }> = [];
    const seenAddresses = new Set<string>();

    for (const msBox of mailData.mailboxes ?? []) {
      const address = String(msBox.address ?? "").trim().toLowerCase();
      if (!address.includes("@")) continue;
      seenAddresses.add(address);

      const domain = normalizeDomain(msBox.domain || address.split("@")[1] || "");
      const existing = crmByAddress.get(address);
      if (existing) {
        alreadyMatched.push({
          address,
          activeMismatch: existing.isActive !== Boolean(msBox.active),
        });
        continue;
      }

      const site = websiteByDomain.get(domain);
      if (!site) {
        skippedNoMatchingWebsite.push({ address, domain });
        continue;
      }

      const dept = inferDepartment(address, defaultDepartment);
      await Mailbox.create({
        websiteId: site._id,
        address,
        department: dept,
        isActive: Boolean(msBox.active),
      });
      createdInCrm.push({ address, domain: site.domain, department: dept });
    }

    const crmOnlyMailboxes = Array.from(crmByAddress.keys()).filter((addr) => !seenAddresses.has(addr));
    const activeMismatchCount = alreadyMatched.filter((m) => m.activeMismatch).length;

    await recordAuditLog(req, {
      action: "mail.mailboxes_synced",
      targetType: "mail_mailbox_sync",
      details: {
        createdInCrmCount: createdInCrm.length,
        alreadyMatchedCount: alreadyMatched.length,
        skippedNoMatchingWebsiteCount: skippedNoMatchingWebsite.length,
        crmOnlyCount: crmOnlyMailboxes.length,
        activeMismatchCount,
      },
    });

    res.json({
      data: {
        createdInCrm,
        alreadyMatchedCount: alreadyMatched.length,
        skippedNoMatchingWebsite,
        crmOnlyMailboxes,
        activeMismatchCount,
        note: "Additive sync only: no mailboxes or emails were deleted, and existing CRM department assignments were preserved.",
      },
    });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function listDomainMailMailboxes(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(`/v1/domains/${id}/mailboxes`, { method: "GET" }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function createMailMailbox(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch("/v1/mailboxes", { method: "POST", body: req.body }, getActor(req));
    res.status(201).json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function updateMailMailbox(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(`/v1/mailboxes/${id}`, { method: "PATCH", body: req.body }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

// ── Messages (Unified Inbox, Spam, Sent, Compose, Reply, Forward) ────────────
export async function listMailMessages(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const allowed = await getScopedMailboxAddresses(req);
    const requestedMailbox = typeof req.query.mailbox === "string" ? req.query.mailbox.trim().toLowerCase() : "";
    if (allowed && allowed.size === 0) {
      res.json({ data: { messages: [], nextBefore: null } });
      return;
    }
    if (allowed && requestedMailbox && !allowed.has(requestedMailbox)) {
      res.status(403).json({
        error: { code: "FORBIDDEN", message: "You do not have access to this mailbox" },
      });
      return;
    }

    const qs = buildQuery({
      domainId: req.query.domainId,
      mailboxId: req.query.mailboxId,
      mailbox: requestedMailbox || undefined,
      // Pass allowed mailbox list to Mail Server so filtering occurs in SQL BEFORE pagination.
      mailboxes: allowed ? Array.from(allowed).join(",") : undefined,
      folder: req.query.folder ?? "inbox",
      limit: req.query.limit ?? 50,
      before: req.query.before,
      search: req.query.search,
    });
    const data = await mailApiFetch<{
      messages: Array<{ mailbox_address?: string; [k: string]: unknown }>;
      nextBefore: string | null;
    }>(`/v1/messages${qs}`, { method: "GET" }, getActor(req));

    if (!allowed) {
      res.json({ data });
      return;
    }
    res.json({
      data: {
        messages: (data.messages ?? []).filter((m) =>
          allowed.has(String(m.mailbox_address ?? "").toLowerCase()),
        ),
        nextBefore: data.nextBefore ?? null,
      },
    });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function getMailMessage(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const allowed = await getScopedMailboxAddresses(req);
    const data = await mailApiFetch<{ mailbox_address?: string; [k: string]: unknown }>(
      `/v1/messages/${id}`,
      { method: "GET" },
      getActor(req),
    );
    if (!assertMailboxAllowed(allowed, String(data.mailbox_address ?? ""))) {
      res.status(403).json({
        error: { code: "FORBIDDEN", message: "You do not have access to this message" },
      });
      return;
    }
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

// ── CRM Overlay Metadata & Idempotent Email-to-Lead Conversion ───────────────
export async function getMailMessageMetaMap(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const rawIds = typeof req.query.ids === "string" ? req.query.ids : "";
    const ids = Array.from(
      new Set(
        rawIds
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ).slice(0, 100);
    if (ids.length === 0) {
      res.json({ data: { meta: {} } });
      return;
    }

    const allowed = await getScopedMailboxAddresses(req);
    const filter: Record<string, unknown> = { mailMessageId: { $in: ids } };
    if (allowed) {
      if (allowed.size === 0) {
        res.json({ data: { meta: {} } });
        return;
      }
      filter.mailboxAddress = { $in: Array.from(allowed) };
    }

    const rows = await MailMeta.find(filter).lean();
    const userIds = Array.from(new Set(rows.map((r) => r.assignedUserId).filter(Boolean))) as string[];
    const teamIds = Array.from(new Set(rows.map((r) => r.assignedTeamId).filter(Boolean))) as string[];
    const [users, teams] = await Promise.all([
      userIds.length ? User.find({ _id: { $in: userIds } }).select("name").lean() : Promise.resolve([]),
      teamIds.length ? Team.find({ _id: { $in: teamIds } }).select("name").lean() : Promise.resolve([]),
    ]);
    const userMap = new Map(users.map((u) => [String(u._id), String(u.name)]));
    const teamMap = new Map(teams.map((t) => [String(t._id), String(t.name)]));

    const meta: Record<string, unknown> = {};
    for (const r of rows) {
      meta[String(r.mailMessageId)] = {
        mailMessageId: String(r.mailMessageId),
        mailboxAddress: String(r.mailboxAddress),
        domain: String(r.domain),
        department: r.department ?? null,
        assignedTeamId: r.assignedTeamId ?? null,
        assignedTeamName: r.assignedTeamId ? (teamMap.get(String(r.assignedTeamId)) ?? null) : null,
        assignedUserId: r.assignedUserId ?? null,
        assignedUserName: r.assignedUserId ? (userMap.get(String(r.assignedUserId)) ?? null) : null,
        convertedLeadId: r.convertedLeadId ?? null,
      };
    }
    res.json({ data: { meta } });
  } catch (err) {
    next(err);
  }
}

export async function updateMailMessageCrmMeta(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    if (req.user?.role === "MEMBER") {
      res.status(403).json({
        error: { code: "FORBIDDEN", message: "Members cannot assign or reassign emails" },
      });
      return;
    }

    const rawId = String(req.params.id);
    const id = encodeURIComponent(rawId);
    const allowed = await getScopedMailboxAddresses(req);
    const existing = await mailApiFetch<{ mailbox_address?: string; domain?: string }>(
      `/v1/messages/${id}`,
      { method: "GET" },
      getActor(req),
    );
    const mailboxAddress = String(existing.mailbox_address ?? "").toLowerCase();
    const domain = String(existing.domain ?? mailboxAddress.split("@")[1] ?? "").toLowerCase();
    if (!assertMailboxAllowed(allowed, mailboxAddress)) {
      res.status(403).json({
        error: { code: "FORBIDDEN", message: "You do not have access to this message" },
      });
      return;
    }

    const body = (req.body ?? {}) as {
      assignedTeamId?: string | null;
      assignedUserId?: string | null;
      department?: "SALES" | "PURCHASE" | null;
    };

    if (req.user?.role === "TEAM_LEADER") {
      const ledTeams = await Team.find({ leaderId: req.user._id }).select("_id memberIds").lean();
      const allowedTeamIds = new Set(ledTeams.map((t) => String(t._id)));
      const allowedUserIds = new Set<string>([String(req.user._id)]);
      for (const t of ledTeams) {
        for (const mId of (t.memberIds as unknown[]) ?? []) allowedUserIds.add(String(mId));
      }
      if (body.assignedTeamId && !allowedTeamIds.has(String(body.assignedTeamId))) {
        res.status(403).json({
          error: { code: "FORBIDDEN", message: "You can only assign emails to teams you lead" },
        });
        return;
      }
      if (body.assignedUserId && !allowedUserIds.has(String(body.assignedUserId))) {
        res.status(403).json({
          error: { code: "FORBIDDEN", message: "You can only assign emails to members of your team" },
        });
        return;
      }
    }

    const setFields: Record<string, unknown> = {
      mailboxAddress,
      domain,
      updatedBy: String(req.user?._id ?? ""),
    };
    if (body.assignedTeamId !== undefined) setFields.assignedTeamId = body.assignedTeamId || null;
    if (body.assignedUserId !== undefined) setFields.assignedUserId = body.assignedUserId || null;
    if (body.department !== undefined) setFields.department = body.department || null;

    const updated = await MailMeta.findOneAndUpdate(
      { mailMessageId: rawId },
      {
        $set: setFields,
        $push: {
          assignmentHistory: {
            assignedById: String(req.user?._id ?? ""),
            assignedByName: String(req.user?.name ?? "Admin"),
            assignedToTeamId: body.assignedTeamId ?? null,
            assignedToUserId: body.assignedUserId ?? null,
            department: body.department ?? null,
            createdAt: new Date(),
          },
        },
      },
      { upsert: true, returnDocument: "after" },
    ).lean();

    await recordAuditLog(req, {
      action: "mail.crm_meta_updated",
      targetType: "mail_message",
      targetId: rawId,
      details: {
        assignedTeamId: body.assignedTeamId ?? null,
        assignedUserId: body.assignedUserId ?? null,
        department: body.department ?? null,
      },
    });

    res.json({ data: updated });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

/**
 * Idempotently converts a Mail Server email into a CRM Lead.
 * Stores stable submissionId = `mail:${mailMessageId}` so repeated conversions never duplicate leads.
 * Does NOT duplicate the raw email or attachments in MongoDB.
 */
export async function convertMailMessageToLead(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const rawId = String(req.params.id);
    const id = encodeURIComponent(rawId);
    const allowed = await getScopedMailboxAddresses(req);
    const msg = await mailApiFetch<{
      id?: string;
      mailbox_address?: string;
      domain?: string;
      from_addr?: string | null;
      from_name?: string | null;
      subject?: string | null;
      text_body?: string | null;
      snippet?: string | null;
      received_at?: string;
    }>(`/v1/messages/${id}`, { method: "GET" }, getActor(req));

    const mailboxAddress = String(msg.mailbox_address ?? "").toLowerCase();
    const domain = String(msg.domain ?? mailboxAddress.split("@")[1] ?? "").toLowerCase();
    if (!assertMailboxAllowed(allowed, mailboxAddress)) {
      res.status(403).json({
        error: { code: "FORBIDDEN", message: "You do not have access to this message" },
      });
      return;
    }

    const senderEmail = String(msg.from_addr ?? "").trim().toLowerCase();
    if (!senderEmail || !senderEmail.includes("@")) {
      res.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Message has no valid sender email address" },
      });
      return;
    }

    const repo = await getLeadsRepository();
    const submissionKey = `mail:${rawId}`;

    // 1. Check existing MailMeta mapping first (idempotent)
    const existingMeta = await MailMeta.findOne({ mailMessageId: rawId }).lean();
    if (existingMeta?.convertedLeadId) {
      const existingLead = await repo.findById(String(existingMeta.convertedLeadId));
      if (existingLead) {
        res.json({ data: { lead: existingLead, alreadyConverted: true, engine: repo.engine } });
        return;
      }
    }

    // 2. Fallback check by stable submissionId in Lead collection (handles concurrent/retry calls)
    const existingBySubmission = await Lead.findOne({ submissionId: submissionKey }).lean();
    if (existingBySubmission) {
      const leadId = String(existingBySubmission._id);
      await MailMeta.findOneAndUpdate(
        { mailMessageId: rawId },
        { $set: { mailboxAddress, domain, convertedLeadId: leadId, updatedBy: String(req.user?._id ?? "") } },
        { upsert: true },
      );
      const existingLead = await repo.findById(leadId);
      res.json({ data: { lead: existingLead ?? existingBySubmission, alreadyConverted: true, engine: repo.engine } });
      return;
    }

    const site = await Website.findOne({
      domain: { $regex: new RegExp(`^(www\\.)?${domain.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
    })
      .select("_id domain name salesTeamId salesLeaderId purchaseTeamId purchaseLeaderId")
      .lean();

    const body = (req.body ?? {}) as {
      department?: "SALES" | "PURCHASE";
      priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
      assignedTeamId?: string | null;
      assignedUserId?: string | null;
    };
    const inferredDept: "SALES" | "PURCHASE" =
      body.department === "PURCHASE"
        ? "PURCHASE"
        : body.department === "SALES"
          ? "SALES"
          : mailboxAddress.startsWith("purchase") || mailboxAddress.startsWith("procure")
            ? "PURCHASE"
            : "SALES";

    const canSpecifyAssignee =
      req.user?.role === "SUPER_ADMIN" ||
      req.user?.role === "ADMIN" ||
      req.user?.role === "TEAM_LEADER";
    let requestedTeamId = canSpecifyAssignee ? body.assignedTeamId : undefined;
    let requestedUserId = canSpecifyAssignee ? body.assignedUserId : undefined;

    if (req.user?.role === "TEAM_LEADER" && (requestedTeamId || requestedUserId)) {
      const ledTeams = await Team.find({ leaderId: req.user._id }).select("_id memberIds").lean();
      const allowedTeamIds = new Set(ledTeams.map((t) => String(t._id)));
      const allowedUserIds = new Set<string>([String(req.user._id)]);
      for (const t of ledTeams) {
        for (const mId of (t.memberIds as unknown[]) ?? []) allowedUserIds.add(String(mId));
      }
      if (requestedTeamId && !allowedTeamIds.has(String(requestedTeamId))) requestedTeamId = undefined;
      if (requestedUserId && !allowedUserIds.has(String(requestedUserId))) requestedUserId = undefined;
    }

    const assignedTeamId =
      requestedTeamId ??
      (existingMeta?.assignedTeamId ? String(existingMeta.assignedTeamId) : null) ??
      (inferredDept === "PURCHASE"
        ? (site?.purchaseTeamId ? String(site.purchaseTeamId) : null)
        : (site?.salesTeamId ? String(site.salesTeamId) : null));
    const assignedUserId =
      requestedUserId ??
      (req.user?.role === "MEMBER" ? String(req.user._id) : null) ??
      (existingMeta?.assignedUserId ? String(existingMeta.assignedUserId) : null) ??
      (inferredDept === "PURCHASE"
        ? (site?.purchaseLeaderId ? String(site.purchaseLeaderId) : null)
        : (site?.salesLeaderId ? String(site.salesLeaderId) : null));

    const contactName = String(msg.from_name || senderEmail.split("@")[0] || senderEmail).trim();
    const subject = String(msg.subject ?? "(No subject)").trim();
    const messageBody = String(msg.text_body ?? msg.snippet ?? "").slice(0, 10_000);
    const receivedAt = msg.received_at && !Number.isNaN(new Date(msg.received_at).getTime())
      ? msg.received_at
      : new Date().toISOString();

    let created;
    try {
      created = await repo.create({
        name: contactName,
        email: senderEmail,
        subject,
        message: messageBody,
        status: "NEW",
        priority: body.priority ?? "MEDIUM",
        department: inferredDept,
        sourceType: "EMAIL_ENQUIRY",
        websiteId: site ? String(site._id) : null,
        websiteDomain: domain || null,
        websiteName: site ? String(site.name ?? site.domain) : domain || null,
        formName: mailboxAddress || "Email Inbox",
        submissionId: submissionKey,
        assignedTeamId,
        assignedUserId,
        customFields: {
          mailMessageId: rawId,
          sourceMailbox: mailboxAddress,
          sourceDomain: domain,
        },
        firstTouch: {
          sourceType: "EMAIL_ENQUIRY",
          websiteDomain: domain || null,
          formName: mailboxAddress || null,
          capturedAt: receivedAt,
        },
        lastTouch: {
          sourceType: "EMAIL_ENQUIRY",
          websiteDomain: domain || null,
          formName: mailboxAddress || null,
          capturedAt: receivedAt,
        },
        submittedAt: receivedAt,
        statusHistory: [
          {
            previousStatus: null,
            newStatus: "NEW",
            changedById: String(req.user?._id ?? ""),
            changedByName: String(req.user?.name ?? "Agent"),
            reason: `Converted from email received in ${mailboxAddress}`,
            source: "manual",
            changedAt: new Date().toISOString(),
          },
        ],
      });
    } catch (createErr) {
      const code = (createErr as { code?: number | string })?.code;
      if (code === 11000 || code === "23505") {
        const winner = await Lead.findOne({ submissionId: submissionKey }).lean();
        if (winner) {
          const winnerId = String(winner._id);
          await MailMeta.findOneAndUpdate(
            { mailMessageId: rawId },
            { $set: { mailboxAddress, domain, convertedLeadId: winnerId, updatedBy: String(req.user?._id ?? "") } },
            { upsert: true },
          );
          res.json({ data: { lead: winner, alreadyConverted: true, engine: repo.engine } });
          return;
        }
      }
      throw createErr;
    }

    await MailMeta.findOneAndUpdate(
      { mailMessageId: rawId },
      {
        $set: {
          mailboxAddress,
          domain,
          department: inferredDept,
          assignedTeamId,
          assignedUserId,
          convertedLeadId: created.id,
          updatedBy: String(req.user?._id ?? ""),
        },
      },
      { upsert: true },
    );

    await recordAuditLog(req, {
      action: "mail.converted_to_lead",
      targetType: "lead",
      targetId: created.id,
      details: {
        mailMessageId: rawId,
        mailboxAddress,
        domain,
        engine: repo.engine,
      },
    });

    res.status(201).json({ data: { lead: created, alreadyConverted: false, engine: repo.engine } });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function updateMailMessage(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const allowed = await getScopedMailboxAddresses(req);
    if (allowed) {
      const existing = await mailApiFetch<{ mailbox_address?: string }>(
        `/v1/messages/${id}`,
        { method: "GET" },
        getActor(req),
      );
      if (!assertMailboxAllowed(allowed, String(existing.mailbox_address ?? ""))) {
        res.status(403).json({
          error: { code: "FORBIDDEN", message: "You do not have access to this message" },
        });
        return;
      }
    }
    const data = await mailApiFetch(`/v1/messages/${id}`, { method: "PATCH", body: req.body }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function sendMailMessage(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const allowed = await getScopedMailboxAddresses(req);
    const from = String((req.body as { from?: string } | undefined)?.from ?? "").toLowerCase();
    if (allowed && (!from || !allowed.has(from))) {
      res.status(403).json({
        error: { code: "FORBIDDEN", message: "You do not have permission to send from this mailbox" },
      });
      return;
    }
    const data = await mailApiFetch("/v1/send", { method: "POST", body: req.body }, getActor(req));
    res.status(201).json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function replyMailMessage(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const allowed = await getScopedMailboxAddresses(req);
    if (allowed) {
      const existing = await mailApiFetch<{ mailbox_address?: string }>(
        `/v1/messages/${id}`,
        { method: "GET" },
        getActor(req),
      );
      if (!assertMailboxAllowed(allowed, String(existing.mailbox_address ?? ""))) {
        res.status(403).json({
          error: { code: "FORBIDDEN", message: "You do not have permission to reply to this message" },
        });
        return;
      }
    }
    const data = await mailApiFetch(
      `/v1/messages/${id}/reply`,
      { method: "POST", body: req.body },
      getActor(req),
    );
    res.status(201).json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function forwardMailMessage(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const allowed = await getScopedMailboxAddresses(req);
    const from = String((req.body as { from?: string } | undefined)?.from ?? "").toLowerCase();
    if (allowed) {
      if (!from || !allowed.has(from)) {
        res.status(403).json({
          error: { code: "FORBIDDEN", message: "You do not have permission to forward from this mailbox" },
        });
        return;
      }
      const existing = await mailApiFetch<{ mailbox_address?: string }>(
        `/v1/messages/${id}`,
        { method: "GET" },
        getActor(req),
      );
      if (!assertMailboxAllowed(allowed, String(existing.mailbox_address ?? ""))) {
        res.status(403).json({
          error: { code: "FORBIDDEN", message: "You do not have access to this message" },
        });
        return;
      }
    }
    const data = await mailApiFetch(
      `/v1/messages/${id}/forward`,
      { method: "POST", body: req.body },
      getActor(req),
    );
    res.status(201).json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

// ── Retention, Protected Senders, Deleted, Cleanup, Purge, Audit ─────────────
export async function getMailRetention(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch("/v1/retention", { method: "GET" }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function updateMailRetention(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch("/v1/retention", { method: "PATCH", body: req.body }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function listMailProtectedSenders(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch("/v1/protected-senders", { method: "GET" }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function addMailProtectedSender(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch(
      "/v1/protected-senders",
      { method: "POST", body: req.body },
      getActor(req),
    );
    res.status(201).json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function removeMailProtectedSender(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(`/v1/protected-senders/${id}`, { method: "DELETE" }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function listMailDeletedMessages(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const qs = buildQuery({
      limit: req.query.limit ?? 50,
      before: req.query.before,
      search: req.query.search,
    });
    const data = await mailApiFetch(`/v1/deleted-messages${qs}`, { method: "GET" }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function restoreMailDeletedMessage(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(
      `/v1/deleted-messages/${id}/restore`,
      { method: "POST" },
      getActor(req),
    );
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function previewMailCleanup(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch(
      "/v1/cleanup/preview",
      { method: "POST", body: req.body },
      getActor(req),
    );
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function executeMailCleanup(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch(
      "/v1/cleanup/execute",
      { method: "POST", body: req.body },
      getActor(req),
    );
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function previewMailPurge(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch(
      "/v1/purge/preview",
      { method: "POST", body: req.body },
      getActor(req),
    );
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function executeMailPurge(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch(
      "/v1/purge/execute",
      { method: "POST", body: req.body },
      getActor(req),
    );
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function listMailAuditLogs(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const qs = buildQuery({
      limit: req.query.limit ?? 50,
      beforeId: req.query.beforeId,
    });
    const data = await mailApiFetch(`/v1/audit-logs${qs}`, { method: "GET" }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

// ── End-to-End Test Workflows ─────────────────────────────────────────────────
export async function startMailInboundTest(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch("/v1/test/inbound", { method: "POST", body: req.body }, getActor(req));
    res.status(201).json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function startMailOutboundTest(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch("/v1/test/outbound", { method: "POST", body: req.body }, getActor(req));
    res.status(201).json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function startMailReplyTest(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const data = await mailApiFetch("/v1/test/reply", { method: "POST", body: req.body }, getActor(req));
    res.status(201).json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}

export async function getMailTestRun(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = encodeURIComponent(String(req.params.id));
    const data = await mailApiFetch(`/v1/test/runs/${id}`, { method: "GET" }, getActor(req));
    res.json({ data });
  } catch (err) {
    handleMailError(err, res, next);
  }
}
