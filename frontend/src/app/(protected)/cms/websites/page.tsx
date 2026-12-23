"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Globe, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Button } from "@/components/ui/Button";
import { Card, TableSkeleton } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Textarea } from "@/components/ui/Textarea";
import { useGetMeQuery } from "@/features/auth/authApi";
import { useCreateWebsiteMutation, useGetWebsitesQuery } from "@/features/cms/cmsApi";
import { applyBackendFormErrors } from "@/lib/formErrors";
import { hasModuleAccess } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";
import type { ApiError } from "@/types/api";

const websiteSchema = z.object({
  domain: z.string().min(3, "Domain is required"),
  title: z.string().min(2, "Site title is required"),
  metaDescription: z.string().optional(),
});

type WebsiteValues = z.infer<typeof websiteSchema>;

export default function CmsWebsitesPage() {
  const toast = useToast();
  const { data: me } = useGetMeQuery();
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);

  const { data, isLoading, isError, error, refetch } = useGetWebsitesQuery({ page });
  const [createWebsite, { isLoading: isCreating }] = useCreateWebsiteMutation();

  const form = useForm<WebsiteValues>({
    resolver: zodResolver(websiteSchema),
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

  const handleCreate = async (values: WebsiteValues) => {
    try {
      await createWebsite(values).unwrap();
      toast.success("Website created");
      form.reset();
      setCreateOpen(false);
    } catch (err) {
      toast.error("Failed to create website", applyBackendFormErrors(err, form.setError));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">CMS Websites</h1>
          <p className="mt-1 text-sm text-slate-600">
            Select a website to manage its settings, products, categories, blogs, SEO, and
            mailboxes.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/cms/brands">
            <Button variant="outline">Shared Brands</Button>
          </Link>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Add website
          </Button>
        </div>
      </div>

      {isLoading ? (
        <TableSkeleton rows={4} />
      ) : isError ? (
        <ErrorState message={apiError?.message} onRetry={refetch} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title="No websites configured"
          description="Add your first website domain to begin managing CMS content."
          action={<Button onClick={() => setCreateOpen(true)}>Add website</Button>}
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.items.map((site) => (
              <Link key={site.id} href={`/cms/websites/${site.id}/settings`} className="block">
                <Card className="flex h-full flex-col justify-between transition-all hover:border-blue-400 hover:shadow-md">
                  <div>
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                        <Globe className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <h2 className="truncate font-semibold text-slate-900">{site.title}</h2>
                        <p className="truncate text-xs text-slate-500">{site.domain}</p>
                      </div>
                    </div>
                    {site.metaDescription && (
                      <p className="mt-3 line-clamp-2 text-sm text-slate-600">
                        {site.metaDescription}
                      </p>
                    )}
                  </div>
                  <div className="mt-5 flex items-center gap-1.5 text-sm font-medium text-blue-700">
                    <span>Manage website</span>
                    <ArrowRight className="h-4 w-4" />
                  </div>
                </Card>
              </Link>
            ))}
          </div>
          <Pagination meta={data.meta} onPageChange={setPage} />
        </>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Add website">
        <form onSubmit={form.handleSubmit(handleCreate)} className="space-y-4">
          <Input
            label="Domain"
            required
            placeholder="parts.company.com"
            error={form.formState.errors.domain?.message}
            {...form.register("domain")}
          />
          <Input
            label="Site title"
            required
            placeholder="Industrial Aero Parts"
            error={form.formState.errors.title?.message}
            {...form.register("title")}
          />
          <Textarea
            label="Meta description"
            error={form.formState.errors.metaDescription?.message}
            {...form.register("metaDescription")}
          />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={isCreating}>
              Create website
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
