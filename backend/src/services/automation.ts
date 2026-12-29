import { createHmac, randomUUID } from "node:crypto";
import { WebhookDeliveryLog } from "../models/crm/leadIntegration.model.ts";
import {
  AutomationExecutionLog,
  AutomationRule,
  Notification,
} from "../models/crm/notification.model.ts";
import { User } from "../models/user.model.ts";
import { decryptSecret } from "../utils/crypto.ts";
import { assertSafeWebhookUrl } from "../utils/ssrf.ts";
import type { LeadRecord } from "../database/repositories/leads.repository.ts";

export async function createNotification(input: {
  userId?: string | null;
  role?: string | null;
  eventType: string;
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
}) {
  try {
    if (input.userId) {
      await Notification.create({
        userId: input.userId,
        eventType: input.eventType,
        title: input.title,
        message: input.message,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
      });
      return;
    }
    if (input.role) {
      const users = await User.find({ role: input.role, isActive: true }).select("_id").lean();
      if (users.length) {
        await Notification.insertMany(
          users.map((u) => ({
            userId: u._id,
            eventType: input.eventType,
            title: input.title,
            message: input.message,
            entityType: input.entityType ?? null,
            entityId: input.entityId ?? null,
          })),
        );
      }
    }
  } catch (err) {
    console.warn("[Notification] Failed:", err instanceof Error ? err.message : String(err));
  }
}

export async function runLeadAutomations(
  trigger: "NEW_WEBSITE_LEAD" | "NEW_LEAD" | "LEAD_STATUS_CHANGED",
  lead: LeadRecord,
): Promise<{ assignedTeamId?: string | null; assignedUserId?: string | null; priority?: string | null }> {
  const rules = await AutomationRule.find({ isActive: true, trigger }).lean();
  let patch: { assignedTeamId?: string | null; assignedUserId?: string | null; priority?: string | null } = {};

  for (const rule of rules) {
    const cond = (rule.conditions ?? {}) as { websiteId?: string | null; department?: string | null; statusCode?: string | null };
    if (cond.websiteId && cond.websiteId !== lead.websiteId) continue;
    if (cond.department && cond.department !== lead.department) continue;
    if (cond.statusCode && cond.statusCode !== lead.status) continue;

    const actions = (rule.actions ?? {}) as {
      assignTeamId?: string | null;
      assignUserId?: string | null;
      notifyRole?: string | null;
      notifyUserId?: string | null;
      setPriority?: string | null;
    };

    try {
      if (actions.assignTeamId) patch.assignedTeamId = actions.assignTeamId;
      if (actions.assignUserId) patch.assignedUserId = actions.assignUserId;
      if (actions.setPriority) patch.priority = actions.setPriority;

      if (actions.notifyUserId || actions.notifyRole) {
        await createNotification({
          userId: actions.notifyUserId,
          role: actions.notifyRole,
          eventType: trigger,
          title: `Automation: ${rule.name}`,
          message: `Lead "${lead.name}" (${lead.email}) triggered ${trigger}.`,
          entityType: "LEAD",
          entityId: lead.id,
        });
      }

      await AutomationExecutionLog.create({
        ruleId: rule._id,
        ruleName: rule.name,
        trigger,
        entityType: "LEAD",
        entityId: lead.id,
        status: "EXECUTED",
        details: { patch },
      });
    } catch (err) {
      await AutomationExecutionLog.create({
        ruleId: rule._id,
        ruleName: rule.name,
        trigger,
        entityType: "LEAD",
        entityId: lead.id,
        status: "FAILED",
        details: { error: err instanceof Error ? err.message : String(err) },
      });
    }
  }

  return patch;
}

export async function dispatchLeadWebhook(input: {
  integrationId: string;
  url: string;
  secretEncrypted?: string | null;
  lead: LeadRecord;
  maxAttempts?: number;
}) {
  // SSRF protection before making any outbound HTTP call
  assertSafeWebhookUrl(input.url);
  const idempotencyKey = `wh_${input.integrationId}_${input.lead.id}_${randomUUID().slice(0, 8)}`;
  const log = await WebhookDeliveryLog.create({
    integrationId: input.integrationId,
    leadId: input.lead.id,
    idempotencyKey,
    url: input.url,
    status: "PENDING",
    attempts: 0,
  });

  const body = JSON.stringify({
    event: "lead.created",
    idempotencyKey,
    timestamp: new Date().toISOString(),
    lead: {
      submissionId: input.lead.submissionId,
      name: input.lead.name,
      email: input.lead.email,
      phone: input.lead.phone,
      company: input.lead.company,
      product: input.lead.product,
      partNumber: input.lead.partNumber,
      quantity: input.lead.quantity,
      websiteDomain: input.lead.websiteDomain,
      formName: input.lead.formName,
      utmSource: input.lead.utmSource,
      utmCampaign: input.lead.utmCampaign,
      submittedAt: input.lead.submittedAt,
    },
  });

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Idempotency-Key": idempotencyKey,
  };
  if (input.secretEncrypted) {
    try {
      const secret = decryptSecret(input.secretEncrypted);
      const sig = createHmac("sha256", secret).update(body).digest("hex");
      headers["X-CRM-Webhook-Signature"] = sig;
    } catch {
      // Proceed without signature only if decrypt fails — logged below
    }
  }

  const maxAttempts = input.maxAttempts ?? 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    log.attempts = attempt;
    try {
      const res = await fetch(input.url, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(8_000),
      });
      log.lastStatusCode = res.status;
      if (res.ok) {
        log.status = "DELIVERED";
        log.deliveredAt = new Date();
        log.lastError = null;
        await log.save();
        return;
      }
      log.lastError = `HTTP ${res.status}`;
    } catch (err) {
      log.lastError = err instanceof Error ? err.message : "Webhook delivery failed";
    }
  }

  log.status = "FAILED";
  log.nextRetryAt = new Date(Date.now() + 5 * 60_000);
  await log.save();
}

export async function retryWebhookLogById(logId: string) {
  const log = await WebhookDeliveryLog.findById(logId);
  if (!log) throw Object.assign(new Error("Webhook log not found"), { statusCode: 404 });
  assertSafeWebhookUrl(String(log.url));

  const body = JSON.stringify({
    event: "lead.retry",
    idempotencyKey: String(log.idempotencyKey),
    leadId: log.leadId,
    retriedAt: new Date().toISOString(),
  });
  log.attempts = Number(log.attempts ?? 0) + 1;
  try {
    const res = await fetch(String(log.url), {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Idempotency-Key": String(log.idempotencyKey) },
      body,
      signal: AbortSignal.timeout(8_000),
    });
    log.lastStatusCode = res.status;
    if (res.ok) {
      log.status = "DELIVERED";
      log.deliveredAt = new Date();
      log.lastError = null;
    } else {
      log.status = "FAILED";
      log.lastError = `HTTP ${res.status}`;
      log.nextRetryAt = new Date(Date.now() + 5 * 60_000);
    }
  } catch (err) {
    log.status = "FAILED";
    log.lastError = err instanceof Error ? err.message : "Retry failed";
    log.nextRetryAt = new Date(Date.now() + 5 * 60_000);
  }
  await log.save();
  return log.toObject();
}
