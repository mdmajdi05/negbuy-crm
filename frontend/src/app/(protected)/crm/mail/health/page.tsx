"use client";

import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  Send,
  Server,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useGetMeQuery } from "@/features/auth/authApi";
import {
  type MailTestRun,
  useGetMailConnectionQuery,
  useGetMailDomainReadinessQuery,
  useGetMailDomainsQuery,
  useGetMailMailboxesQuery,
  useGetMailMessagesQuery,
  useGetMailReadinessQuery,
  useLazyGetMailTestRunQuery,
  useStartMailInboundTestMutation,
  useStartMailOutboundTestMutation,
  useStartMailReplyTestMutation,
} from "@/features/mail/mailApi";
import { isAdminLike } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";

function statusBadge(status: string) {
  const s = status.toLowerCase();
  if (s === "healthy" || s === "passed" || s === "configured" || s === "production_ready") {
    return (
      <Badge variant="success">
        <CheckCircle2 className="h-3 w-3" />
        {status}
      </Badge>
    );
  }
  if (s === "failed" || s === "bounced") {
    return (
      <Badge variant="danger">
        <XCircle className="h-3 w-3" />
        {status}
      </Badge>
    );
  }
  return (
    <Badge variant="warning">
      <Clock className="h-3 w-3" />
      {status}
    </Badge>
  );
}

export default function MailHealthPage() {
  const { data: me } = useGetMeQuery();
  const toast = useToast();
  const admin = isAdminLike(me);

  const { data: conn, refetch: refetchConn, isFetching: loadingConn } = useGetMailConnectionQuery(
    undefined,
    { skip: !admin },
  );
  const {
    data: ready,
    refetch: refetchReady,
    isFetching: loadingReady,
    error: readyError,
  } = useGetMailReadinessQuery(undefined, { skip: !admin });
  const { data: domainsData } = useGetMailDomainsQuery(undefined, { skip: !admin });
  const { data: mailboxesData } = useGetMailMailboxesQuery(undefined, { skip: !admin });

  const [selectedDomainId, setSelectedDomainId] = useState("");
  const activeDomainId = selectedDomainId || domainsData?.domains?.[0]?.id || "";
  const { data: domainReadiness, refetch: refetchDomainReady } = useGetMailDomainReadinessQuery(
    activeDomainId,
    { skip: !admin || !activeDomainId },
  );

  const [inboundMailbox, setInboundMailbox] = useState("");
  const [outboundFrom, setOutboundFrom] = useState("");
  const [outboundRecipient, setOutboundRecipient] = useState("");
  const [replyMessageId, setReplyMessageId] = useState("");
  const [activeRun, setActiveRun] = useState<MailTestRun | null>(null);

  const { data: recentInboundData } = useGetMailMessagesQuery(
    { folder: "inbox", domainId: activeDomainId || undefined, limit: 20 },
    { skip: !admin },
  );
  const recentInboundMessages = (recentInboundData?.messages ?? []).filter(
    (m) => m.direction === "inbound",
  );

  const [startInbound, { isLoading: startingInbound }] = useStartMailInboundTestMutation();
  const [startOutbound, { isLoading: startingOutbound }] = useStartMailOutboundTestMutation();
  const [startReplyTest, { isLoading: startingReply }] = useStartMailReplyTestMutation();
  const [fetchTestRun, { isFetching: checkingRun }] = useLazyGetMailTestRunQuery();

  if (me && !admin) {
    return <AccessDenied description="Only Admin and Super Admin users can view Mail Server health and setup diagnostics." />;
  }

  const refreshAll = () => {
    void refetchConn();
    void refetchReady();
    if (activeDomainId) void refetchDomainReady();
  };

  const activeMailboxes = (mailboxesData?.mailboxes ?? []).filter((m) => m.active);
  const overallReady = Boolean(domainReadiness?.productionReady);
  const localHealthy = ready?.status === "local_dependencies_healthy";

  const handleStartInbound = async () => {
    const mb = inboundMailbox || activeMailboxes[0]?.address;
    if (!mb) {
      toast.error("Select an active mailbox first");
      return;
    }
    try {
      const res = await startInbound({ mailbox: mb }).unwrap();
      setActiveRun(res);
      toast.info("Inbound test created", `Send an external email to ${res.sendTo} with exact subject.`);
    } catch (err) {
      toast.error("Failed to start inbound test", (err as { message?: string })?.message);
    }
  };

  const handleStartOutbound = async () => {
    const from = outboundFrom || activeMailboxes[0]?.address;
    if (!from || !outboundRecipient.trim()) {
      toast.error("Sender mailbox and external recipient are required");
      return;
    }
    try {
      const res = await startOutbound({ from, recipient: outboundRecipient.trim() }).unwrap();
      setActiveRun(res);
      toast.info("Outbound test queued", "Queued is not delivered. Check status after AWS SES Delivery event.");
    } catch (err) {
      toast.error("Failed to start outbound test", (err as { message?: string })?.message);
    }
  };

  const handleStartReply = async () => {
    const targetId = replyMessageId.trim() || recentInboundMessages[0]?.id;
    if (!targetId) {
      toast.error("Select an inbound message or paste its UUID first");
      return;
    }
    try {
      const res = await startReplyTest({ messageId: targetId }).unwrap();
      setActiveRun(res);
      toast.info(
        "Reply-path test queued",
        `From receiving mailbox ${res.from ?? ""}. Passes only after verified AWS SES Delivery event.`,
      );
    } catch (err) {
      toast.error("Failed to start reply test", (err as { message?: string })?.message);
    }
  };

  const handleCheckRun = async () => {
    const runId = activeRun?.testRunId ?? activeRun?.id;
    if (!runId) return;
    try {
      const updated = await fetchTestRun(runId).unwrap();
      setActiveRun(updated);
      toast.info(`Test status: ${updated.status}`);
    } catch (err) {
      toast.error("Failed to check test run", (err as { message?: string })?.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Mail Server Health &amp; Setup Status
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Separate status for HTTPS API, PostgreSQL, S3, Postfix, LMTP, Rspamd, DNS, AWS SES, and
            real end-to-end delivery tests.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={refreshAll}
          loading={loadingConn || loadingReady}
        >
          <RefreshCw className="h-4 w-4" />
          Recheck All
        </Button>
      </div>

      {/* Honest Overall Status Banner */}
      <Card
        className={
          overallReady
            ? "border-green-300 bg-green-50"
            : "border-amber-300 bg-amber-50"
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            {overallReady ? (
              <ShieldCheck className="mt-0.5 h-7 w-7 text-green-700" />
            ) : (
              <AlertTriangle className="mt-0.5 h-7 w-7 text-amber-700" />
            )}
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Overall Status
              </p>
              <h2 className="text-xl font-bold text-slate-900">
                {overallReady ? "Production Ready (selected domain)" : "Setup Incomplete"}
              </h2>
              <p className="mt-1 text-xs text-slate-700">
                API Connected alone is not enough.{" "}
                <strong>queued</strong> only means Postfix accepted the message —{" "}
                <strong>delivered</strong> requires a verified AWS SES SNS Delivery event.
              </p>
            </div>
          </div>
          <Link href="/crm/mail/domains">
            <Button variant="outline" size="sm">
              Open Domains &amp; DNS Wizard
            </Button>
          </Link>
        </div>
      </Card>

      {/* Server-only Connection Configuration */}
      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Server className="h-4 w-4 text-blue-700" />
              Server-to-Server Connection (env-only)
            </h2>
            <p className="text-xs text-slate-600">
              Secrets stay in CRM backend <code className="font-mono">backend/.env</code> and are
              never sent to the browser.
            </p>
          </div>
          {statusBadge(conn?.configured ? "configured" : "not_configured")}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
          <div className="rounded-lg border border-slate-200 p-3">
            <p className="text-xs text-slate-500">MAIL_API_BASE_URL</p>
            <p className="mt-1 font-mono text-xs font-semibold break-all">
              {conn?.baseUrlHost ?? "Not configured"}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <p className="text-xs text-slate-500">HTTPS Policy</p>
            <div className="mt-1">
              {statusBadge(conn?.httpsPolicyOk ? (conn?.isHttps ? "healthy" : "local_dev") : "failed")}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <p className="text-xs text-slate-500">MAIL_API_TOKEN (≥32 chars)</p>
            <div className="mt-1">{statusBadge(conn?.tokenLengthValid ? "configured" : "not_configured")}</div>
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <p className="text-xs text-slate-500">MAIL_CRM_IDENTITY_SECRET</p>
            <div className="mt-1">{statusBadge(conn?.identitySecretValid ? "configured" : "not_configured")}</div>
          </div>
        </div>

        <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 text-xs text-slate-200">
{`# Add to CRM backend/.env (server-only — never NEXT_PUBLIC_*)
MAIL_API_BASE_URL=https://mail.negbuy.tech
MAIL_API_TOKEN=<same-as-mail-server-API_TOKEN>
MAIL_CRM_IDENTITY_SECRET=<same-as-mail-server-CRM_IDENTITY_SECRET>`}
        </pre>
      </Card>

      {/* Local Dependency Readiness Checks */}
      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Activity className="h-4 w-4 text-blue-700" />
              Mail Server Dependency Checks (<code className="font-mono text-xs">/v1/health/ready</code>)
            </h2>
            <p className="text-xs text-slate-600">
              {ready?.note ?? "Checks dependencies reachable from the Mail Server Node process."}
            </p>
          </div>
          {statusBadge(localHealthy ? "healthy" : ready?.status ?? "not_configured")}
        </div>

        {Boolean(readyError) && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
            {(readyError as { message?: string })?.message ?? "Failed to fetch /v1/health/ready"}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(ready?.checks ?? {}).map(([key, item]) => (
            <div key={key} className="rounded-xl border border-slate-200 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">{key}</span>
                {statusBadge(item.status)}
              </div>
              {item.detail && <p className="mt-1.5 text-xs text-slate-600">{item.detail}</p>}
            </div>
          ))}
        </div>
      </Card>

      {/* Per-Domain Production Readiness & Real Test Runner */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Domain Production Readiness &amp; Real Mail Tests
            </h2>
            <p className="text-xs text-slate-600">
              Run real external inbound &amp; outbound tests. Tests pass only after Postfix/LMTP
              receives or AWS SES confirms Delivery.
            </p>
          </div>
          <select
            value={activeDomainId}
            onChange={(e) => setSelectedDomainId(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="">Select domain…</option>
            {(domainsData?.domains ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.domain}
              </option>
            ))}
          </select>
        </div>

        {domainReadiness ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="text-xs text-slate-500">DNS Records</p>
              <p className="mt-1 text-lg font-bold">
                {domainReadiness.dns.found_count} / {domainReadiness.dns.required_count}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="text-xs text-slate-500">Active Mailboxes</p>
              <p className="mt-1 text-lg font-bold">{domainReadiness.activeMailboxes}</p>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="text-xs text-slate-500">Inbound Test</p>
              <div className="mt-1">
                {statusBadge(domainReadiness.tests.inbound?.status ?? "not_tested")}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="text-xs text-slate-500">Outbound Test</p>
              <div className="mt-1">
                {statusBadge(domainReadiness.tests.outbound?.status ?? "not_tested")}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="text-xs text-slate-500">Reply Test</p>
              <div className="mt-1">
                {statusBadge(domainReadiness.tests.reply?.status ?? "not_tested")}
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            No domain configured yet or Mail Server not connected.
          </p>
        )}

        <div className="grid gap-4 border-t border-slate-100 pt-4 md:grid-cols-3">
          <div className="space-y-2 rounded-xl border border-slate-200 p-4">
            <h3 className="text-sm font-semibold text-slate-900">1. External Inbound Test</h3>
            <p className="text-xs text-slate-600">
              Generates a unique subject. Send an email from Gmail/Outlook to the mailbox with that
              exact subject.
            </p>
            <select
              value={inboundMailbox}
              onChange={(e) => setInboundMailbox(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="">Select active mailbox…</option>
              {activeMailboxes.map((m) => (
                <option key={m.id} value={m.address}>
                  {m.address}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              onClick={handleStartInbound}
              loading={startingInbound}
              disabled={activeMailboxes.length === 0}
            >
              Generate Inbound Test Subject
            </Button>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 p-4">
            <h3 className="text-sm font-semibold text-slate-900">2. External Outbound Test</h3>
            <p className="text-xs text-slate-600">
              Sends via Postfix → AWS SES. Passes only when AWS SES SNS reports Delivery.
            </p>
            <select
              value={outboundFrom}
              onChange={(e) => setOutboundFrom(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="">Select sender mailbox…</option>
              {activeMailboxes.map((m) => (
                <option key={m.id} value={m.address}>
                  {m.address}
                </option>
              ))}
            </select>
            <input
              value={outboundRecipient}
              onChange={(e) => setOutboundRecipient(e.target.value)}
              placeholder="external-test@gmail.com"
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            <Button
              size="sm"
              onClick={handleStartOutbound}
              loading={startingOutbound}
              disabled={activeMailboxes.length === 0}
            >
              <Send className="h-4 w-4" /> Send Outbound Test
            </Button>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 p-4">
            <h3 className="text-sm font-semibold text-slate-900">3. Reply-Path Test</h3>
            <p className="text-xs text-slate-600">
              Replies automatically from the exact receiving mailbox of an inbound message. Passes
              only after AWS SES confirms Delivery.
            </p>
            <select
              value={replyMessageId}
              onChange={(e) => setReplyMessageId(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="">Select recent inbound message…</option>
              {recentInboundMessages.map((m) => (
                <option key={m.id} value={m.id}>
                  {(m.subject || "(No subject)").slice(0, 40)} — {m.mailbox_address}
                </option>
              ))}
            </select>
            <input
              value={replyMessageId}
              onChange={(e) => setReplyMessageId(e.target.value)}
              placeholder="Or paste inbound message UUID"
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs font-mono"
            />
            <Button
              size="sm"
              onClick={handleStartReply}
              loading={startingReply}
              disabled={!replyMessageId.trim() && recentInboundMessages.length === 0}
            >
              <Send className="h-4 w-4" /> Run Reply Test
            </Button>
          </div>
        </div>

        {activeRun && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs text-blue-950 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <strong>Test Run: {activeRun.testRunId ?? activeRun.id}</strong>
              {statusBadge(activeRun.status)}
            </div>
            {(activeRun.subject || activeRun.expected_subject) && (
              <p>
                <strong>Exact Subject:</strong>{" "}
                <code className="rounded bg-white px-1.5 py-0.5 font-mono">
                  {activeRun.subject ?? activeRun.expected_subject}
                </code>
              </p>
            )}
            {activeRun.sendTo && (
              <p>
                <strong>Send To:</strong> <code className="font-mono">{activeRun.sendTo}</code>
              </p>
            )}
            {(activeRun.instructions || activeRun.note) && (
              <p>{activeRun.instructions ?? activeRun.note}</p>
            )}
            <Button size="sm" variant="outline" onClick={handleCheckRun} loading={checkingRun}>
              Check Test Result
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
