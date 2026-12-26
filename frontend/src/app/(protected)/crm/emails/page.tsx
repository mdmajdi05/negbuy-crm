"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  Ban,
  CheckCircle2,
  Clock,
  Globe,
  PhoneCall,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  UserCheck,
  Users,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, TableSkeleton } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Table } from "@/components/ui/Table";
import { Textarea } from "@/components/ui/Textarea";
import { useGetUsersQuery } from "@/features/admin/usersApi";
import { useGetMeQuery } from "@/features/auth/authApi";
import {
  useAssignEmailsMutation,
  useAssignWebsiteLeaderMutation,
  useCreateManualLeadMutation,
  useGetCrmWebsitesQuery,
  useGetEmailsQuery,
  useGetTeamsQuery,
  useLabelEmailsMutation,
  useSyncInboxMutation,
} from "@/features/crm/crmApi";
import { formatDateTime } from "@/lib/format";
import { applyBackendFormErrors } from "@/lib/formErrors";
import { can, isAdminLike } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  clearSelectedEmailIds,
  setSelectedEmailIds,
  toggleEmailSelection,
} from "@/store/uiSlice";
import type {
  ApiError,
  Department,
  Email,
  EmailCategory,
  EmailLabel,
  ReplyStatus,
} from "@/types/api";

const manualLeadSchema = z.object({
  websiteId: z.string().min(1, "Website is required"),
  department: z.enum(["SALES", "PURCHASE"]),
  source: z.enum(["PHONE", "IN_PERSON"]),
  contactName: z.string().min(2, "Contact name is required"),
  fromEmail: z.email("Valid email required"),
  contactPhone: z.string().optional(),
  companyName: z.string().optional(),
  subject: z.string().min(2, "Subject is required"),
  bodyText: z.string().min(2, "Notes / enquiry details are required"),
});

type ManualLeadValues = z.infer<typeof manualLeadSchema>;

function EmailLabelBadge({ label, onColoredRow }: { label: EmailLabel; onColoredRow: boolean }) {
  if (label === "VALID") {
    return (
      <Badge variant={onColoredRow ? "solid-light" : "success"}>
        <CheckCircle2 className="h-3.5 w-3.5" />
        Valid
      </Badge>
    );
  }
  if (label === "SPAM") {
    return (
      <Badge variant={onColoredRow ? "solid-light" : "danger"}>
        <Ban className="h-3.5 w-3.5" />
        Spam
      </Badge>
    );
  }
  return (
    <Badge variant="neutral">
      <Clock className="h-3.5 w-3.5" />
      Unreviewed
    </Badge>
  );
}

function ReplyStatusBadge({
  status,
  errorText,
  onColoredRow,
}: {
  status?: ReplyStatus;
  errorText?: string | null;
  onColoredRow: boolean;
}) {
  if (status === "SENT") {
    return (
      <Badge variant={onColoredRow ? "solid-light" : "success"}>
        <CheckCircle2 className="h-3.5 w-3.5" />
        Sent
      </Badge>
    );
  }
  if (status === "REJECTED") {
    return (
      <span title={errorText ?? "Delivery failed or rejected"}>
        <Badge variant={onColoredRow ? "solid-light" : "danger"}>
          <XCircle className="h-3.5 w-3.5" />
          Rejected
        </Badge>
      </span>
    );
  }
  return (
    <Badge variant={onColoredRow ? "solid-light" : "warning"}>
      <Clock className="h-3.5 w-3.5" />
      Pending
    </Badge>
  );
}

function EmailsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const dispatch = useAppDispatch();
  const toast = useToast();

  const { data: me } = useGetMeQuery();
  const selectedIds = useAppSelector((s) => s.ui.selectedEmailIds);

  const [addLeadOpen, setAddLeadOpen] = useState(false);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [domainRoutingOpen, setDomainRoutingOpen] = useState(false);
  const [domainLeaderDrafts, setDomainLeaderDrafts] = useState<Record<string, string>>({});
  const [applyToUnassigned, setApplyToUnassigned] = useState(true);
  const [assignMemberId, setAssignMemberId] = useState("");

  const websiteId = searchParams.get("websiteId") ?? "";
  const category = (searchParams.get("category") ?? "") as EmailCategory | "";
  const department = (searchParams.get("department") ?? "") as Department | "";
  const label = (searchParams.get("label") ?? "") as EmailLabel | "";
  const replyStatus = (searchParams.get("replyStatus") ?? "") as ReplyStatus | "";
  const teamId = searchParams.get("teamId") ?? "";
  const assigneeId = searchParams.get("assigneeId") ?? "";
  const q = searchParams.get("q") ?? "";
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const page = Number(searchParams.get("page") ?? "1") || 1;

  const updateFilters = useCallback(
    (patch: Record<string, string | number | undefined>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined || v === "" || (k === "page" && Number(v) === 1)) {
          next.delete(k);
        } else {
          next.set(k, String(v));
        }
      }
      const queryStr = next.toString();
      router.replace(queryStr ? `/crm/emails?${queryStr}` : "/crm/emails");
    },
    [router, searchParams],
  );

  const canAssignTeam = isAdminLike(me) || can(me, "crm:emails:assign_team");
  const canLabelOrAssignMember =
    canAssignTeam || me?.role === "TEAM_LEADER" || can(me, "crm:emails:label");

  const isTeamLeaderActor = me?.role === "TEAM_LEADER";
  const assignUserRole = isTeamLeaderActor ? "MEMBER" : "TEAM_LEADER";

  const { data: websites = [] } = useGetCrmWebsitesQuery();
  const { data: teams = [] } = useGetTeamsQuery();
  const { data: usersData } = useGetUsersQuery(
    { role: assignUserRole, page: 1 },
    { skip: !canLabelOrAssignMember },
  );
  const assignableUsers = (usersData?.items ?? []).filter((u) =>
    isTeamLeaderActor ? u.role === "MEMBER" : u.role === "TEAM_LEADER",
  );

  const { data, isLoading, isError, error, refetch } = useGetEmailsQuery(
    {
      websiteId: websiteId || undefined,
      category: category || undefined,
      department: department || undefined,
      label: label || undefined,
      replyStatus: replyStatus || undefined,
      teamId: teamId || undefined,
      assigneeId: assigneeId || undefined,
      q: q || undefined,
      from: from || undefined,
      to: to || undefined,
      page,
    },
    { pollingInterval: 30000, skipPollingIfUnfocused: true },
  );

  const [labelEmails, { isLoading: isLabelling }] = useLabelEmailsMutation();
  const [assignEmails, { isLoading: isAssigning }] = useAssignEmailsMutation();
  const [assignWebsiteLeader, { isLoading: isSavingDomainRoute }] =
    useAssignWebsiteLeaderMutation();
  const [createManualLead, { isLoading: isCreatingLead }] = useCreateManualLeadMutation();
  const [syncInbox, { isLoading: isSyncingInbox }] = useSyncInboxMutation();

  const leadForm = useForm<ManualLeadValues>({
    resolver: zodResolver(manualLeadSchema),
    defaultValues: {
      websiteId: "",
      department: "SALES",
      source: "PHONE",
      contactName: "",
      fromEmail: "",
      contactPhone: "",
      companyName: "",
      subject: "",
      bodyText: "",
    },
  });

  useEffect(() => {
    return () => {
      dispatch(clearSelectedEmailIds());
    };
  }, [dispatch]);

  const apiError = error as ApiError | undefined;
  if (isError && apiError?.status === 403) {
    return <AccessDenied />;
  }

  const pageEmails = data?.items ?? [];
  const allOnPageSelected =
    pageEmails.length > 0 && pageEmails.every((item) => selectedIds.includes(item.id));

  const handleSelectAllPage = () => {
    if (allOnPageSelected) {
      const pageIdSet = new Set(pageEmails.map((e) => e.id));
      dispatch(setSelectedEmailIds(selectedIds.filter((id) => !pageIdSet.has(id))));
    } else {
      const merged = Array.from(new Set([...selectedIds, ...pageEmails.map((e) => e.id)]));
      dispatch(setSelectedEmailIds(merged));
    }
  };

  const handleBulkLabel = async (nextLabel: EmailLabel) => {
    if (selectedIds.length === 0) return;
    try {
      await labelEmails({ ids: selectedIds, label: nextLabel }).unwrap();
      dispatch(clearSelectedEmailIds());
      toast.success(`Marked ${selectedIds.length} email(s) as ${nextLabel}`);
    } catch {
      toast.error("Could not update email labels");
    }
  };

  const handleBulkSend = async () => {
    if (selectedIds.length === 0 || !assignMemberId) return;
    try {
      const leaderTeam = !isTeamLeaderActor
        ? teams.find((t) => t.leaderId === assignMemberId)
        : undefined;
      await assignEmails({
        ids: selectedIds,
        assigneeId: assignMemberId,
        ...(leaderTeam ? { teamId: leaderTeam.id } : {}),
      }).unwrap();
      dispatch(clearSelectedEmailIds());
      setAssignMemberId("");
      toast.success(
        isTeamLeaderActor ? "Sent emails to team member" : "Sent emails to team leader",
      );
    } catch {
      toast.error(
        isTeamLeaderActor
          ? "Could not send emails to team member"
          : "Could not send emails to team leader",
      );
    }
  };

  const handleSaveDomainRoute = async (
    siteId: string,
    dept: Department,
    currentLeaderId?: string | null,
  ) => {
    const draftKey = `${siteId}:${dept}`;
    const nextLeaderId =
      domainLeaderDrafts[draftKey] !== undefined
        ? domainLeaderDrafts[draftKey]
        : (currentLeaderId ?? "");
    try {
      const res = await assignWebsiteLeader({
        websiteId: siteId,
        department: dept,
        leaderId: nextLeaderId || null,
        applyToUnassigned,
      }).unwrap();
      toast.success(
        `${dept} domain routing updated`,
        res.leaderName
          ? `New ${dept} emails will auto-route to ${res.leaderName}${
              res.updatedEmailsCount > 0
                ? ` (${res.updatedEmailsCount} existing unassigned email(s) routed)`
                : ""
            }.`
          : `${dept} auto-routing cleared for this domain.`,
      );
    } catch {
      toast.error("Could not update domain routing");
    }
  };
  const handleCreateLead = async (values: ManualLeadValues) => {
    try {
      await createManualLead(values).unwrap();
      toast.success("Lead captured");
      leadForm.reset();
      setAddLeadOpen(false);
    } catch (err) {
      toast.error("Failed to create lead", applyBackendFormErrors(err, leadForm.setError));
    }
  };

  const getRowClassName = (email: Email) => {
    const isSelected = selectedIds.includes(email.id);
    const ringClass = isSelected ? "ring-2 ring-inset ring-blue-400" : "";
    if (email.label === "VALID") {
      return `bg-green-700 text-white hover:bg-green-800 ${ringClass}`;
    }
    if (email.label === "SPAM") {
      return `bg-red-700 text-white hover:bg-red-800 ${ringClass}`;
    }
    return `bg-white text-slate-900 hover:bg-slate-50 ${
      isSelected ? "ring-2 ring-inset ring-blue-600" : ""
    }`;
  };

  const activeFilterCount = [
    websiteId,
    category,
    department,
    label,
    replyStatus,
    teamId,
    q,
    from,
    to,
  ].filter(Boolean).length;

  const extraFilterCount = [category, department, teamId, from, to].filter(Boolean).length;
  const moreFiltersExpanded = showMoreFilters || extraFilterCount > 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900">Emails &amp; Leads</h1>
            {data?.meta && (
              <Badge variant="info">{data.meta.total} total</Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Review incoming website enquiries, mark them Valid or Spam, and assign them to Teams or Team Leaders.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canAssignTeam && (
            <Button
              variant="outline"
              onClick={() => {
                setDomainLeaderDrafts({});
                setDomainRoutingOpen(true);
              }}
            >
              <Globe className="h-4 w-4" />
              Domain Routing
            </Button>
          )}
          <Button
            variant="outline"
            loading={isSyncingInbox}
            onClick={async () => {
              try {
                const res = await syncInbox().unwrap();
                toast.success(
                  "Inbox synced",
                  `Imported ${res.imported} new email(s)${res.skipped ? `, ${res.skipped} skipped` : ""}.`,
                );
              } catch {
                toast.error("Could not sync inbox");
              }
            }}
          >
            <RefreshCw className="h-4 w-4" />
            Sync Inbox
          </Button>
          <Button onClick={() => setAddLeadOpen(true)}>
            <PhoneCall className="h-4 w-4" />
            Add lead
          </Button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-2xs space-y-3">
        <div className="grid items-end gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
          <div className="relative lg:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-9 h-4 w-4 text-slate-400" />
            <Input
              label="Search"
              value={q}
              onChange={(e) => updateFilters({ q: e.target.value, page: 1 })}
              placeholder="Sender, subject, part #..."
              className="pl-9"
            />
          </div>
          <div className="lg:col-span-2">
            <Select
              label="Website"
              value={websiteId}
              onChange={(e) => updateFilters({ websiteId: e.target.value, page: 1 })}
              options={[
                { label: "All websites", value: "" },
                ...websites.map((w) => ({ label: w.domain, value: w.id })),
              ]}
            />
          </div>
          <div className="lg:col-span-2">
            <Select
              label="Status"
              value={label}
              onChange={(e) => updateFilters({ label: e.target.value, page: 1 })}
              options={[
                { label: "All statuses", value: "" },
                { label: "Valid", value: "VALID" },
                { label: "Spam", value: "SPAM" },
                { label: "Unreviewed", value: "UNREVIEWED" },
              ]}
            />
          </div>
          <div className="lg:col-span-2">
            <Select
              label="Reply Status"
              value={replyStatus}
              onChange={(e) => updateFilters({ replyStatus: e.target.value, page: 1 })}
              options={[
                { label: "All replies", value: "" },
                { label: "Pending", value: "PENDING" },
                { label: "Sent", value: "SENT" },
                { label: "Rejected", value: "REJECTED" },
              ]}
            />
          </div>
          <div className="flex items-center justify-end gap-1.5 lg:col-span-2">
            <Button
              variant={moreFiltersExpanded ? "secondary" : "outline"}
              size="sm"
              className="h-10 whitespace-nowrap"
              onClick={() => setShowMoreFilters((prev) => !prev)}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              More
              {extraFilterCount > 0 && (
                <span className="ml-0.5 rounded-full bg-blue-600 px-1.5 py-0.2 text-[10px] font-semibold text-white">
                  {extraFilterCount}
                </span>
              )}
            </Button>
            {activeFilterCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                title="Reset all filters"
                className="h-10 px-2.5"
                onClick={() => {
                  setShowMoreFilters(false);
                  router.replace("/crm/emails");
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>

        {moreFiltersExpanded && (
          <div className="grid gap-2.5 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-5">
            <Select
              label="Category"
              value={category}
              onChange={(e) => updateFilters({ category: e.target.value, page: 1 })}
              options={[
                { label: "All categories", value: "" },
                { label: "Lead", value: "LEAD" },
                { label: "Enquiry", value: "ENQUIRY" },
                { label: "Unclassified", value: "UNCLASSIFIED" },
              ]}
            />
            <Select
              label="Department"
              value={department}
              onChange={(e) => updateFilters({ department: e.target.value, page: 1 })}
              options={[
                { label: "All departments", value: "" },
                { label: "Sales", value: "SALES" },
                { label: "Purchase", value: "PURCHASE" },
              ]}
            />
            <Select
              label="Team"
              value={teamId}
              onChange={(e) => updateFilters({ teamId: e.target.value, page: 1 })}
              options={[
                { label: "All teams", value: "" },
                ...teams.map((t) => ({ label: t.name, value: t.id })),
              ]}
            />
            <Input
              label="From Date"
              type="date"
              value={from}
              onChange={(e) => updateFilters({ from: e.target.value, page: 1 })}
            />
            <Input
              label="To Date"
              type="date"
              value={to}
              onChange={(e) => updateFilters({ to: e.target.value, page: 1 })}
            />
          </div>
        )}
      </div>

      {canLabelOrAssignMember && selectedIds.length > 0 && (
        <Card className="flex flex-col gap-3 border-blue-300 bg-blue-50/90 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <p className="text-sm font-semibold text-blue-950">
              {selectedIds.length} email{selectedIds.length === 1 ? "" : "s"} selected
            </p>
            <button
              type="button"
              onClick={() => dispatch(clearSelectedEmailIds())}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              Clear selection
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-blue-900/70">
              Review:
            </span>
            <Button
              size="sm"
              className="bg-green-700 hover:bg-green-800"
              loading={isLabelling}
              onClick={() => handleBulkLabel("VALID")}
            >
              Mark Valid
            </Button>
            <Button
              size="sm"
              variant="danger"
              loading={isLabelling}
              onClick={() => handleBulkLabel("SPAM")}
            >
              Mark Spam
            </Button>
            <Button
              size="sm"
              variant="outline"
              loading={isLabelling}
              onClick={() => handleBulkLabel("UNREVIEWED")}
            >
              Reset Status
            </Button>

            <span className="mx-1 hidden h-5 w-px bg-blue-200 sm:inline-block" />
            <span className="text-xs font-semibold uppercase tracking-wide text-blue-900/70">
              Send To:
            </span>

            <div className="flex items-center gap-1.5">
              <select
                aria-label={
                  isTeamLeaderActor
                    ? "Send selected emails to team member"
                    : "Send selected emails to team leader"
                }
                value={assignMemberId}
                onChange={(e) => setAssignMemberId(e.target.value)}
                className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800"
              >
                <option value="">
                  {isTeamLeaderActor ? "Select Team Member..." : "Select Team Leader..."}
                </option>
                {assignableUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                    {u.department ? ` (${u.department})` : ""}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                disabled={!assignMemberId}
                loading={isAssigning}
                onClick={handleBulkSend}
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </Button>
            </div>
          </div>
        </Card>
      )}

      {isLoading ? (
        <TableSkeleton rows={6} />
      ) : isError ? (
        <ErrorState message={apiError?.message} onRetry={refetch} />
      ) : pageEmails.length === 0 ? (
        <EmptyState
          title="No emails match your filters"
          description="Adjust your search criteria or add a phone / in-person lead manually."
          action={<Button onClick={() => setAddLeadOpen(true)}>Add lead</Button>}
        />
      ) : (
        <>
          <Table
            caption="CRM emails and leads"
            data={pageEmails}
            rowKey={(e) => e.id}
            rowClassName={getRowClassName}
            columns={[
              ...(canLabelOrAssignMember
                ? [
                    {
                      key: "select",
                      header: (
                        <input
                          type="checkbox"
                          aria-label="Select all emails on this page"
                          checked={allOnPageSelected}
                          onChange={handleSelectAllPage}
                          className="h-4 w-4 cursor-pointer"
                        />
                      ),
                      cell: (email: Email) => (
                        <input
                          type="checkbox"
                          aria-label={`Select email ${email.subject}`}
                          checked={selectedIds.includes(email.id)}
                          onChange={() => dispatch(toggleEmailSelection(email.id))}
                          onClick={(e) => e.stopPropagation()}
                          className="h-4 w-4 cursor-pointer"
                        />
                      ),
                    },
                  ]
                : []),
              {
                key: "subject",
                header: "Subject & Sender",
                cell: (email) => {
                  const colored = email.label === "VALID" || email.label === "SPAM";
                  return (
                    <div className="max-w-xs sm:max-w-sm">
                      <Link
                        href={`/crm/emails/${email.id}`}
                        className={`block truncate font-semibold hover:underline ${
                          colored ? "text-white" : "text-blue-700"
                        }`}
                      >
                        {email.subject || "(No subject)"}
                      </Link>
                      <p
                        className={`truncate text-xs ${
                          colored ? "text-white/90" : "text-slate-500"
                        }`}
                      >
                        {email.fromName ? `${email.fromName} <${email.fromEmail}>` : email.fromEmail}
                      </p>
                    </div>
                  );
                },
              },
              {
                key: "website",
                header: "Website",
                cell: (email) => {
                  const colored = email.label === "VALID" || email.label === "SPAM";
                  return (
                    <Badge variant={colored ? "solid-light" : "info"}>
                      <Globe className="h-3 w-3" />
                      {email.websiteDomain ?? "Unknown"}
                    </Badge>
                  );
                },
              },
              {
                key: "label",
                header: "Status",
                cell: (email) => (
                  <EmailLabelBadge
                    label={email.label}
                    onColoredRow={email.label === "VALID" || email.label === "SPAM"}
                  />
                ),
              },
              {
                key: "replyStatus",
                header: "Reply",
                cell: (email) => (
                  <ReplyStatusBadge
                    status={email.replyStatus}
                    errorText={email.replyError}
                    onColoredRow={email.label === "VALID" || email.label === "SPAM"}
                  />
                ),
              },
              {
                key: "category",
                header: "Category",
                cell: (email) => {
                  const colored = email.label === "VALID" || email.label === "SPAM";
                  return (
                    <Badge variant={colored ? "solid-light" : "neutral"}>
                      {email.category}
                    </Badge>
                  );
                },
              },
              {
                key: "department",
                header: "Department",
                cell: (email) => {
                  const colored = email.label === "VALID" || email.label === "SPAM";
                  return (
                    <Badge variant={colored ? "solid-light" : "info"}>
                      {email.department}
                    </Badge>
                  );
                },
              },
              {
                key: "assignment",
                header: "Assigned To",
                cell: (email) => {
                  const colored = email.label === "VALID" || email.label === "SPAM";
                  return (
                    <div className={`space-y-0.5 text-xs ${colored ? "text-white/95" : "text-slate-700"}`}>
                      <p className="flex items-center gap-1 font-medium">
                        <Users className="h-3 w-3 shrink-0 opacity-75" />
                        <span>{email.teamName ?? "No team"}</span>
                      </p>
                      <p className="flex items-center gap-1 opacity-80">
                        <UserCheck className="h-3 w-3 shrink-0 opacity-75" />
                        <span>{email.assigneeName ?? "Unassigned"}</span>
                      </p>
                    </div>
                  );
                },
              },
              {
                key: "receivedAt",
                header: "Received",
                cell: (email) => {
                  const colored = email.label === "VALID" || email.label === "SPAM";
                  return (
                    <span className={`text-xs ${colored ? "text-white/90" : "text-slate-600"}`}>
                      {formatDateTime(email.receivedAt)}
                    </span>
                  );
                },
              },
            ]}
          />
          <Pagination
            meta={data?.meta}
            onPageChange={(nextPage) => updateFilters({ page: nextPage })}
          />
        </>
      )}

      <Modal
        open={addLeadOpen}
        onClose={() => setAddLeadOpen(false)}
        title="Add manual lead"
        description="Capture a lead that arrived by phone or in person."
        size="lg"
      >
        <form onSubmit={leadForm.handleSubmit(handleCreateLead)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Select
              label="Website"
              required
              options={[
                { label: "Select website...", value: "" },
                ...websites.map((w) => ({ label: w.domain, value: w.id })),
              ]}
              error={leadForm.formState.errors.websiteId?.message}
              {...leadForm.register("websiteId")}
            />
            <Select
              label="Department"
              required
              options={[
                { label: "Sales", value: "SALES" },
                { label: "Purchase", value: "PURCHASE" },
              ]}
              error={leadForm.formState.errors.department?.message}
              {...leadForm.register("department")}
            />
            <Select
              label="Source"
              required
              options={[
                { label: "Phone call", value: "PHONE" },
                { label: "In person", value: "IN_PERSON" },
              ]}
              error={leadForm.formState.errors.source?.message}
              {...leadForm.register("source")}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Contact name"
              required
              error={leadForm.formState.errors.contactName?.message}
              {...leadForm.register("contactName")}
            />
            <Input
              label="Contact email"
              type="email"
              required
              error={leadForm.formState.errors.fromEmail?.message}
              {...leadForm.register("fromEmail")}
            />
            <Input
              label="Phone"
              type="tel"
              error={leadForm.formState.errors.contactPhone?.message}
              {...leadForm.register("contactPhone")}
            />
            <Input
              label="Company"
              error={leadForm.formState.errors.companyName?.message}
              {...leadForm.register("companyName")}
            />
          </div>

          <Input
            label="Subject / Part request"
            required
            error={leadForm.formState.errors.subject?.message}
            {...leadForm.register("subject")}
          />
          <Textarea
            label="Enquiry details"
            required
            error={leadForm.formState.errors.bodyText?.message}
            {...leadForm.register("bodyText")}
          />

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setAddLeadOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isCreatingLead}>
              Save lead
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={domainRoutingOpen}
        onClose={() => setDomainRoutingOpen(false)}
        title="Domain Auto-Routing (Website → Team Leader)"
        description="Assign a website once so all existing unassigned and future incoming emails from that domain automatically route to that Team Leader."
        size="lg"
      >
        <div className="space-y-4">
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={applyToUnassigned}
              onChange={(e) => setApplyToUnassigned(e.target.checked)}
              className="h-4 w-4"
            />
            <span>Also auto-assign all existing unassigned emails on that website</span>
          </label>

          {websites.length === 0 ? (
            <p className="text-sm text-slate-500">No websites found in CMS yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
              {websites.map((site) => {
                const salesKey = `${site.id}:SALES`;
                const purchaseKey = `${site.id}:PURCHASE`;
                const salesVal =
                  domainLeaderDrafts[salesKey] !== undefined
                    ? domainLeaderDrafts[salesKey]
                    : (site.salesLeaderId ?? "");
                const purchaseVal =
                  domainLeaderDrafts[purchaseKey] !== undefined
                    ? domainLeaderDrafts[purchaseKey]
                    : (site.purchaseLeaderId ?? "");

                const salesLeaders = assignableUsers.filter(
                  (u) => !u.department || u.department === "SALES",
                );
                const purchaseLeaders = assignableUsers.filter(
                  (u) => !u.department || u.department === "PURCHASE",
                );

                return (
                  <div key={site.id} className="space-y-3 p-4">
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                      <Globe className="h-4 w-4 shrink-0 text-blue-600" />
                      <span className="truncate">{site.domain}</span>
                    </p>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <Badge variant="info">SALES</Badge>
                          <span className="text-slate-500 truncate">
                            {site.salesLeaderName ? (
                              <span className="font-medium text-emerald-700">
                                {site.salesLeaderName}
                              </span>
                            ) : (
                              "Not routed"
                            )}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <select
                            aria-label={`Sales Team Leader for ${site.domain}`}
                            value={salesVal}
                            onChange={(e) =>
                              setDomainLeaderDrafts((prev) => ({
                                ...prev,
                                [salesKey]: e.target.value,
                              }))
                            }
                            className="h-8 flex-1 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-800"
                          >
                            <option value="">No auto-routing</option>
                            {salesLeaders.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name}
                              </option>
                            ))}
                          </select>
                          <Button
                            size="sm"
                            loading={isSavingDomainRoute}
                            onClick={() =>
                              handleSaveDomainRoute(site.id, "SALES", site.salesLeaderId)
                            }
                          >
                            Save
                          </Button>
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <Badge variant="neutral">PURCHASE</Badge>
                          <span className="text-slate-500 truncate">
                            {site.purchaseLeaderName ? (
                              <span className="font-medium text-emerald-700">
                                {site.purchaseLeaderName}
                              </span>
                            ) : (
                              "Not routed"
                            )}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <select
                            aria-label={`Purchase Team Leader for ${site.domain}`}
                            value={purchaseVal}
                            onChange={(e) =>
                              setDomainLeaderDrafts((prev) => ({
                                ...prev,
                                [purchaseKey]: e.target.value,
                              }))
                            }
                            className="h-8 flex-1 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-800"
                          >
                            <option value="">No auto-routing</option>
                            {purchaseLeaders.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name}
                              </option>
                            ))}
                          </select>
                          <Button
                            size="sm"
                            loading={isSavingDomainRoute}
                            onClick={() =>
                              handleSaveDomainRoute(site.id, "PURCHASE", site.purchaseLeaderId)
                            }
                          >
                            Save
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}

export default function EmailsPage() {
  return (
    <Suspense fallback={<TableSkeleton rows={6} />}>
      <EmailsContent />
    </Suspense>
  );
}
