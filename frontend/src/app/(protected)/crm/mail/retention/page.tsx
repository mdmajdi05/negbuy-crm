"use client";

import { AlertTriangle, Clock, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useGetMeQuery } from "@/features/auth/authApi";
import {
  useAddMailProtectedSenderMutation,
  useExecuteMailCleanupMutation,
  useExecuteMailPurgeMutation,
  useGetMailDeletedMessagesQuery,
  useGetMailProtectedSendersQuery,
  useGetMailRetentionQuery,
  usePreviewMailCleanupMutation,
  usePreviewMailPurgeMutation,
  useRemoveMailProtectedSenderMutation,
  useRestoreMailDeletedMessageMutation,
  useUpdateMailRetentionMutation,
} from "@/features/mail/mailApi";
import { isAdminLike, isSuperAdmin } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";

export default function MailRetentionPage() {
  const { data: me } = useGetMeQuery();
  const toast = useToast();
  const admin = isAdminLike(me);
  const superAdmin = isSuperAdmin(me);

  const { data: retentionData, error: retentionError } = useGetMailRetentionQuery(undefined, {
    skip: !admin,
  });
  const { data: sendersData } = useGetMailProtectedSendersQuery(undefined, { skip: !admin });
  const { data: deletedData, refetch: refetchDeleted } = useGetMailDeletedMessagesQuery(undefined, {
    skip: !admin,
  });

  const [enabled, setEnabled] = useState(false);
  const [days, setDays] = useState(30);
  const [newSender, setNewSender] = useState("");
  const [newNote, setNewNote] = useState("");

  const [cleanupDays, setCleanupDays] = useState(30);
  const [includeSpam, setIncludeSpam] = useState(true);
  const [cleanupPreview, setCleanupPreview] = useState<{ count: number; oldest: string | null } | null>(null);
  const [cleanupConfirm, setCleanupConfirm] = useState("");

  const [purgeDays, setPurgeDays] = useState(90);
  const [purgePreview, setPurgePreview] = useState<{ count: number; oldest: string | null } | null>(null);
  const [purgeConfirm, setPurgeConfirm] = useState("");

  const [updateRetention, { isLoading: savingRetention }] = useUpdateMailRetentionMutation();
  const [addSender, { isLoading: addingSender }] = useAddMailProtectedSenderMutation();
  const [removeSender] = useRemoveMailProtectedSenderMutation();
  const [restoreMsg] = useRestoreMailDeletedMessageMutation();
  const [previewCleanup, { isLoading: previewingCleanup }] = usePreviewMailCleanupMutation();
  const [executeCleanup, { isLoading: executingCleanup }] = useExecuteMailCleanupMutation();
  const [previewPurge, { isLoading: previewingPurge }] = usePreviewMailPurgeMutation();
  const [executePurge, { isLoading: executingPurge }] = useExecuteMailPurgeMutation();

  useEffect(() => {
    if (retentionData) {
      setEnabled(Boolean(retentionData.enabled));
      setDays(Number(retentionData.retention_days ?? 30));
    }
  }, [retentionData]);

  if (me && !admin) {
    return <AccessDenied description="Only Admin and Super Admin users can manage retention and cleanup." />;
  }

  const handleSaveRetention = async () => {
    try {
      await updateRetention({ enabled, retentionDays: days }).unwrap();
      toast.success("Retention settings saved", enabled ? `Auto soft-delete after ${days} days.` : "Auto-deletion is OFF.");
    } catch (err) {
      toast.error("Failed to save retention", (err as { message?: string })?.message);
    }
  };

  const handleAddSender = async () => {
    if (!newSender.trim()) return;
    try {
      await addSender({ sender: newSender.trim(), note: newNote.trim() || undefined }).unwrap();
      setNewSender("");
      setNewNote("");
      toast.success("Protected sender added");
    } catch (err) {
      toast.error("Failed to add sender", (err as { message?: string })?.message);
    }
  };

  const handlePreviewCleanup = async () => {
    try {
      const res = await previewCleanup({ olderThanDays: cleanupDays, includeSpam }).unwrap();
      setCleanupPreview(res.preview);
    } catch (err) {
      toast.error("Preview failed", (err as { message?: string })?.message);
    }
  };

  const handleExecuteCleanup = async () => {
    if (cleanupConfirm !== "SOFT_DELETE") {
      toast.error('Type "SOFT_DELETE" exactly to confirm');
      return;
    }
    try {
      const res = await executeCleanup({
        olderThanDays: cleanupDays,
        includeSpam,
        confirm: "SOFT_DELETE",
      }).unwrap();
      toast.success("Cleanup executed", `${res.softDeleted} message(s) soft-deleted.`);
      setCleanupPreview(null);
      setCleanupConfirm("");
    } catch (err) {
      toast.error("Cleanup failed", (err as { message?: string })?.message);
    }
  };

  const handlePreviewPurge = async () => {
    try {
      const res = await previewPurge({ olderThanDays: purgeDays }).unwrap();
      setPurgePreview(res.preview);
    } catch (err) {
      toast.error("Purge preview failed", (err as { message?: string })?.message);
    }
  };

  const handleExecutePurge = async () => {
    if (purgeConfirm !== "PERMANENTLY_PURGE") {
      toast.error('Type "PERMANENTLY_PURGE" exactly to confirm');
      return;
    }
    try {
      const res = await executePurge({
        olderThanDays: purgeDays,
        confirm: "PERMANENTLY_PURGE",
      }).unwrap();
      toast.success(
        "Permanent purge complete",
        `Purged ${res.purged} message(s).${res.moreMayRemain ? " More may remain — preview again." : ""}`,
      );
      setPurgePreview(null);
      setPurgeConfirm("");
    } catch (err) {
      toast.error("Purge failed", (err as { message?: string })?.message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Retention, Protected Senders &amp; Cleanup
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Retention defaults to <strong>OFF</strong>. Protected senders are excluded from automatic
          retention, cleanup, and purge.
        </p>
      </div>

      {Boolean(retentionError) && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {(retentionError as { message?: string })?.message ?? "Mail Server unavailable."}
        </div>
      )}

      {/* Retention Settings */}
      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Clock className="h-4 w-4 text-blue-700" />
            Automatic Retention Policy
          </h2>
          <Badge variant={enabled ? "warning" : "neutral"}>{enabled ? "ON" : "OFF (default)"}</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-6">
          <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            Enable automatic soft-delete worker
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            Retention days:
            <input
              type="number"
              min={1}
              max={3650}
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="h-9 w-24 rounded-lg border border-slate-300 px-3 text-sm"
            />
          </label>
          <Button size="sm" onClick={handleSaveRetention} loading={savingRetention}>
            Save Policy
          </Button>
        </div>
      </Card>

      {/* Protected Senders */}
      <Card className="space-y-4">
        <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-green-700" />
          Protected Senders Allowlist
        </h2>
        <div className="flex flex-wrap gap-2">
          <input
            value={newSender}
            onChange={(e) => setNewSender(e.target.value)}
            placeholder="vip@company.com or @important.com"
            className="h-9 flex-1 min-w-[220px] rounded-lg border border-slate-300 px-3 text-sm font-mono"
          />
          <input
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            placeholder="Note (optional)"
            className="h-9 flex-1 min-w-[180px] rounded-lg border border-slate-300 px-3 text-sm"
          />
          <Button size="sm" onClick={handleAddSender} loading={addingSender}>
            <Plus className="h-4 w-4" /> Add
          </Button>
        </div>
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {(sendersData?.senders ?? []).map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <div>
                <p className="font-mono font-semibold text-slate-900">{s.sender}</p>
                {s.note && <p className="text-xs text-slate-500">{s.note}</p>}
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  try {
                    await removeSender(s.id).unwrap();
                    toast.success("Removed from allowlist");
                  } catch (err) {
                    toast.error("Remove failed", (err as { message?: string })?.message);
                  }
                }}
              >
                <Trash2 className="h-4 w-4 text-red-700" />
              </Button>
            </div>
          ))}
          {(sendersData?.senders ?? []).length === 0 && (
            <p className="px-4 py-6 text-center text-xs text-slate-500">
              No protected senders configured yet.
            </p>
          )}
        </div>
      </Card>

      {/* Cleanup (Soft Delete) */}
      <Card className="space-y-4">
        <h2 className="text-base font-semibold text-slate-900">Cleanup Center (Soft Delete)</h2>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2">
            Older than days:
            <input
              type="number"
              min={1}
              max={3650}
              value={cleanupDays}
              onChange={(e) => setCleanupDays(Number(e.target.value))}
              className="h-9 w-24 rounded-lg border border-slate-300 px-3 text-sm"
            />
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includeSpam}
              onChange={(e) => setIncludeSpam(e.target.checked)}
            />
            Include Spam folder
          </label>
          <Button size="sm" variant="outline" onClick={handlePreviewCleanup} loading={previewingCleanup}>
            Preview Soft Delete
          </Button>
        </div>
        {cleanupPreview && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3 text-sm">
            <p>
              <strong>{cleanupPreview.count}</strong> message(s) will be soft-deleted (protected
              senders excluded).
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={cleanupConfirm}
                onChange={(e) => setCleanupConfirm(e.target.value)}
                placeholder='Type SOFT_DELETE to confirm'
                className="h-9 rounded-lg border border-amber-400 bg-white px-3 text-sm font-mono"
              />
              <Button
                size="sm"
                variant="danger"
                onClick={handleExecuteCleanup}
                loading={executingCleanup}
                disabled={cleanupConfirm !== "SOFT_DELETE"}
              >
                Execute Soft Delete
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Deleted Emails + Restore */}
      <Card className="p-0 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
          <h2 className="text-base font-semibold text-slate-900">Deleted Emails</h2>
          <Button size="sm" variant="outline" onClick={() => refetchDeleted()}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-2">From</th>
                <th className="px-4 py-2">Subject</th>
                <th className="px-4 py-2">Mailbox</th>
                <th className="px-4 py-2">Deleted By</th>
                <th className="px-4 py-2">Deleted At</th>
                <th className="px-4 py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(deletedData?.messages ?? []).map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-2 font-mono">{m.from_addr ?? "—"}</td>
                  <td className="px-4 py-2 font-medium">{m.subject ?? "(No subject)"}</td>
                  <td className="px-4 py-2 font-mono">{m.mailbox_address}</td>
                  <td className="px-4 py-2">{m.deleted_by ?? "—"}</td>
                  <td className="px-4 py-2">{new Date(m.deleted_at).toLocaleString()}</td>
                  <td className="px-4 py-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        try {
                          await restoreMsg(m.id).unwrap();
                          toast.success("Message restored");
                        } catch (err) {
                          toast.error("Restore failed", (err as { message?: string })?.message);
                        }
                      }}
                    >
                      Restore
                    </Button>
                  </td>
                </tr>
              ))}
              {(deletedData?.messages ?? []).length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No soft-deleted emails.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Permanent Purge (Super Admin ONLY) */}
      {superAdmin && (
        <Card className="border-red-300 bg-red-50/60 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-red-900">
                Permanent Purge (Super Admin Only — Irreversible)
              </h2>
              <p className="text-xs text-red-800">
                Deletes database records AND raw/attachment objects from S3. Capped at 1,000 per
                run.
              </p>
            </div>
            <Badge variant="danger">Destructive</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2">
              Deleted older than days:
              <input
                type="number"
                min={1}
                max={3650}
                value={purgeDays}
                onChange={(e) => setPurgeDays(Number(e.target.value))}
                className="h-9 w-24 rounded-lg border border-red-300 bg-white px-3 text-sm"
              />
            </label>
            <Button size="sm" variant="outline" onClick={handlePreviewPurge} loading={previewingPurge}>
              Preview Permanent Purge
            </Button>
          </div>
          {purgePreview && (
            <div className="rounded-xl border border-red-400 bg-white p-4 space-y-3 text-sm">
              <p className="text-red-900">
                <strong>{purgePreview.count}</strong> soft-deleted message(s) will be{" "}
                <strong>permanently destroyed</strong> from PostgreSQL and S3.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={purgeConfirm}
                  onChange={(e) => setPurgeConfirm(e.target.value)}
                  placeholder="Type PERMANENTLY_PURGE"
                  className="h-9 rounded-lg border border-red-400 px-3 text-sm font-mono"
                />
                <Button
                  size="sm"
                  variant="danger"
                  onClick={handleExecutePurge}
                  loading={executingPurge}
                  disabled={purgeConfirm !== "PERMANENTLY_PURGE"}
                >
                  Permanently Purge
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
