import type { NextFunction, Response } from "express";
import { z } from "zod";
import { getLeadsRepository } from "../../database/repositories/leads.repository.ts";
import type { AuthedRequest } from "../../middleware/auth.ts";
import { recordAuditLog } from "../../models/auditLog.model.ts";
import { Email } from "../../models/crm/email.model.ts";
import {
  AutomationExecutionLog,
  AutomationRule,
  Notification,
  NotificationPreference,
} from "../../models/crm/notification.model.ts";

// ── Notifications ─────────────────────────────────────────────────────────────
export async function listNotifications(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const [items, unreadCount] = await Promise.all([
      Notification.find({ userId: req.user!._id }).sort({ createdAt: -1 }).limit(50).lean(),
      Notification.countDocuments({ userId: req.user!._id, isRead: false }),
    ]);
    res.json({ data: { items, unreadCount } });
  } catch (err) {
    next(err);
  }
}

export async function markNotificationRead(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    await Notification.updateOne({ _id: req.params.id, userId: req.user!._id }, { $set: { isRead: true } });
    res.json({ data: { ok: true } });
  } catch (err) {
    next(err);
  }
}

export async function markAllNotificationsRead(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    await Notification.updateMany({ userId: req.user!._id, isRead: false }, { $set: { isRead: true } });
    res.json({ data: { ok: true } });
  } catch (err) {
    next(err);
  }
}

export async function getNotificationPreferences(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const doc = await NotificationPreference.findOne({ userId: req.user!._id }).lean();
    res.json({ data: doc ?? { events: {} } });
  } catch (err) {
    next(err);
  }
}

export async function updateNotificationPreferences(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const body = z.object({ events: z.record(z.string(), z.object({ inApp: z.boolean(), email: z.boolean() })) }).parse(req.body ?? {});
    const doc = await NotificationPreference.findOneAndUpdate(
      { userId: req.user!._id },
      { $set: { events: body.events } },
      { upsert: true, returnDocument: "after" },
    );
    res.json({ data: doc });
  } catch (err) {
    next(err);
  }
}

// ── Automation Rules ──────────────────────────────────────────────────────────
export async function listAutomations(_req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const [rules, logs] = await Promise.all([
      AutomationRule.find({}).sort({ createdAt: -1 }).lean(),
      AutomationExecutionLog.find({}).sort({ executedAt: -1 }).limit(50).lean(),
    ]);
    res.json({ data: { rules, logs } });
  } catch (err) {
    next(err);
  }
}

export async function createAutomation(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const body = z.object({
      name: z.string().min(1).max(150),
      isActive: z.boolean().default(true),
      trigger: z.enum(["NEW_WEBSITE_LEAD", "NEW_LEAD", "LEAD_STATUS_CHANGED", "NEW_EMAIL"]),
      conditions: z.object({
        websiteId: z.string().nullable().optional(),
        department: z.enum(["SALES", "PURCHASE", ""]).optional(),
        statusCode: z.string().nullable().optional(),
      }).default({}),
      actions: z.object({
        assignTeamId: z.string().nullable().optional(),
        assignUserId: z.string().nullable().optional(),
        notifyRole: z.string().nullable().optional(),
        notifyUserId: z.string().nullable().optional(),
        setPriority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT", ""]).optional(),
      }).default({}),
    }).parse(req.body ?? {});

    const rule = await AutomationRule.create({ ...body, createdBy: req.user!._id });
    await recordAuditLog(req, { action: "automation.created", targetType: "automation", targetId: String(rule._id), details: { name: body.name, trigger: body.trigger } });
    res.status(201).json({ data: rule });
  } catch (err) {
    next(err);
  }
}

export async function toggleAutomation(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body ?? {});
    const rule = await AutomationRule.findByIdAndUpdate(req.params.id, { $set: { isActive } }, { returnDocument: "after" });
    if (!rule) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Automation rule not found" } });
      return;
    }
    await recordAuditLog(req, { action: "automation.toggled", targetType: "automation", targetId: String(req.params.id), details: { isActive } });
    res.json({ data: rule });
  } catch (err) {
    next(err);
  }
}

// ── Real Reports & Analytics ──────────────────────────────────────────────────
export async function getCrmReports(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const repo = await getLeadsRepository();
    const { items: leads } = await repo.list({
      from: typeof req.query.from === "string" ? req.query.from : undefined,
      to: typeof req.query.to === "string" ? req.query.to : undefined,
      limit: 100,
    });

    const tally = (fn: (l: (typeof leads)[number]) => string | null | undefined) => {
      const map = new Map<string, number>();
      for (const l of leads) {
        const k = fn(l) || "Unspecified";
        map.set(k, (map.get(k) ?? 0) + 1);
      }
      return Array.from(map.entries())
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count);
    };

    const [emailWorkflowCounts, emailDeliveryCounts] = await Promise.all([
      Email.aggregate([{ $group: { _id: { $ifNull: ["$workflowStatus", "UNREAD"] }, count: { $sum: 1 } } }]),
      Email.aggregate([{ $group: { _id: { $ifNull: ["$replyStatus", "PENDING"] }, count: { $sum: 1 } } }]),
    ]);

    const wonCount = leads.filter((l) => l.status === "WON").length;
    res.json({
      data: {
        leadEngine: repo.engine,
        totalSampledLeads: leads.length,
        conversionRatePct: leads.length ? Number(((wonCount / leads.length) * 100).toFixed(1)) : 0,
        bySource: tally((l) => l.sourceType),
        byWebsite: tally((l) => l.websiteDomain),
        byForm: tally((l) => l.formName),
        byCampaign: tally((l) => l.utmCampaign),
        byStatus: tally((l) => l.status),
        emailByWorkflowStatus: emailWorkflowCounts.map((r) => ({ label: String(r._id), count: Number(r.count) })),
        emailByDeliveryStatus: emailDeliveryCounts.map((r) => ({ label: String(r._id), count: Number(r.count) })),
      },
    });
  } catch (err) {
    next(err);
  }
}
