"use client";

import type { UseFormReturn } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import type { Website } from "@/types/api";

export const manualLeadSchema = z.object({
  websiteId: z.string().min(1, "Website is required"),
  department: z.enum(["SALES", "PURCHASE"]),
  source: z.enum(["PHONE", "IN_PERSON"]),
  contactName: z.string().min(2, "Contact name is required"),
  fromEmail: z.email("Valid email required"),
  contactPhone: z.string().optional(),
  companyName: z.string().optional(),
  subject: z.string().min(2, "Subject is required"),
  bodyText: z.string().min(2, "Notes / enquiry details are required"),
});

export type ManualLeadValues = z.infer<typeof manualLeadSchema>;

interface ManualLeadModalProps {
  open: boolean;
  onClose: () => void;
  form: UseFormReturn<ManualLeadValues>;
  websites: Website[];
  isSubmitting: boolean;
  onSubmit: (values: ManualLeadValues) => void;
}

export function ManualLeadModal({
  open,
  onClose,
  form,
  websites,
  isSubmitting,
  onSubmit,
}: ManualLeadModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add manual lead"
      description="Capture a lead that arrived by phone or in person."
      size="lg"
    >
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Select
            label="Website"
            required
            options={[
              { label: "Select website...", value: "" },
              ...websites.map((w) => ({ label: w.domain, value: w.id })),
            ]}
            error={form.formState.errors.websiteId?.message}
            {...form.register("websiteId")}
          />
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
          <Select
            label="Source"
            required
            options={[
              { label: "Phone call", value: "PHONE" },
              { label: "In person", value: "IN_PERSON" },
            ]}
            error={form.formState.errors.source?.message}
            {...form.register("source")}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Contact name"
            required
            error={form.formState.errors.contactName?.message}
            {...form.register("contactName")}
          />
          <Input
            label="Contact email"
            type="email"
            required
            error={form.formState.errors.fromEmail?.message}
            {...form.register("fromEmail")}
          />
          <Input
            label="Phone"
            type="tel"
            error={form.formState.errors.contactPhone?.message}
            {...form.register("contactPhone")}
          />
          <Input
            label="Company"
            error={form.formState.errors.companyName?.message}
            {...form.register("companyName")}
          />
        </div>

        <Input
          label="Subject / Part request"
          required
          error={form.formState.errors.subject?.message}
          {...form.register("subject")}
        />
        <Textarea
          label="Enquiry details"
          required
          error={form.formState.errors.bodyText?.message}
          {...form.register("bodyText")}
        />

        <div className="flex justify-end gap-3 pt-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={isSubmitting}>
            Save lead
          </Button>
        </div>
      </form>
    </Modal>
  );
}
