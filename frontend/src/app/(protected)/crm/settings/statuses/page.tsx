"use client";

import { Palette, Plus, RotateCcw } from "lucide-react";
import { useState } from "react";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { useGetMeQuery } from "@/features/auth/authApi";
import {
  type StatusConfigItem,
  useCreateStatusMutation,
  useGetStatusesQuery,
  usePreviewRetireStatusMutation,
  useResetStatusColorsMutation,
  useRetireStatusMutation,
  useUpdateStatusMutation,
} from "@/features/extended/extendedApi";
import { isAdminLike } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";

const PRESETS = [
  { name: "Amber", bg: "#FEF3C7", text: "#92400E", border: "#FCD34D" },
  { name: "Blue", bg: "#DBEAFE", text: "#1E40AF", border: "#93C5FD" },
  { name: "Purple", bg: "#F3E8FF", text: "#6B21A8", border: "#D8B4FE" },
  { name: "Green", bg: "#DCFCE7", text: "#166534", border: "#86EFAC" },
  { name: "Deep Red", bg: "#7F1D1D", text: "#FFFFFF", border: "#450A0A" },
  { name: "Red", bg: "#FEE2E2", text: "#991B1B", border: "#FCA5A5" },
  { name: "Slate", bg: "#F1F5F9", text: "#334155", border: "#CBD5E1" },
];

export default function StatusManagementPage() {
  const { data: me } = useGetMeQuery();
  const toast = useToast();
  const admin = isAdminLike(me);

  const [tab, setTab] = useState<"LEAD" | "EMAIL_WORKFLOW">("LEAD");
  const [editTarget, setEditTarget] = useState<StatusConfigItem | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [retireTarget, setRetireTarget] = useState<{ status: StatusConfigItem; affectedCount: number } | null>(null);
  const [replacementCode, setReplacementCode] = useState("");
  const [retireReason, setRetireReason] = useState("");

  const [form, setForm] = useState({ code: "", label: "", description: "", bgColor: "#DBEAFE", textColor: "#1E40AF", borderColor: "#93C5FD", order: 20, isTerminal: false });

  const { data } = useGetStatusesQuery({ entityType: tab }, { skip: !admin });
  const [createStatus] = useCreateStatusMutation();
  const [updateStatus] = useUpdateStatusMutation();
  const [resetColors] = useResetStatusColorsMutation();
  const [previewRetire] = usePreviewRetireStatusMutation();
  const [retireStatus, { isLoading: retiring }] = useRetireStatusMutation();

  if (me && !admin) return <AccessDenied description="Only Admin and Super Admin can configure statuses and colors." />;

  const items = data?.items ?? [];

  const openEdit = (s: StatusConfigItem) => {
    setEditTarget(s);
    setForm({
      code: s.code,
      label: s.label,
      description: s.description ?? "",
      bgColor: s.bgColor,
      textColor: s.textColor,
      borderColor: s.borderColor ?? "#CBD5E1",
      order: s.order,
      isTerminal: s.isTerminal,
    });
  };

  const handleSave = async () => {
    try {
      if (editTarget) {
        await updateStatus({ id: editTarget._id, label: form.label, description: form.description, bgColor: form.bgColor, textColor: form.textColor, borderColor: form.borderColor, order: form.order, isTerminal: form.isTerminal }).unwrap();
        toast.success("Status updated");
        setEditTarget(null);
      } else {
        await createStatus({ ...form, entityType: tab }).unwrap();
        toast.success("Status created");
        setAddOpen(false);
      }
    } catch (err) {
      toast.error("Save failed", (err as { message?: string })?.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2"><Palette className="h-6 w-6 text-blue-700" /> Status &amp; Color Management</h1>
          <p className="text-sm text-slate-600">Business workflow statuses remain strictly separate from technical delivery states (queued, delivered, bounced).</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={async () => { await resetColors({ entityType: tab }); toast.success("Colors reset to defaults"); }}><RotateCcw className="h-4 w-4" /> Reset Colors</Button>
          <Button size="sm" onClick={() => { setEditTarget(null); setForm({ code: "", label: "", description: "", bgColor: "#DBEAFE", textColor: "#1E40AF", borderColor: "#93C5FD", order: items.length + 1, isTerminal: false }); setAddOpen(true); }}><Plus className="h-4 w-4" /> Add Status</Button>
        </div>
      </div>

      <div className="flex gap-2">
        <button type="button" onClick={() => setTab("LEAD")} className={`rounded-lg px-4 py-2 text-sm font-medium cursor-pointer ${tab === "LEAD" ? "bg-blue-700 text-white" : "bg-slate-100 text-slate-700"}`}>Lead Statuses</button>
        <button type="button" onClick={() => setTab("EMAIL_WORKFLOW")} className={`rounded-lg px-4 py-2 text-sm font-medium cursor-pointer ${tab === "EMAIL_WORKFLOW" ? "bg-blue-700 text-white" : "bg-slate-100 text-slate-700"}`}>Email Workflow Statuses</button>
      </div>

      <Card className="p-0 overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-600 uppercase"><tr><th className="px-4 py-3">Order</th><th className="px-4 py-3">Preview</th><th className="px-4 py-3">Code</th><th className="px-4 py-3">Flags</th><th className="px-4 py-3">Colors</th><th className="px-4 py-3">Action</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((s) => (
              <tr key={s._id}>
                <td className="px-4 py-3">{s.order}</td>
                <td className="px-4 py-3">
                  <span className="inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold" style={{ backgroundColor: s.bgColor, color: s.textColor, borderColor: s.borderColor ?? s.bgColor }}>{s.label}</span>
                </td>
                <td className="px-4 py-3 font-mono">{s.code}</td>
                <td className="px-4 py-3 space-x-1">
                  {s.isDefault && <Badge variant="info">Default</Badge>}
                  {s.isTerminal && <Badge variant="neutral">Terminal</Badge>}
                  {!s.isActive && <Badge variant="danger">Disabled</Badge>}
                </td>
                <td className="px-4 py-3 font-mono text-[11px]">{s.bgColor} / {s.textColor}</td>
                <td className="px-4 py-3 flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => openEdit(s)}>Edit</Button>
                  {s.isActive ? (
                    <Button size="sm" variant="outline" onClick={async () => {
                      const prev = await previewRetire(s._id).unwrap();
                      const fallback = items.find((x) => x.isActive && x.code !== s.code)?.code ?? "";
                      setReplacementCode(fallback);
                      setRetireReason("");
                      setRetireTarget({ status: s, affectedCount: prev.affectedCount });
                    }}>Retire</Button>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={async () => { await updateStatus({ id: s._id, isActive: true }); toast.success("Enabled"); }}>Enable</Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Modal open={addOpen || Boolean(editTarget)} onClose={() => { setAddOpen(false); setEditTarget(null); }} title={editTarget ? `Edit ${editTarget.label}` : `Add ${tab} Status`} footer={<><Button variant="outline" onClick={() => { setAddOpen(false); setEditTarget(null); }}>Cancel</Button><Button onClick={handleSave}>Save</Button></>}>
        <div className="space-y-3 text-sm">
          {!editTarget && <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_") })} placeholder="STATUS_CODE" className="h-10 w-full rounded-lg border px-3 font-mono" />}
          <input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Display label" className="h-10 w-full rounded-lg border px-3" />
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button key={p.name} type="button" onClick={() => setForm({ ...form, bgColor: p.bg, textColor: p.text, borderColor: p.border })} className="rounded-full border px-2.5 py-0.5 text-xs font-semibold cursor-pointer" style={{ backgroundColor: p.bg, color: p.text, borderColor: p.border }}>{p.name}</button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <label>Background <input type="color" value={form.bgColor} onChange={(e) => setForm({ ...form, bgColor: e.target.value })} className="mt-1 h-9 w-full rounded border" /><input value={form.bgColor} onChange={(e) => setForm({ ...form, bgColor: e.target.value })} className="mt-1 h-8 w-full rounded border px-2 font-mono" /></label>
            <label>Text <input type="color" value={form.textColor} onChange={(e) => setForm({ ...form, textColor: e.target.value })} className="mt-1 h-9 w-full rounded border" /><input value={form.textColor} onChange={(e) => setForm({ ...form, textColor: e.target.value })} className="mt-1 h-8 w-full rounded border px-2 font-mono" /></label>
            <label>Border <input type="color" value={form.borderColor} onChange={(e) => setForm({ ...form, borderColor: e.target.value })} className="mt-1 h-9 w-full rounded border" /><input value={form.borderColor} onChange={(e) => setForm({ ...form, borderColor: e.target.value })} className="mt-1 h-8 w-full rounded border px-2 font-mono" /></label>
          </div>
          <div className="rounded-lg bg-slate-50 p-3 text-center">
            <span className="inline-flex rounded-full border px-3 py-1 text-sm font-semibold" style={{ backgroundColor: form.bgColor, color: form.textColor, borderColor: form.borderColor }}>{form.label || "Live Preview"}</span>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(retireTarget)} onClose={() => setRetireTarget(null)} title={`Retire & Reassign "${retireTarget?.status.label ?? ""}"`} footer={<><Button variant="outline" onClick={() => setRetireTarget(null)}>Cancel</Button><Button variant="danger" loading={retiring} disabled={!replacementCode} onClick={async () => {
        if (!retireTarget) return;
        try {
          const res = await retireStatus({ id: retireTarget.status._id, replacementCode, reason: retireReason || undefined }).unwrap();
          toast.success("Status retired safely", `${res.reassignedCount} record(s) moved to ${res.replacementCode}. History preserved.`);
          setRetireTarget(null);
        } catch (err) {
          toast.error("Retire failed", (err as { message?: string })?.message);
        }
      }}>Confirm Retire &amp; Reassign</Button></>}>
        {retireTarget && (
          <div className="space-y-3 text-sm">
            <p><strong>{retireTarget.affectedCount}</strong> existing record(s) currently use <code className="font-mono">{retireTarget.status.code}</code>.</p>
            <p className="text-xs text-slate-600">Select an active replacement status. All historical status changes are preserved permanently.</p>
            <select value={replacementCode} onChange={(e) => setReplacementCode(e.target.value)} className="h-10 w-full rounded-lg border bg-white px-3">
              {items.filter((x) => x.isActive && x.code !== retireTarget.status.code).map((x) => <option key={x.code} value={x.code}>{x.label} ({x.code})</option>)}
            </select>
            <input value={retireReason} onChange={(e) => setRetireReason(e.target.value)} placeholder="Optional reason for audit log" className="h-10 w-full rounded-lg border px-3" />
          </div>
        )}
      </Modal>
    </div>
  );
}
