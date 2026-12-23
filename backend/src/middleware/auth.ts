import type { NextFunction, Request, Response } from "express";
import { Team } from "../models/crm/team.model.ts";
import {
  type Department,
  type ModuleKey,
  type Role,
  Session,
  User,
  type UserDoc,
} from "../models/user.model.ts";

export interface AuthedRequest extends Request {
  user?: UserDoc;
}

export function getPermissionsForRoleAndModules(role: Role, modules: ModuleKey[]): string[] {
  if (role === "SUPER_ADMIN") {
    return [
      "crm:read",
      "crm:dashboard:read",
      "crm:teams:read",
      "crm:teams:write",
      "crm:emails:read",
      "crm:emails:write",
      "crm:emails:label",
      "crm:emails:assign_team",
      "crm:emails:assign_member",
      "crm:templates:read",
      "crm:templates:send",
      "crm:tasks:read",
      "crm:tasks:write",
      "cms:read",
      "cms:write",
      "cms:mailboxes:write",
      "users:read",
      "users:write",
      "users:create_admin",
      "users:create_leader",
      "users:create_member",
      "admins:write",
    ];
  }

  const perms = new Set<string>();

  if (modules.includes("CRM")) {
    perms.add("crm:read");
    perms.add("crm:dashboard:read");
    perms.add("crm:emails:read");
    perms.add("crm:templates:read");
    perms.add("crm:templates:send");
    perms.add("crm:tasks:read");

    if (role === "TEAM_LEADER") {
      perms.add("crm:teams:read");
      perms.add("crm:emails:write");
      perms.add("crm:emails:label");
      perms.add("crm:emails:assign_member");
      perms.add("crm:tasks:write");
      perms.add("users:read");
      perms.add("users:create_member");
    }

    if (role === "ADMIN") {
      perms.add("crm:teams:read");
      perms.add("crm:teams:write");
      perms.add("crm:emails:write");
      perms.add("crm:emails:label");
      perms.add("crm:emails:assign_team");
      perms.add("crm:emails:assign_member");
      perms.add("crm:tasks:write");
      perms.add("users:read");
      perms.add("users:write");
      perms.add("users:create_leader");
      perms.add("users:create_member");
    }
  }

  if (modules.includes("CMS") && (role === "ADMIN" || role === "TEAM_LEADER")) {
    perms.add("cms:read");
    perms.add("cms:write");
    if (role === "ADMIN") {
      perms.add("cms:mailboxes:write");
    }
  }

  if (modules.includes("HRMS")) {
    perms.add("hrms:read");
  }

  return Array.from(perms);
}

export async function toPublicMe(user: UserDoc) {
  const teams = await Team.find({
    $or: [{ leaderId: user._id }, { memberIds: user._id }],
  }).lean();

  const memberships = teams.map((t) => ({
    teamId: String(t._id),
    teamName: String(t.name),
    department: t.department as Department,
    role: String(t.leaderId) === String(user._id) ? ("LEADER" as const) : ("MEMBER" as const),
  }));

  return {
    id: String(user._id),
    email: user.email,
    name: user.name,
    phone: user.phone ?? null,
    avatarUrl: user.avatarUrl ?? null,
    role: user.role as Role,
    department: (user.department as Department | null) ?? null,
    teamId: user.teamId ? String(user.teamId) : null,
    modules: user.modules as ModuleKey[],
    memberships,
    permissions: user.permissions,
    createdAt: user.createdAt,
  };
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const token = req.cookies?.access_token as string | undefined;
    if (!token) {
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Not authenticated" } });
      return;
    }

    const session = await Session.findOne({ token }).lean();
    if (!session) {
      res.clearCookie("access_token", { path: "/" });
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Session expired" } });
      return;
    }

    const user = (await User.findById(session.userId).lean()) as UserDoc | null;
    if (!user || !user.isActive) {
      res.clearCookie("access_token", { path: "/" });
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "User inactive" } });
      return;
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...roles: Role[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Not authenticated" } });
      return;
    }
    if (!roles.includes(req.user.role as Role)) {
      res.status(403).json({
        error: { code: "FORBIDDEN", message: "You do not have permission for this action" },
      });
      return;
    }
    next();
  };
}

export function requireModule(moduleKey: ModuleKey) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Not authenticated" } });
      return;
    }

    if (user.role === "SUPER_ADMIN") {
      next();
      return;
    }

    if (!user.modules.includes(moduleKey)) {
      res.status(403).json({
        error: { code: "FORBIDDEN", message: `${moduleKey} access is not granted for this user` },
      });
      return;
    }

    next();
  };
}
