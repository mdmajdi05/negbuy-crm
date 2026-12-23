"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";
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
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Table } from "@/components/ui/Table";
import { Textarea } from "@/components/ui/Textarea";
import { useGetMeQuery } from "@/features/auth/authApi";
import {
  useDeleteBrandMutation,
  useGetBrandsQuery,
  useGetWebsitesQuery,
  useSaveBrandMutation,
} from "@/features/cms/cmsApi";
import { slugify } from "@/lib/format";
import { applyBackendFormErrors } from "@/lib/formErrors";
import { hasModuleAccess } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";
import type { ApiError, Brand } from "@/types/api";

const brandSchema = z.object({
  name: z.string().min(2, "Name is required"),
  slug: z.string().min(2, "Slug is required"),
  group: z.string().optional(),
  categoriesText: z.string().optional(),
  aliasesText: z.string().optional(),
  description: z.string().optional(),
  websiteIds: z.array(z.string()),
});

type BrandValues = z.infer<typeof brandSchema>;

export default function SharedBrandsPage() {
  const toast = useToast();
  const { data: me } = useGetMeQuery();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Brand | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Brand | null>(null);

  const { data, isLoading, isError, error, refetch } = useGetBrandsQuery({
    page,
    q: q || undefined,
  });
  const { data: websitesData } = useGetWebsitesQuery({ page: 1 });

  const [saveBrand, { isLoading: isSaving }] = useSaveBrandMutation();
  const [deleteBrand, { isLoading: isDeleting }] = useDeleteBrandMutation();

  const form = useForm<BrandValues>({
    resolver: zodResolver(brandSchema),
    defaultValues: { websiteIds: [] },
  });

  if (me && !hasModuleAccess(me, "CMS")) {
    return (
      <AccessDenied description="CMS screens require a CMS admin grant or Super-admin role." />
    );
  }

  const apiError = error as ApiError | undefined;
  if (isError && apiError?.status === 403) {
    return <AccessDenied />;
  }

  const openCreate = () => {
    setEditing(null);
    form.reset({
      name: "",
      slug: "",
      group: "",
      categoriesText: "",
      aliasesText: "",
      description: "",
      websiteIds: [],
    });
    setModalOpen(true);
  };

  const openEdit = (brand: Brand) => {
    setEditing(brand);
    form.reset({
      name: brand.name,
      slug: brand.slug,
      group: brand.group ?? "",
      categoriesText: brand.categories.join(", "),
      aliasesText: brand.aliases.join(", "),
      description: brand.description ?? "",
      websiteIds: brand.websiteIds,
    });
    setModalOpen(true);
  };

  const selectedWebsiteIds = form.watch("websiteIds");
  const toggleWebsite = (id: string) => {
    const next = selectedWebsiteIds.includes(id)
      ? selectedWebsiteIds.filter((item) => item !== id)
      : [...selectedWebsiteIds, id];
    form.setValue("websiteIds", next);
  };

  const handleSave = async (values: BrandValues) => {
    const splitCsv = (raw?: string) =>
      (raw ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

    try {
      await saveBrand({
        id: editing?.id,
        name: values.name,
        slug: values.slug,
        group: values.group || undefined,
        categories: splitCsv(values.categoriesText),
        aliases: splitCsv(values.aliasesText),
        description: values.description || undefined,
        websiteIds: values.websiteIds,
      }).unwrap();
      toast.success(editing ? "Brand updated" : "Brand created");
      setModalOpen(false);
    } catch (err) {
      toast.error("Failed to save brand", applyBackendFormErrors(err, form.setError));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteBrand(deleteTarget.id).unwrap();
      toast.success("Brand deleted");
      setDeleteTarget(null);
    } catch {
      toast.error("Could not delete brand");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Shared Brands</h1>
          <p className="mt-1 text-sm text-slate-600">
            Manufacturers and brands shared across multiple CMS websites.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" />
          Add brand
        </Button>
      </div>

      <div className="relative max-w-xs">
        <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
        <input
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Search brands..."
          aria-label="Search brands"
          className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm"
        />
      </div>

      {isLoading ? (
        <TableSkeleton />
      ) : isError ? (
        <ErrorState message={apiError?.message} onRetry={refetch} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title="No brands found"
          action={<Button onClick={openCreate}>Add brand</Button>}
        />
      ) : (
        <>
          <Table
            caption="Shared brands"
            data={data.items}
            rowKey={(b) => b.id}
            columns={[
              {
                key: "name",
                header: "Brand",
                cell: (b) => (
                  <div>
                    <p className="font-semibold text-slate-900">{b.name}</p>
                    <p className="text-xs text-slate-500">{b.slug}</p>
                  </div>
                ),
              },
              { key: "group", header: "Group", cell: (b) => b.group ?? "—" },
              {
                key: "aliases",
                header: "Aliases",
                cell: (b) => (
                  <div className="flex flex-wrap gap-1">
                    {b.aliases.length > 0
                      ? b.aliases.map((a) => (
                          <Badge key={a} variant="neutral">
                            {a}
                          </Badge>
                        ))
                      : "—"}
                  </div>
                ),
              },
              {
                key: "websites",
                header: "Websites",
                cell: (b) => <span>{b.websiteIds.length} linked</span>,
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
        title={editing ? "Edit brand" : "Add brand"}
        size="lg"
      >
        <form onSubmit={form.handleSubmit(handleSave)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Brand name"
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
              label="Categories (comma-separated)"
              placeholder="Bearings, Fasteners"
              {...form.register("categoriesText")}
            />
          </div>

          <Input
            label="Aliases (comma-separated)"
            placeholder="GE Aviation, GE Aero"
            {...form.register("aliasesText")}
          />
          <Textarea label="Description" {...form.register("description")} />

          <div>
            <span className="block text-sm font-medium text-slate-800">Linked Websites</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {(websitesData?.items ?? []).map((site) => {
                const checked = selectedWebsiteIds.includes(site.id);
                return (
                  <label
                    key={site.id}
                    className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs cursor-pointer ${
                      checked
                        ? "border-blue-600 bg-blue-50 text-blue-900"
                        : "border-slate-300 bg-white text-slate-700"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleWebsite(site.id)}
                      className="h-3.5 w-3.5"
                    />
                    <span>{site.domain}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isSaving}>
              Save brand
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete brand?"
        message={`Delete "${deleteTarget?.name ?? ""}"?`}
        confirmLabel="Delete"
        loading={isDeleting}
      />
    </div>
  );
}
