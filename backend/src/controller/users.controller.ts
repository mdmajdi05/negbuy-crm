import crypto from "node:crypto";
import type { Response } from "express";
import {
  type AuthedRequest,
  getPermissionsForRoleAndModules,
  toPublicMe,
} from "../middleware/auth.ts";
import { Team } from "../models/crm/team.model.ts";
import {
  type Department,
  type ModuleKey,
  type Role,
  Session,
  User,
  type UserDoc,
} from "../models/user.model.ts";
import { hashPassword, verifyPassword } from "../utils/hash.ts";
import { paginate, toDto } from "../utils/paginate.ts";

export async function listUsers(req: AuthedRequest, res: Response) {
  const actor = req.user!;
  if (actor.role === "MEMBER") {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "Members cannot view user directory" } });
    return;
  }

  const q = String(req.query.q ?? "").trim();
  const roleFilter = req.query.role ? String(req.query.role) : undefined;
  const deptFilter = req.query.department ? String(req.query.department) : undefined;

  const filter: Record<string, unknown> = {};

  if (actor.role === "ADMIN") {
    filter.role = { $in: ["TEAM_LEADER", "MEMBER"] };
  } else if (actor.role === "TEAM_LEADER") {
    filter.role = "MEMBER";
    if (actor.teamId) {
      filter.$or = [{ teamId: actor.teamId }, { createdBy: actor._id }];
    } else if (actor.department) {
      filter.department = actor.department;
    } else {
      filter.createdBy = actor._id;
    }
  }

  if (roleFilter && actor.role === "SUPER_ADMIN") {
    filter.role = roleFilter;
  } else if (roleFilter && actor.role === "ADMIN" && (roleFilter === "TEAM_LEADER" || roleFilter === "MEMBER")) {
    filter.role = roleFilter;
  }

  if (deptFilter) {
    filter.department = deptFilter;
  }

  if (q) {
    const searchClause = [
      { name: { $regex: q, $options: "i" } },
      { email: { $regex: q, $options: "i" } },
    ];
    if (filter.$or) {
      filter.$and = [{ $or: filter.$or }, { $or: searchClause }];
      delete filter.$or;
    } else {
      filter.$or = searchClause;
    }
  }

  const users = await User.find(filter).sort({ createdAt: -1 }).lean();
  const items = users.map((u) => {
    const dto = toDto(u as unknown as Record<string, unknown>);
    const { passwordHash: _ph, pendingOtp: _otp, ...safe } = dto as Record<string, unknown>;
    return safe;
  });

  res.json(paginate(items, req.query.page, req.query.limit));
}

export async function createUser(req: AuthedRequest, res: Response) {
  const actor = req.user!;
  if (actor.role === "MEMBER") {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "Members cannot create users" } });
    return;
  }

  const { email, name, phone, password, role, department, teamId, modules } = req.body ?? {};
  if (!email || !name) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Name and email are required" } });
    return;
  }

  let targetRole = role as Role;
  let targetModules = (Array.isArray(modules) ? modules : []) as ModuleKey[];
  let targetDepartment: Department | null = department ?? null;
  let targetTeamId: string | null = teamId ?? null;

  if (actor.role === "SUPER_ADMIN") {
    if (!["ADMIN", "TEAM_LEADER", "MEMBER"].includes(targetRole)) {
      res.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Invalid target role" },
      });
      return;
    }
    if (targetModules.length === 0) {
      res.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Select at least one module" },
      });
      return;
    }
  } else if (actor.role === "ADMIN") {
    if (targetRole !== "TEAM_LEADER" && targetRole !== "MEMBER") {
      res.status(403).json({
        error: {
          code: "FORBIDDEN",
          message: "Admins can only create Team Leaders or Members",
        },
      });
      return;
    }
    // Admin can only delegate modules they themselves hold
    const actorModules = actor.modules as ModuleKey[];
    targetModules = targetModules.filter((m) => actorModules.includes(m));
    if (targetModules.length === 0) {
      res.status(403).json({
        error: {
          code: "FORBIDDEN",
          message: "You can only assign modules that are granted to your Admin account",
        },
      });
      return;
    }
    if (targetModules.includes("CRM") && targetDepartment !== "SALES" && targetDepartment !== "PURCHASE") {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Select SALES or PURCHASE department for CRM users",
          details: { department: "Department is required (SALES or PURCHASE)" },
        },
      });
      return;
    }
  } else if (actor.role === "TEAM_LEADER") {
    // Team leader can ONLY create MEMBER inside their own department and team
    targetRole = "MEMBER";
    const actorModules = actor.modules as ModuleKey[];
    const requested = targetModules.length > 0 ? targetModules : actorModules;
    targetModules = requested.filter((m) => actorModules.includes(m));
    if (targetModules.length === 0) targetModules = [...actorModules];
    targetDepartment = (actor.department as Department | null) ?? null;

    // Resolve team led by this Team Leader
    const ledTeam =
      (actor.teamId ? await Team.findById(actor.teamId) : null) ??
      (await Team.findOne({ leaderId: actor._id }));
    targetTeamId = ledTeam ? String(ledTeam._id) : null;
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const existing = await User.findOne({ email: normalizedEmail }).lean();
  if (existing) {
    res.status(409).json({
      error: {
        code: "EMAIL_EXISTS",
        message: "A user with this email already exists",
        details: { email: "Email already registered" },
      },
    });
    return;
  }

  const hasPassword = typeof password === "string" && password.trim().length >= 8;

  const created = await User.create({
    email: normalizedEmail,
    name: String(name).trim(),
    phone: phone ? String(phone).trim() : null,
    passwordHash: hashPassword(hasPassword ? password : crypto.randomUUID()),
    role: targetRole,
    department: targetDepartment,
    teamId: targetTeamId,
    createdBy: actor._id,
    modules: targetModules,
    permissions: getPermissionsForRoleAndModules(targetRole, targetModules),
    isActive: true,
    isVerified: hasPassword,
    pendingOtp: hasPassword ? null : "123456",
  });

  // If Team Leader created a Member and has a team, auto-add member to that team
  if (actor.role === "TEAM_LEADER" && targetTeamId) {
    await Team.updateOne({ _id: targetTeamId }, { $addToSet: { memberIds: created._id } });
  }

  res.status(201).json({ data: toDto(created.toObject() as unknown as Record<string, unknown>) });
}

export async function updateUser(req: AuthedRequest, res: Response) {
  const actor = req.user!;
  if (actor.role === "MEMBER") {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "Forbidden" } });
    return;
  }

  const user = await User.findById(req.params.id);
  if (!user) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "User not found" } });
    return;
  }

  if (actor.role === "ADMIN" && (user.role === "SUPER_ADMIN" || user.role === "ADMIN")) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "Cannot modify Admin or Super Admin" } });
    return;
  }

  if (actor.role === "TEAM_LEADER" && user.role !== "MEMBER") {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "Team Leaders can only manage Members" } });
    return;
  }

  const { role, department, modules, isActive } = req.body ?? {};
  if (role !== undefined && actor.role === "SUPER_ADMIN") user.role = role;
  if (department !== undefined && actor.role !== "TEAM_LEADER") user.department = department;
  if (Array.isArray(modules)) {
    const allowed = actor.role === "SUPER_ADMIN" ? (modules as ModuleKey[]) : (modules as ModuleKey[]).filter((m) => (actor.modules as ModuleKey[]).includes(m));
    if (allowed.length > 0) user.modules = allowed;
  }
  if (isActive !== undefined) user.isActive = Boolean(isActive);

  user.permissions = getPermissionsForRoleAndModules(
    user.role as Role,
    user.modules as ModuleKey[],
  );
  await user.save();

  res.json({ data: toDto(user.toObject() as unknown as Record<string, unknown>) });
}

export async function updateMyProfile(req: AuthedRequest, res: Response) {
  const user = await User.findById(req.user!._id);
  if (!user) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "User not found" } });
    return;
  }
  const { name, phone } = req.body ?? {};
  if (name) user.name = String(name).trim();
  if (phone !== undefined) user.phone = phone ? String(phone).trim() : null;
  await user.save();

  res.json({ data: await toPublicMe(user.toObject() as UserDoc) });
}

export async function uploadMyAvatar(req: AuthedRequest, res: Response) {
  const user = await User.findById(req.user!._id);
  if (user) {
    user.avatarUrl = `/uploads/avatar-${String(user._id)}.png`;
    await user.save();
  }
  res.json({ data: { avatarUrl: user?.avatarUrl ?? "" } });
}

export async function changeMyPassword(req: AuthedRequest, res: Response) {
  const { currentPassword, newPassword } = req.body ?? {};
  const user = await User.findById(req.user!._id);
  if (!user || !verifyPassword(String(currentPassword ?? ""), user.passwordHash)) {
    res.status(400).json({
      error: {
        code: "INVALID_PASSWORD",
        message: "Current password is incorrect",
        details: { currentPassword: "Incorrect current password" },
      },
    });
    return;
  }
  user.passwordHash = hashPassword(String(newPassword));
  await user.save();
  res.json({ data: { ok: true } });
}

export async function logoutAllMyDevices(req: AuthedRequest, res: Response) {
  await Session.deleteMany({ userId: req.user!._id });
  res.clearCookie("access_token", { path: "/" });
  res.clearCookie("csrf_token", { path: "/" });
  res.json({ data: { ok: true } });
}
