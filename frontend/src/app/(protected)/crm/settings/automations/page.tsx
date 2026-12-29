"use client";

import { Plus, Zap } from "lucide-react";
import { useState } from "react";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { useGetMeQuery } from "@/features/auth/authApi";
import {
  useCreateAutomationMutation,
  useGetAutomationsQuery,
  useToggleAutomationMutation,
} from "@/features/extended/extendedApi";
import { isAdminLike } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";

export default function AutomationsPage() {
  const { data: me } = useGetMeQuery();
  const toast = useToast();
  const admin = isAdminLike(me);

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState("NEW_WEBSITE_LEAD");
  const [notifyRole, setNotifyRole] = useState("ADMIN");
  const [setPriority, setSetPriority] = useState("");

  const { data } = useGetAutomationsQuery(undefined, { skip: !admin });
  const [createRule] = useCreateAutomationMutation();
  const [toggleRule] = useToggleAutomationMutation();

  if (me && !admin) return <AccessDenied description="Only Admin and Super Admin can manage automation rules." />;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2"><Zap className="h-6 w-6 text-blue-700" /> Automation Rules</h1>
          <p className="text-sm text-slate-600">Configurable lead &amp; email triggers with full execution audit logs.</p>
        </div>
        <Button size="sm" onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> New Rule</Button>
      </div>

      <Card className="p-0 overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-600 uppercase"><tr><th className="px-4 py-3">Rule</th><th className="px-4 py-3">Trigger</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Action</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {(data?.rules ?? []).map((r) => (
              <tr key={String(r._id)}>
                <td className="px-4 py-3 font-semibold">{String(r.name)}</td>
                <td className="px-4 py-3 font-mono">{String(r.trigger)}</td>
                <td className="px-4 py-3"><Badge variant={r.isActive ? "success" : "neutral"}>{r.isActive ? "Active" : "Paused"}</Badge></td>
                <td className="px-4 py-3"><Button size="sm" variant="outline" onClick={async () => { await toggleRule({ id: String(r._id), isActive: !r.isActive }); toast.success("Updated"); }}>{r.isActive ? "Pause" : "Enable"}</Button></td>
              </tr>
            ))}
            {(data?.rules ?? []).length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500">No automation rules configured.</td></tr>}
          </tbody>
        </table>
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title="Create Automation Rule" footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={async () => { if (!name.trim()) return; await createRule({ name, trigger, actions: { notifyRole, setPriority } }); setOpen(false); setName(""); toast.success("Rule created"); }}>Create</Button></>}>
        <div className="space-y-3 text-sm">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Rule name" className="h-10 w-full rounded-lg border px-3" />
          <select value={trigger} onChange={(e) => setTrigger(e.target.value)} className="h-10 w-full rounded-lg border bg-white px-3">
            <option value="NEW_WEBSITE_LEAD">New Website Lead</option>
            <option value="NEW_LEAD">New Lead (Any)</option>
            <option value="LEAD_STATUS_CHANGED">Lead Status Changed</option>
            <option value="NEW_EMAIL">New Email</option>
          </select>
          <select value={notifyRole} onChange={(e) => setNotifyRole(e.target.value)} className="h-10 w-full rounded-lg border bg-white px-3">
            <option value="ADMIN">Notify: ADMIN</option>
            <option value="TEAM_LEADER">Notify: TEAM_LEADER</option>
            <option value="SUPER_ADMIN">Notify: SUPER_ADMIN</option>
          </select>
          <select value={setPriority} onChange={(e) => setSetPriority(e.target.value)} className="h-10 w-full rounded-lg border bg-white px-3">
            <option value="">Keep Priority</option>
            <option value="HIGH">Set Priority: HIGH</option>
            <option value="URGENT">Set Priority: URGENT</option>
          </select>
        </div>
      </Modal>
    </div>
  );
}
