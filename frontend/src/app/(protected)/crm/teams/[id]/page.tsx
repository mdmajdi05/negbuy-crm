"use client";

import { ArrowLeft, UserMinus, UserPlus } from "lucide-react";
import Link from "next/link";
import { use, useState } from "react";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, TableSkeleton } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Table } from "@/components/ui/Table";
import { useGetUsersQuery } from "@/features/admin/usersApi";
import { useGetMeQuery } from "@/features/auth/authApi";
import {
  useAddTeamMemberMutation,
  useGetTeamDetailQuery,
  useRemoveTeamMemberMutation,
} from "@/features/crm/crmApi";
import { can, isAdminLike } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";
import type { ApiError } from "@/types/api";

export default function TeamDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const toast = useToast();
  const { data: me } = useGetMeQuery();
  const [addOpen, setAddOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState("");

  const canManage = isAdminLike(me) || can(me, "crm:teams:write");
  const { data: team, isLoading, isError, error, refetch } = useGetTeamDetailQuery(id);
  const { data: usersData } = useGetUsersQuery({ page: 1 }, { skip: !canManage });

  const [addMember, { isLoading: isAdding }] = useAddTeamMemberMutation();
  const [removeMember, { isLoading: isRemoving }] = useRemoveTeamMemberMutation();

  const apiError = error as ApiError | undefined;
  if (isError && apiError?.status === 403) {
    return <AccessDenied />;
  }

  const handleAddMember = async () => {
    if (!selectedUserId) return;
    try {
      await addMember({ teamId: id, userId: selectedUserId }).unwrap();
      toast.success("Member added to team");
      setSelectedUserId("");
      setAddOpen(false);
    } catch {
      toast.error("Could not add member");
    }
  };

  const handleRemoveMember = async (userId: string) => {
    try {
      await removeMember({ teamId: id, userId }).unwrap();
      toast.success("Member removed");
    } catch {
      toast.error("Could not remove member");
    }
  };

  const existingIds = new Set(team?.members.map((m) => m.userId) ?? []);
  const availableUsers = (usersData?.items ?? []).filter(
    (u) => u.isActive && !existingIds.has(u.id),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/crm/teams"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to teams
          </Link>
          <h1 className="text-2xl font-bold text-slate-900">{team?.name ?? "Team detail"}</h1>
        </div>
        {canManage && team && (
          <Button onClick={() => setAddOpen(true)}>
            <UserPlus className="h-4 w-4" />
            Add member
          </Button>
        )}
      </div>

      {isLoading ? (
        <TableSkeleton />
      ) : isError ? (
        <ErrorState message={apiError?.message} onRetry={refetch} />
      ) : !team ? (
        <EmptyState title="Team not found" />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <p className="text-xs font-semibold uppercase text-slate-500">Department</p>
              <div className="mt-2">
                <Badge variant={team.department === "SALES" ? "info" : "warning"}>
                  {team.department}
                </Badge>
              </div>
            </Card>
            <Card>
              <p className="text-xs font-semibold uppercase text-slate-500">Team Leader</p>
              <p className="mt-2 font-semibold text-slate-900">{team.leaderName}</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold uppercase text-slate-500">Admin</p>
              <p className="mt-2 font-semibold text-slate-900">{team.adminName ?? "—"}</p>
            </Card>
          </div>

          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-slate-900">Members Workload</h2>
            {team.members.length === 0 ? (
              <EmptyState title="No members assigned yet" />
            ) : (
              <Table
                caption="Team members"
                data={team.members}
                rowKey={(m) => m.userId}
                columns={[
                  {
                    key: "name",
                    header: "Member",
                    cell: (m) => (
                      <div>
                        <p className="font-medium text-slate-900">{m.name}</p>
                        <p className="text-xs text-slate-500">{m.email}</p>
                      </div>
                    ),
                  },
                  {
                    key: "role",
                    header: "Team Role",
                    cell: (m) => (
                      <Badge variant={m.role === "LEADER" ? "info" : "neutral"}>{m.role}</Badge>
                    ),
                  },
                  {
                    key: "openEmails",
                    header: "Open Emails",
                    cell: (m) => <span className="font-semibold">{m.openEmailsCount}</span>,
                  },
                  {
                    key: "openTasks",
                    header: "Open Tasks",
                    cell: (m) => <span className="font-semibold">{m.openTasksCount}</span>,
                  },
                  ...(canManage
                    ? [
                        {
                          key: "actions",
                          header: "Actions",
                          cell: (m: (typeof team.members)[number]) =>
                            m.role !== "LEADER" ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={isRemoving}
                                onClick={() => handleRemoveMember(m.userId)}
                              >
                                <UserMinus className="h-4 w-4 text-red-700" />
                                Remove
                              </Button>
                            ) : null,
                        },
                      ]
                    : []),
                ]}
              />
            )}
          </div>
        </>
      )}

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add member to team" size="sm">
        <div className="space-y-4">
          <Select
            label="Select user"
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
            options={[
              { label: "Choose a user...", value: "" },
              ...availableUsers.map((u) => ({
                label: `${u.name} (${u.email})`,
                value: u.id,
              })),
            ]}
          />
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleAddMember} loading={isAdding} disabled={!selectedUserId}>
              Add member
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
