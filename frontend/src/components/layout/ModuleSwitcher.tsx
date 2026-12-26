"use client";

import { ChevronDown, Grid, Lock } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { detectModuleFromPath, ERP_MODULES } from "@/lib/modules";
import type { Me } from "@/types/api";

export function ModuleSwitcher({ me }: { me?: Me }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const activeModule = detectModuleFromPath(pathname);

  const currentLabel =
    activeModule === "CATALOG"
      ? "Modules"
      : activeModule === "ADMIN"
        ? "Administration"
        : activeModule;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
      >
        <Grid className="h-4 w-4 text-blue-700" />
        <span>{currentLabel}</span>
        <ChevronDown className="h-4 w-4 text-slate-500" />
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-30"
            aria-hidden="true"
            onClick={() => setOpen(false)}
          />
          <div
            role="menu"
            className="absolute left-0 z-40 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-2 shadow-xl"
          >
            <Link
              href="/"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100"
            >
              <span>All Modules (Catalog)</span>
            </Link>
            <div className="my-1.5 border-t border-slate-100" />
            {ERP_MODULES.map((mod) => {
              const allowed = mod.hasAccess(me);
              const isComingSoon = mod.status === "coming_soon";
              const disabled = isComingSoon || !allowed;

              if (disabled) {
                return (
                  <div
                    key={mod.id}
                    aria-disabled="true"
                    className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm text-slate-400"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-600">{mod.shortName}</p>
                      <p className="truncate text-xs text-slate-400">{mod.name}</p>
                    </div>
                    {isComingSoon ? (
                      <Badge variant="info" className="shrink-0 whitespace-nowrap">
                        Coming soon
                      </Badge>
                    ) : (
                      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-slate-500">
                        <Lock className="h-3.5 w-3.5" />
                        No access
                      </span>
                    )}
                  </div>
                );
              }

              return (
                <Link
                  key={mod.id}
                  href={mod.entryHref}
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm transition-colors ${
                    activeModule === mod.id
                      ? "bg-blue-50 text-blue-900"
                      : "text-slate-800 hover:bg-slate-100"
                  }`}
                >
                  <div>
                    <p className="font-semibold">{mod.shortName}</p>
                    <p className="text-xs text-slate-500">{mod.name}</p>
                  </div>
                  {activeModule === mod.id && <Badge variant="info">Active</Badge>}
                </Link>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
