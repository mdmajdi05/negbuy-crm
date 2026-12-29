"use client";

import { Shield } from "lucide-react";
import { useState } from "react";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useGetMeQuery } from "@/features/auth/authApi";
import {
  useGetPermissionMatrixQuery,
  useResetPermissionOverridesMutation,
  useSetFeatureOverrideMutation,
} from "@/features/extended/extendedApi";
import { isAdminLike, isSuperAdmin } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";

export default function FeatureAssignmentPage() {
  const { data: me } = useGetMeQuery();
  const toast = useToast();
  const admin = isAdminLike(me);
  const superAdmin = isSuperAdmin(me);

  const [targetType, setTargetType] = useState<"ROLE" | "USER">("ROLE");
  const [targetKey, setTargetKey] = useState("TEAM_LEADER");

  const { data } = useGetPermissionMatrixQuery(undefined, { skip: !admin });
  const [setOverride] = useSetFeatureOverrideMutation();
  const [resetOverrides] = useResetPermissionOverridesMutation();

  if (me && !admin) return <AccessDenied description="Only Admin and Super Admin can view Feature Assignment." />;

  const catalog = (data?.catalog ?? []) as Array<{ key: string; group: string; category: string; label: string }>;
  const defaults = (data?.defaults ?? {}) as Record<string, string[]>;
  const overrides = (data?.overrides ?? []) as Array<{ targetType: string; targetKey: string; featureKey: string; granted: boolean }>;
  const users = (data?.users ?? []) as Array<{ id: string; name: string; email: string; role: string }>;
  const history = (data?.history ?? []) as Array<Record<string, unknown>>;

  const baseRole = targetType === "ROLE" ? targetKey : (users.find((u) => u.id === targetKey)?.role ?? "MEMBER");
  const isGranted = (featureKey: string) => {
    const ov = overrides.find((o) => o.targetType === targetType && o.targetKey === targetKey && o.featureKey === featureKey);
    if (ov) return ov.granted;
    return (defaults[baseRole] ?? []).includes(featureKey);
  };

  const toggleFeature = async (featureKey: string, nextVal: boolean) => {
    try {
      await setOverride({ targetType, targetKey, featureKey, granted: nextVal }).unwrap();
      toast.success(`${featureKey} ${nextVal ? "granted" : "revoked"}`);
    } catch (err) {
      toast.error("Permission update denied", (err as { message?: string })?.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2"><Shield className="h-6 w-6 text-blue-700" /> Feature Assignment &amp; Permissions</h1>
          <p className="text-sm text-slate-600">Granular role defaults and user-specific overrides. Anti-escalation enforced on backend.</p>
        </div>
        {superAdmin && (
          <Button variant="outline" size="sm" onClick={async () => { await resetOverrides({ targetType, targetKey }); toast.success("Reset to role defaults"); }}>Reset to Defaults</Button>
        )}
      </div>

      <Card className="p-4 flex flex-wrap gap-3 items-center">
        <select value={targetType} onChange={(e) => { const next = e.target.value as "ROLE" | "USER"; setTargetType(next); setTargetKey(next === "ROLE" ? "TEAM_LEADER" : (users[0]?.id ?? "")); }} className="h-9 rounded-lg border bg-white px-3 text-sm">
          <option value="ROLE">Role Defaults</option>
          <option value="USER">Specific User Override</option>
        </select>
        {targetType === "ROLE" ? (
          <select value={targetKey} onChange={(e) => setTargetKey(e.target.value)} className="h-9 rounded-lg border bg-white px-3 text-sm">
            <option value="ADMIN">ADMIN</option>
            <option value="TEAM_LEADER">TEAM_LEADER</option>
            <option value="MEMBER">MEMBER</option>
          </select>
        ) : (
          <select value={targetKey} onChange={(e) => setTargetKey(e.target.value)} className="h-9 rounded-lg border bg-white px-3 text-sm">
            {users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.role}) — {u.email}</option>)}
          </select>
        )}
      </Card>

      <Card className="p-0 overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-600 uppercase"><tr><th className="px-4 py-3">Group</th><th className="px-4 py-3">Feature</th><th className="px-4 py-3">Category</th><th className="px-4 py-3">Key</th><th className="px-4 py-3">Status</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {catalog.map((f) => {
              const granted = isGranted(f.key);
              return (
                <tr key={f.key}>
                  <td className="px-4 py-2 font-semibold text-slate-700">{f.group}</td>
                  <td className="px-4 py-2">{f.label}</td>
                  <td className="px-4 py-2"><Badge variant="neutral">{f.category}</Badge></td>
                  <td className="px-4 py-2 font-mono text-slate-500">{f.key}</td>
                  <td className="px-4 py-2">
                    <button type="button" onClick={() => toggleFeature(f.key, !granted)} className={`rounded-full px-3 py-1 text-xs font-semibold cursor-pointer ${granted ? "bg-green-100 text-green-900" : "bg-slate-100 text-slate-600"}`}>
                      {granted ? "Granted" : "Denied"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <Card className="p-0 overflow-hidden">
        <div className="border-b bg-slate-50 px-4 py-3 text-sm font-semibold">Permission Change History</div>
        <div className="divide-y divide-slate-100 text-xs">
          {history.slice(0, 15).map((h, i) => (
            <div key={i} className="px-4 py-2 flex justify-between">
              <span><strong>{String(h.changedByName)}</strong> set <code className="font-mono">{String(h.featureKey)}</code> on {String(h.targetType)}:{String(h.targetKey)} → <strong>{String(h.newValue)}</strong></span>
              <span className="text-slate-500">{new Date(String(h.changedAt)).toLocaleString()}</span>
            </div>
          ))}
          {history.length === 0 && <p className="p-4 text-center text-slate-500">No overrides changed yet.</p>}
        </div>
      </Card>
    </div>
  );
}
