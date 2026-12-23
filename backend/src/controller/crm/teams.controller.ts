import type { Response } from "express";
import type { AuthedRequest } from "../../middleware/auth.ts";
import { Email } from "../../models/crm/email.model.ts";
import { Task } from "../../models/crm/task.model.ts";
import { Team } from "../../models/crm/team.model.ts";
import { User } from "../../models/user.model.ts";
import { toDto } from "../../utils/paginate.ts";

export async function listTeams(req: AuthedRequest, res: Response) {
  const department = req.query.department ? String(req.query.department) : undefined;
  const filter = department ? { department } : {};
  const [teams, users] = await Promise.all([
    Team.find(filter).sort({ createdAt: -1 }).lean(),
    User.find().select("name").lean(),
  ]);

  const userMap = new Map(users.map((u) => [String(u._id), String(u.name)]));
  const items = teams.map((t) => ({
    ...toDto(t as unknown as Record<string, unknown>),
    leaderName: userMap.get(String(t.leaderId)) ?? "Unknown",
    adminName: t.adminId ? (userMap.get(String(t.adminId)) ?? "Admin") : "Super Admin",
    memberCount: t.memberIds.length,
  }));

  res.json({ data: items });
}

export async function getTeamDetail(req: AuthedRequest, res: Response) {
  const team = await Team.findById(req.params.id).lean();
  if (!team) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Team not found" } });
    return;
  }

  const [membersRaw, emails, tasks, leader, admin] = await Promise.all([
    User.find({ _id: { $in: team.memberIds } }).select("name email").lean(),
    Email.find({ assigneeId: { $in: team.memberIds } }).select("assigneeId").lean(),
    Task.find({ assigneeId: { $in: team.memberIds }, status: { $ne: "DONE" } })
      .select("assigneeId")
      .lean(),
    User.findById(team.leaderId).select("name").lean(),
    team.adminId ? User.findById(team.adminId).select("name").lean() : Promise.resolve(null),
  ]);

  const members = membersRaw.map((u) => ({
    userId: String(u._id),
    name: String(u.name),
    email: String(u.email),
    role: String(u._id) === String(team.leaderId) ? ("LEADER" as const) : ("MEMBER" as const),
    openEmailsCount: emails.filter((e) => String(e.assigneeId) === String(u._id)).length,
    openTasksCount: tasks.filter((t) => String(t.assigneeId) === String(u._id)).length,
  }));

  res.json({
    data: {
      ...toDto(team as unknown as Record<string, unknown>),
      leaderName: leader?.name ?? "Unknown",
      adminName: admin?.name ?? "Super Admin",
      memberCount: members.length,
      members,
    },
  });
}

export async function createTeam(req: AuthedRequest, res: Response) {
  const { name, department, leaderId } = req.body ?? {};
  if (!name || !department || !leaderId) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Missing team fields" } });
    return;
  }

  const team = await Team.create({
    name: String(name).trim(),
    department,
    isActive: true,
    leaderId,
    adminId: req.user?._id,
    memberIds: [leaderId],
  });

  res.status(201).json({ data: toDto(team.toObject() as unknown as Record<string, unknown>) });
}

export async function updateTeam(req: AuthedRequest, res: Response) {
  const team = await Team.findById(req.params.id);
  if (!team) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Team not found" } });
    return;
  }

  const { name, leaderId, isActive } = req.body ?? {};
  if (name !== undefined) team.name = String(name).trim();
  if (leaderId !== undefined) team.leaderId = leaderId;
  if (isActive !== undefined) team.isActive = Boolean(isActive);
  await team.save();

  res.json({ data: toDto(team.toObject() as unknown as Record<string, unknown>) });
}

export async function addTeamMember(req: AuthedRequest, res: Response) {
  const team = await Team.findById(req.params.id);
  if (!team) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Team not found" } });
    return;
  }
  const { userId } = req.body ?? {};
  if (userId) {
    await Team.updateOne({ _id: team._id }, { $addToSet: { memberIds: userId } });
  }
  res.json({ data: { ok: true } });
}

export async function removeTeamMember(req: AuthedRequest, res: Response) {
  const team = await Team.findById(req.params.id);
  if (!team) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Team not found" } });
    return;
  }
  await Team.updateOne({ _id: team._id }, { $pull: { memberIds: req.params.userId } });
  res.json({ data: { ok: true } });
}
