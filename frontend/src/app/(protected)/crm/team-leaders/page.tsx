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
import { Select } from "@/components/ui/Select";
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
import { isAdminLike, isSuperAdmin } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";
import type { ApiError, Department, ModuleKey, UserRecord } from "@/types/api";

const leaderSchema = z.object({
  name: z.string().min(2, "Name is required"),
  email: z.email("Valid email required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  phone: z.string().optional(),
  department: z.enum(["SALES", "PURCHASE"]),
  modules: z.array(z.enum(["HRMS", "CMS", "CRM"])).min(1, "Select at least one module"),
});

type LeaderFormValues = z.infer<typeof leaderSchema>;

export default function TeamLeadersPage() {
  const toast = useToast();
  const { data: me } = useGetMeQuery();
  const [deptTab, setDeptTab] = useState<Department | "">("");
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);

  const superAdmin = isSuperAdmin(me);
  const grantableModules: ModuleKey[] = superAdmin
    ? ["CRM", "CMS"]
    : (me?.modules ?? []).filter((m): m is ModuleKey => m === "CRM" || m === "CMS");

  const { data, isLoading, isError, error, refetch } = useGetUsersQuery({
    role: "TEAM_LEADER",
    department: deptTab,
    page,
  });

  const [createUser, { isLoading: isCreating }] = useCreateUserMutation();
  const [updateUser] = useUpdateUserMutation();

  const form = useForm<LeaderFormValues>({
    resolver: zodResolver(leaderSchema),
    defaultValues: {
      name: "",
      email: "",
      password: "",
      phone: "",
      department: "SALES",
      modules: grantableModules.includes("CRM") ? ["CRM"] : grantableModules,
    },
  });

  if (me && !isAdminLike(me)) {
    return <AccessDenied description="Only Admins and Super Admins can manage Team Leaders." />;
  }

  const apiError = error as ApiError | undefined;
  if (isError && apiError?.status === 403) {
    return <AccessDenied />;
  }

  const selectedModules = form.watch("modules");

  const toggleModule = (mod: ModuleKey) => {
    const next = selectedModules.includes(mod)
      ? selectedModules.filter((m) => m !== mod)
      : [...selectedModules, mod];
    form.setValue("modules", next, { shouldValidate: true });
  };

  const handleCreate = async (values: LeaderFormValues) => {
    try {
      await createUser({
        name: values.name.trim(),
        email: values.email.trim(),
        password: values.password,
        phone: values.phone?.trim() || undefined,
        role: "TEAM_LEADER",
        department: values.department,
        modules: values.modules,
      }).unwrap();
      toast.success("Team Leader created", `${values.name} (${values.department})`);
      form.reset();
      setModalOpen(false);
    } catch (err) {
      toast.error("Failed to create Team Leader", applyBackendFormErrors(err, form.setError));
    }
  };

  const handleToggleActive = async (user: UserRecord) => {
    try {
      await updateUser({ id: user.id, isActive: !user.isActive }).unwrap();
      toast.success(user.isActive ? "Team Leader deactivated" : "Team Leader activated");
    } catch {
      toast.error("Could not update Team Leader");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Team Leaders</h1>
          <p className="mt-1 text-sm text-slate-600">
            Create Sales and Purchase Team Leaders and assign their module access.
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          Create Team Leader
        </Button>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Department filter">
        {(
          [
            { label: "All Departments", value: "" },
            { label: "Sales", value: "SALES" },
            { label: "Purchase", value: "PURCHASE" },
          ] as const
        ).map((item) => (
          <button
            key={item.label}
            type="button"
            role="tab"
            aria-selected={deptTab === item.value}
            onClick={() => {
              setDeptTab(item.value);
              setPage(1);
            }}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors cursor-pointer ${
              deptTab === item.value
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
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title="No Team Leaders found"
          description="Create a Sales or Purchase Team Leader so they can manage members."
          action={<Button onClick={() => setModalOpen(true)}>Create Team Leader</Button>}
        />
      ) : (
        <>
          <Table
            caption="Team Leaders"
            data={data.items}
            rowKey={(u) => u.id}
            columns={[
              {
                key: "name",
                header: "Team Leader",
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
                  u.department ? (
                    <Badge variant={u.department === "SALES" ? "info" : "warning"}>
                      {u.department}
                    </Badge>
                  ) : (
                    "—"
                  ),
              },
              {
                key: "modules",
                header: "Modules",
                cell: (u) => (
                  <div className="flex flex-wrap gap-1">
                    {u.modules.map((m) => (
                      <Badge key={m} variant="neutral">
                        {m}
                      </Badge>
                    ))}
                  </div>
                ),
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
        title="Create Team Leader"
        description="Assign department (Sales or Purchase) and module access from your granted modules."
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

          <div>
            <span className="block text-sm font-medium text-slate-800">Module access</span>
            <div className="mt-2 flex flex-wrap gap-3">
              {grantableModules.map((mod) => {
                const checked = selectedModules.includes(mod);
                return (
                  <label
                    key={mod}
                    className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm cursor-pointer ${
                      checked
                        ? "border-blue-600 bg-blue-50 text-blue-900"
                        : "border-slate-300 bg-white text-slate-700"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleModule(mod)}
                      className="h-4 w-4"
                    />
                    <span className="font-medium">{mod}</span>
                  </label>
                );
              })}
            </div>
            {form.formState.errors.modules?.message && (
              <p className="mt-1 text-xs font-medium text-red-700" role="alert">
                {form.formState.errors.modules.message}
              </p>
            )}
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isCreating}>
              Create Team Leader
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
