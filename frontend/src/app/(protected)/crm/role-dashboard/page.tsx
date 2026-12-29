"use client";

import { RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useGetRoleDashboardQuery } from "@/features/extended/extendedApi";

export default function RoleDashboardPage() {
  const { data, isLoading, refetch, isFetching } = useGetRoleDashboardQuery();
  const kpis = (data?.kpis ?? {}) as Record<string, number | string>;
  const health = (data?.health ?? null) as Record<string, Record<string, unknown>> | null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {String(data?.role ?? "CRM")} Dashboard
          </h1>
          <p className="text-sm text-slate-600">
            Live database metrics strictly scoped to your role. Leads engine: <Badge variant="info">{String(data?.leadEngine ?? "mongodb")}</Badge>
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} loading={isFetching}><RefreshCw className="h-4 w-4" /> Refresh</Button>
      </div>

      {isLoading ? (
        <p className="text-sm text-slate-500">Loading dashboard metrics…</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries(kpis).map(([k, v]) => (
            <Card key={k}>
              <p className="text-xs font-semibold uppercase text-slate-500">{k.replace(/([A-Z])/g, " $1")}</p>
              <p className="mt-2 text-2xl font-bold text-slate-900">{String(v)}</p>
            </Card>
          ))}
        </div>
      )}

      {health && (
        <div className="grid gap-4 md:grid-cols-3">
          {Object.entries(health).map(([name, info]) => (
            <Card key={name} className="space-y-1">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold uppercase">{name}</h2>
                <Badge variant={info?.connected || info?.configured ? "success" : "warning"}>{String(info?.state ?? (info?.configured ? "configured" : "not_configured"))}</Badge>
              </div>
              {info?.latencyMs != null && <p className="text-xs text-slate-600">Latency: {String(info.latencyMs)} ms</p>}
              {Boolean(info?.databaseName) && <p className="text-xs text-slate-600">DB: {String(info.databaseName)}</p>}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
