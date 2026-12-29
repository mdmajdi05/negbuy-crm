import type { NextFunction, Response } from "express";
import { z } from "zod";
import { getMongoStatus } from "../../database/connections/mongodb.ts";
import { getPostgresStatus } from "../../database/connections/postgres.ts";
import { getLeadsRepository } from "../../database/repositories/leads.repository.ts";
import type { AuthedRequest } from "../../middleware/auth.ts";
import { AuditLog, recordAuditLog } from "../../models/auditLog.model.ts";
import { Website } from "../../models/cms/website.model.ts";
import { Email } from "../../models/crm/email.model.ts";
import {
  DashboardPreference,
  FeaturePermissionOverride,
  PermissionChangeLog,
} from "../../models/crm/featurePermission.model.ts";
import { LeadFormIntegration } from "../../models/crm/leadIntegration.model.ts";
import { Task } from "../../models/crm/task.model.ts";
import { Team } from "../../models/crm/team.model.ts";
import { User } from "../../models/user.model.ts";
import { getMailServerConnectionSummary, mailServerHealthz } from "../../services/mailServerClient.ts";
import { DEFAULT_ROLE_FEATURES, FEATURE_CATALOG } from "../../services/seedDefaults.ts";

export async function getEffectiveFeaturesForUser(userId: string, role: string): Promise<string[]> {
  if (role === "SUPER_ADMIN") return FEATURE_CATALOG.map((f) => f.key);
  const set = new Set<string>(DEFAULT_ROLE_FEATURES[role] ?? []);
  const overrides = await FeaturePermissionOverride.find({
    $or: [
      { targetType: "ROLE", targetKey: role },
      { targetType: "USER", targetKey: userId },
    ],
  }).lean();
  for (const ov of overrides) {
    if (ov.targetType === "ROLE") {
      if (ov.granted) set.add(String(ov.featureKey));
      else set.delete(String(ov.featureKey));
    }
  }
  for (const ov of overrides) {
    if (ov.targetType === "USER") {
      if (ov.granted) set.add(String(ov.featureKey));
      else set.delete(String(ov.featureKey));
    }
  }
  return Array.from(set);
}

export async function getPermissionMatrix(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const [overrides, users, history, myEffective] = await Promise.all([
      FeaturePermissionOverride.find({}).lean(),
      User.find({ isActive: true }).select("_id name email role department").sort({ role: 1, name: 1 }).lean(),
      PermissionChangeLog.find({}).sort({ changedAt: -1 }).limit(50).lean(),
      getEffectiveFeaturesForUser(String(req.user!._id), req.user!.role),
    ]);
    res.json({
      data: {
        catalog: FEATURE_CATALOG,
        defaults: DEFAULT_ROLE_FEATURES,
        overrides,
        users: users.map((u) => ({ id: String(u._id), name: u.name, email: u.email, role: u.role, department: u.department })),
        history,
        myEffective,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function setFeatureOverride(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const body = z.object({
      targetType: z.enum(["ROLE", "USER"]),
      targetKey: z.string().min(1),
      featureKey: z.string().min(1),
      granted: z.boolean(),
    }).parse(req.body ?? {});

    // Anti-escalation: non-SUPER_ADMIN cannot grant a feature they do not possess
    if (req.user!.role !== "SUPER_ADMIN") {
      const callerPerms = await getEffectiveFeaturesForUser(String(req.user!._id), req.user!.role);
      if (!callerPerms.includes(body.featureKey)) {
        res.status(403).json({
          error: { code: "ESCALATION_BLOCKED", message: "You cannot grant a permission higher than your own." },
        });
        return;
      }
    }

    const prev = await FeaturePermissionOverride.findOne({
      targetType: body.targetType,
      targetKey: body.targetKey,
      featureKey: body.featureKey,
    }).lean();

    const updated = await FeaturePermissionOverride.findOneAndUpdate(
      { targetType: body.targetType, targetKey: body.targetKey, featureKey: body.featureKey },
      {
        $set: {
          granted: body.granted,
          updatedById: req.user!._id,
          updatedByName: req.user!.name,
        },
      },
      { upsert: true, returnDocument: "after" },
    );

    await PermissionChangeLog.create({
      targetType: body.targetType,
      targetKey: body.targetKey,
      featureKey: body.featureKey,
      previousValue: prev ? Boolean(prev.granted) : null,
      newValue: body.granted,
      changedById: req.user!._id,
      changedByName: req.user!.name,
    });
    await recordAuditLog(req, { action: "permissions.feature_updated", targetType: "permission", targetId: `${body.targetType}:${body.targetKey}`, details: body });

    res.json({ data: updated });
  } catch (err) {
    next(err);
  }
}

export async function resetRoleOverrides(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const body = z.object({ targetType: z.enum(["ROLE", "USER"]), targetKey: z.string().min(1) }).parse(req.body ?? {});
    await FeaturePermissionOverride.deleteMany({ targetType: body.targetType, targetKey: body.targetKey });
    await recordAuditLog(req, { action: "permissions.reset_to_defaults", targetType: "permission", targetId: `${body.targetType}:${body.targetKey}` });
    res.json({ data: { ok: true } });
  } catch (err) {
    next(err);
  }
}

// ── Role-Specific Dashboards (REAL Database Data, Strictly Scoped) ──────────
export async function getRoleDashboard(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const user = req.user!;
    const role = user.role;
    const repo = await getLeadsRepository();
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);

    if (role === "SUPER_ADMIN") {
      const [
        totalLeads, totalEmails, totalWebsites, totalUsers, activeLeaders,
        mongo, postgres, mailConn, integrations, recentAudit, leadsByStatus,
      ] = await Promise.all([
        repo.countAll(),
        Email.countDocuments(),
        Website.countDocuments(),
        User.countDocuments(),
        User.countDocuments({ role: "TEAM_LEADER", isActive: true }),
        getMongoStatus(),
        getPostgresStatus(),
        Promise.resolve(getMailServerConnectionSummary()),
        LeadFormIntegration.find({}).select("formName websiteDomain isActive stats").lean(),
        AuditLog.find({}).sort({ createdAt: -1 }).limit(10).lean(),
        repo.list({ limit: 100 }),
      ]);

      const mailHealthz = mailConn.configured ? await mailServerHealthz() : null;
      const statusCounts: Record<string, number> = {};
      for (const l of leadsByStatus.items) statusCounts[l.status] = (statusCounts[l.status] ?? 0) + 1;

      res.json({
        data: {
          role: "SUPER_ADMIN",
          leadEngine: repo.engine,
          kpis: {
            totalLeads, totalEmails, totalWebsites, totalUsers, activeLeaders,
            activeIntegrations: integrations.filter((i) => i.isActive).length,
            totalIntegrations: integrations.length,
          },
          health: { mongodb: mongo, postgresql: postgres, mailServer: { ...mailConn, healthz: mailHealthz } },
          statusBreakdown: statusCounts,
          integrations,
          recentAudit,
        },
      });
      return;
    }

    if (role === "ADMIN") {
      const [leadsRes, totalEmails, unreadEmails, pendingEmails, repliedEmails, failedEmails, dueToday] =
        await Promise.all([
          repo.list({ limit: 100 }),
          Email.countDocuments(),
          Email.countDocuments({ workflowStatus: "UNREAD" }),
          Email.countDocuments({ workflowStatus: "PENDING_REVIEW" }),
          Email.countDocuments({ replyStatus: "SENT" }),
          Email.countDocuments({ replyStatus: "REJECTED" }),
          Task.countDocuments({ status: { $ne: "DONE" }, dueDate: { $lte: todayEnd.toISOString().slice(0, 10) } }),
        ]);
      const items = leadsRes.items;
      const countBy = (s: string) => items.filter((l) => l.status === s).length;
      res.json({
        data: {
          role: "ADMIN",
          leadEngine: repo.engine,
          kpis: {
            totalLeads: leadsRes.total,
            newLeads: countBy("NEW"),
            underProcess: countBy("UNDER_PROCESS"),
            wonLeads: countBy("WON"),
            lostLeads: countBy("LOST"),
            spamLeads: countBy("SPAM"),
            assignedLeads: items.filter((l) => Boolean(l.assignedUserId || l.assignedTeamId)).length,
            unassignedLeads: items.filter((l) => !l.assignedUserId && !l.assignedTeamId).length,
            totalEmails, unreadEmails, pendingEmails, repliedEmails, failedEmails,
            followUpsDueToday: dueToday,
          },
        },
      });
      return;
    }

    if (role === "TEAM_LEADER") {
      const teams = await Team.find({ leaderId: user._id }).select("_id name memberIds").lean();
      const teamIds = teams.map((t) => String(t._id));
      const [leadsRes, teamEmails, overdueTasks] = await Promise.all([
        repo.list({ allowedTeamIds: teamIds.length ? teamIds : ["__none__"], limit: 100 }),
        Email.countDocuments({ teamId: { $in: teams.map((t) => t._id) } }),
        Task.countDocuments({ teamId: { $in: teams.map((t) => t._id) }, status: { $ne: "DONE" }, dueDate: { $lt: todayStart.toISOString().slice(0, 10) } }),
      ]);
      res.json({
        data: {
          role: "TEAM_LEADER",
          leadEngine: repo.engine,
          kpis: {
            teamCount: teams.length,
            teamLeads: leadsRes.total,
            unassignedTeamLeads: leadsRes.items.filter((l) => !l.assignedUserId).length,
            wonTeamLeads: leadsRes.items.filter((l) => l.status === "WON").length,
            teamEmails,
            overdueTasks,
          },
          recentLeads: leadsRes.items.slice(0, 10),
        },
      });
      return;
    }

    // MEMBER
    const [leadsRes, myEmails, myUnread, myTasks] = await Promise.all([
      repo.list({ onlyAssignedUserId: String(user._id), limit: 100 }),
      Email.countDocuments({ assigneeId: user._id }),
      Email.countDocuments({ assigneeId: user._id, workflowStatus: "UNREAD" }),
      Task.countDocuments({ assigneeId: user._id, status: { $ne: "DONE" } }),
    ]);
    res.json({
      data: {
        role: "MEMBER",
        leadEngine: repo.engine,
        kpis: {
          myLeads: leadsRes.total,
          myNewLeads: leadsRes.items.filter((l) => l.status === "NEW").length,
          myWonLeads: leadsRes.items.filter((l) => l.status === "WON").length,
          myEmails,
          myUnreadEmails: myUnread,
          myOpenTasks: myTasks,
        },
        recentLeads: leadsRes.items.slice(0, 10),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getDashboardPreference(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const pref = await DashboardPreference.findOne({ scopeType: "USER", scopeKey: String(req.user!._id) }).lean();
    res.json({ data: pref ?? { widgets: [], defaultRangeDays: 30 } });
  } catch (err) {
    next(err);
  }
}

export async function saveDashboardPreference(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const body = z.object({
      widgets: z.array(z.object({ id: z.string(), visible: z.boolean(), order: z.number().int().min(0) })),
      defaultRangeDays: z.coerce.number().int().min(1).max(365).default(30),
    }).parse(req.body ?? {});
    const saved = await DashboardPreference.findOneAndUpdate(
      { scopeType: "USER", scopeKey: String(req.user!._id) },
      { $set: body },
      { upsert: true, returnDocument: "after" },
    );
    res.json({ data: saved });
  } catch (err) {
    next(err);
  }
}
