import type { Response } from "express";
import type { AuthedRequest } from "../../middleware/auth.ts";
import { recordAuditLog } from "../../models/auditLog.model.ts";
import { Mailbox, Website } from "../../models/cms/cms.model.ts";
import { Email } from "../../models/crm/email.model.ts";
import { Task } from "../../models/crm/task.model.ts";
import { Team } from "../../models/crm/team.model.ts";
import { User } from "../../models/user.model.ts";
import { toDtoList } from "../../utils/paginate.ts";

export async function listCrmWebsites(_req: AuthedRequest, res: Response) {
  const [websites, mailboxes, users, teams] = await Promise.all([
    Website.find().sort({ createdAt: -1 }).lean(),
    Mailbox.find({ isActive: true }).select("websiteId address department").lean(),
    User.find({ role: "TEAM_LEADER" }).select("name").lean(),
    Team.find().select("name").lean(),
  ]);
  const mailboxBySite = new Map<string, Array<{ address: string; department: string }>>();
  for (const mb of mailboxes) {
    const key = String(mb.websiteId);
    const list = mailboxBySite.get(key) ?? [];
    list.push({ address: String(mb.address), department: String(mb.department) });
    mailboxBySite.set(key, list);
  }
  const leaderMap = new Map(users.map((u) => [String(u._id), String(u.name)]));
  const teamMap = new Map(teams.map((t) => [String(t._id), String(t.name)]));

  const items = toDtoList(websites as unknown as Record<string, unknown>[]).map((w) => {
    const salesLeaderId = w.salesLeaderId ? String(w.salesLeaderId) : null;
    const salesTeamId = w.salesTeamId ? String(w.salesTeamId) : null;
    const purchaseLeaderId = w.purchaseLeaderId ? String(w.purchaseLeaderId) : null;
    const purchaseTeamId = w.purchaseTeamId ? String(w.purchaseTeamId) : null;
    return {
      ...w,
      mailboxes: mailboxBySite.get(String(w.id)) ?? [],
      defaultLeaderId: w.defaultLeaderId ? String(w.defaultLeaderId) : null,
      defaultLeaderName: w.defaultLeaderId ? (leaderMap.get(String(w.defaultLeaderId)) ?? null) : null,
      defaultTeamId: w.defaultTeamId ? String(w.defaultTeamId) : null,
      defaultTeamName: w.defaultTeamId ? (teamMap.get(String(w.defaultTeamId)) ?? null) : null,
      salesLeaderId,
      salesLeaderName: salesLeaderId ? (leaderMap.get(salesLeaderId) ?? null) : null,
      salesTeamId,
      salesTeamName: salesTeamId ? (teamMap.get(salesTeamId) ?? null) : null,
      purchaseLeaderId,
      purchaseLeaderName: purchaseLeaderId ? (leaderMap.get(purchaseLeaderId) ?? null) : null,
      purchaseTeamId,
      purchaseTeamName: purchaseTeamId ? (teamMap.get(purchaseTeamId) ?? null) : null,
    };
  });
  res.json({ data: items });
}

export async function assignWebsiteLeader(req: AuthedRequest, res: Response) {
  if (req.user?.role !== "SUPER_ADMIN" && req.user?.role !== "ADMIN") {
    res.status(403).json({
      error: { code: "FORBIDDEN", message: "Only Admin or Super Admin can route domains" },
    });
    return;
  }

  const website = await Website.findById(req.params.id);
  if (!website) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Website not found" } });
    return;
  }

  const department = req.body?.department === "PURCHASE" ? "PURCHASE" : "SALES";
  const leaderId = req.body?.leaderId ? String(req.body.leaderId).trim() : "";
  const applyToUnassigned = req.body?.applyToUnassigned !== false;

  if (!leaderId) {
    if (department === "PURCHASE") {
      website.purchaseLeaderId = null;
      website.purchaseTeamId = null;
    } else {
      website.salesLeaderId = null;
      website.salesTeamId = null;
    }
    await website.save();
    res.json({
      data: {
        websiteId: String(website._id),
        department,
        leaderId: null,
        leaderName: null,
        teamId: null,
        teamName: null,
        updatedEmailsCount: 0,
      },
    });
    return;
  }

  const leader = await User.findById(leaderId).select("name role department").lean();
  if (!leader || leader.role !== "TEAM_LEADER") {
    res.status(400).json({
      error: { code: "VALIDATION_ERROR", message: "Selected user must be a Team Leader" },
    });
    return;
  }

  const team =
    (await Team.findOne({ leaderId: leader._id, department }).select("_id name").lean()) ??
    (await Team.findOne({ leaderId: leader._id }).select("_id name").lean());

  if (department === "PURCHASE") {
    website.purchaseLeaderId = leader._id;
    website.purchaseTeamId = team?._id ?? null;
  } else {
    website.salesLeaderId = leader._id;
    website.salesTeamId = team?._id ?? null;
  }
  await website.save();

  let updatedEmailsCount = 0;
  if (applyToUnassigned) {
    const updateSet: Record<string, unknown> = { assigneeId: leader._id };
    if (team?._id) updateSet.teamId = team._id;

    const result = await Email.updateMany(
      { websiteId: website._id, department, assigneeId: null },
      {
        $set: updateSet,
        $push: {
          assignmentHistory: {
            assignedByName: `${req.user?.name ?? "Admin"} (${department} Domain Auto-Route)`,
            assignedToTeamName: team?.name ?? null,
            assignedToUserName: leader.name,
            createdAt: new Date(),
          },
        },
      },
    );
    updatedEmailsCount = result.modifiedCount ?? 0;
  }

  await recordAuditLog(req, {
    action: "DOMAIN_ROUTE_UPDATED",
    targetType: "Website",
    targetId: String(website._id),
    details: {
      domain: website.domain,
      department,
      leaderId: String(leader._id),
      leaderName: leader.name,
      updatedEmailsCount,
    },
  });

  res.json({
    data: {
      websiteId: String(website._id),
      department,
      leaderId: String(leader._id),
      leaderName: leader.name,
      teamId: team?._id ? String(team._id) : null,
      teamName: team?.name ?? null,
      updatedEmailsCount,
    },
  });
}

export async function getCrmDashboard(req: AuthedRequest, res: Response) {
  const websiteId = req.query.websiteId ? String(req.query.websiteId) : undefined;
  const department = req.query.department ? String(req.query.department) : undefined;
  const from = req.query.from ? new Date(String(req.query.from)) : undefined;
  const to = req.query.to ? new Date(String(req.query.to)) : undefined;

  const emailFilter: Record<string, unknown> = {};
  if (websiteId) emailFilter.websiteId = websiteId;
  if (department) emailFilter.department = department;
  if (req.user?.role === "MEMBER") emailFilter.assigneeId = req.user._id;
  if (from || to) {
    const receivedAt: Record<string, Date> = {};
    if (from && !Number.isNaN(from.getTime())) receivedAt.$gte = from;
    if (to && !Number.isNaN(to.getTime())) {
      const end = new Date(to);
      end.setHours(23, 59, 59, 999);
      receivedAt.$lte = end;
    }
    if (Object.keys(receivedAt).length > 0) emailFilter.receivedAt = receivedAt;
  }

  const teamFilter: Record<string, unknown> = {};
  if (department) teamFilter.department = department;

  const taskFilter: Record<string, unknown> = { status: { $ne: "DONE" } };
  if (req.user?.role === "MEMBER") taskFilter.assigneeId = req.user._id;

  const [emails, teams, openTasks, websites] = await Promise.all([
    Email.find(emailFilter).lean(),
    Team.find(teamFilter).lean(),
    Task.countDocuments(taskFilter),
    Website.find().lean(),
  ]);

  const statusCounts = (["NEW", "CONTACTED", "QUOTED", "WON", "LOST"] as const).map((status) => ({
    status,
    count: emails.filter((e) => e.leadStatus === status).length,
  }));

  const volumeByWebsite = websites.map((w) => ({
    websiteId: String(w._id),
    domain: String(w.domain),
    count: emails.filter((e) => String(e.websiteId) === String(w._id)).length,
  }));

  const dayMap = new Map<string, { leads: number; enquiries: number }>();
  for (const e of emails) {
    const dateKey = new Date(e.receivedAt).toISOString().slice(0, 10);
    const current = dayMap.get(dateKey) ?? { leads: 0, enquiries: 0 };
    if (e.category === "LEAD") current.leads += 1;
    if (e.category === "ENQUIRY") current.enquiries += 1;
    dayMap.set(dateKey, current);
  }
  const dailyVolume = Array.from(dayMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, counts]) => ({ date, ...counts }));

  res.json({
    data: {
      totalLeads: emails.filter((e) => e.category === "LEAD").length,
      totalEnquiries: emails.filter((e) => e.category === "ENQUIRY").length,
      totalTeams: teams.length,
      salesTeams: teams.filter((t) => t.department === "SALES").length,
      purchaseTeams: teams.filter((t) => t.department === "PURCHASE").length,
      unassignedEmails: emails.filter((e) => !e.assigneeId).length,
      validEmails: emails.filter((e) => e.label === "VALID").length,
      spamEmails: emails.filter((e) => e.label === "SPAM").length,
      openTasks,
      dailyVolume,
      leadsByStatus: statusCounts,
      volumeByWebsite,
    },
  });
}
