import type { Response } from "express";
import { env } from "../../config/env.ts";
import type { AuthedRequest } from "../../middleware/auth.ts";
import { Website } from "../../models/cms/cms.model.ts";
import { Email } from "../../models/crm/email.model.ts";
import { Team } from "../../models/crm/team.model.ts";
import { User } from "../../models/user.model.ts";
import { syncInboxOnce } from "../../services/imapSync.ts";
import { sendSmtpMail } from "../../services/mailer.ts";
import { paginate, toDto } from "../../utils/paginate.ts";

export async function listEmails(req: AuthedRequest, res: Response) {
  const q = String(req.query.q ?? "").trim();
  const filter: Record<string, unknown> = {};

  if (req.user?.role === "MEMBER") filter.assigneeId = req.user._id;
  if (req.query.websiteId) filter.websiteId = String(req.query.websiteId);
  if (req.query.category) filter.category = String(req.query.category);
  if (req.query.department) filter.department = String(req.query.department);
  if (req.query.label) filter.label = String(req.query.label);
  if (req.query.teamId) filter.teamId = String(req.query.teamId);
  if (req.query.assigneeId) filter.assigneeId = String(req.query.assigneeId);

  if (q) {
    filter.$or = [
      { subject: { $regex: q, $options: "i" } },
      { fromEmail: { $regex: q, $options: "i" } },
      { fromName: { $regex: q, $options: "i" } },
    ];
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

  const [website, team, assignee] = await Promise.all([
    Website.findById(email.websiteId).select("domain").lean(),
    email.teamId ? Team.findById(email.teamId).select("name").lean() : Promise.resolve(null),
    email.assigneeId ? User.findById(email.assigneeId).select("name").lean() : Promise.resolve(null),
  ]);

  res.json({
    data: {
      ...toDto(email as unknown as Record<string, unknown>),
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

  try {
    await sendSmtpMail({
      to: email.fromEmail,
      subject,
      text: body,
      replyTo: env.smtpUser || undefined,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to send email via SMTP";
    res.status(502).json({ error: { code: "SMTP_ERROR", message } });
    return;
  }

  email.replies.push({
    senderName: req.user?.name ?? "Agent",
    senderEmail: env.smtpUser || req.user?.email || "agent@erp.local",
    subject,
    bodyText: body,
    sentAt: new Date(),
  });
  await email.save();
  res.json({ data: { ok: true } });
}

export async function sendTemplateEmail(req: AuthedRequest, res: Response) {
  const { to, subject, body, emailId } = req.body ?? {};
  if (!to || !subject || !body) {
    res.status(400).json({
      error: { code: "VALIDATION_ERROR", message: "Recipient, subject, and body are required" },
    });
    return;
  }

  try {
    const result = await sendSmtpMail({
      to: String(to).trim(),
      subject: String(subject).trim(),
      text: String(body),
      replyTo: env.smtpUser || undefined,
    });

    if (emailId) {
      await Email.updateOne(
        { _id: emailId },
        {
          $push: {
            replies: {
              senderName: req.user?.name ?? "Agent",
              senderEmail: env.smtpUser || req.user?.email || "agent@erp.local",
              subject: String(subject).trim(),
              bodyText: String(body),
              sentAt: new Date(),
            },
          },
        },
      );
    }

    res.json({ data: { sent: true, messageId: result.messageId } });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to send email via SMTP";
    res.status(502).json({ error: { code: "SMTP_ERROR", message } });
  }
}

export async function triggerInboxSync(_req: AuthedRequest, res: Response) {
  const result = await syncInboxOnce();
  res.json({ data: result });
}
