"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Copy, Paperclip, Send, X } from "lucide-react";
import { type ChangeEvent, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Skeleton } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { ErrorState } from "@/components/ui/States";
import { Textarea } from "@/components/ui/Textarea";
import {
  type SendEmailAttachmentPayload,
  useGetCrmWebsitesQuery,
  useGetTemplatesQuery,
  useSendTemplateEmailMutation,
} from "@/features/crm/crmApi";
import { interpolateTemplate } from "@/lib/format";
import { applyBackendFormErrors } from "@/lib/formErrors";
import { useToast } from "@/lib/useToast";
import type { ApiError, EmailTemplate } from "@/types/api";

const DEFAULT_TEMPLATES: EmailTemplate[] = [
  {
    id: "default-ack",
    name: "Enquiry acknowledgement",
    slug: "enquiry-acknowledgement",
    subject: "Thank you for your enquiry — {{partNumber}}",
    body: "Dear {{contactName}},\n\nThank you for reaching out to us regarding {{partNumber}}. Our quotation team is reviewing your request and will revert shortly.\n\nBest regards,\nSales Team",
    isDefault: true,
    variables: ["contactName", "partNumber"],
  },
  {
    id: "default-details",
    name: "Request for more details",
    slug: "request-more-details",
    subject: "Additional details required for your RFQ",
    body: "Dear {{contactName}},\n\nTo prepare an accurate quotation, please confirm the following details:\n- Part Number: {{partNumber}}\n- NSN: {{nsn}}\n- Required Quantity: {{quantity}}\n\nThank you,\nSales Team",
    isDefault: true,
    variables: ["contactName", "partNumber", "nsn", "quantity"],
  },
  {
    id: "default-followup",
    name: "Quotation follow-up",
    slug: "quotation-follow-up",
    subject: "Following up on quotation for {{partNumber}}",
    body: "Dear {{contactName}},\n\nWe are following up on our recent quotation for {{partNumber}} (Qty: {{quantity}}). Please let us know if you need any clarification or updated lead times.\n\nBest regards,\nSales Team",
    isDefault: true,
    variables: ["contactName", "partNumber", "quantity"],
  },
];

const sendSchema = z.object({
  to: z.email("Valid recipient email required"),
  cc: z.string().optional(),
  bcc: z.string().optional(),
  subject: z.string().min(1, "Subject is required"),
  body: z.string().min(1, "Body is required"),
});

type SendFormValues = z.infer<typeof sendSchema>;

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const base64 = result.includes(",") ? (result.split(",")[1] ?? "") : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export default function TemplatesPage() {
  const toast = useToast();
  const { data: apiTemplates, isLoading, isError, error, refetch } = useGetTemplatesQuery();
  const { data: websites = [] } = useGetCrmWebsitesQuery();
  const [selectedWebsiteId, setSelectedWebsiteId] = useState("");
  const [sendEmail, { isLoading: isSending }] = useSendTemplateEmailMutation();

  const [previewVars, setPreviewVars] = useState({
    contactName: "Alex Morgan",
    partNumber: "PN-48210",
    nsn: "5310-01-234-5678",
    quantity: "25",
  });

  const [composerTemplate, setComposerTemplate] = useState<EmailTemplate | null>(null);
  const [confirmStep, setConfirmStep] = useState(false);
  const [attachments, setAttachments] = useState<
    Array<SendEmailAttachmentPayload & { size: number }>
  >([]);

  const form = useForm<SendFormValues>({
    resolver: zodResolver(sendSchema),
    defaultValues: { to: "", cc: "", bcc: "", subject: "", body: "" },
  });

  const selectedWebsite = websites.find((w) => w.id === selectedWebsiteId);

  const apiError = error as ApiError | undefined;
  if (isError && apiError?.status === 403) {
    return <AccessDenied />;
  }

  const templates = apiTemplates && apiTemplates.length > 0 ? apiTemplates : DEFAULT_TEMPLATES;

  const handleCopy = async (template: EmailTemplate) => {
    const subject = interpolateTemplate(template.subject, previewVars);
    const body = interpolateTemplate(template.body, previewVars);
    try {
      await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
      toast.success("Copied to clipboard", template.name);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  const openComposer = (template: EmailTemplate) => {
    setComposerTemplate(template);
    setConfirmStep(false);
    setAttachments([]);
    setSelectedWebsiteId(websites.length === 1 ? (websites[0]?.id ?? "") : "");
    form.reset({
      to: "",
      cc: "",
      bcc: "",
      subject: interpolateTemplate(template.subject, previewVars),
      body: interpolateTemplate(template.body, previewVars),
    });
  };

  const handleAttachFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;

    const totalSize =
      attachments.reduce((sum, a) => sum + a.size, 0) +
      files.reduce((sum, f) => sum + f.size, 0);
    if (totalSize > 5 * 1024 * 1024) {
      toast.error("Attachments too large", "Please keep total attachments under 5 MB.");
      return;
    }
    if (attachments.length + files.length > 5) {
      toast.error("Too many files", "You can attach up to 5 files.");
      return;
    }

    try {
      const encoded = await Promise.all(
        files.map(async (f) => ({
          filename: f.name,
          contentType: f.type || "application/octet-stream",
          content: await readFileAsBase64(f),
          size: f.size,
        })),
      );
      setAttachments((prev) => [...prev, ...encoded]);
    } catch {
      toast.error("Could not read one or more files");
    }
  };

  const handleConfirmSend = async (values: SendFormValues) => {
    if (!confirmStep) {
      setConfirmStep(true);
      return;
    }
    try {
      await sendEmail({
        to: values.to.trim(),
        cc: values.cc?.trim() || undefined,
        bcc: values.bcc?.trim() || undefined,
        subject: values.subject,
        body: values.body,
        websiteId: selectedWebsiteId || undefined,
        templateId: composerTemplate?.id,
        attachments:
          attachments.length > 0
            ? attachments.map(({ filename, content, contentType }) => ({
                filename,
                content,
                contentType,
              }))
            : undefined,
      }).unwrap();
      toast.success("Email sent", `Sent to ${values.to}`);
      setComposerTemplate(null);
      setConfirmStep(false);
      setAttachments([]);
    } catch (err) {
      setConfirmStep(false);
      toast.error("Failed to send email", applyBackendFormErrors(err, form.setError));
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Email Templates</h1>
        <p className="mt-1 text-sm text-slate-600">
          Preview variable substitutions, copy to clipboard, or send directly with confirmation.
        </p>
      </div>

      <Card>
        <h2 className="text-sm font-semibold text-slate-900">Preview Variables</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            label="contactName"
            value={previewVars.contactName}
            onChange={(e) => setPreviewVars((v) => ({ ...v, contactName: e.target.value }))}
          />
          <Input
            label="partNumber"
            value={previewVars.partNumber}
            onChange={(e) => setPreviewVars((v) => ({ ...v, partNumber: e.target.value }))}
          />
          <Input
            label="nsn"
            value={previewVars.nsn}
            onChange={(e) => setPreviewVars((v) => ({ ...v, nsn: e.target.value }))}
          />
          <Input
            label="quantity"
            value={previewVars.quantity}
            onChange={(e) => setPreviewVars((v) => ({ ...v, quantity: e.target.value }))}
          />
        </div>
      </Card>

      {isLoading ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : isError ? (
        <ErrorState message={apiError?.message} onRetry={refetch} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-3">
          {templates.map((template) => {
            const previewSubject = interpolateTemplate(template.subject, previewVars);
            const previewBody = interpolateTemplate(template.body, previewVars);

            return (
              <Card key={template.id} className="flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-semibold text-slate-900">{template.name}</h3>
                    {template.isDefault && <Badge variant="info">Default</Badge>}
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3 text-xs">
                    <p className="font-semibold text-slate-800">{previewSubject}</p>
                    <p className="mt-2 whitespace-pre-wrap text-slate-700">{previewBody}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 border-t border-slate-100 pt-3">
                  <Button variant="outline" size="sm" onClick={() => handleCopy(template)}>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </Button>
                  <Button size="sm" onClick={() => openComposer(template)}>
                    <Send className="h-3.5 w-3.5" />
                    Send
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(composerTemplate)}
        onClose={() => {
          setComposerTemplate(null);
          setConfirmStep(false);
          setAttachments([]);
        }}
        title={composerTemplate ? `Send: ${composerTemplate.name}` : "Send email"}
        size="lg"
      >
        <form onSubmit={form.handleSubmit(handleConfirmSend)} className="space-y-4">
          <Select
            label="Website (which site are you sending for?)"
            value={selectedWebsiteId}
            onChange={(e) => setSelectedWebsiteId(e.target.value)}
            options={[
              { label: "All websites", value: "" },
              ...websites.map((w) => ({ label: w.domain, value: w.id })),
            ]}
          />

          <Input
            label="Recipient email"
            type="email"
            required
            placeholder="customer@example.com"
            error={form.formState.errors.to?.message}
            {...form.register("to")}
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="CC (optional)"
              placeholder="manager@company.com"
              {...form.register("cc")}
            />
            <Input
              label="BCC (optional)"
              placeholder="records@company.com"
              {...form.register("bcc")}
            />
          </div>

          <Input
            label="Subject"
            required
            error={form.formState.errors.subject?.message}
            {...form.register("subject")}
          />
          <Textarea
            label="Message body"
            required
            className="min-h-40"
            error={form.formState.errors.body?.message}
            {...form.register("body")}
          />

          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700">
                Attachments (PDF quotation, datasheet, etc. — max 5 MB)
              </span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
                <Paperclip className="h-3.5 w-3.5" />
                Attach file
                <input
                  type="file"
                  multiple
                  onChange={handleAttachFiles}
                  className="hidden"
                />
              </label>
            </div>
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {attachments.map((att, idx) => (
                  <span
                    key={`${att.filename}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"
                  >
                    <Paperclip className="h-3 w-3 text-slate-400" />
                    <span className="max-w-44 truncate">{att.filename}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${att.filename}`}
                      onClick={() =>
                        setAttachments((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-slate-400 hover:text-red-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {confirmStep && (
            <div
              role="status"
              className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
            >
              Confirm sending this email
              {selectedWebsite ? (
                <>
                  {" "}
                  for <strong>{selectedWebsite.domain}</strong>
                </>
              ) : null}{" "}
              to <strong>{form.getValues("to")}</strong>
              {attachments.length > 0
                ? ` with ${attachments.length} attachment${attachments.length === 1 ? "" : "s"}`
                : ""}
              . Click <strong>Confirm &amp; Send</strong> to dispatch.
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="outline"
              disabled={isSending}
              onClick={() => {
                if (confirmStep) {
                  setConfirmStep(false);
                } else {
                  setComposerTemplate(null);
                }
              }}
            >
              {confirmStep ? "Back to edit" : "Cancel"}
            </Button>
            <Button type="submit" loading={isSending} disabled={isSending}>
              <Send className="h-4 w-4" />
              {confirmStep ? "Confirm & Send" : "Review & Send"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
