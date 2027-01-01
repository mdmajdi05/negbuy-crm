"use client";

import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardList,
  Globe,
  Inbox,
  Mail,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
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
import { useGetCrmDashboardQuery, useGetCrmWebsitesQuery, useGetTeamsQuery } from "@/features/crm/crmApi";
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
  href,
  tone = "slate",
}: {
  label: string;
  value: number | null;
  subtitle?: string;
  icon: ReactNode;
  href?: string;
  tone?: "blue" | "emerald" | "indigo" | "amber" | "rose" | "slate";
}) {
  const toneClasses = {
    blue: "bg-blue-50 text-blue-600 ring-blue-100",
    emerald: "bg-emerald-50 text-emerald-600 ring-emerald-100",
    indigo: "bg-indigo-50 text-indigo-600 ring-indigo-100",
    amber: "bg-amber-50 text-amber-600 ring-amber-100",
    rose: "bg-rose-50 text-rose-600 ring-rose-100",
    slate: "bg-slate-100 text-slate-600 ring-slate-200",
  }[tone];

  const inner = (
    <div className="group relative flex h-full flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs transition-all hover:border-slate-300 hover:shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</p>
          <p className="mt-2.5 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {value === null ? "—" : value.toLocaleString()}
          </p>
        </div>
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${toneClasses}`}
        >
          {icon}
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="truncate text-xs text-slate-500">{subtitle ?? "View details"}</span>
        {href && (
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-600" />
        )}
      </div>
    </div>
  );

  return href ? (
    <Link href={href} className="block h-full">
      {inner}
    </Link>
  ) : (
    inner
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

        <div className="relative flex flex-1 items-end justify-around gap-2 overflow-x-auto border-b border-l border-slate-200 px-4 pb-6 pt-2">
          <div className="pointer-events-none absolute inset-x-0 top-2 border-t border-dashed border-slate-100" />
          <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-slate-100" />

          {data.map((day) => {
            const leadHeight = Math.max(day.leads > 0 ? 8 : 2, (day.leads / maxVal) * 100);
            const enqHeight = Math.max(day.enquiries > 0 ? 8 : 2, (day.enquiries / maxVal) * 100);

            return (
              <div
                key={day.date}
                className="group relative flex h-full min-w-10 flex-col items-center justify-end"
              >
                <div className="flex h-full items-end gap-1">
                  <div
                    className="w-3.5 sm:w-4 rounded-t-sm bg-blue-600 transition-all group-hover:bg-blue-700"
                    style={{ height: `${leadHeight}%` }}
                    title={`${day.date} · Leads: ${day.leads}`}
                  />
                  <div
                    className="w-3.5 sm:w-4 rounded-t-sm bg-emerald-500 transition-all group-hover:bg-emerald-600"
                    style={{ height: `${enqHeight}%` }}
                    title={`${day.date} · Enquiries: ${day.enquiries}`}
                  />
                </div>
                <span className="absolute -bottom-6 whitespace-nowrap text-[10px] font-medium text-slate-500">
                  {day.date.slice(5)}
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
  const [teamId, setTeamId] = useState("");
  const [sourceType, setSourceType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const { data: websites = [] } = useGetCrmWebsitesQuery();
  const { data: teams = [] } = useGetTeamsQuery();
  const { data, isLoading, isError, error, refetch } = useGetCrmDashboardQuery(
    {
      websiteId: websiteId || undefined,
      department: department || undefined,
      teamId: teamId || undefined,
      sourceType: sourceType || undefined,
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

  const hasFilters = Boolean(websiteId || department || teamId || sourceType || from || to);
  const totalWebsiteVolume = Math.max(
    1,
    data?.volumeByWebsite.reduce((sum, w) => sum + w.count, 0) ?? 1,
  );
  const mailUnavailable = Boolean(data?.mailServerStatus && !data.mailServerStatus.available);
  const totalInbound = Math.max(1, data?.totalIncomingEmails ?? data?.totalEnquiries ?? 0);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">CRM Overview</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Live
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Pipeline metrics, inbound mail triage, and team capacity.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/crm/emails">
            <Button variant="outline" size="sm">
              <Mail className="h-4 w-4" />
              View Emails
            </Button>
          </Link>
          <Link href="/crm/leads">
            <Button size="sm">
              <TrendingUp className="h-4 w-4" />
              View Leads
            </Button>
          </Link>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200/90 bg-white px-4 py-3.5 shadow-2xs">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Filters
          </span>
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setWebsiteId("");
                setDepartment("");
                setTeamId("");
                setSourceType("");
                setFrom("");
                setTo("");
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Reset filters
            </button>
          )}
        </div>
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-6">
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
          <Select
            label="Team"
            value={teamId}
            onChange={(e) => setTeamId(e.target.value)}
            options={[
              { label: "All teams", value: "" },
              ...teams.map((t) => ({ label: t.name, value: t.id })),
            ]}
          />
          <Select
            label="Lead source"
            value={sourceType}
            onChange={(e) => setSourceType(e.target.value)}
            options={[
              { label: "All sources", value: "" },
              { label: "Website Form", value: "WEBSITE_FORM" },
              { label: "Email Enquiry", value: "EMAIL_ENQUIRY" },
              { label: "Manual Entry", value: "MANUAL" },
              { label: "External API", value: "EXTERNAL_API" },
              { label: "Referral", value: "REFERRAL" },
            ]}
          />
          <Input label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Input label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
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
          {mailUnavailable && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
              <div className="flex-1">
                <p className="font-semibold">Mail Server metrics unavailable</p>
                <p className="mt-0.5 text-xs">
                  {data.mailServerStatus?.error ??
                    "Live email counters could not be loaded. Showing — instead of zero."}
                </p>
              </div>
              <Link href="/crm/mail/health">
                <Button size="sm" variant="outline">
                  Health &amp; Setup
                </Button>
              </Link>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Total Leads"
              value={data.totalLeads}
              subtitle="All CRM & converted leads"
              href="/crm/leads"
              tone="blue"
              icon={<TrendingUp className="h-5 w-5" />}
            />
            <KpiCard
              label="Email Enquiries"
              value={data.totalEmailEnquiries}
              subtitle="Leads converted from email"
              href="/crm/leads?sourceType=EMAIL_ENQUIRY"
              tone="indigo"
              icon={<Mail className="h-5 w-5" />}
            />
            <KpiCard
              label="Incoming Emails"
              value={data.totalIncomingEmails}
              subtitle={mailUnavailable ? "Mail Server unreachable" : "Live Mail Server inbox"}
              href="/crm/emails"
              tone="emerald"
              icon={<Inbox className="h-5 w-5" />}
            />
            <KpiCard
              label="Pending Replies"
              value={data.pendingReplies}
              subtitle={mailUnavailable ? "Mail Server unreachable" : "Unread / awaiting reply"}
              href="/crm/emails"
              tone="amber"
              icon={<ClipboardList className="h-5 w-5" />}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <KpiCard
              label="Unassigned Emails"
              value={data.unassignedEmails}
              subtitle={
                data.unassignedEmails === null
                  ? "Mail Server unreachable"
                  : `${Math.round((data.unassignedEmails / totalInbound) * 100)}% awaiting routing`
              }
              href="/crm/emails"
              tone="slate"
              icon={<Inbox className="h-5 w-5" />}
            />
            <KpiCard
              label="Valid Emails"
              value={data.validEmails}
              subtitle={data.validEmails === null ? "Mail Server unreachable" : "Non-spam inbox"}
              href="/crm/emails"
              tone="emerald"
              icon={<CheckCircle2 className="h-5 w-5" />}
            />
            <KpiCard
              label="Spam Filtered"
              value={data.spamEmails}
              subtitle={data.spamEmails === null ? "Mail Server unreachable" : "Filtered spam folder"}
              href="/crm/emails?folder=spam"
              tone="rose"
              icon={<ShieldAlert className="h-5 w-5" />}
            />
            <KpiCard
              label="Active Teams"
              value={data.totalTeams}
              subtitle={`${data.salesTeams} Sales · ${data.purchaseTeams} Purchase`}
              href="/crm/teams"
              tone="slate"
              icon={<Users className="h-5 w-5" />}
            />
            <KpiCard
              label="Open Tasks"
              value={data.openTasks}
              subtitle="Pending follow-ups"
              href="/crm/tasks"
              tone="amber"
              icon={<ClipboardList className="h-5 w-5" />}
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
                    <Link
                      key={item.websiteId}
                      href={`/crm/emails?websiteId=${item.websiteId}`}
                      className="group grid items-center gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-slate-50 sm:grid-cols-12"
                    >
                      <div className="flex items-center gap-2.5 sm:col-span-4">
                        <Globe className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-blue-600" />
                        <span className="truncate text-sm font-medium text-slate-800 group-hover:text-blue-700">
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
                    </Link>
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
