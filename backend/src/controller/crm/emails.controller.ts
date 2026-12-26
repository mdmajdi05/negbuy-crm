import type { Response } from "express";
import { env } from "../../config/env.ts";
import type { AuthedRequest } from "../../middleware/auth.ts";
import { AuditLog, recordAuditLog } from "../../models/auditLog.model.ts";
import { Mailbox, Website } from "../../models/cms/cms.model.ts";
import { Email } from "../../models/crm/email.model.ts";
import { Team } from "../../models/crm/team.model.ts";
import { User } from "../../models/user.model.ts";
import { enqueueOutboundEmail } from "../../services/emailQueue.ts";
import { syncInboxOnce } from "../../services/imapSync.ts";
import { isSmtpConfigured } from "../../services/mailer.ts";
import { buildPaginatedResponse, parsePagination, toDto } from "../../utils/paginate.ts";

export async function listEmails(req: AuthedRequest, res: Response) {
  const q = String(req.query.q ?? "").trim();
  const filter: Record<string, unknown> = {};

  const andClauses: Record<string, unknown>[] = [];

  if (req.user?.role === "MEMBER") {
    filter.assigneeId = req.user._id;
  } else if (req.user?.role === "TEAM_LEADER") {
    const ledTeams = await Team.find({ leaderId: req.user._id })
      .select("_id memberIds")
      .lean();
    const ledTeamIds = ledTeams.map((t) => t._id);
    const ledMemberIds = ledTeams.flatMap((t) => t.memberIds ?? []);
    andClauses.push({
      $or: [
        { assigneeId: req.user._id },
        ...(ledTeamIds.length > 0 ? [{ teamId: { $in: ledTeamIds } }] : []),
        ...(ledMemberIds.length > 0 ? [{ assigneeId: { $in: ledMemberIds } }] : []),
      ],
    });
  }

  if (req.query.websiteId) filter.websiteId = String(req.query.websiteId);
  if (req.query.category) filter.category = String(req.query.category);
  if (req.query.department) filter.department = String(req.query.department);
  if (req.query.label) filter.label = String(req.query.label);
  if (req.query.replyStatus) {
    const rs = String(req.query.replyStatus);
    if (rs === "PENDING") {
      andClauses.push({
        $or: [{ replyStatus: "PENDING" }, { replyStatus: { $exists: false } }],
      });
    } else {
      filter.replyStatus = rs;
    }
  }
  if (req.query.teamId) filter.teamId = String(req.query.teamId);
  if (req.query.assigneeId) filter.assigneeId = String(req.query.assigneeId);

  const fromDate = req.query.from ? new Date(String(req.query.from)) : null;
  const toDate = req.query.to ? new Date(String(req.query.to)) : null;
  if ((fromDate && !Number.isNaN(fromDate.getTime())) || (toDate && !Number.isNaN(toDate.getTime()))) {
    const receivedAt: Record<string, Date> = {};
    if (fromDate && !Number.isNaN(fromDate.getTime())) receivedAt.$gte = fromDate;
    if (toDate && !Number.isNaN(toDate.getTime())) {
      const end = new Date(toDate);
      end.setHours(23, 59, 59, 999);
      receivedAt.$lte = end;
    }
    filter.receivedAt = receivedAt;
  }

  if (q) {
    andClauses.push({
      $or: [
        { subject: { $regex: q, $options: "i" } },
        { fromEmail: { $regex: q, $options: "i" } },
        { fromName: { $regex: q, $options: "i" } },
      ],
    });
  }

  if (andClauses.length > 0) {
    filter.$and = andClauses;
  }

  const { page, limit, skip } = parsePagination(req.query.page, req.query.limit);
  const [emails, total] = await Promise.all([
    Email.find(filter).sort({ receivedAt: -1 }).skip(skip).limit(limit).lean(),
    Email.countDocuments(filter),
  ]);

  const websiteIds = Array.from(new Set(emails.map((e) => e.websiteId).filter(Boolean)));
  const teamIds = Array.from(new Set(emails.map((e) => e.teamId).filter(Boolean)));
  const assigneeIds = Array.from(new Set(emails.map((e) => e.assigneeId).filter(Boolean)));

  const [websites, teams, users] = await Promise.all([
    websiteIds.length > 0 ? Website.find({ _id: { $in: websiteIds } }).select("domain").lean() : [],
    teamIds.length > 0 ? Team.find({ _id: { $in: teamIds } }).select("name").lean() : [],
    assigneeIds.length > 0 ? User.find({ _id: { $in: assigneeIds } }).select("name").lean() : [],
  ]);

  const websiteMap = new Map(websites.map((w) => [String(w._id), String(w.domain)]));
  const teamMap = new Map(teams.map((t) => [String(t._id), String(t.name)]));
  const userMap = new Map(users.map((u) => [String(u._id), String(u.name)]));

  const items = emails.map((e) => ({
    ...toDto(e as unknown as Record<string, unknown>),
    replyStatus: e.replyStatus ?? "PENDING",
    websiteDomain: websiteMap.get(String(e.websiteId)),
    teamName: e.teamId ? (teamMap.get(String(e.teamId)) ?? null) : null,
    assigneeName: e.assigneeId ? (userMap.get(String(e.assigneeId)) ?? null) : null,
  }));

  res.json(buildPaginatedResponse(items, total, page, limit));
}

export async function getEmailDetail(req: AuthedRequest, res: Response) {
  const email = await Email.findById(req.params.id).lean();
  if (!email) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Email not found" } });
    return;
  }
  if (req.user?.role === "MEMBER" && String(email.assigneeId) !== String(req.user._id)) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "Not assigned to you" } });
    return;
  }
  if (req.user?.role === "TEAM_LEADER") {
    const ledTeams = await Team.find({ leaderId: req.user._id })
      .select("_id memberIds")
      .lean();
    const allowedTeamIds = new Set(ledTeams.map((t) => String(t._id)));
    const allowedMemberIds = new Set(
      ledTeams.flatMap((t) => ((t.memberIds as unknown[]) ?? []).map((m) => String(m))),
    );
    const isSelf = String(email.assigneeId) === String(req.user._id);
    const isInTeam = email.teamId ? allowedTeamIds.has(String(email.teamId)) : false;
    const isMemberAssigned = email.assigneeId
      ? allowedMemberIds.has(String(email.assigneeId))
      : false;
    if (!isSelf && !isInTeam && !isMemberAssigned) {
      res.status(403).json({ error: { code: "FORBIDDEN", message: "Not assigned to your team" } });
      return;
    }
  }

  const [website, team, assignee] = await Promise.all([
    Website.findById(email.websiteId).select("domain").lean(),
    email.teamId ? Team.findById(email.teamId).select("name").lean() : Promise.resolve(null),
    email.assigneeId ? User.findById(email.assigneeId).select("name").lean() : Promise.resolve(null),
  ]);

  res.json({
    data: {
      ...toDto(email as unknown as Record<string, unknown>),
      replyStatus: email.replyStatus ?? "PENDING",
      websiteDomain: website?.domain,
      teamName: team?.name ?? null,
      assigneeName: assignee?.name ?? null,
    },
  });
}

export async function createManualLead(req: AuthedRequest, res: Response) {
  const { websiteId, department, source, contactName, fromEmail, subject, bodyText } = req.body ?? {};
  const created = await Email.create({
    websiteId,
    fromName: contactName,
    fromEmail,
    toEmail: "manual-lead@erp.local",
    subject,
    snippet: String(bodyText ?? "").slice(0, 120),
    bodyText,
    category: "LEAD",
    department,
    label: "VALID",
    leadStatus: "NEW",
    assigneeId: req.user?._id ?? null,
    source: source ?? "PHONE",
  });

  res.status(201).json({ data: toDto(created.toObject() as unknown as Record<string, unknown>) });
}

export async function bulkLabelEmails(req: AuthedRequest, res: Response) {
  const { ids, label } = req.body ?? {};
  if (Array.isArray(ids) && ids.length > 0 && label) {
    await Email.updateMany({ _id: { $in: ids } }, { $set: { label } });
    await recordAuditLog(req, {
      action: "EMAIL_BULK_LABEL",
      targetType: "Email",
      details: { count: ids.length, label, ids },
    });
  }
  res.json({ data: { ok: true } });
}

export async function bulkAssignEmails(req: AuthedRequest, res: Response) {
  const { ids, teamId, assigneeId } = req.body ?? {};
  if (Array.isArray(ids) && ids.length > 0) {
    const [team, assignee] = await Promise.all([
      teamId ? Team.findById(teamId).select("name").lean() : Promise.resolve(null),
      assigneeId ? User.findById(assigneeId).select("name").lean() : Promise.resolve(null),
    ]);

    const updateFields: Record<string, unknown> = {};
    if (teamId) updateFields.teamId = teamId;
    if (assigneeId) updateFields.assigneeId = assigneeId;

    await Email.updateMany(
      { _id: { $in: ids } },
      {
        $set: updateFields,
        $push: {
          assignmentHistory: {
            assignedByName: req.user?.name ?? "System",
            assignedToTeamName: team?.name ?? null,
            assignedToUserName: assignee?.name ?? null,
            createdAt: new Date(),
          },
        },
      },
    );
    await recordAuditLog(req, {
      action: "EMAIL_BULK_ASSIGN",
      targetType: "Email",
      details: {
        count: ids.length,
        teamId: teamId ?? null,
        teamName: team?.name ?? null,
        assigneeId: assigneeId ?? null,
        assigneeName: assignee?.name ?? null,
      },
    });
  }
  res.json({ data: { ok: true } });
}

export async function updateLeadStatus(req: AuthedRequest, res: Response) {
  const email = await Email.findByIdAndUpdate(
    req.params.id,
    { $set: { leadStatus: req.body?.leadStatus } },
    { returnDocument: "after" },
  ).lean();

  if (!email) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Email not found" } });
    return;
  }
  res.json({ data: toDto(email as unknown as Record<string, unknown>) });
}

export async function replyToEmail(req: AuthedRequest, res: Response) {
  const email = await Email.findById(req.params.id);
  if (!email) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Email not found" } });
    return;
  }

  if (email.replyStatus === "SENT" && req.body?.force !== true) {
    res.status(409).json({
      error: {
        code: "ALREADY_REPLIED",
        message: "A reply has already been sent to this email. Confirm to send a follow-up.",
      },
    });
    return;
  }

  const subject = String(req.body?.subject ?? `Re: ${email.subject}`).trim();
  const body = String(req.body?.body ?? "").trim();
  if (!body) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Reply body is required" } });
    return;
  }

  if (!isSmtpConfigured()) {
    res.status(502).json({
      error: {
        code: "SMTP_ERROR",
        message: "SMTP is not configured in backend/.env (check SMTP_USER and APP_PASSWORD)",
      },
    });
    return;
  }

  const queued = await enqueueOutboundEmail({
    to: email.fromEmail,
    subject,
    body,
    replyTo: env.smtpUser || undefined,
    emailId: String(email._id),
    senderName: req.user?.name ?? "Agent",
    senderEmail: env.smtpUser || req.user?.email || "agent@erp.local",
  });

  await recordAuditLog(req, {
    action: "EMAIL_REPLY_QUEUED",
    targetType: "Email",
    targetId: String(email._id),
    details: { to: email.fromEmail, subject, jobId: queued.jobId, mode: queued.mode },
  });
  res.json({ data: { ok: true, queued: true, jobId: queued.jobId } });
}

const ALLOWED_LEAD_STATUSES = new Set(["NEW", "CONTACTED", "QUOTED", "WON", "LOST"]);
const ALLOWED_ATTACHMENT_MIME_PREFIXES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.",
];
const BLOCKED_ATTACHMENT_EXTENSIONS = /\.(exe|bat|cmd|sh|js|mjs|cjs|vbs|ps1|msi|dll|scr)$/i;

export async function sendTemplateEmail(req: AuthedRequest, res: Response) {
  const { to, cc, bcc, subject, body, emailId, websiteId, leadStatus, attachments } =
    req.body ?? {};
  if (!to || !subject || !body) {
    res.status(400).json({
      error: { code: "VALIDATION_ERROR", message: "Recipient, subject, and body are required" },
    });
    return;
  }

  let resolvedWebsiteId = websiteId ? String(websiteId) : undefined;
  if (!resolvedWebsiteId && emailId) {
    const linkedEmail = await Email.findById(emailId).select("websiteId").lean();
    if (linkedEmail?.websiteId) {
      resolvedWebsiteId = String(linkedEmail.websiteId);
    }
  }

  let replyToAddress = env.smtpUser || undefined;
  if (resolvedWebsiteId) {
    const mailbox = await Mailbox.findOne({
      websiteId: resolvedWebsiteId,
      isActive: true,
    })
      .select("address")
      .lean();
    if (mailbox?.address) {
      replyToAddress = String(mailbox.address);
    }
  }

  const parsedAttachments = Array.isArray(attachments)
    ? attachments
        .filter(
          (a): a is { filename: string; content: string; contentType?: string } =>
            Boolean(a && typeof a.filename === "string" && typeof a.content === "string"),
        )
        .slice(0, 5)
    : undefined;

  if (parsedAttachments && parsedAttachments.length > 0) {
    let totalBytes = 0;
    for (const att of parsedAttachments) {
      if (BLOCKED_ATTACHMENT_EXTENSIONS.test(att.filename)) {
        res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: `Blocked attachment file type: ${att.filename}`,
          },
        });
        return;
      }
      if (
        att.contentType &&
        !ALLOWED_ATTACHMENT_MIME_PREFIXES.some((prefix) => att.contentType?.startsWith(prefix))
      ) {
        res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: `Unsupported attachment MIME type: ${att.contentType}`,
          },
        });
        return;
      }
      totalBytes += Buffer.byteLength(att.content, "base64");
    }
    if (totalBytes > 5 * 1024 * 1024) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Total attachment size must be 5 MB or less",
        },
      });
      return;
    }
  }

  if (!isSmtpConfigured()) {
    res.status(502).json({
      error: {
        code: "SMTP_ERROR",
        message: "SMTP is not configured in backend/.env (check SMTP_USER and APP_PASSWORD)",
      },
    });
    return;
  }

  const queued = await enqueueOutboundEmail({
    to: String(to).trim(),
    cc: cc ? String(cc).trim() : undefined,
    bcc: bcc ? String(bcc).trim() : undefined,
    subject: String(subject).trim(),
    body: String(body),
    replyTo: replyToAddress,
    attachments: parsedAttachments,
    emailId: emailId ? String(emailId) : undefined,
    leadStatus:
      leadStatus && ALLOWED_LEAD_STATUSES.has(String(leadStatus)) ? String(leadStatus) : undefined,
    senderName: req.user?.name ?? "Agent",
    senderEmail: env.smtpUser || req.user?.email || "agent@erp.local",
  });

  await recordAuditLog(req, {
    action: "TEMPLATE_EMAIL_QUEUED",
    targetType: "Email",
    targetId: emailId ? String(emailId) : null,
    details: { to: String(to).trim(), subject: String(subject).trim(), jobId: queued.jobId, mode: queued.mode },
  });

  res.json({ data: { sent: true, queued: true, jobId: queued.jobId } });
}

export async function triggerInboxSync(_req: AuthedRequest, res: Response) {
  const result = await syncInboxOnce();
  res.json({ data: result });
}
