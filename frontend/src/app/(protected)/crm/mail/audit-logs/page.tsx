"use client";

import { AlertTriangle, FileText, RefreshCw } from "lucide-react";
import { useState } from "react";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useGetMeQuery } from "@/features/auth/authApi";
import { useGetMailAuditLogsQuery } from "@/features/mail/mailApi";
import { isAdminLike } from "@/lib/permissions";

export default function MailAuditLogsPage() {
  const { data: me } = useGetMeQuery();
  const admin = isAdminLike(me);
  const [beforeId, setBeforeId] = useState<number | undefined>(undefined);

  const { data, isLoading, isFetching, error, refetch } = useGetMailAuditLogsQuery(
    { limit: 50, beforeId },
    { skip: !admin },
  );

  if (me && !admin) {
    return <AccessDenied description="Only Admin and Super Admin users can view Mail Server audit logs." />;
  }

  const logs = data?.logs ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Mail Audit Logs</h1>
          <p className="mt-1 text-sm text-slate-600">
            Immutable trail of HMAC-signed CRM user actions on the Mail Server.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {beforeId && (
            <Button variant="outline" size="sm" onClick={() => setBeforeId(undefined)}>
              Newest
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => refetch()} loading={isFetching}>
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
        </div>
      </div>

      {Boolean(error) && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {(error as { message?: string })?.message ?? "Mail Server unavailable."}
        </div>
      )}

      <Card className="p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Resource</th>
                <th className="px-4 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Loading audit logs…
                  </td>
                </tr>
              )}
              {!isLoading && logs.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    <FileText className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                    No audit entries yet.
                  </td>
                </tr>
              )}
              {logs.map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">
                    {new Date(log.created_at).toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                    {log.action}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-slate-700">{log.actor_id}</td>
                  <td className="px-4 py-2.5">
                    <Badge variant="neutral">{log.actor_role}</Badge>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-slate-600">
                    {log.resource_type}
                    {log.resource_id ? `:${log.resource_id}` : ""}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 max-w-[320px] break-all">
                    {JSON.stringify(log.details ?? {})}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data?.nextBeforeId && logs.length >= 50 && (
          <div className="border-t border-slate-200 p-3 text-center">
            <Button variant="outline" size="sm" onClick={() => setBeforeId(data.nextBeforeId ?? undefined)}>
              Load older logs
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
