"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus } from "lucide-react";
import Link from "next/link";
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
import { Textarea } from "@/components/ui/Textarea";
import { useGetUsersQuery } from "@/features/admin/usersApi";
import { useGetMeQuery } from "@/features/auth/authApi";
import {
  useCreateTaskMutation,
  useGetTasksQuery,
  useUpdateTaskStatusMutation,
} from "@/features/crm/crmApi";
import { formatDate } from "@/lib/format";
import { applyBackendFormErrors } from "@/lib/formErrors";
import { can, isAdminLike } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";
import type { ApiError, TaskPriority, TaskStatus } from "@/types/api";

const createTaskSchema = z.object({
  title: z.string().min(2, "Title is required"),
  description: z.string().optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]),
  dueDate: z.string().optional(),
  assigneeId: z.string().min(1, "Select an assignee"),
  emailId: z.string().optional(),
});

type CreateTaskValues = z.infer<typeof createTaskSchema>;

const priorityVariant = (p: TaskPriority) => {
  if (p === "URGENT" || p === "HIGH") return "danger";
  if (p === "MEDIUM") return "warning";
  return "neutral";
};

export default function TasksPage() {
  const toast = useToast();
  const { data: me } = useGetMeQuery();
  const [statusFilter, setStatusFilter] = useState<TaskStatus | "">("");
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);

  const canCreateTask =
    isAdminLike(me) || me?.role === "TEAM_LEADER" || can(me, "crm:tasks:write");

  const { data, isLoading, isError, error, refetch } = useGetTasksQuery({
    status: statusFilter || undefined,
    page,
  });
  const { data: usersData } = useGetUsersQuery({ page: 1 }, { skip: !canCreateTask });
  const [createTask, { isLoading: isCreating }] = useCreateTaskMutation();
  const [updateTaskStatus] = useUpdateTaskStatusMutation();

  const form = useForm<CreateTaskValues>({
    resolver: zodResolver(createTaskSchema),
    defaultValues: {
      title: "",
      description: "",
      priority: "MEDIUM",
      dueDate: "",
      assigneeId: "",
      emailId: "",
    },
  });

  const apiError = error as ApiError | undefined;
  if (isError && apiError?.status === 403) {
    return <AccessDenied />;
  }

  const handleCreate = async (values: CreateTaskValues) => {
    try {
      await createTask({
        title: values.title.trim(),
        description: values.description?.trim() || undefined,
        priority: values.priority,
        dueDate: values.dueDate || undefined,
        assigneeId: values.assigneeId,
        emailId: values.emailId?.trim() || undefined,
      }).unwrap();
      toast.success("Task assigned");
      form.reset();
      setCreateOpen(false);
    } catch (err) {
      toast.error("Failed to create task", applyBackendFormErrors(err, form.setError));
    }
  };

  const handleStatusChange = async (id: string, status: TaskStatus) => {
    try {
      await updateTaskStatus({ id, status }).unwrap();
      toast.success("Task updated");
    } catch {
      toast.error("Could not update task");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tasks</h1>
          <p className="mt-1 text-sm text-slate-600">
            Track follow-up actions, priorities, and due dates.
          </p>
        </div>
        {canCreateTask && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Create task
          </Button>
        )}
      </div>

      <div className="max-w-xs">
        <Select
          label="Filter by status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as TaskStatus | "");
            setPage(1);
          }}
          options={[
            { label: "All statuses", value: "" },
            { label: "To Do", value: "TODO" },
            { label: "In Progress", value: "IN_PROGRESS" },
            { label: "Done", value: "DONE" },
          ]}
        />
      </div>

      {isLoading ? (
        <TableSkeleton />
      ) : isError ? (
        <ErrorState message={apiError?.message} onRetry={refetch} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title="No tasks found"
          description="You have no tasks matching this status."
          action={
            canCreateTask ? (
              <Button onClick={() => setCreateOpen(true)}>Create task</Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <Table
            caption="CRM tasks"
            data={data.items}
            rowKey={(t) => t.id}
            columns={[
              {
                key: "title",
                header: "Task",
                cell: (t) => (
                  <div>
                    <p className="font-medium text-slate-900">{t.title}</p>
                    {t.emailId && (
                      <Link
                        href={`/crm/emails/${t.emailId}`}
                        className="text-xs text-blue-700 hover:underline"
                      >
                        Linked email: {t.emailSubject ?? t.emailId}
                      </Link>
                    )}
                  </div>
                ),
              },
              {
                key: "priority",
                header: "Priority",
                cell: (t) => <Badge variant={priorityVariant(t.priority)}>{t.priority}</Badge>,
              },
              {
                key: "assignee",
                header: "Assignee",
                cell: (t) => <span className="text-slate-700">{t.assigneeName}</span>,
              },
              {
                key: "dueDate",
                header: "Due Date",
                cell: (t) => <span className="text-slate-600">{formatDate(t.dueDate)}</span>,
              },
              {
                key: "status",
                header: "Status",
                cell: (t) => (
                  <select
                    aria-label={`Status for ${t.title}`}
                    value={t.status}
                    onChange={(e) => handleStatusChange(t.id, e.target.value as TaskStatus)}
                    className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800"
                  >
                    <option value="TODO">To Do</option>
                    <option value="IN_PROGRESS">In Progress</option>
                    <option value="DONE">Done</option>
                  </select>
                ),
              },
            ]}
          />
          <Pagination meta={data.meta} onPageChange={setPage} />
        </>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create & assign task">
        <form onSubmit={form.handleSubmit(handleCreate)} className="space-y-4">
          <Input
            label="Task title"
            required
            placeholder="Send quotation for PN-48210"
            error={form.formState.errors.title?.message}
            {...form.register("title")}
          />
          <Textarea
            label="Description"
            error={form.formState.errors.description?.message}
            {...form.register("description")}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Priority"
              required
              options={[
                { label: "Low", value: "LOW" },
                { label: "Medium", value: "MEDIUM" },
                { label: "High", value: "HIGH" },
                { label: "Urgent", value: "URGENT" },
              ]}
              error={form.formState.errors.priority?.message}
              {...form.register("priority")}
            />
            <Input
              label="Due date"
              type="date"
              error={form.formState.errors.dueDate?.message}
              {...form.register("dueDate")}
            />
          </div>
          <Select
            label="Assignee"
            required
            options={[
              { label: "Select team member...", value: "" },
              ...(usersData?.items ?? []).map((u) => ({
                label: `${u.name} (${u.email})`,
                value: u.id,
              })),
            ]}
            error={form.formState.errors.assigneeId?.message}
            {...form.register("assigneeId")}
          />
          <Input
            label="Linked Email ID (optional)"
            placeholder="Optional email ID"
            error={form.formState.errors.emailId?.message}
            {...form.register("emailId")}
          />

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isCreating}>
              Create task
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
