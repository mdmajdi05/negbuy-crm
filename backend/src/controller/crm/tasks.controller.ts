import type { Response } from "express";
import type { AuthedRequest } from "../../middleware/auth.ts";
import { Email } from "../../models/crm/email.model.ts";
import { Task, Template } from "../../models/crm/task.model.ts";
import { User } from "../../models/user.model.ts";
import { paginate, toDto, toDtoList } from "../../utils/paginate.ts";

export async function listTemplates(_req: AuthedRequest, res: Response) {
  const templates = await Template.find().sort({ createdAt: 1 }).lean();
  res.json({ data: toDtoList(templates as unknown as Record<string, unknown>[]) });
}

export async function listTasks(req: AuthedRequest, res: Response) {
  const filter: Record<string, unknown> = {};
  if (req.user?.role === "MEMBER") filter.assigneeId = req.user._id;
  if (req.query.status) filter.status = String(req.query.status);

  const [tasks, users, emails] = await Promise.all([
    Task.find(filter).sort({ createdAt: -1 }).lean(),
    User.find().select("name").lean(),
    Email.find().select("subject").lean(),
  ]);

  const userMap = new Map(users.map((u) => [String(u._id), String(u.name)]));
  const emailMap = new Map(emails.map((e) => [String(e._id), String(e.subject)]));

  const items = tasks.map((t) => ({
    ...toDto(t as unknown as Record<string, unknown>),
    assigneeName: userMap.get(String(t.assigneeId)) ?? "Unknown",
    emailSubject: t.emailId ? (emailMap.get(String(t.emailId)) ?? null) : null,
  }));

  res.json(paginate(items, req.query.page, req.query.limit));
}

export async function createTask(req: AuthedRequest, res: Response) {
  const { title, description, priority, dueDate, assigneeId, emailId } = req.body ?? {};
  const task = await Task.create({
    title: String(title ?? "").trim(),
    description: description ?? null,
    status: "TODO",
    priority: priority ?? "MEDIUM",
    dueDate: dueDate ?? null,
    assigneeId,
    emailId: emailId || null,
  });

  res.status(201).json({ data: toDto(task.toObject() as unknown as Record<string, unknown>) });
}

export async function updateTaskStatus(req: AuthedRequest, res: Response) {
  const task = await Task.findByIdAndUpdate(
    req.params.id,
    { $set: { status: req.body?.status } },
    { returnDocument: "after" },
  ).lean();

  if (!task) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Task not found" } });
    return;
  }
  res.json({ data: toDto(task as unknown as Record<string, unknown>) });
}
