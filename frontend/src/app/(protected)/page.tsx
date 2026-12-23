"use client";

import { ArrowRight, Briefcase, Globe, Lock, Shield, Users } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { useGetMeQuery } from "@/features/auth/authApi";
import { canManageUsers, ERP_MODULES, type ErpModuleDefinition } from "@/lib/modules";

function ModuleIcon({ id }: { id: ErpModuleDefinition["id"] }) {
  if (id === "CRM") return <Users className="h-6 w-6 text-blue-700" />;
  if (id === "CMS") return <Globe className="h-6 w-6 text-emerald-700" />;
  return <Briefcase className="h-6 w-6 text-slate-600" />;
}

export default function ModuleCatalogPage() {
  const { data: me } = useGetMeQuery();

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Welcome{me?.name ? `, ${me.name}` : ""}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Select an ERP module below to begin working. Modules are enabled according to your role
          and grants.
        </p>
      </div>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {ERP_MODULES.map((mod) => {
          const isComingSoon = mod.status === "coming_soon";
          const allowed = mod.hasAccess(me);
          const canOpen = !isComingSoon && allowed;

          const cardInner = (
            <Card
              className={`flex h-full flex-col justify-between transition-all ${
                canOpen
                  ? "hover:border-blue-400 hover:shadow-md"
                  : "bg-slate-50/80 opacity-85"
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100">
                    <ModuleIcon id={mod.id} />
                  </div>
                  {isComingSoon ? (
                    <Badge variant="info">Coming soon</Badge>
                  ) : allowed ? (
                    <Badge variant="success">Active</Badge>
                  ) : (
                    <Badge variant="neutral">
                      <Lock className="h-3 w-3" />
                      No access
                    </Badge>
                  )}
                </div>

                <h2 className="mt-4 text-lg font-semibold text-slate-900">{mod.shortName}</h2>
                <p className="text-xs font-medium text-slate-500">{mod.name}</p>
                <p className="mt-2 text-sm text-slate-600">{mod.description}</p>
              </div>

              <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-sm font-medium">
                {canOpen ? (
                  <span className="inline-flex items-center gap-1.5 text-blue-700">
                    Open {mod.shortName}
                    <ArrowRight className="h-4 w-4" />
                  </span>
                ) : isComingSoon ? (
                  <span className="text-slate-500">Scheduled for a future phase</span>
                ) : (
                  <span className="text-slate-500">No access</span>
                )}
              </div>
            </Card>
          );

          return canOpen ? (
            <Link key={mod.id} href={mod.entryHref} className="block h-full">
              {cardInner}
            </Link>
          ) : (
            <div key={mod.id} aria-disabled="true" className="h-full">
              {cardInner}
            </div>
          );
        })}
      </div>

      {canManageUsers(me) && (
        <Card className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">User &amp; Role Administration</h2>
              <p className="text-sm text-slate-600">
                Invite admins, developers, team leaders, and members via OTP.
              </p>
            </div>
          </div>
          <Link
            href="/admin/users"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            Manage users
            <ArrowRight className="h-4 w-4" />
          </Link>
        </Card>
      )}
    </div>
  );
}
