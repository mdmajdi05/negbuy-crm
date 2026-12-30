"use client";

import { Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { useGetMeQuery } from "@/features/auth/authApi";
import { useGetWebsitesQuery } from "@/features/cms/cmsApi";
import {
  type LeadItem,
  useCreateLeadMutation,
  useDeleteLeadMutation,
  useGetLeadsQuery,
  useGetStatusesQuery,
  useUpdateLeadMutation,
} from "@/features/extended/extendedApi";
import { isSuperAdmin } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";

const SOURCE_TYPES = [
  "WEBSITE_FORM", "EMAIL_ENQUIRY", "MANUAL", "EXTERNAL_API", "CSV_IMPORT", "GOOGLE_ADS", "LINKEDIN", "REFERRAL", "OTHER",
];

function AllLeadsInner() {
  const { data: me } = useGetMeQuery();
  const searchParams = useSearchParams();
  const toast = useToast();
  const superAdmin = isSuperAdmin(me);

  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [sourceType, setSourceType] = useState(searchParams.get("sourceType") ?? "");
  const [websiteId, setWebsiteId] = useState("");
  const [utmCampaign, setUtmCampaign] = useState("");

  useEffect(() => {
    const param = searchParams.get("sourceType") ?? "";
    setSourceType(param);
  }, [searchParams]);
  const [addOpen, setAddOpen] = useState(false);
  const [selected, setSelected] = useState<LeadItem | null>(null);

  const [form, setForm] = useState({ name: "", email: "", phone: "", company: "", product: "", partNumber: "", quantity: "1", message: "", sourceType: "MANUAL", utmCampaign: "" });
  const [noteText, setNoteText] = useState("");
  const [statusReason, setStatusReason] = useState("");

  const { data, isLoading, refetch, isFetching } = useGetLeadsQuery({
    q: q || undefined,
    status: status || undefined,
    sourceType: sourceType || undefined,
    websiteId: websiteId || undefined,
    utmCampaign: utmCampaign || undefined,
  });
  const { data: statusesData } = useGetStatusesQuery({ entityType: "LEAD" });
  const { data: websitesData } = useGetWebsitesQuery({ page: 1 });

  const [createLead, { isLoading: creating }] = useCreateLeadMutation();
  const [updateLead, { isLoading: updating }] = useUpdateLeadMutation();
  const [deleteLead] = useDeleteLeadMutation();

  const statuses = statusesData?.items ?? [];
  const statusMap = new Map(statuses.map((s) => [s.code, s]));

  const renderStatusBadge = (code: string) => {
    const cfg = statusMap.get(code);
    if (!cfg) return <Badge variant="neutral">{code}</Badge>;
    return (
      <span
        className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold"
        style={{ backgroundColor: cfg.bgColor, color: cfg.textColor, borderColor: cfg.borderColor ?? cfg.bgColor }}
      >
        {cfg.label}
      </span>
    );
  };

  const handleCreate = async () => {
    if (!form.name.trim() || !form.email.trim()) {
      toast.error("Name and email are required");
      return;
    }
    try {
      await createLead({
        ...form,
        quantity: Number(form.quantity) || 1,
        utmCampaign: form.utmCampaign || undefined,
      }).unwrap();
      toast.success("Lead created");
      setAddOpen(false);
      setForm({ name: "", email: "", phone: "", company: "", product: "", partNumber: "", quantity: "1", message: "", sourceType: "MANUAL", utmCampaign: "" });
    } catch (err) {
      toast.error("Failed to create lead", (err as { message?: string })?.message);
    }
  };

  const handleStatusChange = async (leadId: string, nextStatus: string) => {
    try {
      const updated = await updateLead({ id: leadId, status: nextStatus, statusReason: statusReason || undefined }).unwrap();
      setSelected(updated);
      setStatusReason("");
      toast.success("Lead status updated");
    } catch (err) {
      toast.error("Update failed", (err as { message?: string })?.message);
    }
  };

  const handleAddNote = async () => {
    if (!selected || !noteText.trim()) return;
    try {
      const updated = await updateLead({ id: selected.id, note: noteText.trim() }).unwrap();
      setSelected(updated);
      setNoteText("");
      toast.success("Note added");
    } catch (err) {
      toast.error("Failed to add note", (err as { message?: string })?.message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Leads</h1>
          <p className="mt-1 text-sm text-slate-600">
            Active database engine: <Badge variant="info">{data?.engine ?? "mongodb"}</Badge> • Complete source, website, form, and UTM attribution.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a href={`/api/v1/leads/export?${new URLSearchParams({ ...(status ? { status } : {}), ...(sourceType ? { sourceType } : {}), ...(websiteId ? { websiteId } : {}) }).toString()}`} className="inline-flex h-8 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-100">
            Export CSV
          </a>
          <Link href="/crm/leads/integrations">
            <Button variant="outline" size="sm">API Integrations</Button>
          </Link>
          <Button variant="outline" size="sm" onClick={() => refetch()} loading={isFetching}>
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4" /> Add Lead
          </Button>
        </div>
      </div>

      <Card className="p-4 flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[200px]">
          <label className="mb-1 block text-xs font-semibold text-slate-600">Search</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email, company, part..." className="h-9 w-full rounded-lg border border-slate-300 pl-8 pr-3 text-sm" />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600">Status</label>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm">
            <option value="">All statuses</option>
            {statuses.map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600">Source</label>
          <select value={sourceType} onChange={(e) => setSourceType(e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm">
            <option value="">All sources</option>
            {SOURCE_TYPES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600">Website</label>
          <select value={websiteId} onChange={(e) => setWebsiteId(e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm">
            <option value="">All websites</option>
            {(websitesData?.items ?? []).map((w) => <option key={w.id} value={w.id}>{w.domain}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600">UTM Campaign</label>
          <input value={utmCampaign} onChange={(e) => setUtmCampaign(e.target.value)} placeholder="campaign" className="h-9 w-36 rounded-lg border border-slate-300 px-3 text-sm" />
        </div>
      </Card>

      <Card className="p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-3">Lead</th>
                <th className="px-4 py-3">Product / Part</th>
                <th className="px-4 py-3">Source / Website</th>
                <th className="px-4 py-3">Campaign (UTM)</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Submitted</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading && <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">Loading leads…</td></tr>}
              {!isLoading && (data?.items ?? []).length === 0 && (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-500">No leads found. Create one manually or connect a website form in API Integrations.</td></tr>
              )}
              {(data?.items ?? []).map((lead) => (
                <tr key={lead.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">{lead.name} {lead.isDuplicate && <Badge variant="warning">Dup</Badge>}</p>
                    <p className="text-slate-600 font-mono">{lead.email}</p>
                    {lead.company && <p className="text-[11px] text-slate-500">{lead.company}</p>}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{lead.product || "—"} {lead.partNumber ? `(${lead.partNumber})` : ""}</td>
                  <td className="px-4 py-3">
                    <Badge variant="neutral">{lead.sourceType}</Badge>
                    {lead.websiteDomain && <p className="mt-0.5 font-mono text-[11px] text-slate-600">{lead.websiteDomain}{lead.formName ? ` • ${lead.formName}` : ""}</p>}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{lead.utmCampaign || lead.utmSource || "—"}</td>
                  <td className="px-4 py-3">{renderStatusBadge(lead.status)}</td>
                  <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{new Date(lead.submittedAt).toLocaleString()}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="outline" onClick={() => setSelected(lead)}>Open</Button>
                      {superAdmin && (
                        <Button size="sm" variant="ghost" onClick={async () => { await deleteLead(lead.id); toast.success("Lead deleted"); }}>
                          <Trash2 className="h-3.5 w-3.5 text-red-700" />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Manual Lead" footer={<><Button variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button><Button onClick={handleCreate} loading={creating}>Save Lead</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2 text-sm">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Full Name *" className="h-10 rounded-lg border border-slate-300 px-3" />
          <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Email *" className="h-10 rounded-lg border border-slate-300 px-3" />
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Phone" className="h-10 rounded-lg border border-slate-300 px-3" />
          <input value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} placeholder="Company" className="h-10 rounded-lg border border-slate-300 px-3" />
          <input value={form.product} onChange={(e) => setForm({ ...form, product: e.target.value })} placeholder="Product" className="h-10 rounded-lg border border-slate-300 px-3" />
          <input value={form.partNumber} onChange={(e) => setForm({ ...form, partNumber: e.target.value })} placeholder="Part Number" className="h-10 rounded-lg border border-slate-300 px-3" />
          <select value={form.sourceType} onChange={(e) => setForm({ ...form, sourceType: e.target.value })} className="h-10 rounded-lg border border-slate-300 bg-white px-3">
            {SOURCE_TYPES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <input value={form.utmCampaign} onChange={(e) => setForm({ ...form, utmCampaign: e.target.value })} placeholder="UTM Campaign (optional)" className="h-10 rounded-lg border border-slate-300 px-3" />
          <textarea value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="Message" rows={3} className="sm:col-span-2 rounded-lg border border-slate-300 p-3" />
        </div>
      </Modal>

      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title={selected?.name ?? "Lead Detail"} size="lg">
        {selected && (
          <div className="space-y-4 text-xs">
            <div className="grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-2">
              <p><strong>Email:</strong> {selected.email}</p>
              <p><strong>Phone:</strong> {selected.phone || "—"}</p>
              <p><strong>Company:</strong> {selected.company || "—"}</p>
              <p><strong>Source:</strong> {selected.sourceType}</p>
              <p><strong>Website:</strong> {selected.websiteDomain || "—"}</p>
              <p><strong>Form:</strong> {selected.formName || "—"}</p>
              <p><strong>UTM Source/Medium:</strong> {selected.utmSource || "—"} / {selected.utmMedium || "—"}</p>
              <p><strong>UTM Campaign:</strong> {selected.utmCampaign || "—"}</p>
              <p className="sm:col-span-2"><strong>Landing Page:</strong> {selected.landingPageUrl || "—"}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select value={selected.status} disabled={updating} onChange={(e) => handleStatusChange(selected.id, e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm">
                {statuses.map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}
              </select>
              <input value={statusReason} onChange={(e) => setStatusReason(e.target.value)} placeholder="Optional status change reason" className="h-9 flex-1 rounded-lg border border-slate-300 px-3" />
            </div>
            {selected.message && <div className="rounded-lg border border-slate-200 p-3 text-sm whitespace-pre-wrap">{selected.message}</div>}
            <div className="space-y-2">
              <p className="font-semibold text-slate-800">Internal Notes</p>
              <div className="flex gap-2">
                <input value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Add internal note..." className="h-9 flex-1 rounded-lg border border-slate-300 px-3" />
                <Button size="sm" onClick={handleAddNote} loading={updating}>Add</Button>
              </div>
              {selected.notes.map((n, i) => (
                <div key={i} className="rounded-lg bg-slate-50 p-2"><strong>{n.authorName}:</strong> {n.text} <span className="text-slate-400">({new Date(n.createdAt).toLocaleString()})</span></div>
              ))}
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-slate-800">Status History</p>
              {selected.statusHistory.map((h, i) => (
                <p key={i} className="text-slate-600">{new Date(h.changedAt).toLocaleString()} — {h.previousStatus ?? "∅"} → <strong>{h.newStatus}</strong> by {h.changedByName} ({h.source}){h.reason ? `: ${h.reason}` : ""}</p>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default function AllLeadsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading leads…</div>}>
      <AllLeadsInner />
    </Suspense>
  );
}
