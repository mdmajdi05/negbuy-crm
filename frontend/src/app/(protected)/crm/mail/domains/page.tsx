"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  Globe,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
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
  useDeleteMailSesAwsCredentialsMutation,
  useDisableMailDomainMutation,
  useDisableMailDomainSesMutation,
  useEnableMailDomainSesMutation,
  useGetMailDomainDnsQuery,
  useGetMailDomainReadinessQuery,
  useGetMailDomainSesQuery,
  useGetMailDomainsQuery,
  useGetMailSesSettingsQuery,
  useProvisionMailDomainMutation,
  useSaveMailSesAwsCredentialsMutation,
  useSaveMailSesSettingsMutation,
  useSetupMailDomainSesMutation,
  useTestMailSesAwsCredentialsMutation,
  useTestMailSesConnectionMutation,
  useVerifyMailDomainDnsMutation,
  useVerifyMailDomainSesMutation,
} from "@/features/mail/mailApi";
import { isAdminLike, isSuperAdmin } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";

function dnsBadge(status?: string) {
  const s = (status ?? "pending").toLowerCase();
  if (s === "found" || s === "ready" || s === "active" || s === "dns_verified" || s === "verified" || s === "healthy") {
    return (
      <Badge variant="success">
        <CheckCircle2 className="h-3 w-3" />
        {s}
      </Badge>
    );
  }
  if (s === "mismatch" || s === "error" || s === "failed" || s === "disabled" || s === "temporary_failure") {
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

function formatDateTime(value?: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

export default function MailDomainsPage() {
  const { data: me } = useGetMeQuery();
  const toast = useToast();
  const admin = isAdminLike(me);
  const superAdmin = isSuperAdmin(me);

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
  const [sesDisableTargetId, setSesDisableTargetId] = useState<string | null>(null);
  const [sesRegion, setSesRegion] = useState("");
  const [sesRegionInitialized, setSesRegionInitialized] = useState(false);
  const [sesSmtpUser, setSesSmtpUser] = useState("");
  const [sesSmtpPass, setSesSmtpPass] = useState("");
  const [confirmReplaceSmtp, setConfirmReplaceSmtp] = useState(false);
  const [awsApiRegion, setAwsApiRegion] = useState("");
  const [awsAccessKeyId, setAwsAccessKeyId] = useState("");
  const [awsSecretAccessKey, setAwsSecretAccessKey] = useState("");
  const [confirmReplaceAwsApi, setConfirmReplaceAwsApi] = useState(false);
  const [confirmDeleteAwsApi, setConfirmDeleteAwsApi] = useState(false);

  const {
    data: domainsData,
    isLoading,
    error: domainsError,
    refetch,
  } = useGetMailDomainsQuery(undefined, { skip: !admin });
  const domains = domainsData?.domains ?? [];
  const activeDomain = domains.find((d) => d.id === selectedId) ?? domains[0];

  const { data: sesSettings, refetch: refetchSesSettings } = useGetMailSesSettingsQuery(
    undefined,
    { skip: !superAdmin },
  );
  const {
    data: domainSes,
    refetch: refetchDomainSes,
    isFetching: loadingDomainSes,
  } = useGetMailDomainSesQuery(activeDomain?.id ?? "", { skip: !admin || !activeDomain?.id });

  useEffect(() => {
    if (sesSettings?.awsRegion && !sesRegionInitialized) {
      setSesRegion(sesSettings.awsRegion);
      setAwsApiRegion(sesSettings.awsRegion);
      setSesRegionInitialized(true);
    }
  }, [sesSettings?.awsRegion, sesRegionInitialized]);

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
  const [saveSesSettings, { isLoading: savingSes }] = useSaveMailSesSettingsMutation();
  const [testSesConnection, { isLoading: testingSes }] = useTestMailSesConnectionMutation();
  const [saveAwsApiCreds, { isLoading: savingAwsApi }] = useSaveMailSesAwsCredentialsMutation();
  const [testAwsApiCreds, { isLoading: testingAwsApi }] = useTestMailSesAwsCredentialsMutation();
  const [deleteAwsApiCreds, { isLoading: deletingAwsApi }] = useDeleteMailSesAwsCredentialsMutation();
  const [setupDomainSes, { isLoading: settingUpSes }] = useSetupMailDomainSesMutation();
  const [verifyDomainSes, { isLoading: verifyingSes }] = useVerifyMailDomainSesMutation();
  const [enableDomainSes, { isLoading: enablingSes }] = useEnableMailDomainSesMutation();
  const [disableDomainSes, { isLoading: disablingSes }] = useDisableMailDomainSesMutation();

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

  const executeSaveSesSettings = async () => {
    const cleanRegion = sesRegion.trim().toLowerCase();
    const hasUser = Boolean(sesSmtpUser.trim());
    const hasPass = Boolean(sesSmtpPass);
    try {
      await saveSesSettings({
        awsRegion: cleanRegion,
        ...(hasUser && hasPass ? { smtpUsername: sesSmtpUser.trim(), smtpPassword: sesSmtpPass } : {}),
      }).unwrap();
      // Never retain plaintext credentials in component state after saving.
      setSesSmtpUser("");
      setSesSmtpPass("");
      setAwsApiRegion(cleanRegion);
      setConfirmReplaceSmtp(false);
      toast.success("Global Amazon SES SMTP settings saved", `Region: ${cleanRegion}`);
      void refetchSesSettings();
      if (activeDomain?.id) void refetchDomainSes();
    } catch (err) {
      setConfirmReplaceSmtp(false);
      toast.error("Failed to save SES SMTP settings", (err as { message?: string })?.message);
    }
  };

  const handleSaveSesSettings = async () => {
    const cleanRegion = sesRegion.trim().toLowerCase();
    if (!/^[a-z]{2}(?:-[a-z]+)+-\d+$/.test(cleanRegion)) {
      toast.error("Enter a valid AWS region, e.g. ap-south-1 or us-east-1");
      return;
    }
    const hasUser = Boolean(sesSmtpUser.trim());
    const hasPass = Boolean(sesSmtpPass);
    if (hasUser !== hasPass) {
      toast.error("Enter both SES SMTP username and password together");
      return;
    }
    if (hasUser && hasPass && sesSettings?.credentialsConfigured) {
      setConfirmReplaceSmtp(true);
      return;
    }
    await executeSaveSesSettings();
  };

  const handleTestSesConnection = async () => {
    try {
      const res = await testSesConnection().unwrap();
      toast.success("Amazon SES SMTP connection healthy", `${res.smtpHost}:${res.smtpPort}`);
      void refetchSesSettings();
    } catch (err) {
      toast.error("SES SMTP connection test failed", (err as { message?: string })?.message);
      void refetchSesSettings();
    }
  };

  const executeSaveAwsApiCreds = async () => {
    const cleanRegion = (awsApiRegion || sesRegion).trim().toLowerCase();
    const hasKeyId = Boolean(awsAccessKeyId.trim());
    const hasSecret = Boolean(awsSecretAccessKey.trim());
    try {
      await saveAwsApiCreds({
        awsRegion: cleanRegion,
        ...(hasKeyId && hasSecret
          ? { awsAccessKeyId: awsAccessKeyId.trim(), awsSecretAccessKey: awsSecretAccessKey.trim() }
          : {}),
      }).unwrap();
      // Never retain plaintext AWS IAM credentials in component state after saving.
      setAwsAccessKeyId("");
      setAwsSecretAccessKey("");
      setSesRegion(cleanRegion);
      setConfirmReplaceAwsApi(false);
      toast.success("AWS API configuration saved", `Region: ${cleanRegion}`);
      void refetchSesSettings();
      if (activeDomain?.id) void refetchDomainSes();
    } catch (err) {
      setConfirmReplaceAwsApi(false);
      toast.error("Failed to save AWS API credentials", (err as { message?: string })?.message);
    }
  };

  const handleSaveAwsApiCreds = async () => {
    const cleanRegion = (awsApiRegion || sesRegion).trim().toLowerCase();
    if (!/^[a-z]{2}(?:-[a-z]+)+-\d+$/.test(cleanRegion)) {
      toast.error("Enter a valid AWS region, e.g. ap-south-1 or us-east-1");
      return;
    }
    const hasKeyId = Boolean(awsAccessKeyId.trim());
    const hasSecret = Boolean(awsSecretAccessKey.trim());
    if (hasKeyId !== hasSecret) {
      toast.error("Enter both AWS Access Key ID and AWS Secret Access Key together");
      return;
    }
    if (!hasKeyId && !sesSettings?.awsCredentialsConfigured) {
      toast.error("Enter AWS Access Key ID and AWS Secret Access Key to save API credentials");
      return;
    }
    if (hasKeyId && hasSecret && sesSettings?.awsCredentialsConfigured) {
      setConfirmReplaceAwsApi(true);
      return;
    }
    await executeSaveAwsApiCreds();
  };

  const handleTestAwsApiCreds = async () => {
    try {
      const res = await testAwsApiCreds().unwrap();
      toast.success(
        "AWS SES API connection healthy",
        `Source: ${res.credentialSource === "database" ? "Encrypted DB" : "Env Fallback"} • Sending: ${res.sendingEnabled ? "Enabled" : "Disabled"}`,
      );
      void refetchSesSettings();
    } catch (err) {
      toast.error("AWS SES API connection test failed", (err as { message?: string })?.message);
      void refetchSesSettings();
    }
  };

  const handleDeleteAwsApiCreds = async () => {
    try {
      await deleteAwsApiCreds().unwrap();
      setConfirmDeleteAwsApi(false);
      setAwsAccessKeyId("");
      setAwsSecretAccessKey("");
      toast.success(
        "Saved AWS API credentials removed",
        "Existing SMTP settings and domain routing are unchanged.",
      );
      void refetchSesSettings();
      if (activeDomain?.id) void refetchDomainSes();
    } catch (err) {
      setConfirmDeleteAwsApi(false);
      toast.error("Failed to remove AWS API credentials", (err as { message?: string })?.message);
    }
  };

  const handleSetupDomainSes = async (id: string) => {
    try {
      await setupDomainSes(id).unwrap();
      toast.success(
        "Amazon SES domain identity ready",
        "Add the 3 AWS-generated Easy DKIM CNAME records at your DNS provider, then verify.",
      );
      void refetchDns();
      void refetchDomainSes();
    } catch (err) {
      toast.error("SES setup failed", (err as { message?: string })?.message);
      void refetchDomainSes();
    }
  };

  const handleVerifyDomainSes = async (id: string) => {
    try {
      const res = await verifyDomainSes(id).unwrap();
      if (res.identityStatus === "verified" && res.dkimStatus === "verified") {
        toast.success("SES identity & DKIM verified", "You can now enable Amazon SES for this domain.");
      } else {
        toast.warning(
          "SES verification pending",
          `Identity: ${res.identityStatus} • DKIM: ${res.dkimStatus}`,
        );
      }
      void refetchDns();
      void refetchDomainSes();
    } catch (err) {
      toast.error("SES verification failed", (err as { message?: string })?.message);
    }
  };

  const handleEnableDomainSes = async (id: string) => {
    try {
      await enableDomainSes(id).unwrap();
      toast.success("Amazon SES enabled", "New outgoing emails for this domain now route via Amazon SES.");
      void refetchDomainSes();
    } catch (err) {
      toast.error("Cannot enable Amazon SES", (err as { message?: string })?.message);
      void refetchDomainSes();
    }
  };

  const handleDisableDomainSes = async () => {
    if (!sesDisableTargetId) return;
    try {
      await disableDomainSes(sesDisableTargetId).unwrap();
      toast.success(
        "Switched back to Postfix",
        "New outgoing emails now use existing Postfix routing immediately. SES identity & credentials are preserved.",
      );
      setSesDisableTargetId(null);
      void refetchDomainSes();
    } catch (err) {
      toast.error("Failed to disable SES", (err as { message?: string })?.message);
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

      {/* Centralized Global Amazon SES Settings (SUPER_ADMIN only) */}
      <div id="ses" className="scroll-mt-20">
        {!superAdmin ? (
          <Card className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm text-slate-700">
              <Cloud className="h-5 w-5 text-blue-700 shrink-0" />
              <div>
                <p className="font-semibold text-slate-900">Global Amazon SES Settings</p>
                <p className="text-xs text-slate-600">
                  SMTP and AWS IAM API credentials are managed exclusively by{" "}
                  <strong>Super Admin</strong>. You can still manage domain identities, DKIM
                  verification, and POSTFIX/SES routing below.
                </p>
              </div>
            </div>
            <Badge variant="neutral">Super Admin Only</Badge>
          </Card>
        ) : (
          <Card className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Cloud className="h-5 w-5 text-blue-700" />
                  <h2 className="text-base font-bold text-slate-900">
                    Global Amazon SES Settings (Super Admin Only)
                  </h2>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Manage centralized AWS SES SMTP credentials and AWS IAM API credentials in one
                  place. All secrets are AES-256-GCM encrypted in PostgreSQL and never returned to
                  the browser. Existing and new domains default strictly to{" "}
                  <strong>POSTFIX</strong> until explicitly enabled.
                </p>
              </div>
              <Badge variant={sesSettings?.encryptionKeyConfigured ? "success" : "danger"}>
                <KeyRound className="h-3 w-3" />
                Encryption Key: {sesSettings?.encryptionKeyConfigured ? "Configured" : "Missing"}
              </Badge>
            </div>

            {!sesSettings?.encryptionKeyConfigured && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-900">
                Set <code className="font-mono">MAIL_SES_ENCRYPTION_KEY</code> on the Mail Server
                before saving SMTP or AWS API credentials.
              </p>
            )}

            {/* Section A: SMTP Configuration */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">A. SMTP Configuration</h3>
                  <p className="text-xs text-slate-600">
                    Used for sending outbound email when a domain is routed through Amazon SES.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant={sesSettings?.credentialsConfigured ? "success" : "warning"}>
                    {sesSettings?.credentialsConfigured ? "Configured" : "Not configured"}
                  </Badge>
                  {dnsBadge(sesSettings?.connectionStatus ?? "not_configured")}
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                <div>
                  <label htmlFor="ses-aws-region" className="mb-1 block text-xs font-semibold text-slate-700">
                    AWS Region
                  </label>
                  <input
                    id="ses-aws-region"
                    value={sesRegion}
                    onChange={(e) => setSesRegion(e.target.value)}
                    placeholder="ap-south-1"
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="ses-smtp-host" className="mb-1 block text-xs font-semibold text-slate-700">
                    SMTP Host
                  </label>
                  <input
                    id="ses-smtp-host"
                    readOnly
                    value={
                      sesRegion.trim()
                        ? `email-smtp.${sesRegion.trim().toLowerCase()}.amazonaws.com`
                        : (sesSettings?.smtpEndpointHost ?? "Not configured")
                    }
                    className="h-9 w-full rounded-lg border border-slate-200 bg-slate-100 px-3 text-sm font-mono text-slate-700"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="ses-smtp-port" className="mb-1 block text-xs font-semibold text-slate-700">
                      SMTP Port
                    </label>
                    <input
                      id="ses-smtp-port"
                      readOnly
                      value={String(sesSettings?.smtpPort ?? 587)}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-slate-100 px-3 text-sm font-mono text-slate-700"
                    />
                  </div>
                  <div>
                    <label htmlFor="ses-smtp-enc" className="mb-1 block text-xs font-semibold text-slate-700">
                      Encryption
                    </label>
                    <input
                      id="ses-smtp-enc"
                      readOnly
                      value={sesSettings?.smtpEncryption ?? "STARTTLS"}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-slate-100 px-3 text-sm font-mono text-slate-700"
                    />
                  </div>
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label htmlFor="ses-smtp-username" className="mb-1 block text-xs font-semibold text-slate-700">
                    SES SMTP Username
                  </label>
                  <input
                    id="ses-smtp-username"
                    value={sesSmtpUser}
                    onChange={(e) => setSesSmtpUser(e.target.value)}
                    autoComplete="off"
                    placeholder={
                      sesSettings?.credentialsConfigured
                        ? `${sesSettings.smtpUsernameHint ?? "Saved"} (leave blank to keep)`
                        : "Enter SES SMTP username"
                    }
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="ses-smtp-password" className="mb-1 block text-xs font-semibold text-slate-700">
                    SES SMTP Password
                  </label>
                  <input
                    id="ses-smtp-password"
                    type="password"
                    value={sesSmtpPass}
                    onChange={(e) => setSesSmtpPass(e.target.value)}
                    autoComplete="new-password"
                    placeholder={
                      sesSettings?.credentialsConfigured
                        ? "•••••••• (leave blank to keep)"
                        : "Enter SES SMTP password"
                    }
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
              </div>

              {sesSettings?.connectionError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                  Last SMTP error: {sesSettings.connectionError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 text-xs text-slate-600">
                <span>Last tested: {formatDateTime(sesSettings?.lastTestedAt)}</span>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleTestSesConnection}
                    loading={testingSes}
                    disabled={!sesSettings?.credentialsConfigured}
                  >
                    Test SMTP Connection
                  </Button>
                  <Button size="sm" onClick={handleSaveSesSettings} loading={savingSes}>
                    Save SMTP Configuration
                  </Button>
                </div>
              </div>
            </div>

            {/* Section B: AWS API Configuration */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">B. AWS API Configuration</h3>
                  <p className="text-xs text-slate-600">
                    Used for AWS SESv2 API operations (<code className="font-mono">ses:GetAccount</code>,{" "}
                    <code className="font-mono">ses:GetEmailIdentity</code>,{" "}
                    <code className="font-mono">ses:CreateEmailIdentity</code>). Never uses SMTP
                    credentials.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge
                    variant={
                      sesSettings?.awsCredentialsConfigured
                        ? "success"
                        : sesSettings?.awsCredentialSource === "environment_fallback"
                          ? "warning"
                          : "neutral"
                    }
                  >
                    {sesSettings?.awsCredentialsConfigured
                      ? "Database (Encrypted)"
                      : sesSettings?.awsCredentialSource === "environment_fallback"
                        ? "Env Fallback"
                        : "Not Configured"}
                  </Badge>
                  {dnsBadge(sesSettings?.awsConnectionStatus ?? "not_configured")}
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                <div>
                  <label htmlFor="ses-api-region" className="mb-1 block text-xs font-semibold text-slate-700">
                    AWS Region
                  </label>
                  <input
                    id="ses-api-region"
                    value={awsApiRegion}
                    onChange={(e) => setAwsApiRegion(e.target.value)}
                    placeholder="ap-south-1"
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="ses-aws-access-key" className="mb-1 block text-xs font-semibold text-slate-700">
                    AWS Access Key ID
                  </label>
                  <input
                    id="ses-aws-access-key"
                    value={awsAccessKeyId}
                    onChange={(e) => setAwsAccessKeyId(e.target.value)}
                    autoComplete="off"
                    placeholder={
                      sesSettings?.awsCredentialsConfigured
                        ? `${sesSettings.awsAccessKeyHint ?? "Saved"} (leave blank to keep)`
                        : "AKIA..."
                    }
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="ses-aws-secret-key" className="mb-1 block text-xs font-semibold text-slate-700">
                    AWS Secret Access Key
                  </label>
                  <input
                    id="ses-aws-secret-key"
                    type="password"
                    value={awsSecretAccessKey}
                    onChange={(e) => setAwsSecretAccessKey(e.target.value)}
                    autoComplete="new-password"
                    placeholder={
                      sesSettings?.awsCredentialsConfigured
                        ? "•••••••• (leave blank to keep)"
                        : "Enter AWS Secret Access Key"
                    }
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
              </div>

              {sesSettings?.awsLastError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                  Last AWS API error: {sesSettings.awsLastError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 text-xs text-slate-600">
                <span>
                  Last successful/attempted test: {formatDateTime(sesSettings?.awsLastTestedAt)}
                  {sesSettings?.awsCredentialsConfigured && sesSettings?.awsAccessKeyHint
                    ? ` • Saved key: ${sesSettings.awsAccessKeyHint}`
                    : ""}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {sesSettings?.awsCredentialsConfigured && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => setConfirmDeleteAwsApi(true)}
                    >
                      Remove Saved Keys
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleTestAwsApiCreds}
                    loading={testingAwsApi}
                  >
                    Test AWS API Connection
                  </Button>
                  <Button size="sm" onClick={handleSaveAwsApiCreds} loading={savingAwsApi}>
                    {sesSettings?.awsCredentialsConfigured
                      ? "Update/Rotate Credentials"
                      : "Save AWS API Configuration"}
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        )}
      </div>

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
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>DKIM: {d.provisioning_status}</span>
                    <span>• {d.mailbox_count ?? 0} mailboxes</span>
                    <Badge variant={d.outbound_mode === "SES" ? "success" : "neutral"}>
                      Route: {d.outbound_mode === "SES" ? "SES" : "POSTFIX"}
                    </Badge>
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
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-bold text-slate-900">{activeDomain.domain}</h2>
                    {dnsBadge(activeDomain.status)}
                    <Badge
                      variant={
                        (domainSes?.outboundMode ?? activeDomain.outbound_mode) === "SES"
                          ? "success"
                          : "neutral"
                      }
                    >
                      Outbound: {domainSes?.outboundMode ?? activeDomain.outbound_mode ?? "POSTFIX"}
                    </Badge>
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

              {/* Domain-Wise Amazon SES Identity & Outbound Routing */}
              <div id="routing" className="scroll-mt-20 rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Amazon SES Identity &amp; Outbound Routing
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Current outbound route:{" "}
                      <strong>
                        {domainSes?.outboundMode ?? activeDomain.outbound_mode ?? "POSTFIX"}
                      </strong>{" "}
                      • Identity: <strong>{domainSes?.identityStatus ?? "not_started"}</strong> •
                      Easy DKIM: <strong>{domainSes?.dkimStatus ?? "not_started"}</strong>
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Created: {formatDateTime(domainSes?.identityCreatedAt)} • Last verified:{" "}
                      {formatDateTime(domainSes?.lastVerifiedAt)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleSetupDomainSes(activeDomain.id)}
                      loading={settingUpSes}
                    >
                      Set up Amazon SES
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleVerifyDomainSes(activeDomain.id)}
                      loading={verifyingSes || loadingDomainSes}
                    >
                      Verify Identity
                    </Button>
                    {(domainSes?.outboundMode ?? activeDomain.outbound_mode) === "SES" ? (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => setSesDisableTargetId(activeDomain.id)}
                      >
                        Disable SES
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() => handleEnableDomainSes(activeDomain.id)}
                        loading={enablingSes}
                      >
                        Enable SES
                      </Button>
                    )}
                  </div>
                </div>

                {domainSes?.setupError && (
                  <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                    SES error: {domainSes.setupError}
                  </p>
                )}

                {domainSes &&
                  domainSes.outboundMode !== "SES" &&
                  domainSes.enableBlockers.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                      <p className="font-semibold">Before enabling SES for {activeDomain.domain}:</p>
                      <ul className="mt-1 list-disc pl-4 space-y-0.5">
                        {domainSes.enableBlockers.map((b) => (
                          <li key={b}>{b}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                {domainSes && domainSes.dkimRecords.length > 0 && (
                  <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600 uppercase">
                        <tr>
                          <th className="px-3 py-2">Type</th>
                          <th className="px-3 py-2">Hostname</th>
                          <th className="px-3 py-2">Target Value</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2">Last Checked</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {domainSes.dkimRecords.map((rec) => (
                          <tr key={rec.host}>
                            <td className="px-3 py-2 font-bold">{rec.type}</td>
                            <td className="px-3 py-2 font-mono break-all">
                              <div className="flex items-center gap-1">
                                <span>{rec.host}</span>
                                <button
                                  type="button"
                                  onClick={() => copyValue(rec.host)}
                                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                  title="Copy hostname"
                                >
                                  <Copy className="h-3 w-3" />
                                </button>
                              </div>
                            </td>
                            <td className="px-3 py-2 font-mono break-all">
                              <div className="flex items-center gap-1">
                                <span>{rec.value}</span>
                                <button
                                  type="button"
                                  onClick={() => copyValue(rec.value)}
                                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                  title="Copy target value"
                                >
                                  <Copy className="h-3 w-3" />
                                </button>
                              </div>
                            </td>
                            <td className="px-3 py-2">{dnsBadge(rec.status)}</td>
                            <td className="px-3 py-2 text-[11px] text-slate-500">
                              {formatDateTime(rec.checkedAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <p className="text-[11px] text-slate-500">
                  Add the 3 AWS-generated CNAME records manually at your DNS provider (Cloudflare,
                  GoDaddy, Route 53, etc.). Inbound MX, Postfix, and Rspamd DKIM records are
                  preserved untouched, and SPF records are not automatically modified. If SES fails
                  for an SES-enabled domain, sending returns an error and never falls back silently
                  to Postfix.
                </p>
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
                                onClick={() => {
                                  const recordId = r.id;
                                  if (!recordId) return;
                                  setDeleteDnsTarget({
                                    domainId: activeDomain.id,
                                    recordId,
                                    label: `${type} ${r.host}`,
                                  });
                                }}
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
            <label htmlFor="add-domain-name" className="mb-1 block text-xs font-semibold text-slate-700">
              Domain
            </label>
            <input
              id="add-domain-name"
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              placeholder="evaflux.com"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="add-domain-selector" className="mb-1 block text-xs font-semibold text-slate-700">
              DKIM Selector
            </label>
            <input
              id="add-domain-selector"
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
            <label htmlFor="dns-record-type" className="mb-1 block text-xs font-semibold text-slate-700">
              Record Type
            </label>
            <select
              id="dns-record-type"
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
            <label htmlFor="dns-record-host" className="mb-1 block text-xs font-semibold text-slate-700">
              Host / Name
            </label>
            <input
              id="dns-record-host"
              value={dnsHost}
              onChange={(e) => setDnsHost(e.target.value)}
              placeholder="token._domainkey.example.com"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
            />
          </div>
          <div>
            <label htmlFor="dns-record-value" className="mb-1 block text-xs font-semibold text-slate-700">
              Value / Target
            </label>
            <input
              id="dns-record-value"
              value={dnsValue}
              onChange={(e) => setDnsValue(e.target.value)}
              placeholder="token.dkim.amazonses.com"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
            />
          </div>
          <div>
            <label htmlFor="dns-record-purpose" className="mb-1 block text-xs font-semibold text-slate-700">
              Purpose
            </label>
            <input
              id="dns-record-purpose"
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

      <ConfirmDialog
        open={Boolean(sesDisableTargetId)}
        onClose={() => setSesDisableTargetId(null)}
        onConfirm={handleDisableDomainSes}
        title="Switch Domain Back to Postfix"
        message="New outgoing emails for this domain will immediately return to your existing Postfix SMTP relay. Your SES domain identity and global credentials will be preserved."
        confirmLabel="Disable SES (Use Postfix)"
        loading={disablingSes}
      />

      <ConfirmDialog
        open={confirmReplaceSmtp}
        onClose={() => setConfirmReplaceSmtp(false)}
        onConfirm={executeSaveSesSettings}
        title="Replace Existing SMTP Credentials?"
        message="This will overwrite the currently saved encrypted SES SMTP username and password and invalidate the cached SMTP transport. Test the new connection immediately after saving."
        confirmLabel="Replace SMTP Credentials"
        loading={savingSes}
      />

      <ConfirmDialog
        open={confirmReplaceAwsApi}
        onClose={() => setConfirmReplaceAwsApi(false)}
        onConfirm={executeSaveAwsApiCreds}
        title="Replace / Rotate AWS API Credentials?"
        message="This will overwrite the saved encrypted AWS Access Key ID and Secret Access Key used for SES identity setup, DKIM checks, and API connection tests. Your existing SMTP credentials and domain routing will not be changed."
        confirmLabel="Replace AWS API Keys"
        loading={savingAwsApi}
      />

      <ConfirmDialog
        open={confirmDeleteAwsApi}
        onClose={() => setConfirmDeleteAwsApi(false)}
        onConfirm={handleDeleteAwsApiCreds}
        title="Remove Saved AWS API Credentials?"
        message="This deletes the encrypted AWS IAM API credentials from PostgreSQL. Existing SMTP settings, domain identities, and POSTFIX/SES routing remain untouched. If server environment fallback credentials exist, SES API calls will revert to them."
        confirmLabel="Remove Credentials"
        loading={deletingAwsApi}
      />
    </div>
  );
}
