"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus, Trash2, Upload } from "lucide-react";
import { type ChangeEvent, use, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { TableSkeleton } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Table } from "@/components/ui/Table";
import { Textarea } from "@/components/ui/Textarea";
import {
  useDeleteBlogMutation,
  useGetBlogsQuery,
  useSaveBlogMutation,
  useUploadCmsFileMutation,
} from "@/features/cms/cmsApi";
import { formatDate, slugify } from "@/lib/format";
import { applyBackendFormErrors } from "@/lib/formErrors";
import { useToast } from "@/lib/useToast";
import type { ApiError, BlogPost } from "@/types/api";

const blogSchema = z.object({
  title: z.string().min(2, "Title is required"),
  slug: z.string().min(2, "Slug is required"),
  excerpt: z.string().optional(),
  content: z.string().min(10, "Content is required"),
  coverUrl: z.string().optional(),
  status: z.enum(["DRAFT", "PUBLISHED"]),
});

type BlogValues = z.infer<typeof blogSchema>;

export default function WebsiteBlogsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: websiteId } = use(params);
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<BlogPost | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BlogPost | null>(null);

  const { data, isLoading, isError, error, refetch } = useGetBlogsQuery({ websiteId, page });
  const [saveBlog, { isLoading: isSaving }] = useSaveBlogMutation();
  const [deleteBlog, { isLoading: isDeleting }] = useDeleteBlogMutation();
  const [uploadFile, { isLoading: isUploading }] = useUploadCmsFileMutation();

  const form = useForm<BlogValues>({
    resolver: zodResolver(blogSchema),
    defaultValues: { status: "DRAFT" },
  });

  const openCreate = () => {
    setEditing(null);
    form.reset({ title: "", slug: "", excerpt: "", content: "", coverUrl: "", status: "DRAFT" });
    setModalOpen(true);
  };

  const openEdit = (post: BlogPost) => {
    setEditing(post);
    form.reset({
      title: post.title,
      slug: post.slug,
      excerpt: post.excerpt ?? "",
      content: post.content,
      coverUrl: post.coverUrl ?? "",
      status: post.status,
    });
    setModalOpen(true);
  };

  const handleCoverUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await uploadFile(fd).unwrap();
      form.setValue("coverUrl", res.url);
      toast.success("Cover image uploaded");
    } catch {
      toast.error("Failed to upload cover");
    }
  };

  const handleSave = async (values: BlogValues) => {
    try {
      await saveBlog({ websiteId, id: editing?.id, ...values }).unwrap();
      toast.success(editing ? "Blog post updated" : "Blog post created");
      setModalOpen(false);
    } catch (err) {
      toast.error("Failed to save blog post", applyBackendFormErrors(err, form.setError));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteBlog({ websiteId, id: deleteTarget.id }).unwrap();
      toast.success("Blog post deleted");
      setDeleteTarget(null);
    } catch {
      toast.error("Could not delete blog post");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-lg font-semibold text-slate-900">Blog Posts</h2>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" />
          New post
        </Button>
      </div>

      {isLoading ? (
        <TableSkeleton />
      ) : isError ? (
        <ErrorState message={(error as ApiError)?.message} onRetry={refetch} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title="No blog posts yet"
          action={<Button onClick={openCreate}>New post</Button>}
        />
      ) : (
        <>
          <Table
            caption="Website blog posts"
            data={data.items}
            rowKey={(b) => b.id}
            columns={[
              {
                key: "title",
                header: "Title",
                cell: (b) => (
                  <div>
                    <p className="font-semibold text-slate-900">{b.title}</p>
                    <p className="text-xs text-slate-500">{b.slug}</p>
                  </div>
                ),
              },
              {
                key: "status",
                header: "Status",
                cell: (b) => (
                  <Badge variant={b.status === "PUBLISHED" ? "success" : "neutral"}>
                    {b.status}
                  </Badge>
                ),
              },
              {
                key: "updatedAt",
                header: "Updated",
                cell: (b) => <span className="text-slate-600">{formatDate(b.updatedAt)}</span>,
              },
              {
                key: "actions",
                header: "Actions",
                cell: (b) => (
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => openEdit(b)}>
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(b)}>
                      <Trash2 className="h-3.5 w-3.5 text-red-700" />
                      Delete
                    </Button>
                  </div>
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
        title={editing ? "Edit blog post" : "New blog post"}
        size="lg"
      >
        <form onSubmit={form.handleSubmit(handleSave)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Title"
              required
              error={form.formState.errors.title?.message}
              {...form.register("title", {
                onChange: (e) => {
                  if (!editing) form.setValue("slug", slugify(e.target.value));
                },
              })}
            />
            <Input
              label="Slug"
              required
              error={form.formState.errors.slug?.message}
              {...form.register("slug")}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Status"
              options={[
                { label: "Draft", value: "DRAFT" },
                { label: "Published", value: "PUBLISHED" },
              ]}
              {...form.register("status")}
            />
            <div className="space-y-2">
              <Input label="Cover image URL" {...form.register("coverUrl")} />
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                <span>{isUploading ? "Uploading..." : "Upload cover"}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleCoverUpload}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          <Textarea label="Excerpt" {...form.register("excerpt")} />
          <Textarea
            label="Content"
            required
            className="min-h-40"
            error={form.formState.errors.content?.message}
            {...form.register("content")}
          />

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isSaving}>
              Save post
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete blog post?"
        message={`Delete "${deleteTarget?.title ?? ""}"?`}
        confirmLabel="Delete"
        loading={isDeleting}
      />
    </div>
  );
}
