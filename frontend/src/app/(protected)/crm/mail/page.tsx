"use client";

import {
  AlertTriangle,
  Archive,
  Download,
  Forward,
  Inbox,
  Mail,
  Paperclip,
  Plus,
  RefreshCw,
  Reply,
  ReplyAll,
  Search,
  Send,
  Shield,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type ChangeEvent, Suspense, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import {
  type MailAttachmentInput,
  type MailFolder,
  type MailMessageListItem,
  useForwardMailMutation,
  useGetMailDomainsQuery,
  useGetMailMailboxesQuery,
  useGetMailMessageDetailQuery,
  useGetMailMessagesQuery,
  useReplyMailMutation,
  useSendMailMutation,
  useUpdateMailMessageMutation,
} from "@/features/mail/mailApi";
import { useToast } from "@/lib/useToast";

function formatDateTime(value?: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

function deliveryBadge(status?: string) {
  const s = (status ?? "unknown").toLowerCase();
  if (s === "delivered") return <Badge variant="success">Delivered</Badge>;
  if (s === "bounced" || s === "complaint" || s === "reject")
    return <Badge variant="danger">{s}</Badge>;
  if (s === "queued") return <Badge variant="warning">Queued (not delivered)</Badge>;
  if (s === "delayed") return <Badge variant="warning">Delayed</Badge>;
  return <Badge variant="neutral">{s}</Badge>;
}

function parseAddresses(raw: string): string[] {
  return raw
    .split(/[,;\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function fileToBase64(file: File): Promise<MailAttachmentInput> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const idx = result.indexOf(",");
      resolve({
        filename: file.name,
        contentType: file.type || "application/octet-stream",
        contentBase64: idx >= 0 ? result.slice(idx + 1) : result,
      });
    };
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function UnifiedMailContent() {
  const toast = useToast();
  const searchParams = useSearchParams();
  const initialDomainId = searchParams.get("domainId") ?? "";
  const initialMailbox = searchParams.get("mailbox") ?? "";

  const [folder, setFolder] = useState<MailFolder>("inbox");
  const [domainId, setDomainId] = useState(initialDomainId);
  const [mailbox, setMailbox] = useState(initialMailbox);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [before, setBefore] = useState<string | undefined>(undefined);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [composeOpen, setComposeOpen] = useState(false);
  const [composeMode, setComposeMode] = useState<"new" | "reply" | "reply_all" | "forward">("new");
  const [composeFrom, setComposeFrom] = useState("");
  const [composeTo, setComposeTo] = useState("");
  const [composeCc, setComposeCc] = useState("");
  const [composeBcc, setComposeBcc] = useState("");
  const [composeSubject, setComposeSubject] = useState("");
  const [composeBody, setComposeBody] = useState("");
  const [composeAttachments, setComposeAttachments] = useState<MailAttachmentInput[]>([]);

  const { data: domainsData, error: domainsError } = useGetMailDomainsQuery();
  const { data: mailboxesData } = useGetMailMailboxesQuery(domainId ? { domainId } : undefined);

  const queryParams = useMemo(
    () => ({
      folder,
      domainId: domainId || undefined,
      mailbox: mailbox || undefined,
      search: search || undefined,
      before,
      limit: 30,
    }),
    [folder, domainId, mailbox, search, before],
  );

  const {
    data: messagesData,
    isLoading: loadingMessages,
    isFetching: fetchingMessages,
    error: messagesError,
    refetch,
  } = useGetMailMessagesQuery(queryParams);

  const {
    data: detail,
    isFetching: loadingDetail,
    error: detailError,
    refetch: refetchDetail,
  } = useGetMailMessageDetailQuery(selectedId ?? "", { skip: !selectedId });

  const [updateMessage] = useUpdateMailMessageMutation();
  const [sendMail, { isLoading: sending }] = useSendMailMutation();
  const [replyMail, { isLoading: replying }] = useReplyMailMutation();
  const [forwardMail, { isLoading: forwarding }] = useForwardMailMutation();

  const domains = domainsData?.domains ?? [];
  const mailboxes = mailboxesData?.mailboxes ?? [];
  const activeMailboxes = mailboxes.filter((m) => m.active);
  const messages = messagesData?.messages ?? [];

  useEffect(() => {
    if (!composeFrom && activeMailboxes[0]?.address) {
      setComposeFrom(mailbox || activeMailboxes[0].address);
    }
  }, [activeMailboxes, composeFrom, mailbox]);

  const apiErr = (messagesError ?? domainsError) as { message?: string; status?: number } | undefined;

  const handleSelectMessage = async (item: MailMessageListItem) => {
    setSelectedId(item.id);
    if (!item.is_read) {
      try {
        await updateMessage({ id: item.id, isRead: true }).unwrap();
      } catch {
        // Non-blocking
      }
    }
  };

  const handleMoveFolder = async (id: string, target: MailFolder) => {
    try {
      await updateMessage({ id, folder: target }).unwrap();
      toast.success(`Moved message to ${target}`);
      if (target !== folder) setSelectedId(null);
    } catch (err) {
      toast.error("Failed to move message", err instanceof Error ? err.message : undefined);
    }
  };

  const handleToggleRead = async (id: string, nextRead: boolean) => {
    try {
      await updateMessage({ id, isRead: nextRead }).unwrap();
      toast.success(nextRead ? "Marked as read" : "Marked as unread");
    } catch (err) {
      toast.error("Failed to update message", err instanceof Error ? err.message : undefined);
    }
  };

  const openCompose = () => {
    setComposeMode("new");
    setComposeFrom(mailbox || activeMailboxes[0]?.address || "");
    setComposeTo("");
    setComposeCc("");
    setComposeBcc("");
    setComposeSubject("");
    setComposeBody("");
    setComposeAttachments([]);
    setComposeOpen(true);
  };

  const openReply = (mode: "reply" | "reply_all" | "forward") => {
    if (!detail) return;
    setComposeMode(mode);
    setComposeFrom(detail.mailbox_address);
    if (mode === "forward") {
      setComposeTo("");
      setComposeCc("");
      setComposeBcc("");
      setComposeSubject(`Fwd: ${(detail.subject ?? "").replace(/^fwd:\s*/i, "")}`);
      setComposeBody(
        `\n\n---------- Forwarded message ----------\nFrom: ${detail.from_addr ?? ""}\nSubject: ${detail.subject ?? ""}\n\n${detail.text_body ?? ""}`,
      );
    } else {
      const target =
        detail.direction === "inbound"
          ? (detail.from_addr ?? "")
          : (detail.to_addrs?.[0]?.address ?? "");
      setComposeTo(target);
      const ccList =
        mode === "reply_all"
          ? [...(detail.to_addrs ?? []), ...(detail.cc_addrs ?? [])]
              .map((a) => a.address?.toLowerCase() ?? "")
              .filter((a) => a && a !== detail.mailbox_address.toLowerCase() && a !== target.toLowerCase())
          : [];
      setComposeCc(Array.from(new Set(ccList)).join(", "));
      setComposeBcc("");
      setComposeSubject(`Re: ${(detail.subject ?? "").replace(/^re:\s*/i, "")}`);
      setComposeBody(
        `\n\nOn ${formatDateTime(detail.received_at)}, ${detail.from_addr ?? ""} wrote:\n> ${(detail.text_body ?? "").replace(/\n/g, "\n> ")}`,
      );
    }
    setComposeAttachments([]);
    setComposeOpen(true);
  };

  const handleAttachmentChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 10 - composeAttachments.length);
    if (!files.length) return;
    try {
      const encoded = await Promise.all(files.map(fileToBase64));
      setComposeAttachments((prev) => [...prev, ...encoded].slice(0, 10));
    } catch (err) {
      toast.error("Attachment failed", err instanceof Error ? err.message : undefined);
    } finally {
      e.target.value = "";
    }
  };

  const handleSubmitCompose = async () => {
    try {
      if (composeMode === "new") {
        const to = parseAddresses(composeTo);
        if (!composeFrom || to.length === 0 || !composeSubject.trim() || !composeBody.trim()) {
          toast.error("From mailbox, To recipient, Subject, and Body are required");
          return;
        }
        const res = await sendMail({
          from: composeFrom,
          to,
          cc: parseAddresses(composeCc).length ? parseAddresses(composeCc) : undefined,
          bcc: parseAddresses(composeBcc).length ? parseAddresses(composeBcc) : undefined,
          subject: composeSubject.trim(),
          text: composeBody,
          attachments: composeAttachments.length ? composeAttachments : undefined,
        }).unwrap();
        toast.info(
          "Message accepted by Postfix (queued)",
          `Message ID: ${res.messageId}. Delivery is confirmed only after an AWS SES Delivery event.`,
        );
      } else if (composeMode === "forward" && detail) {
        const to = parseAddresses(composeTo);
        if (!composeFrom || to.length === 0) {
          toast.error("From mailbox and To recipient are required");
          return;
        }
        const res = await forwardMail({
          id: detail.id,
          from: composeFrom,
          to,
          cc: parseAddresses(composeCc).length ? parseAddresses(composeCc) : undefined,
          text: composeBody,
        }).unwrap();
        toast.info(
          "Forward queued",
          `Message ID: ${res.messageId}. Existing attachments are carried from S3.`,
        );
      } else if (detail) {
        if (!composeBody.trim()) {
          toast.error("Reply body is required");
          return;
        }
        const res = await replyMail({
          id: detail.id,
          mode: composeMode === "reply_all" ? "reply_all" : "reply",
          text: composeBody,
          attachments: composeAttachments.length ? composeAttachments : undefined,
        }).unwrap();
        toast.info(
          "Reply queued from original receiving mailbox",
          `From: ${detail.mailbox_address} • ID: ${res.messageId}`,
        );
      }
      setComposeOpen(false);
    } catch (err) {
      toast.error(
        "Send failed",
        (err as { message?: string })?.message ?? "Mail Server rejected the request",
      );
    }
  };

  const folderTabs: Array<{ id: MailFolder; label: string; icon: typeof Inbox }> = [
    { id: "inbox", label: "Inbox", icon: Inbox },
    { id: "sent", label: "Sent", icon: Send },
    { id: "spam", label: "Spam", icon: Shield },
    { id: "trash", label: "Trash", icon: Trash2 },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Mail Server Inbox</h1>
          <p className="mt-1 text-sm text-slate-600">
            Domain-first unified mail console proxied securely via CRM backend. Secrets never reach
            the browser.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => refetch()} loading={fetchingMessages}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
          <Button size="sm" onClick={openCompose} disabled={activeMailboxes.length === 0}>
            <Plus className="h-4 w-4" />
            Compose
          </Button>
        </div>
      </div>

      {apiErr && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div className="flex-1">
            <p className="font-semibold">Mail Server Unavailable ({apiErr.status ?? "error"})</p>
            <p className="mt-0.5 text-xs">{apiErr.message ?? "Could not reach Mail Server API."}</p>
            <p className="mt-1 text-xs">
              Configure <code className="font-mono">MAIL_API_BASE_URL</code>,{" "}
              <code className="font-mono">MAIL_API_TOKEN</code>, and{" "}
              <code className="font-mono">MAIL_CRM_IDENTITY_SECRET</code> in CRM backend{" "}
              <code className="font-mono">.env</code> and check{" "}
              <Link href="/crm/mail/health" className="font-semibold underline">
                Health &amp; Setup
              </Link>
              .
            </p>
          </div>
        </div>
      )}

      {/* Domain-first Scope & Folder Toolbar */}
      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Domain</label>
            <select
              value={domainId}
              onChange={(e) => {
                setDomainId(e.target.value);
                setMailbox("");
                setBefore(undefined);
                setSelectedId(null);
              }}
              className="h-9 min-w-[180px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
            >
              <option value="">All domains</option>
              {domains.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.domain} ({d.status})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Mailbox</label>
            <select
              value={mailbox}
              onChange={(e) => {
                setMailbox(e.target.value);
                setBefore(undefined);
                setSelectedId(null);
              }}
              className="h-9 min-w-[220px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
            >
              <option value="">All accessible mailboxes</option>
              {mailboxes.map((m) => (
                <option key={m.id} value={m.address}>
                  {m.address} {!m.active ? "(disabled)" : ""}
                </option>
              ))}
            </select>
          </div>

          <form
            className="flex flex-1 items-end gap-2 min-w-[220px]"
            onSubmit={(e) => {
              e.preventDefault();
              setSearch(searchInput.trim());
              setBefore(undefined);
            }}
          >
            <div className="flex-1">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Search</label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Subject, sender, body…"
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-sm text-slate-900"
                />
              </div>
            </div>
            <Button type="submit" variant="outline" size="sm" className="h-9">
              Search
            </Button>
          </form>

          <Button
            variant="ghost"
            size="sm"
            className="h-9"
            onClick={() => {
              setDomainId("");
              setMailbox("");
              setSearchInput("");
              setSearch("");
              setBefore(undefined);
            }}
          >
            Clear
          </Button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          {folderTabs.map((t) => {
            const Icon = t.icon;
            const active = folder === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setFolder(t.id);
                  setBefore(undefined);
                  setSelectedId(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium cursor-pointer transition-colors ${
                  active
                    ? "bg-blue-700 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Master-Detail Split Pane */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="p-0 lg:col-span-5 overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-600 flex items-center justify-between">
            <span>
              {folder} • {messages.length} loaded
            </span>
            {before && (
              <button
                type="button"
                onClick={() => setBefore(undefined)}
                className="text-blue-700 hover:underline cursor-pointer normal-case"
              >
                Newest page
              </button>
            )}
          </div>
          <div className="max-h-[620px] divide-y divide-slate-100 overflow-y-auto">
            {loadingMessages && (
              <p className="p-6 text-center text-sm text-slate-500">Loading messages…</p>
            )}
            {!loadingMessages && messages.length === 0 && (
              <div className="p-8 text-center text-sm text-slate-500">
                <Mail className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                No messages found in {folder}.
              </div>
            )}
            {messages.map((m) => {
              const selected = selectedId === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleSelectMessage(m)}
                  className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                    selected ? "bg-blue-50" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`truncate text-sm ${
                        m.is_read ? "font-medium text-slate-700" : "font-bold text-slate-950"
                      }`}
                    >
                      {!m.is_read && (
                        <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-blue-600" />
                      )}
                      {m.from_name || m.from_addr || "(Unknown sender)"}
                    </span>
                    <span className="shrink-0 text-[11px] text-slate-500">
                      {new Date(m.received_at).toLocaleDateString()}
                    </span>
                  </div>
                  <p
                    className={`mt-0.5 truncate text-sm ${
                      m.is_read ? "text-slate-700" : "font-semibold text-slate-900"
                    }`}
                  >
                    {m.subject || "(No subject)"}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">{m.snippet || ""}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">
                      {m.mailbox_address}
                    </span>
                    {m.has_attachments && <Paperclip className="h-3 w-3 text-slate-500" />}
                    {m.direction === "outbound" && deliveryBadge(m.delivery_status)}
                  </div>
                </button>
              );
            })}
          </div>
          {messagesData?.nextBefore && messages.length >= 30 && (
            <div className="border-t border-slate-200 p-3 text-center">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setBefore(messagesData.nextBefore ?? undefined)}
              >
                Load older messages
              </Button>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-7 flex flex-col min-h-[420px]">
          {!selectedId && (
            <div className="flex flex-1 flex-col items-center justify-center text-center text-slate-500">
              <Mail className="mb-3 h-10 w-10 text-slate-300" />
              <p className="font-medium text-slate-700">Select an email to preview</p>
              <p className="mt-1 text-xs">
                Inspect headers, delivery status, attachments, or reply from the exact receiving
                mailbox.
              </p>
            </div>
          )}
          {selectedId && loadingDetail && (
            <div className="flex flex-1 items-center justify-center text-sm text-slate-500">
              Loading message details…
            </div>
          )}
          {selectedId && detailError && !loadingDetail && (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
              <AlertTriangle className="mb-3 h-9 w-9 text-amber-600" />
              <p className="font-semibold text-slate-900">Could not load this email</p>
              <p className="mt-1 max-w-md text-xs text-slate-600">
                {(detailError as { message?: string })?.message ??
                  "The Mail Server returned an error while loading the message body."}
              </p>
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={() => refetchDetail()}
              >
                <RefreshCw className="h-4 w-4" />
                Retry
              </Button>
            </div>
          )}
          {selectedId && detail && !loadingDetail && !detailError && (
            <div className="flex h-full flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => openReply("reply")}>
                    <Reply className="h-4 w-4" /> Reply
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => openReply("reply_all")}>
                    <ReplyAll className="h-4 w-4" /> Reply All
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => openReply("forward")}>
                    <Forward className="h-4 w-4" /> Forward
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleToggleRead(detail.id, !detail.is_read)}
                  >
                    {detail.is_read ? "Mark unread" : "Mark read"}
                  </Button>
                  {detail.folder !== "spam" ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleMoveFolder(detail.id, "spam")}
                    >
                      <Shield className="h-4 w-4" /> Spam
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleMoveFolder(detail.id, "inbox")}
                    >
                      <Archive className="h-4 w-4" /> Not spam
                    </Button>
                  )}
                  {detail.folder !== "trash" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleMoveFolder(detail.id, "trash")}
                    >
                      <Trash2 className="h-4 w-4" /> Trash
                    </Button>
                  )}
                </div>
              </div>

              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {detail.subject || "(No subject)"}
                </h2>
                <div className="mt-2 grid gap-1 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                  <p>
                    <strong>From:</strong> {detail.from_name ? `${detail.from_name} ` : ""}
                    &lt;{detail.from_addr ?? "unknown"}&gt;
                  </p>
                  <p>
                    <strong>To:</strong>{" "}
                    {(detail.to_addrs ?? []).map((a) => a.address).filter(Boolean).join(", ") || "—"}
                  </p>
                  {detail.cc_addrs && detail.cc_addrs.length > 0 && (
                    <p>
                      <strong>CC:</strong>{" "}
                      {detail.cc_addrs.map((a) => a.address).filter(Boolean).join(", ")}
                    </p>
                  )}
                  <p>
                    <strong>Mailbox:</strong>{" "}
                    <span className="font-mono">{detail.mailbox_address}</span> ({detail.domain})
                  </p>
                  <p>
                    <strong>Date:</strong> {formatDateTime(detail.received_at)}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="font-semibold">Direction:</span>
                    <Badge variant="neutral">{detail.direction}</Badge>
                    {detail.direction === "outbound" && (
                      <>
                        <span className="font-semibold">Delivery:</span>
                        {deliveryBadge(detail.delivery_status)}
                      </>
                    )}
                    {detail.rawUrl && (
                      <a
                        href={detail.rawUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="ml-auto inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline"
                      >
                        <Download className="h-3.5 w-3.5" /> Raw .eml
                      </a>
                    )}
                  </div>
                  {detail.last_delivery_error && (
                    <p className="mt-1 rounded border border-red-200 bg-red-50 p-2 text-red-900 font-mono text-[11px] break-all">
                      Bounce/Error: {detail.last_delivery_error}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-auto rounded-lg border border-slate-200 bg-white">
                {detail.html_body ? (
                  <iframe
                    title="Email HTML Preview"
                    sandbox=""
                    srcDoc={detail.html_body}
                    className="h-[340px] w-full border-0"
                  />
                ) : (
                  <pre className="whitespace-pre-wrap p-4 font-sans text-sm text-slate-800">
                    {detail.text_body || "(Empty message body)"}
                  </pre>
                )}
              </div>

              {detail.attachments && detail.attachments.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Attachments ({detail.attachments.length})
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {detail.attachments.map((att) => (
                      <a
                        key={att.id}
                        href={att.downloadUrl ?? undefined}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 hover:bg-slate-100"
                      >
                        <Paperclip className="h-4 w-4 shrink-0 text-slate-500" />
                        <span className="truncate font-medium">{att.filename}</span>
                        <span className="ml-auto shrink-0 text-slate-500">
                          {att.size_bytes ? `${Math.ceil(att.size_bytes / 1024)} KB` : ""}
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      {/* Compose / Reply / Reply All / Forward Modal */}
      <Modal
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        title={
          composeMode === "new"
            ? "Compose Email"
            : composeMode === "reply"
              ? "Reply"
              : composeMode === "reply_all"
                ? "Reply All"
                : "Forward Email"
        }
        description={
          composeMode === "reply" || composeMode === "reply_all"
            ? `Sender mailbox is automatically locked to ${detail?.mailbox_address} by the Mail Server.`
            : "Select an active sending mailbox. Outbound delivery is confirmed via AWS SES SNS events."
        }
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setComposeOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleSubmitCompose}
              loading={sending || replying || forwarding}
            >
              <Send className="h-4 w-4" />
              Send Email
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">From mailbox</label>
            {composeMode === "reply" || composeMode === "reply_all" ? (
              <input
                readOnly
                value={composeFrom}
                className="h-10 w-full rounded-lg border border-slate-200 bg-slate-100 px-3 text-sm font-mono text-slate-700"
              />
            ) : (
              <select
                value={composeFrom}
                onChange={(e) => setComposeFrom(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
              >
                <option value="">Select active mailbox…</option>
                {activeMailboxes.map((m) => (
                  <option key={m.id} value={m.address}>
                    {m.address} ({m.domain})
                  </option>
                ))}
              </select>
            )}
          </div>

          {composeMode !== "reply" && composeMode !== "reply_all" && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  To (comma-separated)
                </label>
                <input
                  value={composeTo}
                  onChange={(e) => setComposeTo(e.target.value)}
                  placeholder="customer@example.com"
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">CC</label>
                  <input
                    value={composeCc}
                    onChange={(e) => setComposeCc(e.target.value)}
                    placeholder="Optional"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                {composeMode === "new" && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">BCC</label>
                    <input
                      value={composeBcc}
                      onChange={(e) => setComposeBcc(e.target.value)}
                      placeholder="Optional"
                      className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Subject</label>
                <input
                  value={composeSubject}
                  onChange={(e) => setComposeSubject(e.target.value)}
                  placeholder="Subject"
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Message</label>
            <textarea
              rows={8}
              value={composeBody}
              onChange={(e) => setComposeBody(e.target.value)}
              className="w-full rounded-lg border border-slate-300 p-3 text-sm"
            />
          </div>

          {composeMode !== "forward" && (
            <div className="space-y-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50">
                <Paperclip className="h-4 w-4" />
                Attach files (max 10)
                <input type="file" multiple className="hidden" onChange={handleAttachmentChange} />
              </label>
              {composeAttachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {composeAttachments.map((a, idx) => (
                    <span
                      key={`${a.filename}-${idx}`}
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs"
                    >
                      {a.filename}
                      <button
                        type="button"
                        onClick={() =>
                          setComposeAttachments((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-slate-500 hover:text-red-700 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}

export default function MailInboxPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading mail console…</div>}>
      <UnifiedMailContent />
    </Suspense>
  );
}
