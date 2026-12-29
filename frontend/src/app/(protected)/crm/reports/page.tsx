"use client";

import { BarChart3, RefreshCw } from "lucide-react";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useGetMeQuery } from "@/features/auth/authApi";
import { useGetCrmReportsQuery } from "@/features/extended/extendedApi";

function ReportList({ title, rows }: { title: string; rows: Array<{ label: string; count: number }> }) {
  return (
    <Card className="space-y-3">
      <h2 className="text-sm font-bold text-slate-900">{title}</h2>
      <div className="space-y-1.5 text-xs">
        {rows.length === 0 && <p className="text-slate-500">No data yet.</p>}
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1.5">
            <span className="font-medium text-slate-800">{r.label}</span>
            <Badge variant="neutral">{r.count}</Badge>
          </div>
        ))}
      </div>
    </Card>
  );
}

export default function CrmReportsPage() {
  const { data: me } = useGetMeQuery();
  const allowed = me?.role === "SUPER_ADMIN" || me?.role === "ADMIN" || me?.role === "TEAM_LEADER";
  const { data, refetch, isFetching } = useGetCrmReportsQuery(undefined, { skip: !allowed });

  if (me && !allowed) return <AccessDenied description="Reports are restricted to Team Leader, Admin, and Super Admin." />;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2"><BarChart3 className="h-6 w-6 text-blue-700" /> Reports &amp; Analytics</h1>
          <p className="text-sm text-slate-600">
            Real database aggregations • Conversion Rate: <strong>{String(data?.conversionRatePct ?? 0)}%</strong> ({String(data?.totalSampledLeads ?? 0)} leads)
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} loading={isFetching}><RefreshCw className="h-4 w-4" /> Refresh</Button>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <ReportList title="Leads by Source" rows={(data?.bySource as Array<{ label: string; count: number }>) ?? []} />
        <ReportList title="Leads by Website" rows={(data?.byWebsite as Array<{ label: string; count: number }>) ?? []} />
        <ReportList title="Leads by Form" rows={(data?.byForm as Array<{ label: string; count: number }>) ?? []} />
        <ReportList title="Leads by Campaign (UTM)" rows={(data?.byCampaign as Array<{ label: string; count: number }>) ?? []} />
        <ReportList title="Leads by Status" rows={(data?.byStatus as Array<{ label: string; count: number }>) ?? []} />
        <ReportList title="Emails by Workflow Status" rows={(data?.emailByWorkflowStatus as Array<{ label: string; count: number }>) ?? []} />
        <ReportList title="Emails by Technical Delivery" rows={(data?.emailByDeliveryStatus as Array<{ label: string; count: number }>) ?? []} />
      </div>
    </div>
  );
}
