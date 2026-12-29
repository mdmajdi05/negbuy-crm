import type { NextFunction, Response } from "express";
import { z } from "zod";
import type { AuthedRequest } from "../../middleware/auth.ts";
import { getLeadsRepository } from "../../database/repositories/leads.repository.ts";
import { recordAuditLog } from "../../models/auditLog.model.ts";
import { Email } from "../../models/crm/email.model.ts";
import { Lead } from "../../models/crm/lead.model.ts";
import { StatusConfig, StatusHistory } from "../../models/crm/statusConfig.model.ts";
import { DEFAULT_EMAIL_WORKFLOW_STATUSES, DEFAULT_LEAD_STATUSES } from "../../services/seedDefaults.ts";

const hexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Color must be a 6-digit HEX code like #DBEAFE");

export async function listStatuses(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const entityType = typeof req.query.entityType === "string" ? req.query.entityType : undefined;
    const filter: Record<string, unknown> = {};
    if (entityType === "LEAD" || entityType === "EMAIL_WORKFLOW") {
      filter.entityType = entityType;
    }
    const items = await StatusConfig.find(filter).sort({ entityType: 1, order: 1 }).lean();
    res.json({ data: { items } });
  } catch (err) {
    next(err);
  }
}

export async function createStatus(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const body = z.object({
      entityType: z.enum(["LEAD", "EMAIL_WORKFLOW"]),
      code: z.string().min(2).max(40).regex(/^[A-Z0-9_]+$/),
      label: z.string().min(1).max(80),
      description: z.string().max(300).optional(),
      bgColor: hexColor,
      textColor: hexColor,
      borderColor: hexColor.optional(),
      order: z.coerce.number().int().min(0).default(99),
      isDefault: z.boolean().default(false),
      isTerminal: z.boolean().default(false),
      allowedTransitions: z.array(z.string()).default([]),
    }).parse(req.body ?? {});

    if (body.isDefault) {
      await StatusConfig.updateMany({ entityType: body.entityType }, { $set: { isDefault: false } });
    }
    const created = await StatusConfig.create({ ...body, isActive: true, isSystem: false });
    await recordAuditLog(req, { action: "status.created", targetType: "status_config", targetId: String(created._id), details: { entityType: body.entityType, code: body.code } });
    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
}

export async function updateStatus(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = String(req.params.id);
    const body = z.object({
      label: z.string().min(1).max(80).optional(),
      description: z.string().max(300).optional(),
      bgColor: hexColor.optional(),
      textColor: hexColor.optional(),
      borderColor: hexColor.optional(),
      order: z.coerce.number().int().min(0).optional(),
      isDefault: z.boolean().optional(),
      isTerminal: z.boolean().optional(),
      isActive: z.boolean().optional(),
      allowedTransitions: z.array(z.string()).optional(),
    }).parse(req.body ?? {});

    const existing = await StatusConfig.findById(id);
    if (!existing) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Status not found" } });
      return;
    }
    if (body.isDefault) {
      await StatusConfig.updateMany({ entityType: existing.entityType }, { $set: { isDefault: false } });
    }
    Object.assign(existing, body);
    await existing.save();
    await recordAuditLog(req, { action: "status.updated", targetType: "status_config", targetId: id, details: body });
    res.json({ data: existing });
  } catch (err) {
    next(err);
  }
}

export async function resetStatusColors(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const { entityType } = z.object({ entityType: z.enum(["LEAD", "EMAIL_WORKFLOW"]) }).parse(req.body ?? {});
    const defaults = entityType === "LEAD" ? DEFAULT_LEAD_STATUSES : DEFAULT_EMAIL_WORKFLOW_STATUSES;
    for (const d of defaults) {
      await StatusConfig.updateOne(
        { entityType, code: d.code },
        { $set: { bgColor: d.bgColor, textColor: d.textColor, borderColor: d.borderColor } },
      );
    }
    await recordAuditLog(req, { action: "status.colors_reset", targetType: "status_config", targetId: entityType });
    const items = await StatusConfig.find({ entityType }).sort({ order: 1 }).lean();
    res.json({ data: { items } });
  } catch (err) {
    next(err);
  }
}

export async function getStatusHistory(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = {};
    if (typeof req.query.entityType === "string") filter.entityType = req.query.entityType;
    if (typeof req.query.entityId === "string") filter.entityId = req.query.entityId;
    const items = await StatusHistory.find(filter).sort({ changedAt: -1 }).limit(100).lean();
    res.json({ data: { items } });
  } catch (err) {
    next(err);
  }
}

/** Update business workflow status on a CRM email — strictly separate from technical delivery/replyStatus & read/unread! */
export async function updateEmailWorkflowStatus(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const id = String(req.params.id);
    const body = z.object({
      workflowStatus: z.string().min(1),
      reason: z.string().max(300).optional(),
      followUpDate: z.string().nullable().optional(),
      note: z.string().max(2000).optional(),
    }).parse(req.body ?? {});

    const email = await Email.findById(id);
    if (!email) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Email not found" } });
      return;
    }

    const previousStatus = String(email.workflowStatus ?? "UNREAD");
    email.workflowStatus = body.workflowStatus;
    if ("followUpDate" in body) {
      email.followUpDate = body.followUpDate ? new Date(body.followUpDate) : null;
    }
    if (body.note) {
      email.internalNotes.push({
        authorId: String(req.user!._id),
        authorName: req.user!.name,
        text: body.note,
      });
    }
    await email.save();

    await StatusHistory.create({
      entityType: "EMAIL_WORKFLOW",
      entityId: id,
      previousStatus,
      newStatus: body.workflowStatus,
      changedById: String(req.user!._id),
      changedByName: req.user!.name,
      reason: body.reason ?? null,
      source: "manual",
    });

    await recordAuditLog(req, {
      action: "email.workflow_status_changed",
      targetType: "email",
      targetId: id,
      details: { previousStatus, newStatus: body.workflowStatus },
    });

    res.json({
      data: {
        id: String(email._id),
        workflowStatus: email.workflowStatus,
        // Returned separately to guarantee UI never confuses business workflow with delivery!
        replyStatus: email.replyStatus,
        followUpDate: email.followUpDate,
      },
    });
  } catch (err) {
    next(err);
  }
}

/** Preview how many records use a status before safe retirement & reassignment. */
export async function previewRetireStatus(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const status = await StatusConfig.findById(req.params.id).lean();
    if (!status) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Status not found" } });
      return;
    }
    let affectedCount = 0;
    if (status.entityType === "LEAD") {
      const repo = await getLeadsRepository();
      const list = await repo.list({ status: String(status.code), limit: 1 });
      affectedCount = list.total;
    } else {
      affectedCount = await Email.countDocuments({ workflowStatus: String(status.code) });
    }
    res.json({
      data: {
        statusId: String(status._id),
        code: status.code,
        label: status.label,
        entityType: status.entityType,
        affectedCount,
      },
    });
  } catch (err) {
    next(err);
  }
}

/** Safe retirement: reassign affected records to replacementCode, preserve full StatusHistory, disable old status. */
export async function retireAndReassignStatus(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const body = z.object({
      replacementCode: z.string().min(1),
      reason: z.string().max(300).optional(),
    }).parse(req.body ?? {});

    const status = await StatusConfig.findById(req.params.id);
    if (!status) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Status not found" } });
      return;
    }
    if (status.code === body.replacementCode) {
      res.status(400).json({ error: { code: "INVALID_REPLACEMENT", message: "Replacement status must differ from the retired status." } });
      return;
    }
    const replacement = await StatusConfig.findOne({
      entityType: status.entityType,
      code: body.replacementCode,
      isActive: true,
    }).lean();
    if (!replacement) {
      res.status(404).json({ error: { code: "REPLACEMENT_NOT_FOUND", message: "Active replacement status not found." } });
      return;
    }

    let reassignedCount = 0;
    const reasonText = body.reason || `Status "${status.code}" retired and reassigned to "${replacement.code}"`;

    if (status.entityType === "LEAD") {
      const repo = await getLeadsRepository();
      if (repo.engine === "mongodb") {
        const affected = await Lead.find({ status: status.code }).select("_id status statusHistory").lean();
        for (const l of affected) {
          await repo.update(String(l._id), {
            status: String(replacement.code),
            statusHistory: [
              ...(Array.isArray(l.statusHistory) ? l.statusHistory : []),
              {
                previousStatus: String(status.code),
                newStatus: String(replacement.code),
                changedById: String(req.user!._id),
                changedByName: req.user!.name,
                reason: reasonText,
                source: "manual",
                changedAt: new Date().toISOString(),
              },
            ],
          });
          await StatusHistory.create({
            entityType: "LEAD",
            entityId: String(l._id),
            previousStatus: String(status.code),
            newStatus: String(replacement.code),
            changedById: String(req.user!._id),
            changedByName: req.user!.name,
            reason: reasonText,
            source: "manual",
          });
          reassignedCount += 1;
        }
      } else {
        const affected = await repo.list({ status: String(status.code), limit: 100 });
        for (const l of affected.items) {
          await repo.update(l.id, {
            status: String(replacement.code),
            statusHistory: [
              ...l.statusHistory,
              {
                previousStatus: String(status.code),
                newStatus: String(replacement.code),
                changedById: String(req.user!._id),
                changedByName: req.user!.name,
                reason: reasonText,
                source: "manual",
                changedAt: new Date().toISOString(),
              },
            ],
          });
          await StatusHistory.create({
            entityType: "LEAD",
            entityId: l.id,
            previousStatus: String(status.code),
            newStatus: String(replacement.code),
            changedById: String(req.user!._id),
            changedByName: req.user!.name,
            reason: reasonText,
            source: "manual",
          });
          reassignedCount += 1;
        }
      }
    } else {
      const affected = await Email.find({ workflowStatus: status.code }).select("_id").lean();
      if (affected.length > 0) {
        await Email.updateMany(
          { _id: { $in: affected.map((e) => e._id) } },
          { $set: { workflowStatus: String(replacement.code) } },
        );
        await StatusHistory.insertMany(
          affected.map((e) => ({
            entityType: "EMAIL_WORKFLOW",
            entityId: String(e._id),
            previousStatus: String(status.code),
            newStatus: String(replacement.code),
            changedById: String(req.user!._id),
            changedByName: req.user!.name,
            reason: reasonText,
            source: "manual",
          })),
        );
        reassignedCount = affected.length;
      }
    }

    status.isActive = false;
    status.isDefault = false;
    await status.save();

    await recordAuditLog(req, {
      action: "status.retired_and_reassigned",
      targetType: "status_config",
      targetId: String(status._id),
      details: { retiredCode: status.code, replacementCode: replacement.code, reassignedCount, reason: reasonText },
    });

    res.json({
      data: {
        ok: true,
        retiredCode: status.code,
        replacementCode: replacement.code,
        reassignedCount,
      },
    });
  } catch (err) {
    next(err);
  }
}
