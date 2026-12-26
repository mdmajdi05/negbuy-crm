"use client";

import { ArrowLeft, Paperclip, Send } from "lucide-react";
import Link from "next/link";
import { use, useMemo, useState } from "react";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Skeleton } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Textarea } from "@/components/ui/Textarea";
import {
  useGetEmailDetailQuery,
  useReplyToEmailMutation,
  useUpdateLeadStatusMutation,
} from "@/features/crm/crmApi";
import { formatBytes, formatDateTime } from "@/lib/format";
import { useToast } from "@/lib/useToast";
import type { ApiError, LeadStatus } from "@/types/api";

const LEAD_STATUS_OPTIONS: Array<{ label: string; value: LeadStatus }> = [
  { label: "New", value: "NEW" },
  { label: "Contacted", value: "CONTACTED" },
  { label: "Quoted", value: "QUOTED" },
  { label: "Won", value: "WON" },
  { label: "Lost", value: "LOST" },
];

function buildSandboxedSrcDoc(sanitizedHtml: string): string {
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;" />
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 16px; line-height: 1.5; }
      img { max-width: 100%; }
    </style>
  </head>
  <body>${sanitizedHtml}</body>
</html>`;
}

export default function EmailDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const toast = useToast();

  const { data: email, isLoading, isError, error, refetch } = useGetEmailDetailQuery(id);
  const [updateLeadStatus, { isLoading: isUpdatingStatus }] = useUpdateLeadStatusMutation();
  const [replyToEmail, { isLoading: isReplying }] = useReplyToEmailMutation();

  const [replySubject, setReplySubject] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const [confirmDuplicateReply, setConfirmDuplicateReply] = useState(false);

  const sandboxedDoc = useMemo(
    () => (email?.sanitizedHtml ? buildSandboxedSrcDoc(email.sanitizedHtml) : null),
    [email?.sanitizedHtml],
  );

  const apiError = error as ApiError | undefined;
  if (isError && apiError?.status === 403) {
    return <AccessDenied description="You cannot open an email that is not assigned within your scope." />;
  }

  const handleStatusChange = async (leadStatus: LeadStatus) => {
    try {
      await updateLeadStatus({ id, leadStatus }).unwrap();
      toast.success("Lead status updated");
    } catch {
      toast.error("Could not update lead status");
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyBody.trim()) return;
    if (email?.replyStatus === "SENT" && !confirmDuplicateReply) {
      toast.warning(
        "Already replied",
        "Check the confirmation box below to send another follow-up reply.",
      );
      return;
    }
    try {
      await replyToEmail({
        id,
        subject: replySubject.trim() || `Re: ${email?.subject ?? ""}`,
        body: replyBody.trim(),
        force: confirmDuplicateReply || undefined,
      }).unwrap();
      setReplyBody("");
      setReplySubject("");
      setConfirmDuplicateReply(false);
      toast.success("Reply sent");
    } catch {
      toast.error("Failed to send reply");
    }
  };

  return (
    <div className="space-y-6">
      <Link
        href="/crm/emails"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 hover:underline"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to emails
      </Link>

      {isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      ) : isError ? (
        <ErrorState message={apiError?.message} onRetry={refetch} />
      ) : !email ? (
        <EmptyState title="Email not found" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold text-slate-900">
                    {email.subject || "(No subject)"}
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    From: <strong>{email.fromName ? `${email.fromName} <${email.fromEmail}>` : email.fromEmail}</strong>
                  </p>
                  <p className="text-xs text-slate-500">
                    To: {email.toEmail} · Received {formatDateTime(email.receivedAt)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge
                    variant={
                      email.label === "VALID"
                        ? "success"
                        : email.label === "SPAM"
                          ? "danger"
                          : "neutral"
                    }
                  >
                    {email.label}
                  </Badge>
                  <Badge variant="info">{email.category}</Badge>
                  <Badge variant="neutral">{email.department}</Badge>
                  <Badge
                    variant={
                      email.replyStatus === "SENT"
                        ? "success"
                        : email.replyStatus === "REJECTED"
                          ? "danger"
                          : "warning"
                    }
                  >
                    Reply: {email.replyStatus ?? "PENDING"}
                  </Badge>
                </div>
              </div>

              {email.replyStatus === "REJECTED" && email.replyError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
                >
                  <strong>Delivery Rejected:</strong> {email.replyError}
                </div>
              )}

              {sandboxedDoc ? (
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <iframe
                    title="Email message body"
                    sandbox=""
                    srcDoc={sandboxedDoc}
                    className="h-96 w-full bg-white"
                  />
                </div>
              ) : (
                <pre className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 font-sans text-sm text-slate-800">
                  {email.bodyText ?? email.snippet ?? "No message body."}
                </pre>
              )}

              {email.attachments && email.attachments.length > 0 && (
                <div className="border-t border-slate-200 pt-4">
                  <h2 className="text-sm font-semibold text-slate-900">Attachments</h2>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {email.attachments.map((att, idx) => (
                      <li key={att.id ?? `${att.filename}-${idx}`}>
                        <a
                          href={att.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
                        >
                          <Paperclip className="h-3.5 w-3.5 text-slate-500" />
                          <span>{att.filename}</span>
                          <span className="text-slate-400">({formatBytes(att.size)})</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>

            <Card className="space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Replies</h2>
              {email.replies && email.replies.length > 0 ? (
                <div className="space-y-3">
                  {email.replies.map((reply, idx) => (
                    <div
                      key={reply.id ?? `${reply.sentAt}-${idx}`}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm"
                    >
                      <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-slate-800">
                          {reply.senderName} ({reply.senderEmail})
                        </span>
                        <span>{formatDateTime(reply.sentAt)}</span>
                      </div>
                      <p className="mt-1 font-medium text-slate-900">{reply.subject}</p>
                      <p className="mt-2 whitespace-pre-wrap text-slate-700">{reply.bodyText}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-500">No replies sent yet.</p>
              )}

              <form onSubmit={handleSendReply} className="space-y-3 border-t border-slate-200 pt-4">
                {email.replyStatus === "SENT" && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-2">
                    <p>
                      <strong>Duplicate Reply Guard:</strong> A reply was already sent
                      {email.lastRepliedAt ? ` on ${formatDateTime(email.lastRepliedAt)}` : ""}.
                    </p>
                    <label className="flex items-center gap-2 font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmDuplicateReply}
                        onChange={(e) => setConfirmDuplicateReply(e.target.checked)}
                        className="h-3.5 w-3.5"
                      />
                      <span>Confirm sending a follow-up reply anyway</span>
                    </label>
                  </div>
                )}
                <Input
                  label="Reply subject"
                  placeholder={`Re: ${email.subject}`}
                  value={replySubject}
                  onChange={(e) => setReplySubject(e.target.value)}
                />
                <Textarea
                  label="Reply message"
                  placeholder="Write your reply..."
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  required
                />
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    loading={isReplying}
                    disabled={
                      !replyBody.trim() ||
                      (email.replyStatus === "SENT" && !confirmDuplicateReply)
                    }
                  >
                    <Send className="h-4 w-4" />
                    Send reply
                  </Button>
                </div>
              </form>
            </Card>
          </div>

          <div className="space-y-6">
            <Card className="space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Lead Pipeline</h2>
              <Select
                label="Lead status"
                value={email.leadStatus}
                disabled={isUpdatingStatus}
                onChange={(e) => handleStatusChange(e.target.value as LeadStatus)}
                options={LEAD_STATUS_OPTIONS}
              />
              <div className="space-y-1 text-sm text-slate-600">
                <p>
                  Website: <strong className="text-slate-900">{email.websiteDomain ?? "—"}</strong>
                </p>
                <p>
                  Team: <strong className="text-slate-900">{email.teamName ?? "Unassigned"}</strong>
                </p>
                <p>
                  Assignee:{" "}
                  <strong className="text-slate-900">{email.assigneeName ?? "Unassigned"}</strong>
                </p>
              </div>
            </Card>

            <Card className="space-y-3">
              <h2 className="text-base font-semibold text-slate-900">Assignment History</h2>
              {email.assignmentHistory && email.assignmentHistory.length > 0 ? (
                <ul className="space-y-3 text-xs">
                  {email.assignmentHistory.map((item, idx) => (
                    <li
                      key={item.id ?? `${item.createdAt}-${idx}`}
                      className="border-l-2 border-blue-600 pl-3"
                    >
                      <p className="font-medium text-slate-900">
                        {item.assignedToUserName ?? item.assignedToTeamName ?? "Updated"}
                      </p>
                      <p className="text-slate-500">
                        By {item.assignedByName} · {formatDateTime(item.createdAt)}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">No assignment events yet.</p>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
