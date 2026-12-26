"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  Ban,
  CheckCircle2,
  Clock,
  Globe,
  PhoneCall,
  RefreshCw,
  UserCheck,
  Users,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { TableSkeleton } from "@/components/ui/Card";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Table } from "@/components/ui/Table";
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
import { DomainRoutingModal } from "./_components/DomainRoutingModal";
import { EmailsBulkBar } from "./_components/EmailsBulkBar";
import { EmailsFilterBar } from "./_components/EmailsFilterBar";
import {
  ManualLeadModal,
  manualLeadSchema,
  type ManualLeadValues,
} from "./_components/ManualLeadModal";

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
            {data?.meta && <Badge variant="info">{data.meta.total} total</Badge>}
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

      <EmailsFilterBar
        q={q}
        websiteId={websiteId}
        label={label}
        replyStatus={replyStatus}
        category={category}
        department={department}
        teamId={teamId}
        from={from}
        to={to}
        websites={websites}
        teams={teams}
        activeFilterCount={activeFilterCount}
        extraFilterCount={extraFilterCount}
        moreFiltersExpanded={moreFiltersExpanded}
        onToggleMore={() => setShowMoreFilters((prev) => !prev)}
        onUpdateFilters={updateFilters}
        onResetFilters={() => {
          setShowMoreFilters(false);
          router.replace("/crm/emails");
        }}
      />

      {canLabelOrAssignMember && (
        <EmailsBulkBar
          selectedCount={selectedIds.length}
          isLabelling={isLabelling}
          isAssigning={isAssigning}
          isTeamLeaderActor={isTeamLeaderActor}
          assignMemberId={assignMemberId}
          assignableUsers={assignableUsers}
          onClearSelection={() => dispatch(clearSelectedEmailIds())}
          onBulkLabel={handleBulkLabel}
          onAssignMemberChange={setAssignMemberId}
          onBulkSend={handleBulkSend}
        />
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

      <ManualLeadModal
        open={addLeadOpen}
        onClose={() => setAddLeadOpen(false)}
        form={leadForm}
        websites={websites}
        isSubmitting={isCreatingLead}
        onSubmit={handleCreateLead}
      />

      <DomainRoutingModal
        open={domainRoutingOpen}
        onClose={() => setDomainRoutingOpen(false)}
        websites={websites}
        assignableUsers={assignableUsers}
        applyToUnassigned={applyToUnassigned}
        onToggleApplyToUnassigned={setApplyToUnassigned}
        drafts={domainLeaderDrafts}
        onDraftChange={(key, value) =>
          setDomainLeaderDrafts((prev) => ({ ...prev, [key]: value }))
        }
        isSaving={isSavingDomainRoute}
        onSave={handleSaveDomainRoute}
      />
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
