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
  useDeleteCategoryMutation,
  useGetCategoriesQuery,
  useSaveCategoryMutation,
  useUploadCmsFileMutation,
} from "@/features/cms/cmsApi";
import { slugify } from "@/lib/format";
import { applyBackendFormErrors } from "@/lib/formErrors";
import { useToast } from "@/lib/useToast";
import type { ApiError, Category } from "@/types/api";

const categorySchema = z.object({
  name: z.string().min(2, "Name is required"),
  slug: z.string().min(2, "Slug is required"),
  group: z.string().optional(),
  description: z.string().optional(),
  partCount: z.number().int().min(0),
  imageUrl: z.string().optional(),
  icon: z.string().optional(),
  featuresText: z.string().optional(),
});

type CategoryValues = z.infer<typeof categorySchema>;

export default function WebsiteCategoriesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: websiteId } = use(params);
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Category | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);

  const { data, isLoading, isError, error, refetch } = useGetCategoriesQuery({ websiteId, page });
  const [saveCategory, { isLoading: isSaving }] = useSaveCategoryMutation();
  const [deleteCategory, { isLoading: isDeleting }] = useDeleteCategoryMutation();
  const [uploadFile, { isLoading: isUploading }] = useUploadCmsFileMutation();

  const form = useForm<CategoryValues>({
    resolver: zodResolver(categorySchema),
    defaultValues: { partCount: 0 },
  });

  const openCreate = () => {
    setEditing(null);
    form.reset({
      name: "",
      slug: "",
      group: "",
      description: "",
      partCount: 0,
      imageUrl: "",
      icon: "",
      featuresText: "",
    });
    setModalOpen(true);
  };

  const openEdit = (cat: Category) => {
    setEditing(cat);
    form.reset({
      name: cat.name,
      slug: cat.slug,
      group: cat.group ?? "",
      description: cat.description ?? "",
      partCount: cat.partCount,
      imageUrl: cat.imageUrl ?? "",
      icon: cat.icon ?? "",
      featuresText: cat.features.join("\n"),
    });
    setModalOpen(true);
  };

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await uploadFile(fd).unwrap();
      form.setValue("imageUrl", res.url);
      toast.success("Category image uploaded");
    } catch {
      toast.error("Image upload failed");
    }
  };

  const handleSave = async (values: CategoryValues) => {
    const features = (values.featuresText ?? "")
      .split("\n")
      .map((f) => f.trim())
      .filter(Boolean);

    try {
      await saveCategory({
        websiteId,
        id: editing?.id,
        name: values.name,
        slug: values.slug,
        group: values.group || undefined,
        description: values.description || undefined,
        partCount: values.partCount,
        imageUrl: values.imageUrl || undefined,
        icon: values.icon || undefined,
        features,
      }).unwrap();
      toast.success(editing ? "Category updated" : "Category created");
      setModalOpen(false);
    } catch (err) {
      toast.error("Failed to save category", applyBackendFormErrors(err, form.setError));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteCategory({ websiteId, id: deleteTarget.id }).unwrap();
      toast.success("Category deleted");
      setDeleteTarget(null);
    } catch {
      toast.error("Could not delete category");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-lg font-semibold text-slate-900">Categories</h2>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" />
          Add category
        </Button>
      </div>

      {isLoading ? (
        <TableSkeleton />
      ) : isError ? (
        <ErrorState message={(error as ApiError)?.message} onRetry={refetch} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title="No categories yet"
          action={<Button onClick={openCreate}>Add category</Button>}
        />
      ) : (
        <>
          <Table
            caption="CMS categories"
            data={data.items}
            rowKey={(c) => c.id}
            columns={[
              {
                key: "name",
                header: "Category",
                cell: (c) => (
                  <div>
                    <p className="font-semibold text-slate-900">{c.name}</p>
                    <p className="text-xs text-slate-500">{c.slug}</p>
                  </div>
                ),
              },
              { key: "group", header: "Group", cell: (c) => c.group ?? "—" },
              { key: "partCount", header: "Part Count", cell: (c) => c.partCount },
              { key: "features", header: "Features", cell: (c) => c.features.length },
              {
                key: "actions",
                header: "Actions",
                cell: (c) => (
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => openEdit(c)}>
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(c)}>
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
        title={editing ? "Edit category" : "Add category"}
        size="lg"
      >
        <form onSubmit={form.handleSubmit(handleSave)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Name"
              required
              error={form.formState.errors.name?.message}
              {...form.register("name", {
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
            <Input label="Group" {...form.register("group")} />
            <Input
              label="Part count"
              type="number"
              error={form.formState.errors.partCount?.message}
              {...form.register("partCount", { valueAsNumber: true })}
            />
            <Input label="Icon" placeholder="wrench" {...form.register("icon")} />
            <div className="space-y-2">
              <Input label="Image URL" {...form.register("imageUrl")} />
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                <span>{isUploading ? "Uploading..." : "Upload image"}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="sr-only"
                />
              </label>
            </div>
          </div>
          <Textarea label="Description" {...form.register("description")} />
          <Textarea
            label="Features (one per line)"
            {...form.register("featuresText")}
            hint="Each line becomes one feature item."
          />

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isSaving}>
              Save category
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete category?"
        message={`Delete category "${deleteTarget?.name ?? ""}"?`}
        confirmLabel="Delete"
        loading={isDeleting}
      />
    </div>
  );
}
