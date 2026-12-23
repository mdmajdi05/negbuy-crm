import { describe, expect, it } from "vitest";
import { detectModuleFromPath, ERP_MODULES, getAccessibleNavForModule } from "../modules";
import type { Me } from "@/types/api";

describe("modular registry", () => {
  it("defines CRM, CMS, and coming-soon HRMS modules", () => {
    const ids = ERP_MODULES.map((m) => m.id);
    expect(ids).toEqual(["CRM", "CMS", "HRMS"]);
    expect(ERP_MODULES.find((m) => m.id === "HRMS")?.status).toBe("coming_soon");
  });

  it("returns only CRM navigation for a CRM member", () => {
    const member: Me = {
      id: "m1",
      email: "m1@company.com",
      name: "Member One",
      role: "MEMBER",
      modules: ["CRM"],
      memberships: [],
      permissions: ["crm:read", "crm:emails:read", "crm:tasks:read", "crm:templates:read"],
    };
    expect(getAccessibleNavForModule(member, "CRM").length).toBeGreaterThan(0);
    expect(getAccessibleNavForModule(member, "CMS")).toEqual([]);
  });

  it("detects active module from pathname", () => {
    expect(detectModuleFromPath("/crm/emails")).toBe("CRM");
    expect(detectModuleFromPath("/cms/websites/1/products")).toBe("CMS");
    expect(detectModuleFromPath("/hrms")).toBe("HRMS");
    expect(detectModuleFromPath("/admin/users")).toBe("ADMIN");
    expect(detectModuleFromPath("/")).toBe("CATALOG");
  });
});
