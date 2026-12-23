import type { Me, ModuleKey, Permission, Role } from "@/types/api";
import { can, hasModuleAccess, isSuperAdmin } from "./permissions";

export interface ModuleNavItem {
  label: string;
  href: string;
  icon:
    | "layout-dashboard"
    | "users"
    | "mail"
    | "file-text"
    | "check-square"
    | "globe"
    | "award"
    | "shield"
    | "briefcase"
    | "package"
    | "folder"
    | "search"
    | "share-2"
    | "user-check"
    | "user-plus";
  permission?: Permission;
  roles?: Role[];
  children?: ModuleNavItem[];
}

export interface ErpModuleDefinition {
  id: ModuleKey;
  name: string;
  shortName: string;
  description: string;
  entryHref: string;
  status: "active" | "coming_soon";
  badgeText?: string;
  hasAccess: (me: Me | null | undefined) => boolean;
  navItems: ModuleNavItem[];
}

export const ERP_MODULES: ErpModuleDefinition[] = [
  {
    id: "CRM",
    name: "Customer Relationship Management",
    shortName: "CRM",
    description: "Quotation leads, inbound enquiries, team assignments, templates, and tasks.",
    entryHref: "/crm/dashboard",
    status: "active",
    hasAccess: (me) => hasModuleAccess(me, "CRM"),
    navItems: [
      {
        label: "Dashboard",
        href: "/crm/dashboard",
        icon: "layout-dashboard",
        permission: "crm:dashboard:read",
        children: [
          {
            label: "Dashboard",
            href: "/crm/dashboard",
            icon: "layout-dashboard",
            permission: "crm:dashboard:read",
          },
        ],
      },
      {
        label: "Email & Leads",
        href: "/crm/emails",
        icon: "mail",
        permission: "crm:emails:read",
        children: [
          {
            label: "Emails",
            href: "/crm/emails",
            icon: "mail",
            permission: "crm:emails:read",
          },
          {
            label: "Leads",
            href: "/crm/emails?category=LEAD",
            icon: "user-check",
            permission: "crm:emails:read",
          },
        ],
      },
      {
        label: "Team Assign",
        href: "/crm/teams",
        icon: "users",
        permission: "crm:teams:read",
        children: [
          {
            label: "Teams",
            href: "/crm/teams",
            icon: "users",
            permission: "crm:teams:read",
          },
          {
            label: "Team Leaders",
            href: "/crm/team-leaders",
            icon: "user-plus",
            roles: ["SUPER_ADMIN", "ADMIN"],
          },
          {
            label: "Team Members",
            href: "/crm/team-members",
            icon: "user-plus",
            roles: ["TEAM_LEADER"],
          },
          {
            label: "Templates",
            href: "/crm/templates",
            icon: "file-text",
            permission: "crm:templates:read",
          },
          {
            label: "Tasks",
            href: "/crm/tasks",
            icon: "check-square",
            permission: "crm:tasks:read",
          },
        ],
      },
    ],
  },
  {
    id: "CMS",
    name: "Content Management System",
    shortName: "CMS",
    description: "Multi-website settings, SEO pages, products, categories, brands, blogs, and mailboxes.",
    entryHref: "/cms/websites",
    status: "active",
    hasAccess: (me) => hasModuleAccess(me, "CMS"),
    navItems: [
      {
        label: "Website",
        href: "/cms/websites",
        icon: "globe",
        permission: "cms:read",
        children: [
          { label: "All Websites", href: "/cms/websites", icon: "globe", permission: "cms:read" },
          { label: "Products", href: "/cms/websites/:id/products", icon: "package", permission: "cms:read" },
          { label: "Categories", href: "/cms/websites/:id/categories", icon: "folder", permission: "cms:read" },
          { label: "Brands", href: "/cms/brands", icon: "award", permission: "cms:read" },
          { label: "Blogs", href: "/cms/websites/:id/blogs", icon: "file-text", permission: "cms:read" },
          { label: "Page SEO", href: "/cms/websites/:id/pages", icon: "search", permission: "cms:read" },
          { label: "Social & Contacts", href: "/cms/websites/:id/contacts", icon: "share-2", permission: "cms:read" },
        ],
      },
    ],
  },
  {
    id: "HRMS",
    name: "Human Resource Management",
    shortName: "HRMS",
    description: "Employee directory, attendance, leave requests, and payroll workflows.",
    entryHref: "/hrms",
    status: "coming_soon",
    badgeText: "Coming soon",
    hasAccess: (me) => hasModuleAccess(me, "HRMS"),
    navItems: [{ label: "Overview", href: "/hrms", icon: "briefcase" }],
  },
];

export const getAccessibleNavForModule = (
  me: Me | null | undefined,
  moduleId: ModuleKey,
): ModuleNavItem[] => {
  const mod = ERP_MODULES.find((m) => m.id === moduleId);
  if (!mod || !mod.hasAccess(me)) return [];

  const filterItem = (item: ModuleNavItem): boolean => {
    if (item.roles && (!me || !item.roles.includes(me.role))) return false;
    if (!item.permission) return true;
    return can(me, item.permission) || mod.status === "active";
  };

  return mod.navItems.filter(filterItem).map((item) => ({
    ...item,
    children: item.children ? item.children.filter(filterItem) : undefined,
  }));
};

export const canManageUsers = (me: Me | null | undefined): boolean =>
  isSuperAdmin(me) || me?.role === "ADMIN";

export const detectModuleFromPath = (pathname: string): ModuleKey | "ADMIN" | "CATALOG" => {
  if (pathname.startsWith("/crm")) return "CRM";
  if (pathname.startsWith("/cms")) return "CMS";
  if (pathname.startsWith("/hrms")) return "HRMS";
  if (pathname.startsWith("/admin")) return "ADMIN";
  return "CATALOG";
};
