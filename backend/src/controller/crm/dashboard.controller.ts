import type { Response } from "express";
import type { AuthedRequest } from "../../middleware/auth.ts";
import { Website } from "../../models/cms/cms.model.ts";
import { Email } from "../../models/crm/email.model.ts";
import { Task } from "../../models/crm/task.model.ts";
import { Team } from "../../models/crm/team.model.ts";
import { toDtoList } from "../../utils/paginate.ts";

export async function listCrmWebsites(_req: AuthedRequest, res: Response) {
  const websites = await Website.find().sort({ createdAt: -1 }).lean();
  res.json({ data: toDtoList(websites as unknown as Record<string, unknown>[]) });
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
