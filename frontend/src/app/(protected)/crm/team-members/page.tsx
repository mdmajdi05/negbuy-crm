"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, UserPlus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { TableSkeleton } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Table } from "@/components/ui/Table";
import {
  useCreateUserMutation,
  useGetUsersQuery,
  useUpdateUserMutation,
} from "@/features/admin/usersApi";
import { useGetMeQuery } from "@/features/auth/authApi";
import { formatDate } from "@/lib/format";
import { applyBackendFormErrors } from "@/lib/formErrors";
import { isTeamLeader } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";
import type { ApiError, UserRecord } from "@/types/api";

const memberSchema = z.object({
  name: z.string().min(2, "Name is required"),
  email: z.email("Valid email required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  phone: z.string().optional(),
});

type MemberFormValues = z.infer<typeof memberSchema>;

export default function TeamMembersPage() {
  const toast = useToast();
  const { data: me } = useGetMeQuery();
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);

  const { data, isLoading, isError, error, refetch } = useGetUsersQuery({
    role: "MEMBER",
    page,
  });

  const [createUser, { isLoading: isCreating }] = useCreateUserMutation();
  const [updateUser] = useUpdateUserMutation();

  const form = useForm<MemberFormValues>({
    resolver: zodResolver(memberSchema),
    defaultValues: { name: "", email: "", password: "", phone: "" },
  });

  if (me && !isTeamLeader(me)) {
    return (
      <AccessDenied description="This section is for Team Leaders to create members inside their own department and team." />
    );
  }

  const apiError = error as ApiError | undefined;
  if (isError && apiError?.status === 403) {
    return <AccessDenied />;
  }

  const handleCreate = async (values: MemberFormValues) => {
    try {
      await createUser({
        name: values.name.trim(),
        email: values.email.trim(),
        password: values.password,
        phone: values.phone?.trim() || undefined,
        role: "MEMBER",
        department: me?.department ?? undefined,
        modules: me?.modules ?? ["CRM"],
      }).unwrap();
      toast.success("Team Member created", `${values.name} added to your team.`);
      form.reset();
      setModalOpen(false);
    } catch (err) {
      toast.error("Failed to create member", applyBackendFormErrors(err, form.setError));
    }
  };

  const handleToggleActive = async (user: UserRecord) => {
    try {
      await updateUser({ id: user.id, isActive: !user.isActive }).unwrap();
      toast.success(user.isActive ? "Member deactivated" : "Member activated");
    } catch {
      toast.error("Could not update member");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900">Team Members</h1>
            {me?.department && <Badge variant="info">{me.department}</Badge>}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Create and manage members inside your department and team.
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          Add Team Member
        </Button>
      </div>

      {isLoading ? (
        <TableSkeleton />
      ) : isError ? (
        <ErrorState message={apiError?.message} onRetry={refetch} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title="No team members yet"
          description="Add your first team member so you can assign leads and tasks to them."
          action={<Button onClick={() => setModalOpen(true)}>Add Team Member</Button>}
        />
      ) : (
        <>
          <Table
            caption="Team members"
            data={data.items}
            rowKey={(u) => u.id}
            columns={[
              {
                key: "name",
                header: "Member",
                cell: (u) => (
                  <div className="flex items-center gap-2">
                    <UserPlus className="h-4 w-4 text-blue-700" />
                    <div>
                      <p className="font-medium text-slate-900">{u.name}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </div>
                  </div>
                ),
              },
              {
                key: "department",
                header: "Department",
                cell: (u) =>
                  u.department ? <Badge variant="info">{u.department}</Badge> : "—",
              },
              {
                key: "status",
                header: "Status",
                cell: (u) => (
                  <Badge variant={u.isActive ? "success" : "danger"}>
                    {u.isActive ? "Active" : "Inactive"}
                  </Badge>
                ),
              },
              {
                key: "createdAt",
                header: "Created",
                cell: (u) => <span className="text-slate-600">{formatDate(u.createdAt)}</span>,
              },
              {
                key: "actions",
                header: "Actions",
                cell: (u) => (
                  <Button variant="outline" size="sm" onClick={() => handleToggleActive(u)}>
                    {u.isActive ? "Deactivate" : "Activate"}
                  </Button>
                ),
              },
            ]}
          />
          <Pagination meta={data.meta} onPageChange={setPage} />
        </>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Add Team Member"
        description={`New member will inherit your department (${me?.department ?? "CRM"}) and team.`}
      >
        <form onSubmit={form.handleSubmit(handleCreate)} className="space-y-4">
          <Input
            label="Full name"
            required
            error={form.formState.errors.name?.message}
            {...form.register("name")}
          />
          <Input
            label="Work email"
            type="email"
            required
            error={form.formState.errors.email?.message}
            {...form.register("email")}
          />
          <Input
            label="Password"
            type="password"
            required
            hint="Minimum 8 characters"
            error={form.formState.errors.password?.message}
            {...form.register("password")}
          />
          <Input
            label="Phone"
            type="tel"
            error={form.formState.errors.phone?.message}
            {...form.register("phone")}
          />

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isCreating}>
              Create Member
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
