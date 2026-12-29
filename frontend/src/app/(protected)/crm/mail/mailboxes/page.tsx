"use client";

import { AlertTriangle, Inbox, Mail, Pencil, Plus, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { useGetMeQuery } from "@/features/auth/authApi";
import {
  type MailMailbox,
  useCreateMailMailboxMutation,
  useGetMailDomainsQuery,
  useGetMailMailboxesQuery,
  useSyncMailboxesWithCrmMutation,
  useUpdateMailMailboxMutation,
} from "@/features/mail/mailApi";
import { isAdminLike } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";

function formatBytes(raw?: string | number) {
  const bytes = Number(raw ?? 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDate(v?: string | null) {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString();
}

export default function MailMailboxesPage() {
  const { data: me } = useGetMeQuery();
  const toast = useToast();
  const admin = isAdminLike(me);

  const [domainFilter, setDomainFilter] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [address, setAddress] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [editTarget, setEditTarget] = useState<MailMailbox | null>(null);
  const [editDisplayName, setEditDisplayName] = useState("");
  const [syncSummary, setSyncSummary] = useState<{
    createdInCrm: Array<{ address: string; domain: string; department: string }>;
    alreadyMatchedCount: number;
    skippedNoMatchingWebsite: Array<{ address: string; domain: string }>;
    crmOnlyMailboxes: string[];
    activeMismatchCount: number;
    note: string;
  } | null>(null);

  const { data: domainsData } = useGetMailDomainsQuery(undefined, { skip: !admin });
  const {
    data: mailboxesData,
    isLoading,
    error,
    refetch,
  } = useGetMailMailboxesQuery(domainFilter ? { domainId: domainFilter } : undefined, {
    skip: !admin,
  });

  const [createMailbox, { isLoading: creating }] = useCreateMailMailboxMutation();
  const [updateMailbox, { isLoading: updating }] = useUpdateMailMailboxMutation();
  const [syncMailboxes, { isLoading: syncing }] = useSyncMailboxesWithCrmMutation();

  if (me && !admin) {
    return <AccessDenied description="Only Admin and Super Admin users can manage mailboxes." />;
  }

  const mailboxes = mailboxesData?.mailboxes ?? [];
  const activeDomains = (domainsData?.domains ?? []).filter((d) => d.active);
  const typedDomain = address.trim().includes("@")
    ? (address.trim().toLowerCase().split("@")[1] ?? "")
    : "";
  const typedDomainActive = typedDomain
    ? activeDomains.some((d) => d.domain.toLowerCase() === typedDomain)
    : true;

  const handleCreate = async () => {
    if (!address.trim().includes("@")) {
      toast.error("Enter a valid mailbox address, e.g. sales@evaflux.com");
      return;
    }
    try {
      await createMailbox({
        address: address.trim().toLowerCase(),
        displayName: displayName.trim() || undefined,
      }).unwrap();
      toast.success("Mailbox created");
      setAddress("");
      setDisplayName("");
      setCreateOpen(false);
    } catch (err) {
      toast.error("Failed to create mailbox", (err as { message?: string })?.message);
    }
  };

  const toggleActive = async (id: string, next: boolean) => {
    try {
      await updateMailbox({ id, active: next }).unwrap();
      toast.success(next ? "Mailbox enabled" : "Mailbox disabled");
    } catch (err) {
      toast.error("Failed to update mailbox", (err as { message?: string })?.message);
    }
  };

  const openEditModal = (mb: MailMailbox) => {
    setEditTarget(mb);
    setEditDisplayName(mb.display_name ?? "");
  };

  const handleSaveDisplayName = async () => {
    if (!editTarget) return;
    try {
      await updateMailbox({
        id: editTarget.id,
        displayName: editDisplayName.trim() || null,
      }).unwrap();
      toast.success("Display name updated", editTarget.address);
      setEditTarget(null);
    } catch (err) {
      toast.error("Failed to update display name", (err as { message?: string })?.message);
    }
  };

  const handleSyncWithCrm = async () => {
    try {
      const res = await syncMailboxes({ defaultDepartment: "SALES" }).unwrap();
      setSyncSummary(res);
      toast.success(
        "Safe mailbox sync complete",
        `Added ${res.createdInCrm.length} mailbox(es) to CRM. Nothing deleted.`,
      );
    } catch (err) {
      toast.error("Mailbox sync failed", (err as { message?: string })?.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Mailboxes</h1>
          <p className="mt-1 text-sm text-slate-600">
            Domain-wise mailbox inventory with received, unread, sent, spam, storage, and activity
            timestamps.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleSyncWithCrm} loading={syncing}>
            <RefreshCw className="h-4 w-4" /> Sync with CRM
          </Button>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /> Create Mailbox
          </Button>
        </div>
      </div>

      {syncSummary && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs text-blue-950 space-y-1">
          <p className="font-semibold">
            Sync Result: {syncSummary.createdInCrm.length} added to CRM •{" "}
            {syncSummary.alreadyMatchedCount} already matched •{" "}
            {syncSummary.skippedNoMatchingWebsite.length} skipped (no matching CMS website) •{" "}
            {syncSummary.crmOnlyMailboxes.length} CRM-only •{" "}
            {syncSummary.activeMismatchCount} active status mismatch(es)
          </p>
          <p>{syncSummary.note}</p>
        </div>
      )}

      {Boolean(error) && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {(error as { message?: string })?.message ?? "Mail Server unavailable."}
        </div>
      )}

      <Card className="p-4 flex flex-wrap items-center gap-3">
        <label className="text-xs font-semibold text-slate-600">Filter by domain</label>
        <select
          value={domainFilter}
          onChange={(e) => setDomainFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
        >
          <option value="">All domains</option>
          {(domainsData?.domains ?? []).map((d) => (
            <option key={d.id} value={d.id}>
              {d.domain}
            </option>
          ))}
        </select>
      </Card>

      <Card className="p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-3">Mailbox</th>
                <th className="px-4 py-3">Domain</th>
                <th className="px-4 py-3 text-right">Received</th>
                <th className="px-4 py-3 text-right">Unread</th>
                <th className="px-4 py-3 text-right">Sent</th>
                <th className="px-4 py-3 text-right">Spam</th>
                <th className="px-4 py-3 text-right">Storage</th>
                <th className="px-4 py-3">Last Received</th>
                <th className="px-4 py-3">Last Sent</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading && (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-slate-500">
                    Loading mailboxes…
                  </td>
                </tr>
              )}
              {!isLoading && mailboxes.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-slate-500">
                    <Mail className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                    No mailboxes found. Activate a domain first to create mailboxes.
                  </td>
                </tr>
              )}
              {mailboxes.map((mb) => (
                <tr key={mb.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <p className="font-mono font-semibold text-slate-900">{mb.address}</p>
                    {mb.display_name && (
                      <p className="text-[11px] text-slate-500">{mb.display_name}</p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {mb.domain ?? mb.address.split("@")[1]}
                  </td>
                  <td className="px-4 py-3 text-right font-medium">{mb.inbox_count ?? 0}</td>
                  <td className="px-4 py-3 text-right font-semibold text-blue-700">
                    {mb.unread_messages ?? 0}
                  </td>
                  <td className="px-4 py-3 text-right">{mb.sent_count ?? 0}</td>
                  <td className="px-4 py-3 text-right">{mb.spam_messages ?? 0}</td>
                  <td className="px-4 py-3 text-right font-mono">{formatBytes(mb.storage_bytes)}</td>
                  <td className="px-4 py-3 text-slate-600">{formatDate(mb.last_received_at)}</td>
                  <td className="px-4 py-3 text-slate-600">{formatDate(mb.last_sent_at)}</td>
                  <td className="px-4 py-3">
                    <Badge variant={mb.active ? "success" : "danger"}>
                      {mb.active ? "Active" : "Disabled"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Link href={`/crm/mail?mailbox=${encodeURIComponent(mb.address)}`}>
                        <Button size="sm" variant="outline">
                          <Inbox className="h-3.5 w-3.5" /> Open
                        </Button>
                      </Link>
                      <Button size="sm" variant="outline" onClick={() => openEditModal(mb)}>
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button
                        size="sm"
                        variant={mb.active ? "ghost" : "outline"}
                        loading={updating}
                        onClick={() => toggleActive(mb.id, !mb.active)}
                      >
                        {mb.active ? "Disable" : "Enable"}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Mailbox"
        description={
          activeDomains.length
            ? `Active domains: ${activeDomains.map((d) => d.domain).join(", ")}`
            : "No active domains yet. Activate a domain after DNS & SES DKIM verification first."
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreate} loading={creating}>
              Create Mailbox
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Email Address</label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="sales@evaflux.com"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
            />
            {typedDomain && !typedDomainActive && (
              <p className="mt-1.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                Domain <strong className="font-mono">{typedDomain}</strong> is not active yet.
                Verify DNS and activate it in{" "}
                <Link href="/crm/mail/domains" className="underline font-semibold">
                  Domains &amp; DNS
                </Link>{" "}
                before creating this mailbox.
              </p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Display Name (optional)
            </label>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Evaflux Sales"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
        </div>
      </Modal>
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Edit Mailbox Display Name"
        description={editTarget ? `Updating ${editTarget.address}` : undefined}
        footer={
          <>
            <Button variant="outline" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button onClick={handleSaveDisplayName} loading={updating}>
              Save Name
            </Button>
          </>
        }
      >
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Display Name</label>
          <input
            value={editDisplayName}
            onChange={(e) => setEditDisplayName(e.target.value)}
            placeholder="Evaflux Sales"
            className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
          />
        </div>
      </Modal>
    </div>
  );
}
