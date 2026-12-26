import type { Response } from "express";
import { env } from "../../config/env.ts";
import type { AuthedRequest } from "../../middleware/auth.ts";
import { Mailbox, Website } from "../../models/cms/cms.model.ts";
import { Email } from "../../models/crm/email.model.ts";
import { Team } from "../../models/crm/team.model.ts";
import { User } from "../../models/user.model.ts";
import { syncInboxOnce } from "../../services/imapSync.ts";
import { sendSmtpMail } from "../../services/mailer.ts";
import { paginate, toDto } from "../../utils/paginate.ts";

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

  const [emails, websites, teams, users] = await Promise.all([
    Email.find(filter).sort({ receivedAt: -1 }).lean(),
    Website.find().select("domain").lean(),
    Team.find().select("name").lean(),
    User.find().select("name").lean(),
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

  res.json(paginate(items, req.query.page, req.query.limit));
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
  }
  res.json({ data: { ok: true } });
}

export async function updateLeadStatus(req: AuthedRequest, res: Response) {
  const email = await Email.findByIdAndUpdate(
    req.params.id,
    { $set: { leadStatus: req.body?.leadStatus } },
    { new: true },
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

  const subject = String(req.body?.subject ?? `Re: ${email.subject}`).trim();
  const body = String(req.body?.body ?? "").trim();
  if (!body) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Reply body is required" } });
    return;
  }

  let sendResult: { messageId: string };
  try {
    sendResult = await sendSmtpMail({
      to: email.fromEmail,
      subject,
      text: body,
      replyTo: env.smtpUser || undefined,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to send email via SMTP";
    email.replyStatus = "REJECTED";
    email.replyError = message;
    email.lastRepliedAt = new Date();
    email.replies.push({
      senderName: req.user?.name ?? "Agent",
      senderEmail: env.smtpUser || req.user?.email || "agent@erp.local",
      subject,
      bodyText: body,
      status: "REJECTED",
      error: message,
      sentAt: new Date(),
    });
    await email.save();
    res.status(502).json({ error: { code: "SMTP_ERROR", message } });
    return;
  }

  email.replyStatus = "SENT";
  email.replyError = null;
  email.lastRepliedAt = new Date();
  email.replies.push({
    senderName: req.user?.name ?? "Agent",
    senderEmail: env.smtpUser || req.user?.email || "agent@erp.local",
    subject,
    bodyText: body,
    status: "SENT",
    messageId: sendResult.messageId,
    sentAt: new Date(),
  });
  await email.save();
  res.json({ data: { ok: true } });
}

const ALLOWED_LEAD_STATUSES = new Set(["NEW", "CONTACTED", "QUOTED", "WON", "LOST"]);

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

  try {
    const result = await sendSmtpMail({
      to: String(to).trim(),
      cc: cc ? String(cc).trim() : undefined,
      bcc: bcc ? String(bcc).trim() : undefined,
      subject: String(subject).trim(),
      text: String(body),
      replyTo: replyToAddress,
      attachments: parsedAttachments,
    });

    if (emailId) {
      const setFields: Record<string, unknown> = {
        replyStatus: "SENT",
        replyError: null,
        lastRepliedAt: new Date(),
      };
      if (leadStatus && ALLOWED_LEAD_STATUSES.has(String(leadStatus))) {
        setFields.leadStatus = String(leadStatus);
      }
      await Email.updateOne(
        { _id: emailId },
        {
          $set: setFields,
          $push: {
            replies: {
              senderName: req.user?.name ?? "Agent",
              senderEmail: env.smtpUser || req.user?.email || "agent@erp.local",
              subject: String(subject).trim(),
              bodyText: String(body),
              status: "SENT",
              messageId: result.messageId,
              sentAt: new Date(),
            },
          },
        },
      );
    }

    res.json({ data: { sent: true, messageId: result.messageId } });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to send email via SMTP";
    if (emailId) {
      await Email.updateOne(
        { _id: emailId },
        {
          $set: {
            replyStatus: "REJECTED",
            replyError: message,
            lastRepliedAt: new Date(),
          },
          $push: {
            replies: {
              senderName: req.user?.name ?? "Agent",
              senderEmail: env.smtpUser || req.user?.email || "agent@erp.local",
              subject: String(subject).trim(),
              bodyText: String(body),
              status: "REJECTED",
              error: message,
              sentAt: new Date(),
            },
          },
        },
      );
    }
    res.status(502).json({ error: { code: "SMTP_ERROR", message } });
  }
}

export async function triggerInboxSync(_req: AuthedRequest, res: Response) {
  const result = await syncInboxOnce();
  res.json({ data: result });
}
