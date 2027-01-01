import type { Response } from "express";
import { getLeadsRepository } from "../../database/repositories/leads.repository.ts";
import type { AuthedRequest } from "../../middleware/auth.ts";
import { recordAuditLog } from "../../models/auditLog.model.ts";
import { Mailbox, Website } from "../../models/cms/cms.model.ts";
import { Email } from "../../models/crm/email.model.ts";
import { MailMeta } from "../../models/crm/mailMeta.model.ts";
import { Task } from "../../models/crm/task.model.ts";
import { Team } from "../../models/crm/team.model.ts";
import { User } from "../../models/user.model.ts";
import {
  getMailServerConnectionSummary,
  mailApiFetch,
  mapCrmRoleToMailRole,
} from "../../services/mailServerClient.ts";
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
  const teamId = req.query.teamId ? String(req.query.teamId) : undefined;
  const sourceType = req.query.sourceType ? String(req.query.sourceType) : undefined;
  const fromRaw = req.query.from ? String(req.query.from) : undefined;
  const toRaw = req.query.to ? String(req.query.to) : undefined;
  const fromDate = fromRaw ? new Date(fromRaw) : undefined;
  const toDate = toRaw ? new Date(toRaw) : undefined;
  const validFrom = fromDate && !Number.isNaN(fromDate.getTime()) ? fromDate : undefined;
  const validTo = toDate && !Number.isNaN(toDate.getTime()) ? new Date(toDate.setHours(23, 59, 59, 999)) : undefined;

  const isMember = req.user?.role === "MEMBER";
  const isLeader = req.user?.role === "TEAM_LEADER";
  const isAdmin = req.user?.role === "SUPER_ADMIN" || req.user?.role === "ADMIN";

  const ledTeams = isLeader
    ? await Team.find({ leaderId: req.user?._id }).select("_id").lean()
    : [];
  const allowedTeamIds = isLeader ? ledTeams.map((t) => String(t._id)) : undefined;

  const emailFilter: Record<string, unknown> = {};
  if (websiteId) emailFilter.websiteId = websiteId;
  if (department) emailFilter.department = department;
  if (teamId) emailFilter.teamId = teamId;
  if (isMember && req.user) emailFilter.assigneeId = req.user._id;
  if (validFrom || validTo) {
    const receivedAt: Record<string, Date> = {};
    if (validFrom) receivedAt.$gte = validFrom;
    if (validTo) receivedAt.$lte = validTo;
    emailFilter.receivedAt = receivedAt;
  }

  const teamFilter: Record<string, unknown> = {};
  if (department) teamFilter.department = department;

  const taskFilter: Record<string, unknown> = { status: { $ne: "DONE" } };
  if (isMember && req.user) taskFilter.assigneeId = req.user._id;
  if (teamId) taskFilter.teamId = teamId;

  const leadsRepo = await getLeadsRepository();
  const [legacyEmails, teams, openTasks, websites, leadsResult] = await Promise.all([
    Email.find(emailFilter).lean(),
    Team.find(teamFilter).lean(),
    Task.countDocuments(taskFilter),
    Website.find().lean(),
    leadsRepo.list({
      websiteId,
      department,
      assignedTeamId: teamId,
      sourceType,
      allowedTeamIds,
      onlyAssignedUserId: isMember ? String(req.user?._id) : undefined,
      from: validFrom?.toISOString(),
      to: validTo?.toISOString(),
      page: 1,
      limit: 500,
    }),
  ]);

  const leads = leadsResult.items;
  const selectedSite = websiteId ? websites.find((w) => String(w._id) === websiteId) : undefined;
  const selectedDomain = selectedSite
    ? String(selectedSite.domain).trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "")
    : undefined;

  // Fetch authoritative Mail Server stats via server-to-server proxy (never returns fake 0 if unreachable).
  const mailSummary = getMailServerConnectionSummary();
  const mailServerStatus: { configured: boolean; available: boolean; error: string | null } = {
    configured: mailSummary.configured,
    available: false,
    error: mailSummary.configured ? null : "Mail Server API is not configured in CRM backend.",
  };

  let mailTotalIncoming: number | null = null;
  let mailSpamCount: number | null = null;
  let mailUnreadCount: number | null = null;
  let mailUnassignedCount: number | null = null;
  const mailByDomain = new Map<string, number>();
  const mailDailyMap = new Map<string, number>();

  if (mailSummary.configured && req.user) {
    try {
      const actor = { id: String(req.user._id), role: mapCrmRoleToMailRole(req.user.role) };
      let allowedMailboxes: Set<string> | null = null;
      if (!isAdmin) {
        if (!req.user.department) {
          allowedMailboxes = new Set();
        } else {
          const rows = await Mailbox.find({
            isActive: true,
            department: req.user.department,
          })
            .select("address")
            .lean();
          allowedMailboxes = new Set(rows.map((r) => String(r.address).toLowerCase()));
        }
      }

      const mbQuery = new URLSearchParams();
      if (selectedDomain) mbQuery.set("domain", selectedDomain);
      if (allowedMailboxes && allowedMailboxes.size > 0) {
        mbQuery.set("mailboxes", Array.from(allowedMailboxes).join(","));
      }

      const [mbData, inboxMsgData] =
        allowedMailboxes && allowedMailboxes.size === 0
          ? [{ mailboxes: [] }, { messages: [] }]
          : await Promise.all([
              mailApiFetch<{
                mailboxes: Array<{
                  address: string;
                  domain?: string;
                  inbox_count?: number;
                  unread_messages?: number;
                  spam_messages?: number;
                }>;
              }>(`/v1/mailboxes${mbQuery.toString() ? `?${mbQuery}` : ""}`, { method: "GET" }, actor),
              mailApiFetch<{
                messages: Array<{
                  id: string;
                  mailbox_address: string;
                  domain: string;
                  received_at: string;
                  is_read: boolean;
                }>;
              }>(
                `/v1/messages?folder=inbox&limit=100${allowedMailboxes ? `&mailboxes=${encodeURIComponent(Array.from(allowedMailboxes).join(","))}` : ""}`,
                { method: "GET" },
                actor,
              ),
            ]);

      const scopedMailboxes = (mbData.mailboxes ?? []).filter((mb) => {
        const dom = String(mb.domain ?? mb.address.split("@")[1] ?? "").toLowerCase();
        if (selectedDomain && dom !== selectedDomain) return false;
        if (allowedMailboxes && !allowedMailboxes.has(String(mb.address).toLowerCase())) return false;
        return true;
      });

      mailTotalIncoming = 0;
      mailSpamCount = 0;
      mailUnreadCount = 0;
      for (const mb of scopedMailboxes) {
        const dom = String(mb.domain ?? mb.address.split("@")[1] ?? "").toLowerCase();
        const inCount = Number(mb.inbox_count ?? 0);
        mailTotalIncoming += inCount;
        mailSpamCount += Number(mb.spam_messages ?? 0);
        mailUnreadCount += Number(mb.unread_messages ?? 0);
        if (dom) mailByDomain.set(dom, (mailByDomain.get(dom) ?? 0) + inCount);
      }

      const scopedMsgs = (inboxMsgData.messages ?? []).filter((m) => {
        const dom = String(m.domain ?? "").toLowerCase();
        if (selectedDomain && dom !== selectedDomain) return false;
        if (allowedMailboxes && !allowedMailboxes.has(String(m.mailbox_address ?? "").toLowerCase())) return false;
        const ts = new Date(m.received_at);
        if (validFrom && ts < validFrom) return false;
        if (validTo && ts > validTo) return false;
        return true;
      });

      // Count unassigned from MailMeta overlay for authoritative inbox messages
      const msgIds = scopedMsgs.map((m) => String(m.id));
      const metas = msgIds.length > 0 ? await MailMeta.find({ mailMessageId: { $in: msgIds } }).select("mailMessageId assignedUserId").lean() : [];
      const assignedIds = new Set(metas.filter((mt) => Boolean(mt.assignedUserId)).map((mt) => String(mt.mailMessageId)));
      mailUnassignedCount = scopedMsgs.filter((m) => !assignedIds.has(String(m.id))).length;

      for (const m of scopedMsgs) {
        const dKey = new Date(m.received_at).toISOString().slice(0, 10);
        mailDailyMap.set(dKey, (mailDailyMap.get(dKey) ?? 0) + 1);
      }

      mailServerStatus.available = true;
      mailServerStatus.error = null;
    } catch (err) {
      mailServerStatus.available = false;
      mailServerStatus.error =
        err instanceof Error ? err.message : "Failed to reach Mail Server API.";
    }
  }

  // Canonical pipeline mapping: combines CRM Leads statuses + legacy Email leadStatus
  const stageBuckets: Record<"NEW" | "CONTACTED" | "QUOTED" | "WON" | "LOST", number> = {
    NEW: 0,
    CONTACTED: 0,
    QUOTED: 0,
    WON: 0,
    LOST: 0,
  };
  for (const lead of leads) {
    const s = String(lead.status ?? "NEW").toUpperCase();
    if (s === "CONTACTED") stageBuckets.CONTACTED += 1;
    else if (s === "QUOTED" || s === "QUOTATION_SENT" || s === "NEGOTIATION") stageBuckets.QUOTED += 1;
    else if (s === "WON") stageBuckets.WON += 1;
    else if (s === "LOST" || s === "LOST_FAILED") stageBuckets.LOST += 1;
    else stageBuckets.NEW += 1;
  }
  for (const e of legacyEmails) {
    if (e.category === "LEAD") {
      const s = String(e.leadStatus ?? "NEW").toUpperCase();
      if (s in stageBuckets) stageBuckets[s as keyof typeof stageBuckets] += 1;
    }
  }
  const statusCounts = (["NEW", "CONTACTED", "QUOTED", "WON", "LOST"] as const).map((status) => ({
    status,
    count: stageBuckets[status],
  }));

  // Volume by website/domain (merged without double-counting converted EMAIL_ENQUIRY leads)
  const websiteStatsMap = new Map<string, { websiteId: string; domain: string; count: number }>();
  for (const w of websites) {
    const norm = String(w.domain).trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
    const legacyCount = legacyEmails.filter((e) => String(e.websiteId) === String(w._id)).length;
    const leadCount = leads.filter((l) => {
      if (mailServerStatus.available && l.sourceType === "EMAIL_ENQUIRY") return false;
      return String(l.websiteId ?? "") === String(w._id) || String(l.websiteDomain ?? "").toLowerCase() === norm;
    }).length;
    const mailCount = mailByDomain.get(norm) ?? 0;
    websiteStatsMap.set(norm, {
      websiteId: String(w._id),
      domain: String(w.domain),
      count: mailCount + leadCount + legacyCount,
    });
    mailByDomain.delete(norm);
  }
  for (const [dom, count] of mailByDomain.entries()) {
    websiteStatsMap.set(dom, { websiteId: dom, domain: dom, count });
  }
  const volumeByWebsite = Array.from(websiteStatsMap.values()).sort((a, b) => b.count - a.count);

  const dayMap = new Map<string, { leads: number; enquiries: number }>();
  for (const l of leads) {
    const dKey = new Date(l.submittedAt || l.createdAt).toISOString().slice(0, 10);
    const cur = dayMap.get(dKey) ?? { leads: 0, enquiries: 0 };
    cur.leads += 1;
    dayMap.set(dKey, cur);
  }
  for (const e of legacyEmails) {
    const dateKey = new Date(e.receivedAt).toISOString().slice(0, 10);
    const current = dayMap.get(dateKey) ?? { leads: 0, enquiries: 0 };
    if (e.category === "LEAD") current.leads += 1;
    if (e.category === "ENQUIRY") current.enquiries += 1;
    dayMap.set(dateKey, current);
  }
  for (const [dateKey, count] of mailDailyMap.entries()) {
    const current = dayMap.get(dateKey) ?? { leads: 0, enquiries: 0 };
    current.enquiries += count;
    dayMap.set(dateKey, current);
  }
  const dailyVolume = Array.from(dayMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, counts]) => ({ date, ...counts }));

  const legacyLeadsCount = legacyEmails.filter((e) => e.category === "LEAD").length;
  const legacyEnquiriesCount = legacyEmails.filter((e) => e.category === "ENQUIRY").length;
  const emailEnquiryLeadsCount = leads.filter((l) => l.sourceType === "EMAIL_ENQUIRY").length;

  res.json({
    data: {
      totalLeads: leadsResult.total + legacyLeadsCount,
      totalEmailEnquiries: emailEnquiryLeadsCount + legacyEnquiriesCount,
      totalEnquiries:
        mailTotalIncoming !== null ? mailTotalIncoming + legacyEnquiriesCount : null,
      totalIncomingEmails: mailTotalIncoming,
      totalTeams: teams.length,
      salesTeams: teams.filter((t) => t.department === "SALES").length,
      purchaseTeams: teams.filter((t) => t.department === "PURCHASE").length,
      unassignedEmails:
        mailUnassignedCount !== null
          ? mailUnassignedCount + legacyEmails.filter((e) => !e.assigneeId).length
          : null,
      validEmails:
        mailTotalIncoming !== null
          ? mailTotalIncoming + legacyEmails.filter((e) => e.label === "VALID").length
          : null,
      spamEmails:
        mailSpamCount !== null
          ? mailSpamCount + legacyEmails.filter((e) => e.label === "SPAM").length
          : null,
      pendingReplies:
        mailUnreadCount !== null
          ? mailUnreadCount + legacyEmails.filter((e) => (e.replyStatus ?? "PENDING") === "PENDING").length
          : null,
      openTasks,
      dailyVolume,
      leadsByStatus: statusCounts,
      volumeByWebsite,
      mailServerStatus,
    },
  });
}
