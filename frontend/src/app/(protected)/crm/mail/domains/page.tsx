"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Globe,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { useState } from "react";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Modal } from "@/components/ui/Modal";
import { useGetMeQuery } from "@/features/auth/authApi";
import {
  useActivateMailDomainMutation,
  useAddMailDomainDnsMutation,
  useCreateMailDomainMutation,
  useDeleteMailDomainDnsMutation,
  useDisableMailDomainMutation,
  useGetMailDomainDnsQuery,
  useGetMailDomainReadinessQuery,
  useGetMailDomainsQuery,
  useProvisionMailDomainMutation,
  useVerifyMailDomainDnsMutation,
} from "@/features/mail/mailApi";
import { isAdminLike } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";

function dnsBadge(status?: string) {
  const s = (status ?? "pending").toLowerCase();
  if (s === "found" || s === "ready" || s === "active" || s === "dns_verified") {
    return (
      <Badge variant="success">
        <CheckCircle2 className="h-3 w-3" />
        {s}
      </Badge>
    );
  }
  if (s === "mismatch" || s === "error" || s === "failed" || s === "disabled") {
    return (
      <Badge variant="danger">
        <XCircle className="h-3 w-3" />
        {s}
      </Badge>
    );
  }
  return (
    <Badge variant="warning">
      <Clock className="h-3 w-3" />
      {s}
    </Badge>
  );
}

export default function MailDomainsPage() {
  const { data: me } = useGetMeQuery();
  const toast = useToast();
  const admin = isAdminLike(me);

  const [selectedId, setSelectedId] = useState<string>("");
  const [addOpen, setAddOpen] = useState(false);
  const [newDomain, setNewDomain] = useState("");
  const [newSelector, setNewSelector] = useState("mail");

  const [dnsModalOpen, setDnsModalOpen] = useState(false);
  const [dnsType, setDnsType] = useState<"CNAME" | "TXT" | "MX" | "A">("CNAME");
  const [dnsHost, setDnsHost] = useState("");
  const [dnsValue, setDnsValue] = useState("");
  const [dnsPurpose, setDnsPurpose] = useState("SES DKIM 1");
  const [disableTargetId, setDisableTargetId] = useState<string | null>(null);
  const [deleteDnsTarget, setDeleteDnsTarget] = useState<{
    domainId: string;
    recordId: string;
    label: string;
  } | null>(null);

  const {
    data: domainsData,
    isLoading,
    error: domainsError,
    refetch,
  } = useGetMailDomainsQuery(undefined, { skip: !admin });
  const domains = domainsData?.domains ?? [];
  const activeDomain = domains.find((d) => d.id === selectedId) ?? domains[0];

  const { data: dnsData, refetch: refetchDns, isFetching: loadingDns } = useGetMailDomainDnsQuery(
    activeDomain?.id ?? "",
    { skip: !admin || !activeDomain?.id },
  );
  const { data: readiness } = useGetMailDomainReadinessQuery(activeDomain?.id ?? "", {
    skip: !admin || !activeDomain?.id,
  });

  const [createDomain, { isLoading: creating }] = useCreateMailDomainMutation();
  const [provisionDomain, { isLoading: provisioning }] = useProvisionMailDomainMutation();
  const [addDnsRecord, { isLoading: addingDns }] = useAddMailDomainDnsMutation();
  const [deleteDnsRecord, { isLoading: deletingDns }] = useDeleteMailDomainDnsMutation();
  const [verifyDns, { isLoading: verifying }] = useVerifyMailDomainDnsMutation();
  const [activateDomain, { isLoading: activating }] = useActivateMailDomainMutation();
  const [disableDomain, { isLoading: disabling }] = useDisableMailDomainMutation();

  if (me && !admin) {
    return <AccessDenied description="Only Admin and Super Admin users can manage Mail Server domains and DNS records." />;
  }

  const copyValue = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied to clipboard");
    } catch {
      toast.error("Copy failed");
    }
  };

  const handleAddDomain = async () => {
    const clean = newDomain.trim().toLowerCase();
    if (!clean) {
      toast.error("Enter a domain name, e.g. evaflux.com");
      return;
    }
    try {
      const res = await createDomain({
        domain: clean,
        selector: newSelector.trim() || "mail",
      }).unwrap();
      toast.success("Domain created (pending DNS)", `Provisioning: ${res.provisioning}`);
      setSelectedId(res.domainId);
      setNewDomain("");
      setAddOpen(false);
    } catch (err) {
      toast.error("Failed to create domain", (err as { message?: string })?.message);
    }
  };

  const handleRetryProvision = async (id: string) => {
    try {
      const res = await provisionDomain(id).unwrap();
      if (res.provisioning === "ready") {
        toast.success("DKIM key provisioned", "Rspamd public TXT record added.");
      } else {
        toast.warning("Provisioning incomplete", res.error ?? res.provisioning);
      }
      void refetchDns();
    } catch (err) {
      toast.error("Provisioning failed", (err as { message?: string })?.message);
    }
  };

  const handleVerifyDns = async (id: string) => {
    try {
      const res = await verifyDns(id).unwrap();
      if (res.verified) {
        toast.success("All required DNS records verified");
      } else {
        toast.warning("DNS verification pending", "Check mismatched or pending records below.");
      }
      void refetchDns();
    } catch (err) {
      toast.error("DNS verification failed", (err as { message?: string })?.message);
    }
  };

  const handleActivate = async (id: string) => {
    try {
      await activateDomain(id).unwrap();
      toast.success("Domain activated", "You can now create mailboxes for this domain.");
    } catch (err) {
      toast.error("Cannot activate domain", (err as { message?: string })?.message);
    }
  };

  const handleDisable = async () => {
    if (!disableTargetId) return;
    try {
      await disableDomain(disableTargetId).unwrap();
      toast.success("Domain disabled");
      setDisableTargetId(null);
    } catch (err) {
      toast.error("Failed to disable domain", (err as { message?: string })?.message);
    }
  };

  const handleAddDns = async () => {
    if (!activeDomain?.id || !dnsHost.trim() || !dnsValue.trim() || !dnsPurpose.trim()) {
      toast.error("Record type, host, value, and purpose are required");
      return;
    }
    try {
      await addDnsRecord({
        id: activeDomain.id,
        recordType: dnsType,
        host: dnsHost.trim(),
        value: dnsValue.trim(),
        purpose: dnsPurpose.trim(),
        required: true,
      }).unwrap();
      toast.success("DNS record registered", "Add this exact record at your DNS provider, then Verify DNS.");
      setDnsHost("");
      setDnsValue("");
      setDnsModalOpen(false);
    } catch (err) {
      toast.error("Failed to add DNS record", (err as { message?: string })?.message);
    }
  };

  const handleDeleteDns = async () => {
    if (!deleteDnsTarget) return;
    try {
      await deleteDnsRecord({
        domainId: deleteDnsTarget.domainId,
        recordId: deleteDnsTarget.recordId,
      }).unwrap();
      toast.success("DNS record deleted", deleteDnsTarget.label);
      setDeleteDnsTarget(null);
      void refetchDns();
    } catch (err) {
      toast.error("Failed to delete DNS record", (err as { message?: string })?.message);
    }
  };

  const sesCnameCount = (dnsData?.records ?? []).filter(
    (r) => (r.record_type ?? "").toUpperCase() === "CNAME" && r.purpose.toLowerCase().startsWith("ses dkim"),
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Domains, DNS Verification &amp; AWS SES DKIM
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Add domains, inspect Mail Server-generated A/MX/SPF/DKIM/DMARC records, add the 3 exact
            AWS SES Easy DKIM CNAMEs, verify DNS, and activate.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4" /> Add Domain
          </Button>
        </div>
      </div>

      {Boolean(domainsError) && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {(domainsError as { message?: string })?.message ?? "Mail Server unavailable."}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="p-0 lg:col-span-4 overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
            Configured Domains ({domains.length})
          </div>
          <div className="divide-y divide-slate-100">
            {isLoading && <p className="p-4 text-sm text-slate-500">Loading domains…</p>}
            {!isLoading && domains.length === 0 && (
              <div className="p-6 text-center text-sm text-slate-500">
                <Globe className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                No domains onboarded yet.
              </div>
            )}
            {domains.map((d) => {
              const selected = activeDomain?.id === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setSelectedId(d.id)}
                  className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                    selected ? "bg-blue-50" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{d.domain}</span>
                    {dnsBadge(d.status)}
                  </div>
                  <div className="mt-1 flex items-center gap-3 text-xs text-slate-500">
                    <span>DKIM: {d.provisioning_status}</span>
                    <span>• {d.mailbox_count ?? 0} mailboxes</span>
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        <Card className="lg:col-span-8 space-y-5">
          {!activeDomain ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Select a domain or click <strong>Add Domain</strong> to start onboarding.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-xl font-bold text-slate-900">{activeDomain.domain}</h2>
                    {dnsBadge(activeDomain.status)}
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    DKIM selector: <code className="font-mono">{activeDomain.dkim_selector}</code>{" "}
                    • Provisioning: <strong>{activeDomain.provisioning_status}</strong> • SES DKIM
                    CNAMEs: <strong>{sesCnameCount}/3</strong>
                  </p>
                  {activeDomain.provisioning_error && (
                    <p className="mt-1 rounded border border-red-200 bg-red-50 p-2 text-xs text-red-900">
                      Provisioning error: {activeDomain.provisioning_error}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleRetryProvision(activeDomain.id)}
                    loading={provisioning}
                  >
                    Retry DKIM
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleVerifyDns(activeDomain.id)}
                    loading={verifying}
                  >
                    Verify DNS
                  </Button>
                  {activeDomain.status !== "active" ? (
                    <Button
                      size="sm"
                      onClick={() => handleActivate(activeDomain.id)}
                      loading={activating}
                    >
                      <ShieldCheck className="h-4 w-4" /> Activate
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => setDisableTargetId(activeDomain.id)}
                    >
                      Disable
                    </Button>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                <strong>Important:</strong> Never invent DNS values. If your domain already has an
                SPF TXT record, <strong>merge</strong> the required{" "}
                <code className="font-mono">include:</code> into the single existing SPF record
                instead of creating a duplicate. Do not switch MX away from your current provider
                without a migration/forwarding plan.
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  DNS Records ({dnsData?.records.length ?? 0})
                </h3>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => refetchDns()}
                    loading={loadingDns}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      setDnsType("CNAME");
                      setDnsPurpose(`SES DKIM ${Math.min(sesCnameCount + 1, 3)}`);
                      setDnsModalOpen(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add SES DKIM / DNS Record
                  </Button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 uppercase">
                    <tr>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">Host</th>
                      <th className="px-3 py-2">Expected Value</th>
                      <th className="px-3 py-2">Purpose</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Observed</th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(dnsData?.records ?? []).map((r) => {
                      const type = r.record_type ?? r.type ?? "";
                      return (
                        <tr key={r.id ?? `${type}-${r.host}-${r.value}`}>
                          <td className="px-3 py-2 font-bold">{type}</td>
                          <td className="px-3 py-2 font-mono break-all">
                            <div className="flex items-center gap-1">
                              <span>{r.host}</span>
                              <button
                                type="button"
                                onClick={() => copyValue(r.host)}
                                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                title="Copy host"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                            </div>
                          </td>
                          <td className="px-3 py-2 font-mono break-all max-w-[260px]">
                            <div className="flex items-start gap-1">
                              <span>{r.value}</span>
                              <button
                                type="button"
                                onClick={() => copyValue(r.value)}
                                className="shrink-0 text-slate-400 hover:text-slate-700 cursor-pointer"
                                title="Copy value"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                            </div>
                          </td>
                          <td className="px-3 py-2 text-slate-700">{r.purpose}</td>
                          <td className="px-3 py-2">{dnsBadge(r.last_status)}</td>
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-500 break-all max-w-[200px]">
                            {r.observed_value ?? "—"}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {r.id && activeDomain?.id && (
                              <button
                                type="button"
                                title="Delete DNS record"
                                onClick={() =>
                                  setDeleteDnsTarget({
                                    domainId: activeDomain.id,
                                    recordId: r.id!,
                                    label: `${type} ${r.host}`,
                                  })
                                }
                                className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {(dnsData?.records ?? []).length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-3 py-6 text-center text-slate-500">
                          No DNS records found for this domain.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {readiness && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Readiness: <strong>{readiness.readinessStatus}</strong> • DNS{" "}
                    {readiness.dns.found_count}/{readiness.dns.required_count} • Active mailboxes:{" "}
                    {readiness.activeMailboxes}
                  </span>
                  {dnsBadge(readiness.productionReady ? "active" : "pending")}
                </div>
              )}
            </>
          )}
        </Card>
      </div>

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add Domain"
        description="Creates a pending domain on the Mail Server and generates real A/MX/SPF/Rspamd-DKIM/DMARC records."
        footer={
          <>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleAddDomain} loading={creating}>
              Create Domain
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Domain</label>
            <input
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              placeholder="evaflux.com"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">DKIM Selector</label>
            <input
              value={newSelector}
              onChange={(e) => setNewSelector(e.target.value)}
              placeholder="mail"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={dnsModalOpen}
        onClose={() => setDnsModalOpen(false)}
        title="Register DNS / AWS SES Easy DKIM Record"
        description="Paste the exact CNAME record from your AWS SES Identity console. Activation requires 3 verified SES DKIM CNAME records."
        footer={
          <>
            <Button variant="outline" onClick={() => setDnsModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleAddDns} loading={addingDns}>
              Add Record
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Record Type</label>
            <select
              value={dnsType}
              onChange={(e) => setDnsType(e.target.value as "CNAME" | "TXT" | "MX" | "A")}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="CNAME">CNAME</option>
              <option value="TXT">TXT</option>
              <option value="MX">MX</option>
              <option value="A">A</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Host / Name</label>
            <input
              value={dnsHost}
              onChange={(e) => setDnsHost(e.target.value)}
              placeholder="token._domainkey.example.com"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Value / Target</label>
            <input
              value={dnsValue}
              onChange={(e) => setDnsValue(e.target.value)}
              placeholder="token.dkim.amazonses.com"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Purpose</label>
            <input
              value={dnsPurpose}
              onChange={(e) => setDnsPurpose(e.target.value)}
              placeholder="SES DKIM 1"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Start with <code className="font-mono">SES DKIM</code> for Easy DKIM CNAME records so
              activation counts them accurately.
            </p>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(disableTargetId)}
        onClose={() => setDisableTargetId(null)}
        onConfirm={handleDisable}
        title="Disable Domain"
        message="Disabling this domain stops new sends and mailbox activations. Re-enabling requires verified DNS activation."
        confirmLabel="Disable Domain"
        loading={disabling}
      />

      <ConfirmDialog
        open={Boolean(deleteDnsTarget)}
        onClose={() => setDeleteDnsTarget(null)}
        onConfirm={handleDeleteDns}
        title="Delete DNS Record"
        message={`Delete DNS record "${deleteDnsTarget?.label ?? ""}" from Mail Server? This action is audited. You can re-add it later if needed.`}
        confirmLabel="Delete Record"
        loading={deletingDns}
      />
    </div>
  );
}
