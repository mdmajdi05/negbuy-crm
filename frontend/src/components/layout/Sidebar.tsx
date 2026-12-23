"use client";

import {
  Award,
  Briefcase,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  Globe,
  LayoutDashboard,
  LayoutGrid,
  Mail,
  Package,
  Search,
  Share2,
  Shield,
  UserCheck,
  UserCircle,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useGetWebsitesQuery } from "@/features/cms/cmsApi";
import {
  canManageUsers,
  detectModuleFromPath,
  ERP_MODULES,
  getAccessibleNavForModule,
  type ModuleNavItem,
} from "@/lib/modules";
import { hasModuleAccess } from "@/lib/permissions";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setSidebarOpen } from "@/store/uiSlice";
import type { Me } from "@/types/api";

function NavIcon({ icon }: { icon: ModuleNavItem["icon"] }) {
  const props = { className: "h-4 w-4 shrink-0" };
  switch (icon) {
    case "layout-dashboard":
      return <LayoutDashboard {...props} />;
    case "users":
      return <Users {...props} />;
    case "mail":
      return <Mail {...props} />;
    case "file-text":
      return <FileText {...props} />;
    case "check-square":
      return <CheckSquare {...props} />;
    case "globe":
      return <Globe {...props} />;
    case "award":
      return <Award {...props} />;
    case "shield":
      return <Shield {...props} />;
    case "briefcase":
      return <Briefcase {...props} />;
    case "package":
      return <Package {...props} />;
    case "folder":
      return <Folder {...props} />;
    case "search":
      return <Search {...props} />;
    case "share-2":
      return <Share2 {...props} />;
    case "user-check":
      return <UserCheck {...props} />;
    case "user-plus":
      return <UserPlus {...props} />;
  }
}

function SidebarContent({ me }: { me?: Me }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const dispatch = useAppDispatch();

  const canCms = hasModuleAccess(me, "CMS");
  const { data: websitesData } = useGetWebsitesQuery({ page: 1 }, { skip: !canCms });

  const websiteIdMatch = pathname.match(/^\/cms\/websites\/([^/]+)/);
  const activeWebsiteId = websiteIdMatch?.[1] ?? websitesData?.items[0]?.id;

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    "CRM:Dashboard": true,
    "CRM:Email & Leads": true,
    "CRM:Team Assign": true,
    "CMS:Website": true,
  });

  const currentModule = detectModuleFromPath(pathname);
  const appName = process.env.NEXT_PUBLIC_APP_NAME ?? "ERP";
  const visibleModules = ERP_MODULES.filter(
    (mod) => mod.status === "active" && mod.hasAccess(me) && mod.id === currentModule,
  );

  const resolveHref = (rawHref: string): string => {
    if (!rawHref.includes(":id")) return rawHref;
    return activeWebsiteId ? rawHref.replace(":id", activeWebsiteId) : "/cms/websites";
  };

  const isItemActive = (href: string): boolean => {
    const resolved = resolveHref(href);
    const [targetPath, targetQuery] = resolved.split("?");
    if (!targetPath) return false;

    if (targetQuery) {
      const targetParams = new URLSearchParams(targetQuery);
      if (pathname !== targetPath) return false;
      for (const [k, v] of targetParams.entries()) {
        if (searchParams.get(k) !== v) return false;
      }
      return true;
    }

    if (targetPath === "/crm/emails" && searchParams.get("category") === "LEAD") {
      return false;
    }

    if (targetPath === "/cms/websites") {
      return pathname === "/cms/websites";
    }

    return pathname === targetPath || pathname.startsWith(`${targetPath}/`);
  };

  const toggleGroup = (key: string) => {
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="flex h-full flex-col border-r border-slate-800/80 bg-slate-950 text-slate-200">
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-800/80 px-5">
        <Link
          href="/"
          onClick={() => dispatch(setSidebarOpen(false))}
          className="flex items-center gap-2.5 font-semibold tracking-tight text-white"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold text-white shadow-xs">
            {appName.slice(0, 2).toUpperCase()}
          </span>
          <span className="text-sm font-semibold">{appName} Workspace</span>
        </Link>
        <button
          type="button"
          onClick={() => dispatch(setSidebarOpen(false))}
          aria-label="Close navigation menu"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav
        aria-label="Primary navigation"
        className="sidebar-scroll flex-1 space-y-5 overflow-y-auto px-3 py-4"
      >
        <div>
          <Link
            href="/"
            onClick={() => dispatch(setSidebarOpen(false))}
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              pathname === "/"
                ? "bg-blue-600/15 text-blue-400 ring-1 ring-inset ring-blue-500/30"
                : "text-slate-300 hover:bg-slate-900 hover:text-white"
            }`}
          >
            <LayoutGrid className="h-4 w-4" />
            <span>Module Catalog</span>
          </Link>
        </div>

        {visibleModules.map((mod) => {
          const items = getAccessibleNavForModule(me, mod.id);
          if (items.length === 0) return null;

          return (
            <div key={mod.id}>
              <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {mod.shortName}
              </p>
              <ul className="space-y-1">
                {items.map((item) => {
                  if (item.children && item.children.length > 0) {
                    const groupKey = `${mod.id}:${item.label}`;
                    const hasActiveChild = item.children.some((c) => isItemActive(c.href));
                    const isOpen = openGroups[groupKey] ?? hasActiveChild;

                    return (
                      <li key={groupKey}>
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => toggleGroup(groupKey)}
                          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors cursor-pointer ${
                            hasActiveChild
                              ? "text-white bg-slate-900"
                              : "text-slate-300 hover:bg-slate-900 hover:text-white"
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            <NavIcon icon={item.icon} />
                            <span>{item.label}</span>
                          </span>
                          {isOpen ? (
                            <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
                          )}
                        </button>

                        {isOpen && (
                          <ul className="mt-1 ml-3.5 space-y-0.5 border-l border-slate-800 pl-3">
                            {item.children.map((child) => {
                              const resolved = resolveHref(child.href);
                              const active = isItemActive(child.href);
                              return (
                                <li key={child.label}>
                                  <Link
                                    href={resolved}
                                    onClick={() => dispatch(setSidebarOpen(false))}
                                    className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] transition-colors ${
                                      active
                                        ? "bg-blue-600/15 font-medium text-blue-400"
                                        : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
                                    }`}
                                  >
                                    <NavIcon icon={child.icon} />
                                    <span>{child.label}</span>
                                  </Link>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </li>
                    );
                  }

                  const resolved = resolveHref(item.href);
                  const active = isItemActive(item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={resolved}
                        onClick={() => dispatch(setSidebarOpen(false))}
                        className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                          active
                            ? "bg-blue-600/15 text-blue-400"
                            : "text-slate-300 hover:bg-slate-900 hover:text-white"
                        }`}
                      >
                        <NavIcon icon={item.icon} />
                        <span>{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}

        {canManageUsers(me) && (
          <div>
            <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Administration
            </p>
            <ul className="space-y-1">
              <li>
                <Link
                  href="/admin/users"
                  onClick={() => dispatch(setSidebarOpen(false))}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    pathname.startsWith("/admin/users")
                      ? "bg-blue-600/15 text-blue-400 ring-1 ring-inset ring-blue-500/30"
                      : "text-slate-300 hover:bg-slate-900 hover:text-white"
                  }`}
                >
                  <Shield className="h-4 w-4 shrink-0" />
                  <span>User Management</span>
                </Link>
              </li>
            </ul>
          </div>
        )}
      </nav>

      <div className="shrink-0 border-t border-slate-800/80 p-3">
        <Link
          href="/profile"
          onClick={() => dispatch(setSidebarOpen(false))}
          className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
            pathname.startsWith("/profile")
              ? "bg-blue-600/15 text-blue-400"
              : "text-slate-300 hover:bg-slate-900 hover:text-white"
          }`}
        >
          <UserCircle className="h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{me?.name ?? "Profile"}</p>
            {me?.email && <p className="truncate text-[11px] text-slate-500">{me.email}</p>}
          </div>
        </Link>
      </div>
    </div>
  );
}

export function Sidebar({ me }: { me?: Me }) {
  const sidebarOpen = useAppSelector((s) => s.ui.sidebarOpen);
  const dispatch = useAppDispatch();

  const inner = (
    <Suspense fallback={<div className="h-full bg-slate-950" />}>
      <SidebarContent me={me} />
    </Suspense>
  );

  return (
    <>
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-20 lg:block lg:w-64">
        {inner}
      </aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            aria-hidden="true"
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => dispatch(setSidebarOpen(false))}
          />
          <aside className="relative z-50 w-72 max-w-[85vw]">{inner}</aside>
        </div>
      )}
    </>
  );
}
