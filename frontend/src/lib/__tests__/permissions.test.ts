import { describe, expect, it } from "vitest";
import { can, hasModuleAccess, isAdminLike, isTeamLeader, sanitizeRedirectPath } from "../permissions";
import type { Me } from "@/types/api";

const baseMe: Me = {
  id: "u1",
  email: "user@company.com",
  name: "Test User",
  role: "MEMBER",
  modules: ["CRM"],
  memberships: [],
  permissions: ["crm:read", "crm:emails:read"],
};

describe("permissions", () => {
  it("evaluates can() for super-admin and regular users", () => {
    expect(can(baseMe, "crm:read")).toBe(true);
    expect(can(baseMe, "cms:write")).toBe(false);
    expect(can({ ...baseMe, role: "SUPER_ADMIN", permissions: [] }, "cms:write")).toBe(true);
    expect(can(null, "crm:read")).toBe(false);
  });

  it("grants module access strictly based on assigned modules and role", () => {
    expect(hasModuleAccess(baseMe, "CMS")).toBe(false);
    expect(hasModuleAccess(baseMe, "CRM")).toBe(true);
    expect(
      hasModuleAccess({ ...baseMe, role: "ADMIN", modules: ["CRM"], permissions: [] }, "CMS"),
    ).toBe(false);
    expect(
      hasModuleAccess({ ...baseMe, role: "ADMIN", modules: ["CMS"], permissions: [] }, "CMS"),
    ).toBe(true);
    expect(
      hasModuleAccess({ ...baseMe, role: "TEAM_LEADER", modules: ["CRM", "CMS"], permissions: [] }, "CMS"),
    ).toBe(true);
  });

  it("identifies admin and team leader helpers accurately", () => {
    expect(isAdminLike({ ...baseMe, role: "ADMIN" })).toBe(true);
    expect(isAdminLike({ ...baseMe, role: "TEAM_LEADER" })).toBe(false);
    expect(isTeamLeader({ ...baseMe, role: "TEAM_LEADER" })).toBe(true);
    expect(isTeamLeader(baseMe)).toBe(false);
  });

  it("sanitizes redirect targets to relative paths only", () => {
    expect(sanitizeRedirectPath("/crm/emails?page=2")).toBe("/crm/emails?page=2");
    expect(sanitizeRedirectPath("https://evil.example.com")).toBe("/");
    expect(sanitizeRedirectPath("//evil.example.com")).toBe("/");
    expect(sanitizeRedirectPath("/\\evil.example.com")).toBe("/");
    expect(sanitizeRedirectPath(null)).toBe("/");
  });
});
