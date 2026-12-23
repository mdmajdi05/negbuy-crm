"use client";

import { Plus, Trash2 } from "lucide-react";
import { use, useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Skeleton } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { ErrorState } from "@/components/ui/States";
import { Textarea } from "@/components/ui/Textarea";
import { useGetMeQuery } from "@/features/auth/authApi";
import {
  useCreateMailboxMutation,
  useDeleteMailboxMutation,
  useGetContactsQuery,
  useGetMailboxesQuery,
  useSaveContactsMutation,
} from "@/features/cms/cmsApi";
import { can, isAdminLike } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";
import type { ApiError, Department, Mailbox } from "@/types/api";

export default function WebsiteContactsAndMailboxesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: websiteId } = use(params);
  const toast = useToast();
  const { data: me } = useGetMeQuery();

  const canManageMailboxes = isAdminLike(me) || can(me, "cms:mailboxes:write");

  const { data: contacts, isLoading, isError, error, refetch } = useGetContactsQuery(websiteId);
  const { data: mailboxes = [] } = useGetMailboxesQuery(websiteId);

  const [saveContacts, { isLoading: isSavingContacts }] = useSaveContactsMutation();
  const [createMailbox, { isLoading: isCreatingMailbox }] = useCreateMailboxMutation();
  const [deleteMailbox, { isLoading: isDeletingMailbox }] = useDeleteMailboxMutation();

  const [emailsText, setEmailsText] = useState("");
  const [phonesText, setPhonesText] = useState("");
  const [addressesText, setAddressesText] = useState("");
  const [socialLinks, setSocialLinks] = useState<Array<{ platform: string; url: string }>>([]);

  const [mailboxAddress, setMailboxAddress] = useState("");
  const [mailboxDepartment, setMailboxDepartment] = useState<Department>("SALES");
  const [deleteTarget, setDeleteTarget] = useState<Mailbox | null>(null);

  useEffect(() => {
    if (contacts) {
      setEmailsText(contacts.emails.join("\n"));
      setPhonesText(contacts.phoneNumbers.join("\n"));
      setAddressesText(contacts.addresses.join("\n"));
      setSocialLinks(contacts.socialLinks);
    }
  }, [contacts]);

  const handleSaveContacts = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await saveContacts({
        websiteId,
        emails: emailsText
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        phoneNumbers: phonesText
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        addresses: addressesText
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        socialLinks: socialLinks.filter((l) => l.platform.trim() && l.url.trim()),
      }).unwrap();
      toast.success("Contact details saved");
    } catch {
      toast.error("Failed to save contact details");
    }
  };

  const handleAddMailbox = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mailboxAddress.trim()) return;
    try {
      await createMailbox({
        websiteId,
        address: mailboxAddress.trim(),
        department: mailboxDepartment,
      }).unwrap();
      setMailboxAddress("");
      toast.success("Mailbox added");
    } catch {
      toast.error("Could not add mailbox");
    }
  };

  const handleDeleteMailbox = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMailbox({ websiteId, id: deleteTarget.id }).unwrap();
      toast.success("Mailbox removed");
      setDeleteTarget(null);
    } catch {
      toast.error("Could not remove mailbox");
    }
  };

  if (isLoading) return <Skeleton className="h-72 w-full" />;
  if (isError) return <ErrorState message={(error as ApiError)?.message} onRetry={refetch} />;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <h2 className="text-lg font-semibold text-slate-900">Social &amp; Contact Information</h2>
        <form onSubmit={handleSaveContacts} className="mt-4 space-y-4">
          <Textarea
            label="Public emails (one per line)"
            value={emailsText}
            onChange={(e) => setEmailsText(e.target.value)}
          />
          <Textarea
            label="Phone numbers (one per line)"
            value={phonesText}
            onChange={(e) => setPhonesText(e.target.value)}
          />
          <Textarea
            label="Addresses (one per line)"
            value={addressesText}
            onChange={(e) => setAddressesText(e.target.value)}
          />

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-800">Social links</span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSocialLinks((prev) => [...prev, { platform: "", url: "" }])}
              >
                <Plus className="h-3.5 w-3.5" />
                Add link
              </Button>
            </div>
            {socialLinks.map((item, idx) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: dynamic editable list
              <div key={idx} className="grid grid-cols-5 gap-2">
                <input
                  type="text"
                  placeholder="LinkedIn"
                  value={item.platform}
                  onChange={(e) =>
                    setSocialLinks((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, platform: e.target.value } : row)),
                    )
                  }
                  className="col-span-2 h-9 rounded-lg border border-slate-300 px-2.5 text-sm"
                />
                <input
                  type="url"
                  placeholder="https://..."
                  value={item.url}
                  onChange={(e) =>
                    setSocialLinks((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, url: e.target.value } : row)),
                    )
                  }
                  className="col-span-2 h-9 rounded-lg border border-slate-300 px-2.5 text-sm"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Remove social link"
                  onClick={() => setSocialLinks((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="h-4 w-4 text-red-700" />
                </Button>
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <Button type="submit" loading={isSavingContacts}>
              Save contacts
            </Button>
          </div>
        </form>
      </Card>

      <Card className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Inbound Mailboxes</h2>
          <p className="text-sm text-slate-600">
            Configure receiving addresses and their Sales or Purchase routing department.
          </p>
        </div>

        {canManageMailboxes && (
          <form onSubmit={handleAddMailbox} className="flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-44">
              <Input
                label="Receiving address"
                type="email"
                required
                placeholder="rfq@company.com"
                value={mailboxAddress}
                onChange={(e) => setMailboxAddress(e.target.value)}
              />
            </div>
            <div className="w-36">
              <Select
                label="Department"
                value={mailboxDepartment}
                onChange={(e) => setMailboxDepartment(e.target.value as Department)}
                options={[
                  { label: "Sales", value: "SALES" },
                  { label: "Purchase", value: "PURCHASE" },
                ]}
              />
            </div>
            <Button type="submit" loading={isCreatingMailbox}>
              Add
            </Button>
          </form>
        )}

        {mailboxes.length === 0 ? (
          <p className="text-sm text-slate-500">No mailboxes configured for this website.</p>
        ) : (
          <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200">
            {mailboxes.map((mb) => (
              <li key={mb.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <div>
                  <p className="font-medium text-slate-900">{mb.address}</p>
                  <Badge variant={mb.department === "SALES" ? "info" : "warning"}>
                    {mb.department}
                  </Badge>
                </div>
                {canManageMailboxes && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeleteTarget(mb)}
                    aria-label={`Delete mailbox ${mb.address}`}
                  >
                    <Trash2 className="h-4 w-4 text-red-700" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteMailbox}
        title="Delete mailbox?"
        message={`Stop ingesting emails for ${deleteTarget?.address ?? ""}?`}
        confirmLabel="Delete"
        loading={isDeletingMailbox}
      />
    </div>
  );
}
