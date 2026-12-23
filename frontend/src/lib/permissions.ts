import type { Me, ModuleKey, Permission } from "@/types/api";

export const can = (me: Me | null | undefined, permission: Permission): boolean => {
  if (!me) return false;
  if (me.role === "SUPER_ADMIN") return true;
  return me.permissions.includes(permission);
};

export const canAny = (me: Me | null | undefined, permissions: Permission[]): boolean => {
  if (!me) return false;
  if (me.role === "SUPER_ADMIN") return true;
  return permissions.some((p) => me.permissions.includes(p));
};

export const isSuperAdmin = (me: Me | null | undefined): boolean => me?.role === "SUPER_ADMIN";

export const isAdminLike = (me: Me | null | undefined): boolean =>
  me?.role === "SUPER_ADMIN" || me?.role === "ADMIN";

export const isTeamLeader = (me: Me | null | undefined): boolean => me?.role === "TEAM_LEADER";

export const hasModuleAccess = (me: Me | null | undefined, module: ModuleKey): boolean => {
  if (!me) return false;
  if (me.role === "SUPER_ADMIN") return true;
  if (module === "HRMS") {
    return me.modules.includes("HRMS") || can(me, "hrms:read");
  }
  if (module === "CMS") {
    return me.modules.includes("CMS") || can(me, "cms:read");
  }
  if (module === "CRM") {
    return me.modules.includes("CRM") || can(me, "crm:read");
  }
  return false;
};

export const sanitizeRedirectPath = (target: string | null | undefined, fallback = "/"): string => {
  if (!target) return fallback;
  const trimmed = target.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return fallback;
  }
  return trimmed;
};
