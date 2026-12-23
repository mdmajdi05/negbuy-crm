"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { FileUp, Pencil, Plus, Search, Trash2, Upload } from "lucide-react";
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
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Table } from "@/components/ui/Table";
import { Textarea } from "@/components/ui/Textarea";
import {
  useDeleteProductMutation,
  useGetProductsQuery,
  useImportProductsJsonMutation,
  useSaveProductMutation,
  useUploadCmsFileMutation,
} from "@/features/cms/cmsApi";
import { slugify } from "@/lib/format";
import { applyBackendFormErrors } from "@/lib/formErrors";
import { useToast } from "@/lib/useToast";
import type { ApiError, Product } from "@/types/api";

const productSchema = z.object({
  sku: z.string().min(1, "SKU is required"),
  partNumber: z.string().min(1, "Part number is required"),
  nsn: z.string().optional(),
  name: z.string().min(2, "Name is required"),
  slug: z.string().min(2, "Slug is required"),
  categorySlug: z.string().optional(),
  brandSlug: z.string().optional(),
  shortDescription: z.string().optional(),
  description: z.string().optional(),
  imageUrl: z.string().optional(),
  datasheetUrl: z.string().optional(),
  isPublished: z.boolean(),
});

type ProductValues = z.infer<typeof productSchema>;

export default function WebsiteProductsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: websiteId } = use(params);
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Product | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [jsonInput, setJsonInput] = useState("[]");
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);

  const { data, isLoading, isError, error, refetch } = useGetProductsQuery({
    websiteId,
    page,
    q: q || undefined,
  });

  const [saveProduct, { isLoading: isSaving }] = useSaveProductMutation();
  const [deleteProduct, { isLoading: isDeleting }] = useDeleteProductMutation();
  const [importJson, { isLoading: isImporting }] = useImportProductsJsonMutation();
  const [uploadFile, { isLoading: isUploading }] = useUploadCmsFileMutation();

  const form = useForm<ProductValues>({
    resolver: zodResolver(productSchema),
    defaultValues: { isPublished: true },
  });

  const openCreate = () => {
    setEditing(null);
    form.reset({
      sku: "",
      partNumber: "",
      nsn: "",
      name: "",
      slug: "",
      categorySlug: "",
      brandSlug: "",
      shortDescription: "",
      description: "",
      imageUrl: "",
      datasheetUrl: "",
      isPublished: true,
    });
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    form.reset({
      sku: p.sku,
      partNumber: p.partNumber,
      nsn: p.nsn ?? "",
      name: p.name,
      slug: p.slug,
      categorySlug: p.categorySlug ?? "",
      brandSlug: p.brandSlug ?? "",
      shortDescription: p.shortDescription ?? "",
      description: p.description ?? "",
      imageUrl: p.imageUrl ?? "",
      datasheetUrl: p.datasheetUrl ?? "",
      isPublished: p.isPublished,
    });
    setModalOpen(true);
  };

  const handleUpload = async (field: "imageUrl" | "datasheetUrl", e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await uploadFile(fd).unwrap();
      form.setValue(field, res.url);
      toast.success(field === "imageUrl" ? "Product image uploaded" : "Datasheet PDF uploaded");
    } catch {
      toast.error("File upload failed");
    }
  };

  const handleSave = async (values: ProductValues) => {
    try {
      await saveProduct({ websiteId, id: editing?.id, ...values }).unwrap();
      toast.success(editing ? "Product updated" : "Product created");
      setModalOpen(false);
    } catch (err) {
      toast.error("Failed to save product", applyBackendFormErrors(err, form.setError));
    }
  };

  const handleImport = async () => {
    try {
      const parsed = JSON.parse(jsonInput);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      const res = await importJson({ websiteId, items }).unwrap();
      toast.success("Products imported", `${res.imported} item(s) processed.`);
      setImportOpen(false);
    } catch {
      toast.error("Invalid JSON or import failed");
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteProduct({ websiteId, id: deleteTarget.id }).unwrap();
      toast.success("Product deleted");
      setDeleteTarget(null);
    } catch {
      toast.error("Could not delete product");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search SKU, part #, NSN..."
            aria-label="Search products"
            className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setImportOpen(true)}>
            <FileUp className="h-4 w-4" />
            Import JSON
          </Button>
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Add product
          </Button>
        </div>
      </div>

      {isLoading ? (
        <TableSkeleton />
      ) : isError ? (
        <ErrorState message={(error as ApiError)?.message} onRetry={refetch} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title="No products yet"
          description="Add a product manually or import products from JSON."
          action={<Button onClick={openCreate}>Add product</Button>}
        />
      ) : (
        <>
          <Table
            caption="CMS products"
            data={data.items}
            rowKey={(p) => p.id}
            columns={[
              {
                key: "name",
                header: "Product",
                cell: (p) => (
                  <div>
                    <p className="font-semibold text-slate-900">{p.name}</p>
                    <p className="text-xs text-slate-500">Slug: {p.slug}</p>
                  </div>
                ),
              },
              { key: "sku", header: "SKU", cell: (p) => p.sku },
              { key: "partNumber", header: "Part #", cell: (p) => p.partNumber },
              { key: "nsn", header: "NSN", cell: (p) => p.nsn ?? "—" },
              {
                key: "status",
                header: "Status",
                cell: (p) => (
                  <Badge variant={p.isPublished ? "success" : "neutral"}>
                    {p.isPublished ? "Published" : "Draft"}
                  </Badge>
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
        title={editing ? "Edit product" : "Add product"}
        size="lg"
      >
        <form onSubmit={form.handleSubmit(handleSave)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Product name"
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
            <Input
              label="SKU"
              required
              error={form.formState.errors.sku?.message}
              {...form.register("sku")}
            />
            <Input
              label="Part number"
              required
              error={form.formState.errors.partNumber?.message}
              {...form.register("partNumber")}
            />
            <Input
              label="NSN"
              error={form.formState.errors.nsn?.message}
              {...form.register("nsn")}
            />
            <Input
              label="Category slug"
              error={form.formState.errors.categorySlug?.message}
              {...form.register("categorySlug")}
            />
            <Input
              label="Brand slug"
              error={form.formState.errors.brandSlug?.message}
              {...form.register("brandSlug")}
            />
          </div>

          <Input
            label="Short description"
            error={form.formState.errors.shortDescription?.message}
            {...form.register("shortDescription")}
          />
          <Textarea
            label="Description"
            error={form.formState.errors.description?.message}
            {...form.register("description")}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Input label="Image URL" {...form.register("imageUrl")} />
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                <span>{isUploading ? "Uploading..." : "Upload product image"}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleUpload("imageUrl", e)}
                  className="sr-only"
                />
              </label>
            </div>
            <div className="space-y-2">
              <Input label="Datasheet PDF URL" {...form.register("datasheetUrl")} />
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                <span>{isUploading ? "Uploading..." : "Upload datasheet PDF"}</span>
                <input
                  type="file"
                  accept="application/pdf"
                  onChange={(e) => handleUpload("datasheetUrl", e)}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer">
            <input type="checkbox" {...form.register("isPublished")} className="h-4 w-4" />
            <span>Published</span>
          </label>

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isSaving}>
              Save product
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import products from JSON"
        size="lg"
      >
        <div className="space-y-4">
          <Textarea
            label="Products JSON array"
            value={jsonInput}
            onChange={(e) => setJsonInput(e.target.value)}
            className="min-h-56 font-mono text-xs"
            hint="Paste an array of product objects matching the backend product format."
          />
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setImportOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleImport} loading={isImporting}>
              Import JSON
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete product?"
        message={`Delete "${deleteTarget?.name ?? ""}" permanently?`}
        confirmLabel="Delete"
        loading={isDeleting}
      />
    </div>
  );
}
