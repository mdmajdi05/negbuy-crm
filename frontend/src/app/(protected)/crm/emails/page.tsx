"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Ban, CheckCircle2, Clock, PhoneCall, RefreshCw, RotateCcw, Search } from "lucide-react";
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
import type { ApiError, Department, Email, EmailCategory, EmailLabel } from "@/types/api";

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

function EmailsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const dispatch = useAppDispatch();
  const toast = useToast();

  const { data: me } = useGetMeQuery();
  const selectedIds = useAppSelector((s) => s.ui.selectedEmailIds);

  const [addLeadOpen, setAddLeadOpen] = useState(false);
  const [assignTeamId, setAssignTeamId] = useState("");
  const [assignMemberId, setAssignMemberId] = useState("");

  const websiteId = searchParams.get("websiteId") ?? "";
  const category = (searchParams.get("category") ?? "") as EmailCategory | "";
  const department = (searchParams.get("department") ?? "") as Department | "";
  const label = (searchParams.get("label") ?? "") as EmailLabel | "";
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

  const { data: websites = [] } = useGetCrmWebsitesQuery();
  const { data: teams = [] } = useGetTeamsQuery();
  const { data: usersData } = useGetUsersQuery(
    { page: 1 },
    { skip: !canLabelOrAssignMember },
  );

  const { data, isLoading, isError, error, refetch } = useGetEmailsQuery(
    {
      websiteId: websiteId || undefined,
      category: category || undefined,
      department: department || undefined,
      label: label || undefined,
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

  const handleBulkAssignTeam = async () => {
    if (selectedIds.length === 0 || !assignTeamId) return;
    try {
      await assignEmails({ ids: selectedIds, teamId: assignTeamId }).unwrap();
      dispatch(clearSelectedEmailIds());
      setAssignTeamId("");
      toast.success("Assigned emails to team");
    } catch {
      toast.error("Could not assign emails to team");
    }
  };

  const handleBulkAssignMember = async () => {
    if (selectedIds.length === 0 || !assignMemberId) return;
    try {
      await assignEmails({ ids: selectedIds, assigneeId: assignMemberId }).unwrap();
      dispatch(clearSelectedEmailIds());
      setAssignMemberId("");
      toast.success("Assigned emails to member");
    } catch {
      toast.error("Could not assign emails to member");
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Emails &amp; Leads</h1>
          <p className="mt-1 text-sm text-slate-600">
            Bookmarkable filters, 30-second live refresh, and bulk triage.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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

      <Card className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-9 h-4 w-4 text-slate-400" />
            <Input
              label="Search"
              value={q}
              onChange={(e) => updateFilters({ q: e.target.value, page: 1 })}
              placeholder="Sender, subject, part #..."
              className="pl-9"
            />
          </div>
          <Select
            label="Website"
            value={websiteId}
            onChange={(e) => updateFilters({ websiteId: e.target.value, page: 1 })}
            options={[
              { label: "All websites", value: "" },
              ...websites.map((w) => ({ label: w.domain, value: w.id })),
            ]}
          />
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
            label="Label"
            value={label}
            onChange={(e) => updateFilters({ label: e.target.value, page: 1 })}
            options={[
              { label: "All labels", value: "" },
              { label: "Valid", value: "VALID" },
              { label: "Spam", value: "SPAM" },
              { label: "Unreviewed", value: "UNREVIEWED" },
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
            label="From"
            type="date"
            value={from}
            onChange={(e) => updateFilters({ from: e.target.value, page: 1 })}
          />
          <Input
            label="To"
            type="date"
            value={to}
            onChange={(e) => updateFilters({ to: e.target.value, page: 1 })}
          />
        </div>
        <div className="flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.replace("/crm/emails")}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset filters
          </Button>
        </div>
      </Card>

      {canLabelOrAssignMember && selectedIds.length > 0 && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-blue-300 bg-blue-50">
          <p className="text-sm font-semibold text-blue-950">
            {selectedIds.length} email(s) selected
          </p>
          <div className="flex flex-wrap items-center gap-2">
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
              Reset Label
            </Button>

            {canAssignTeam && (
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Assign selected emails to team"
                  value={assignTeamId}
                  onChange={(e) => setAssignTeamId(e.target.value)}
                  className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs"
                >
                  <option value="">Assign team...</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!assignTeamId}
                  loading={isAssigning}
                  onClick={handleBulkAssignTeam}
                >
                  Assign Team
                </Button>
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <select
                aria-label="Assign selected emails to member"
                value={assignMemberId}
                onChange={(e) => setAssignMemberId(e.target.value)}
                className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs"
              >
                <option value="">Assign member...</option>
                {(usersData?.items ?? []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                variant="secondary"
                disabled={!assignMemberId}
                loading={isAssigning}
                onClick={handleBulkAssignMember}
              >
                Assign Member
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
                key: "label",
                header: "Label",
                cell: (email) => (
                  <EmailLabelBadge
                    label={email.label}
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
                header: "Dept",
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
                    <div className={`text-xs ${colored ? "text-white/90" : "text-slate-700"}`}>
                      <p>{email.teamName ?? "Unassigned team"}</p>
                      <p className="opacity-80">{email.assigneeName ?? "Unassigned member"}</p>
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
