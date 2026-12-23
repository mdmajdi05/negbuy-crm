"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus, Trash2, Upload } from "lucide-react";
import { type ChangeEvent, use, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { TableSkeleton } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Table } from "@/components/ui/Table";
import { Textarea } from "@/components/ui/Textarea";
import {
  useDeletePageSeoMutation,
  useGetPagesSeoQuery,
  useSavePageSeoMutation,
  useUploadCmsFileMutation,
} from "@/features/cms/cmsApi";
import { applyBackendFormErrors } from "@/lib/formErrors";
import { useToast } from "@/lib/useToast";
import type { ApiError, PageSeo } from "@/types/api";

const seoSchema = z.object({
  path: z.string().min(1, "Path is required (e.g. /about)"),
  title: z.string().min(2, "Title is required"),
  metaDescription: z.string().optional(),
  ogImageUrl: z.string().optional(),
});

type SeoValues = z.infer<typeof seoSchema>;

export default function WebsitePagesSeoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: websiteId } = use(params);
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<PageSeo | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PageSeo | null>(null);

  const { data, isLoading, isError, error, refetch } = useGetPagesSeoQuery({ websiteId, page });
  const [savePageSeo, { isLoading: isSaving }] = useSavePageSeoMutation();
  const [deletePageSeo, { isLoading: isDeleting }] = useDeletePageSeoMutation();
  const [uploadFile, { isLoading: isUploading }] = useUploadCmsFileMutation();

  const form = useForm<SeoValues>({
    resolver: zodResolver(seoSchema),
  });

  const openCreate = () => {
    setEditing(null);
    form.reset({ path: "/", title: "", metaDescription: "", ogImageUrl: "" });
    setModalOpen(true);
  };

  const openEdit = (item: PageSeo) => {
    setEditing(item);
    form.reset({
      path: item.path,
      title: item.title,
      metaDescription: item.metaDescription ?? "",
      ogImageUrl: item.ogImageUrl ?? "",
    });
    setModalOpen(true);
  };

  const handleOgUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await uploadFile(fd).unwrap();
      form.setValue("ogImageUrl", res.url);
      toast.success("OG image uploaded");
    } catch {
      toast.error("Failed to upload OG image");
    }
  };

  const handleSave = async (values: SeoValues) => {
    try {
      await savePageSeo({ websiteId, id: editing?.id, ...values }).unwrap();
      toast.success(editing ? "Page SEO updated" : "Page SEO created");
      setModalOpen(false);
    } catch (err) {
      toast.error("Failed to save Page SEO", applyBackendFormErrors(err, form.setError));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deletePageSeo({ websiteId, id: deleteTarget.id }).unwrap();
      toast.success("Page SEO deleted");
      setDeleteTarget(null);
    } catch {
      toast.error("Could not delete Page SEO");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-lg font-semibold text-slate-900">Page SEO</h2>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" />
          Add page SEO
        </Button>
      </div>

      {isLoading ? (
        <TableSkeleton />
      ) : isError ? (
        <ErrorState message={(error as ApiError)?.message} onRetry={refetch} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title="No SEO pages configured"
          action={<Button onClick={openCreate}>Add page SEO</Button>}
        />
      ) : (
        <>
          <Table
            caption="Page SEO entries"
            data={data.items}
            rowKey={(p) => p.id}
            columns={[
              {
                key: "path",
                header: "Path",
                cell: (p) => <code className="text-xs font-semibold text-blue-800">{p.path}</code>,
              },
              { key: "title", header: "Title", cell: (p) => p.title },
              {
                key: "metaDescription",
                header: "Meta Description",
                cell: (p) => (
                  <span className="line-clamp-1 max-w-sm text-slate-600">
                    {p.metaDescription ?? "—"}
                  </span>
                ),
              },
              {
                key: "actions",
                header: "Actions",
                cell: (p) => (
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => openEdit(p)}>
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(p)}>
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
        title={editing ? "Edit Page SEO" : "Add Page SEO"}
      >
        <form onSubmit={form.handleSubmit(handleSave)} className="space-y-4">
          <Input
            label="Path"
            required
            placeholder="/products"
            error={form.formState.errors.path?.message}
            {...form.register("path")}
          />
          <Input
            label="SEO Title"
            required
            error={form.formState.errors.title?.message}
            {...form.register("title")}
          />
          <Textarea
            label="Meta Description"
            error={form.formState.errors.metaDescription?.message}
            {...form.register("metaDescription")}
          />
          <div className="space-y-2">
            <Input
              label="OG Image URL"
              error={form.formState.errors.ogImageUrl?.message}
              {...form.register("ogImageUrl")}
            />
            <label className="inline-flex items-center gap-2 text-xs font-medium text-blue-700 hover:underline cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              <span>{isUploading ? "Uploading..." : "Upload OG image"}</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleOgUpload}
                disabled={isUploading}
                className="sr-only"
              />
            </label>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isSaving}>
              Save
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete page SEO?"
        message={`Delete SEO settings for "${deleteTarget?.path ?? ""}"?`}
        confirmLabel="Delete"
        loading={isDeleting}
      />
    </div>
  );
}
