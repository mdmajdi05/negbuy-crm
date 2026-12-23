"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Globe,
  Inbox,
  Mail,
  RotateCcw,
  ShieldAlert,
  TrendingUp,
  Users,
} from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Button } from "@/components/ui/Button";
import { Card, Skeleton } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { useGetMeQuery } from "@/features/auth/authApi";
import { useGetCrmDashboardQuery, useGetCrmWebsitesQuery } from "@/features/crm/crmApi";
import { hasModuleAccess } from "@/lib/permissions";
import type { ApiError, Department, LeadStatus } from "@/types/api";

const STATUS_META: Record<LeadStatus, { label: string; color: string; dot: string }> = {
  NEW: { label: "New", color: "#3b82f6", dot: "bg-blue-500" },
  CONTACTED: { label: "Contacted", color: "#0ea5e9", dot: "bg-sky-500" },
  QUOTED: { label: "Quoted", color: "#6366f1", dot: "bg-indigo-500" },
  WON: { label: "Won", color: "#10b981", dot: "bg-emerald-500" },
  LOST: { label: "Lost", color: "#f43f5e", dot: "bg-rose-500" },
};

function KpiCard({
  label,
  value,
  subtitle,
  icon,
  tone = "slate",
}: {
  label: string;
  value: number;
  subtitle?: string;
  icon: ReactNode;
  tone?: "blue" | "emerald" | "indigo" | "amber" | "rose" | "slate";
}) {
  const toneClasses = {
    blue: "bg-blue-50 text-blue-700 border-blue-100",
    emerald: "bg-emerald-50 text-emerald-700 border-emerald-100",
    indigo: "bg-indigo-50 text-indigo-700 border-indigo-100",
    amber: "bg-amber-50 text-amber-700 border-amber-100",
    rose: "bg-rose-50 text-rose-700 border-rose-100",
    slate: "bg-slate-100 text-slate-700 border-slate-200",
  }[tone];

  return (
    <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs transition-shadow hover:shadow-xs">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-500">{label}</p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {value.toLocaleString()}
          </p>
        </div>
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${toneClasses}`}
        >
          {icon}
        </div>
      </div>
      {subtitle && <p className="mt-2.5 text-xs text-slate-500">{subtitle}</p>}
    </div>
  );
}

function DailyVolumeChart({
  data,
}: {
  data: Array<{ date: string; leads: number; enquiries: number }>;
}) {
  if (data.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center text-sm text-slate-500">
        No daily activity recorded for this period.
      </div>
    );
  }

  const maxVal = Math.max(1, ...data.flatMap((d) => [d.leads, d.enquiries]));
  const yTicks = [maxVal, Math.ceil(maxVal / 2), 0];

  return (
    <div className="mt-4 space-y-4">
      <div className="flex h-56 gap-3">
        <div className="flex flex-col justify-between pb-6 text-[11px] text-slate-400 tabular-nums">
          {yTicks.map((tick, idx) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed y-axis ticks
            <span key={idx}>{tick}</span>
          ))}
        </div>

        <div className="relative flex flex-1 items-end justify-around gap-4 border-b border-l border-slate-200 px-4 pb-6 pt-2">
          <div className="pointer-events-none absolute inset-x-0 top-2 border-t border-dashed border-slate-100" />
          <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-slate-100" />

          {data.map((day) => {
            const leadHeight = Math.max(day.leads > 0 ? 10 : 2, (day.leads / maxVal) * 100);
            const enqHeight = Math.max(day.enquiries > 0 ? 10 : 2, (day.enquiries / maxVal) * 100);

            return (
              <div key={day.date} className="group relative flex h-full flex-col items-center justify-end">
                <div className="flex h-full items-end gap-1.5">
                  <div
                    className="w-6 rounded-t-md bg-blue-600 transition-all group-hover:bg-blue-700"
                    style={{ height: `${leadHeight}%` }}
                    title={`Leads: ${day.leads}`}
                  />
                  <div
                    className="w-6 rounded-t-md bg-emerald-500 transition-all group-hover:bg-emerald-600"
                    style={{ height: `${enqHeight}%` }}
                    title={`Enquiries: ${day.enquiries}`}
                  />
                </div>
                <span className="absolute -bottom-6 whitespace-nowrap text-[11px] font-medium text-slate-500">
                  {day.date}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-end gap-5 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-blue-600" />
          Leads
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
          Enquiries
        </span>
      </div>
    </div>
  );
}

function LeadsDonutChart({
  items,
}: {
  items: Array<{ status: LeadStatus; count: number }>;
}) {
  const total = items.reduce((sum, item) => sum + item.count, 0);
  const radius = 52;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;

  return (
    <div className="mt-4 flex flex-col items-center gap-6 sm:flex-row">
      <div className="relative flex h-40 w-40 shrink-0 items-center justify-center">
        <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            stroke="#f1f5f9"
            strokeWidth="16"
          />
          {total > 0 &&
            items.map((item) => {
              if (item.count === 0) return null;
              const segmentLen = (item.count / total) * circumference;
              const strokeDasharray = `${segmentLen} ${circumference - segmentLen}`;
              const strokeDashoffset = -cumulativeOffset;
              cumulativeOffset += segmentLen;

              return (
                <circle
                  key={item.status}
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke={STATUS_META[item.status].color}
                  strokeWidth="16"
                  strokeDasharray={strokeDasharray}
                  strokeDashoffset={strokeDashoffset}
                />
              );
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-2xl font-bold text-slate-900 tabular-nums">{total}</span>
          <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
            Total
          </span>
        </div>
      </div>

      <div className="w-full flex-1 space-y-2.5">
        {items.map((item) => {
          const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
          const meta = STATUS_META[item.status];
          return (
            <div key={item.status} className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2.5">
                <span className={`h-2.5 w-2.5 rounded-full ${meta.dot}`} />
                <span className="font-medium text-slate-700">{meta.label}</span>
              </div>
              <div className="flex items-center gap-3 tabular-nums">
                <span className="text-xs text-slate-400">{pct}%</span>
                <span className="w-6 text-right font-semibold text-slate-900">{item.count}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function CrmDashboardPage() {
  const { data: me } = useGetMeQuery();
  const [websiteId, setWebsiteId] = useState("");
  const [department, setDepartment] = useState<Department | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const { data: websites = [] } = useGetCrmWebsitesQuery();
  const { data, isLoading, isError, error, refetch } = useGetCrmDashboardQuery(
    {
      websiteId: websiteId || undefined,
      department: department || undefined,
      from: from || undefined,
      to: to || undefined,
    },
    { pollingInterval: 30000, skipPollingIfUnfocused: true },
  );

  if (me && !hasModuleAccess(me, "CRM")) {
    return <AccessDenied />;
  }

  const apiError = error as ApiError | undefined;
  if (isError && apiError?.status === 403) {
    return <AccessDenied />;
  }

  const hasFilters = Boolean(websiteId || department || from || to);
  const totalWebsiteVolume = Math.max(
    1,
    data?.volumeByWebsite.reduce((sum, w) => sum + w.count, 0) ?? 1,
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">CRM Overview</h1>
          <p className="mt-1 text-sm text-slate-500">
            Pipeline metrics, inbound mail triage, and team capacity.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/crm/emails">
            <Button variant="outline" size="sm">
              View Emails
            </Button>
          </Link>
          <Link href="/crm/emails?category=LEAD">
            <Button size="sm">View Leads</Button>
          </Link>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs">
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Select
            label="Website domain"
            value={websiteId}
            onChange={(e) => setWebsiteId(e.target.value)}
            options={[
              { label: "All websites", value: "" },
              ...websites.map((w) => ({ label: w.domain, value: w.id })),
            ]}
          />
          <Select
            label="Department"
            value={department}
            onChange={(e) => setDepartment(e.target.value as Department | "")}
            options={[
              { label: "All departments", value: "" },
              { label: "Sales", value: "SALES" },
              { label: "Purchase", value: "PURCHASE" },
            ]}
          />
          <Input label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Input label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          <Button
            variant="ghost"
            disabled={!hasFilters}
            onClick={() => {
              setWebsiteId("");
              setDepartment("");
              setFrom("");
              setTo("");
            }}
            className="h-10"
          >
            <RotateCcw className="h-4 w-4" />
            Reset
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: skeleton cards
            <Skeleton key={i} className="h-28 w-full rounded-xl" />
          ))}
        </div>
      ) : isError ? (
        <ErrorState message={apiError?.message} onRetry={refetch} />
      ) : !data ? (
        <EmptyState title="No dashboard data available" />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Total Leads"
              value={data.totalLeads}
              tone="blue"
              icon={<TrendingUp className="h-5 w-5" />}
            />
            <KpiCard
              label="Total Enquiries"
              value={data.totalEnquiries}
              tone="indigo"
              icon={<Mail className="h-5 w-5" />}
            />
            <KpiCard
              label="Active Teams"
              value={data.totalTeams}
              subtitle={`${data.salesTeams} Sales · ${data.purchaseTeams} Purchase`}
              tone="slate"
              icon={<Users className="h-5 w-5" />}
            />
            <KpiCard
              label="Open Tasks"
              value={data.openTasks}
              tone="amber"
              icon={<ClipboardList className="h-5 w-5" />}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <KpiCard
              label="Unassigned Emails"
              value={data.unassignedEmails}
              subtitle="Awaiting team or member routing"
              tone="slate"
              icon={<Inbox className="h-5 w-5" />}
            />
            <KpiCard
              label="Valid Emails"
              value={data.validEmails}
              subtitle="Verified quotation enquiries"
              tone="emerald"
              icon={<CheckCircle2 className="h-5 w-5" />}
            />
            <KpiCard
              label="Spam Filtered"
              value={data.spamEmails}
              subtitle="Marked as spam or promotional"
              tone="rose"
              icon={<ShieldAlert className="h-5 w-5" />}
            />
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            <Card className="lg:col-span-7 rounded-xl border-slate-200/90 shadow-2xs">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Leads &amp; Enquiries per Day
                  </h2>
                  <p className="text-xs text-slate-500">Daily inbound breakdown</p>
                </div>
              </div>
              <DailyVolumeChart data={data.dailyVolume} />
            </Card>

            <Card className="lg:col-span-5 rounded-xl border-slate-200/90 shadow-2xs">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Leads by Pipeline Stage</h2>
                <p className="text-xs text-slate-500">Current distribution across stages</p>
              </div>
              <LeadsDonutChart items={data.leadsByStatus} />
            </Card>
          </div>

          <Card className="rounded-xl border-slate-200/90 shadow-2xs">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Volume per Website</h2>
                <p className="text-xs text-slate-500">Inbound distribution across domains</p>
              </div>
            </div>

            {data.volumeByWebsite.length === 0 ? (
              <div className="mt-4 flex items-center gap-2 text-sm text-slate-500">
                <AlertTriangle className="h-4 w-4" />
                <span>No website traffic recorded yet.</span>
              </div>
            ) : (
              <div className="mt-4 divide-y divide-slate-100">
                {data.volumeByWebsite.map((item) => {
                  const pct = Math.round((item.count / totalWebsiteVolume) * 100);
                  return (
                    <div
                      key={item.websiteId}
                      className="grid items-center gap-3 py-3 sm:grid-cols-12"
                    >
                      <div className="flex items-center gap-2.5 sm:col-span-4">
                        <Globe className="h-4 w-4 text-slate-400 shrink-0" />
                        <span className="truncate text-sm font-medium text-slate-800">
                          {item.domain}
                        </span>
                      </div>
                      <div className="sm:col-span-6">
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-blue-600 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-3 text-sm tabular-nums sm:col-span-2">
                        <span className="text-xs text-slate-400">{pct}%</span>
                        <span className="font-semibold text-slate-900">{item.count}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
