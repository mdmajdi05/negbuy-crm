"use client";

import { RefreshCw } from "lucide-react";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useGetMeQuery } from "@/features/auth/authApi";
import { useGetSubmissionLogsQuery, useGetWebhookLogsQuery, useRetryWebhookLogMutation } from "@/features/extended/extendedApi";
import { isAdminLike } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";

export default function LeadLogsPage() {
  const { data: me } = useGetMeQuery();
  const toast = useToast();
  const admin = isAdminLike(me);
  const { data: subLogs, refetch: r1 } = useGetSubmissionLogsQuery(undefined, { skip: !admin });
  const { data: whLogs, refetch: r2 } = useGetWebhookLogsQuery(undefined, { skip: !admin });
  const [retryWebhook, { isLoading: retrying }] = useRetryWebhookLogMutation();

  if (me && !admin) return <AccessDenied description="Only Admin and Super Admin can view submission and webhook logs." />;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Lead Submission &amp; Webhook Logs</h1>
          <p className="text-sm text-slate-600">Sensitive visitor data and IP addresses are hashed/masked in technical logs.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => { r1(); r2(); }}><RefreshCw className="h-4 w-4" /> Refresh</Button>
      </div>

      <Card className="p-0 overflow-hidden">
        <div className="border-b bg-slate-50 px-4 py-3 text-sm font-semibold">Submission Logs</div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase"><tr><th className="px-4 py-2">Time</th><th className="px-4 py-2">Submission ID</th><th className="px-4 py-2">Website</th><th className="px-4 py-2">Form</th><th className="px-4 py-2">Result</th><th className="px-4 py-2">Reason</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {(subLogs?.items ?? []).map((l, i) => (
                <tr key={String(l._id ?? i)}>
                  <td className="px-4 py-2 whitespace-nowrap">{new Date(String(l.createdAt)).toLocaleString()}</td>
                  <td className="px-4 py-2 font-mono">{String(l.submissionId)}</td>
                  <td className="px-4 py-2 font-mono">{String(l.websiteDomain)}</td>
                  <td className="px-4 py-2">{String(l.formName)}</td>
                  <td className="px-4 py-2"><Badge variant={l.result === "SUCCESS" ? "success" : l.result === "SPAM" || l.result === "REJECTED" ? "danger" : "warning"}>{String(l.result)}</Badge></td>
                  <td className="px-4 py-2 text-slate-600">{String(l.reason ?? "—")}</td>
                </tr>
              ))}
              {(subLogs?.items ?? []).length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">No submissions logged yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="p-0 overflow-hidden">
        <div className="border-b bg-slate-50 px-4 py-3 text-sm font-semibold">Outgoing Webhook Deliveries</div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase"><tr><th className="px-4 py-2">URL</th><th className="px-4 py-2">Status</th><th className="px-4 py-2">Attempts</th><th className="px-4 py-2">HTTP</th><th className="px-4 py-2">Error</th><th className="px-4 py-2">Action</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {(whLogs?.items ?? []).map((w, i) => (
                <tr key={String(w._id ?? i)}>
                  <td className="px-4 py-2 font-mono break-all">{String(w.url)}</td>
                  <td className="px-4 py-2"><Badge variant={w.status === "DELIVERED" ? "success" : "danger"}>{String(w.status)}</Badge></td>
                  <td className="px-4 py-2">{String(w.attempts)}</td>
                  <td className="px-4 py-2">{String(w.lastStatusCode ?? "—")}</td>
                  <td className="px-4 py-2 text-slate-600">{String(w.lastError ?? "—")}</td>
                  <td className="px-4 py-2">{w.status === "FAILED" && <Button size="sm" variant="outline" loading={retrying} onClick={async () => { try { await retryWebhook(String(w._id)).unwrap(); toast.success("Webhook retry triggered"); } catch (err) { toast.error("Retry failed", (err as { message?: string })?.message); } }}>Retry</Button>}</td>
                </tr>
              ))}
              {(whLogs?.items ?? []).length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">No webhook deliveries yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
