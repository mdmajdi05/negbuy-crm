"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Search } from "lucide-react";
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
import { canManageUsers } from "@/lib/modules";
import { isSuperAdmin } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";
import type { ApiError, Department, ModuleKey, Role, UserRecord } from "@/types/api";

const inviteSchema = z.object({
  name: z.string().min(2, "Name is required"),
  email: z.email("Valid email required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  phone: z.string().optional(),
  role: z.enum(["ADMIN", "TEAM_LEADER", "MEMBER"]),
  department: z.enum(["SALES", "PURCHASE", ""]),
  modules: z.array(z.enum(["HRMS", "CMS", "CRM"])).min(1, "Select at least one module"),
});

type InviteFormValues = z.infer<typeof inviteSchema>;

const ALL_MODULES: ModuleKey[] = ["CRM", "CMS", "HRMS"];

export default function UsersPage() {
  const toast = useToast();
  const { data: me } = useGetMeQuery();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);

  const { data, isLoading, isError, error, refetch } = useGetUsersQuery({
    page,
    q: search || undefined,
  });

  const [createUser, { isLoading: isCreating }] = useCreateUserMutation();
  const [updateUser] = useUpdateUserMutation();

  const superAdmin = isSuperAdmin(me);
  const grantableModules = superAdmin ? ALL_MODULES : (me?.modules ?? []);

  const form = useForm<InviteFormValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: {
      name: "",
      email: "",
      password: "",
      phone: "",
      role: superAdmin ? "ADMIN" : "TEAM_LEADER",
      department: superAdmin ? "" : "SALES",
      modules: grantableModules.length > 0 ? [grantableModules[0]!] : ["CRM"],
    },
  });

  if (me && !canManageUsers(me)) {
    return <AccessDenied />;
  }

  const apiError = error as ApiError | undefined;
  if (isError && apiError?.status === 403) {
    return <AccessDenied />;
  }

  const selectedModules = form.watch("modules");
  const selectedRole = form.watch("role");

  const toggleModule = (mod: ModuleKey) => {
    const next = selectedModules.includes(mod)
      ? selectedModules.filter((m) => m !== mod)
      : [...selectedModules, mod];
    form.setValue("modules", next, { shouldValidate: true });
  };

  const handleInvite = async (values: InviteFormValues) => {
    try {
      await createUser({
        name: values.name.trim(),
        email: values.email.trim(),
        password: values.password,
        phone: values.phone?.trim() || undefined,
        role: values.role as Role,
        department: (values.department || undefined) as Department | undefined,
        modules: values.modules,
      }).unwrap();
      toast.success("User created", `${values.email} can now sign in with their password.`);
      form.reset();
      setModalOpen(false);
    } catch (err) {
      toast.error("Failed to create user", applyBackendFormErrors(err, form.setError));
    }
  };

  const handleToggleActive = async (user: UserRecord) => {
    try {
      await updateUser({ id: user.id, isActive: !user.isActive }).unwrap();
      toast.success(user.isActive ? "User deactivated" : "User activated");
    } catch {
      toast.error("Could not update user status");
    }
  };

  const allowedRoleOptions = superAdmin
    ? [
        { label: "Admin", value: "ADMIN" },
        { label: "Team Leader", value: "TEAM_LEADER" },
        { label: "Member", value: "MEMBER" },
      ]
    : [
        { label: "Team Leader", value: "TEAM_LEADER" },
        { label: "Member", value: "MEMBER" },
      ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">User Management</h1>
          <p className="mt-1 text-sm text-slate-600">
            Create users with name, email, password, role, department, and module access.
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          Create user
        </Button>
      </div>

      <div className="max-w-sm">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by name or email..."
            aria-label="Search users"
            className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm"
          />
        </div>
      </div>

      {isLoading ? (
        <TableSkeleton />
      ) : isError ? (
        <ErrorState message={apiError?.message} onRetry={refetch} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title="No users found"
          description="Create your first team leader, member, or administrator to get started."
          action={<Button onClick={() => setModalOpen(true)}>Create user</Button>}
        />
      ) : (
        <>
          <Table
            caption="ERP users"
            data={data.items}
            rowKey={(u) => u.id}
            columns={[
              {
                key: "name",
                header: "User",
                cell: (u) => (
                  <div>
                    <p className="font-medium text-slate-900">{u.name}</p>
                    <p className="text-xs text-slate-500">{u.email}</p>
                  </div>
                ),
              },
              {
                key: "role",
                header: "Role",
                cell: (u) => (
                  <div className="flex items-center gap-1.5">
                    <Badge variant="info">{u.role.replace("_", " ")}</Badge>
                    {u.department && <Badge variant="warning">{u.department}</Badge>}
                  </div>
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
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={u.id === me?.id}
                    onClick={() => handleToggleActive(u)}
                  >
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
        title="Create new user"
        description="Assign role, department, and module access within your own scope."
      >
        <form onSubmit={form.handleSubmit(handleInvite)} className="space-y-4">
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
          <Select
            label="Role"
            required
            options={allowedRoleOptions}
            error={form.formState.errors.role?.message}
            {...form.register("role")}
          />

          {(selectedRole === "TEAM_LEADER" || selectedRole === "MEMBER") && (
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
          )}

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
              Create user
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
