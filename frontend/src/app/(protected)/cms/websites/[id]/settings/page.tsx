"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Upload } from "lucide-react";
import { type ChangeEvent, use, useEffect } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { Card, Skeleton } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { ErrorState } from "@/components/ui/States";
import { Textarea } from "@/components/ui/Textarea";
import {
  useGetWebsiteQuery,
  useUpdateWebsiteMutation,
  useUploadCmsFileMutation,
} from "@/features/cms/cmsApi";
import { applyBackendFormErrors } from "@/lib/formErrors";
import { useToast } from "@/lib/useToast";
import type { ApiError } from "@/types/api";

const settingsSchema = z.object({
  domain: z.string().min(3, "Domain is required"),
  title: z.string().min(2, "Title is required"),
  metaDescription: z.string().optional(),
  logoUrl: z.string().optional(),
});

type SettingsValues = z.infer<typeof settingsSchema>;

export default function WebsiteSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const toast = useToast();

  const { data: website, isLoading, isError, error, refetch } = useGetWebsiteQuery(id);
  const [updateWebsite, { isLoading: isSaving }] = useUpdateWebsiteMutation();
  const [uploadFile, { isLoading: isUploading }] = useUploadCmsFileMutation();

  const form = useForm<SettingsValues>({
    resolver: zodResolver(settingsSchema),
  });

  useEffect(() => {
    if (website) {
      form.reset({
        domain: website.domain,
        title: website.title,
        metaDescription: website.metaDescription ?? "",
        logoUrl: website.logoUrl ?? "",
      });
    }
  }, [website, form]);

  const handleLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await uploadFile(fd).unwrap();
      form.setValue("logoUrl", res.url);
      toast.success("Logo uploaded");
    } catch {
      toast.error("Failed to upload logo");
    }
  };

  const handleSave = async (values: SettingsValues) => {
    try {
      await updateWebsite({ id, ...values }).unwrap();
      toast.success("Site settings saved");
    } catch (err) {
      toast.error("Failed to save settings", applyBackendFormErrors(err, form.setError));
    }
  };

  if (isLoading) return <Skeleton className="h-72 w-full" />;
  if (isError) return <ErrorState message={(error as ApiError)?.message} onRetry={refetch} />;

  return (
    <Card className="max-w-2xl">
      <h2 className="text-lg font-semibold text-slate-900">Site Settings</h2>
      <form onSubmit={form.handleSubmit(handleSave)} className="mt-4 space-y-4">
        <Input
          label="Domain"
          required
          error={form.formState.errors.domain?.message}
          {...form.register("domain")}
        />
        <Input
          label="Site title"
          required
          error={form.formState.errors.title?.message}
          {...form.register("title")}
        />
        <Textarea
          label="Meta description"
          error={form.formState.errors.metaDescription?.message}
          {...form.register("metaDescription")}
        />
        <div className="space-y-2">
          <Input
            label="Logo URL"
            placeholder="/uploads/logo.png"
            error={form.formState.errors.logoUrl?.message}
            {...form.register("logoUrl")}
          />
          <label className="inline-flex items-center gap-2 text-xs font-medium text-blue-700 hover:underline cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            <span>{isUploading ? "Uploading logo..." : "Upload logo image"}</span>
            <input
              type="file"
              accept="image/*"
              onChange={handleLogoUpload}
              disabled={isUploading}
              className="sr-only"
            />
          </label>
        </div>

        <div className="flex justify-end pt-2">
          <Button type="submit" loading={isSaving}>
            Save settings
          </Button>
        </div>
      </form>
    </Card>
  );
}
