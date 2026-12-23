"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { TableSkeleton } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Table } from "@/components/ui/Table";
import { useGetUsersQuery } from "@/features/admin/usersApi";
import { useGetMeQuery } from "@/features/auth/authApi";
import {
  useCreateTeamMutation,
  useGetTeamsQuery,
  useUpdateTeamMutation,
} from "@/features/crm/crmApi";
import { applyBackendFormErrors } from "@/lib/formErrors";
import { can, isAdminLike } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";
import type { ApiError, Department, Team } from "@/types/api";

const createTeamSchema = z.object({
  name: z.string().min(2, "Team name is required"),
  department: z.enum(["SALES", "PURCHASE"]),
  leaderId: z.string().min(1, "Select a team leader"),
});

type CreateTeamValues = z.infer<typeof createTeamSchema>;

export default function TeamsPage() {
  const toast = useToast();
  const { data: me } = useGetMeQuery();
  const [tab, setTab] = useState<Department | "">("");
  const [createOpen, setCreateOpen] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<Team | null>(null);

  const canManageTeams = isAdminLike(me) || can(me, "crm:teams:write");

  const {
    data: teams = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useGetTeamsQuery({ department: tab });

  const { data: usersData } = useGetUsersQuery({ page: 1 }, { skip: !canManageTeams });
  const [createTeam, { isLoading: isCreating }] = useCreateTeamMutation();
  const [updateTeam, { isLoading: isUpdating }] = useUpdateTeamMutation();

  const form = useForm<CreateTeamValues>({
    resolver: zodResolver(createTeamSchema),
    defaultValues: { name: "", department: "SALES", leaderId: "" },
  });

  const apiError = error as ApiError | undefined;
  if (isError && apiError?.status === 403) {
    return <AccessDenied />;
  }

  const handleCreate = async (values: CreateTeamValues) => {
    try {
      await createTeam(values).unwrap();
      toast.success("Team created");
      form.reset();
      setCreateOpen(false);
    } catch (err) {
      toast.error("Failed to create team", applyBackendFormErrors(err, form.setError));
    }
  };

  const handleDeactivate = async () => {
    if (!deactivateTarget) return;
    try {
      await updateTeam({ id: deactivateTarget.id, isActive: !deactivateTarget.isActive }).unwrap();
      toast.success(deactivateTarget.isActive ? "Team deactivated" : "Team reactivated");
      setDeactivateTarget(null);
    } catch {
      toast.error("Could not update team status");
    }
  };

  const leaderCandidates = (usersData?.items ?? []).filter(
    (u) => u.isActive && (u.role === "TEAM_LEADER" || u.role === "ADMIN" || u.role === "SUPER_ADMIN"),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">CRM Teams</h1>
          <p className="mt-1 text-sm text-slate-600">
            Sales and Purchase teams handling inbound leads and quotation follow-ups.
          </p>
        </div>
        {canManageTeams && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Create team
          </Button>
        )}
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Team department filter">
        {(
          [
            { label: "All", value: "" },
            { label: "Sales", value: "SALES" },
            { label: "Purchase", value: "PURCHASE" },
          ] as const
        ).map((item) => (
          <button
            key={item.label}
            type="button"
            role="tab"
            aria-selected={tab === item.value}
            onClick={() => setTab(item.value)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors cursor-pointer ${
              tab === item.value
                ? "bg-blue-700 text-white"
                : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <TableSkeleton />
      ) : isError ? (
        <ErrorState message={apiError?.message} onRetry={refetch} />
      ) : teams.length === 0 ? (
        <EmptyState
          title="No teams found"
          description="Create a Sales or Purchase team to start routing enquiries."
          action={
            canManageTeams ? (
              <Button onClick={() => setCreateOpen(true)}>Create team</Button>
            ) : undefined
          }
        />
      ) : (
        <Table
          caption="CRM teams"
          data={teams}
          rowKey={(t) => t.id}
          columns={[
            {
              key: "name",
              header: "Team",
              cell: (t) => (
                <Link
                  href={`/crm/teams/${t.id}`}
                  className="inline-flex items-center gap-2 font-semibold text-blue-700 hover:underline"
                >
                  <Users className="h-4 w-4" />
                  {t.name}
                </Link>
              ),
            },
            {
              key: "department",
              header: "Type",
              cell: (t) => (
                <Badge variant={t.department === "SALES" ? "info" : "warning"}>
                  {t.department}
                </Badge>
              ),
            },
            {
              key: "leader",
              header: "Team Leader",
              cell: (t) => <span className="text-slate-800">{t.leaderName}</span>,
            },
            {
              key: "members",
              header: "Members",
              cell: (t) => <span>{t.memberCount}</span>,
            },
            {
              key: "status",
              header: "Status",
              cell: (t) => (
                <Badge variant={t.isActive ? "success" : "neutral"}>
                  {t.isActive ? "Active" : "Inactive"}
                </Badge>
              ),
            },
            {
              key: "actions",
              header: "Actions",
              cell: (t) => (
                <div className="flex items-center gap-2">
                  <Link href={`/crm/teams/${t.id}`}>
                    <Button variant="outline" size="sm">
                      View
                    </Button>
                  </Link>
                  {canManageTeams && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDeactivateTarget(t)}
                    >
                      {t.isActive ? "Deactivate" : "Activate"}
                    </Button>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create CRM team"
      >
        <form onSubmit={form.handleSubmit(handleCreate)} className="space-y-4">
          <Input
            label="Team name"
            required
            placeholder="Aerospace Sales North"
            error={form.formState.errors.name?.message}
            {...form.register("name")}
          />
          <Select
            label="Department"
            required
            options={[
              { label: "Sales", value: "SALES" },
              { label: "Purchase", value: "PURCHASE" },
            ]}
            error={form.formState.errors.department?.message}
            {...form.register("department")}
          />
          <Select
            label="Team leader"
            required
            options={[
              { label: "Select a leader...", value: "" },
              ...leaderCandidates.map((u) => ({
                label: `${u.name} (${u.email})`,
                value: u.id,
              })),
            ]}
            error={form.formState.errors.leaderId?.message}
            {...form.register("leaderId")}
          />

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isCreating}>
              Create team
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        onClose={() => setDeactivateTarget(null)}
        onConfirm={handleDeactivate}
        title={deactivateTarget?.isActive ? "Deactivate team?" : "Activate team?"}
        message={`Are you sure you want to ${deactivateTarget?.isActive ? "deactivate" : "reactivate"} ${deactivateTarget?.name ?? "this team"}?`}
        confirmLabel={deactivateTarget?.isActive ? "Deactivate" : "Activate"}
        loading={isUpdating}
      />
    </div>
  );
}
