"use client";

import { Database, RefreshCw } from "lucide-react";
import { useState } from "react";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useGetMeQuery } from "@/features/auth/authApi";
import {
  useApplyPgMigrationsMutation,
  useConnectPostgresMutation,
  useDisconnectPostgresMutation,
  useExecuteDbMigrationMutation,
  useGetDbOverviewQuery,
  useGetMigrationHistoryQuery,
  usePreviewDbMigrationMutation,
  useReconnectPostgresMutation,
  useRollbackDbMigrationMutation,
  useTestMongoMutation,
  useTestPostgresMutation,
} from "@/features/extended/extendedApi";
import { isSuperAdmin } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";

export default function DatabaseManagementPage() {
  const { data: me } = useGetMeQuery();
  const toast = useToast();
  const superAdmin = isSuperAdmin(me);

  const { data: overview, refetch } = useGetDbOverviewQuery(undefined, { skip: !superAdmin });
  const { data: history } = useGetMigrationHistoryQuery(undefined, { skip: !superAdmin });

  const [pgForm, setPgForm] = useState({ host: "127.0.0.1", port: "5432", database: "erp_crm", user: "", password: "", sslMode: "disable", poolMax: "10", poolMin: "0" });
  const [previewData, setPreviewData] = useState<Record<string, unknown> | null>(null);
  const [confirmText, setConfirmText] = useState("");

  const [testMongo, { isLoading: testingMongo }] = useTestMongoMutation();
  const [testPg, { isLoading: testingPg }] = useTestPostgresMutation();
  const [connectPg, { isLoading: connectingPg }] = useConnectPostgresMutation();
  const [reconnectPg] = useReconnectPostgresMutation();
  const [disconnectPg] = useDisconnectPostgresMutation();
  const [applyMigrations, { isLoading: migratingSchema }] = useApplyPgMigrationsMutation();
  const [previewMig, { isLoading: previewing }] = usePreviewDbMigrationMutation();
  const [execMig, { isLoading: executing }] = useExecuteDbMigrationMutation();
  const [rollbackMig] = useRollbackDbMigrationMutation();

  if (me && !superAdmin) return <AccessDenied description="Database Management and credentials are restricted to SUPER_ADMIN only." />;

  const mongo = (overview?.mongodb ?? {}) as Record<string, unknown>;
  const pg = (overview?.postgresql ?? {}) as Record<string, unknown>;
  const modules = (overview?.modules ?? []) as Array<Record<string, unknown>>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2"><Database className="h-6 w-6 text-blue-700" /> Database Management</h1>
          <p className="text-sm text-slate-600">Simultaneous MongoDB + PostgreSQL management with encrypted server-side credentials and safe module migrations.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()}><RefreshCw className="h-4 w-4" /> Refresh</Button>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">MongoDB (Control Plane)</h2>
            <Badge variant={mongo.connected ? "success" : "danger"}>{String(mongo.state ?? "unknown")}</Badge>
          </div>
          <div className="grid gap-2 text-xs text-slate-700 sm:grid-cols-2">
            <p><strong>Database:</strong> {String(mongo.databaseName ?? "—")}</p>
            <p><strong>Latency:</strong> {mongo.latencyMs != null ? `${mongo.latencyMs} ms` : "—"}</p>
            <p><strong>Collections:</strong> {String(mongo.collectionsCount ?? "—")}</p>
            <p><strong>Role:</strong> {String(mongo.role ?? "primary")}</p>
          </div>
          <p className="font-mono text-[11px] text-slate-500 break-all">{String(mongo.maskedUri ?? "")}</p>
          <Button size="sm" variant="outline" loading={testingMongo} onClick={async () => { const r = await testMongo().unwrap(); r.ok ? toast.success(`MongoDB OK (${r.latencyMs}ms)`) : toast.error("MongoDB failed", r.error); }}>Test Connection</Button>
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">PostgreSQL</h2>
            <Badge variant={pg.connected ? "success" : "warning"}>{String(pg.state ?? "disconnected")}</Badge>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 text-xs">
            <input value={pgForm.host} onChange={(e) => setPgForm({ ...pgForm, host: e.target.value })} placeholder="Host" className="h-9 rounded-lg border px-2.5" />
            <input value={pgForm.port} onChange={(e) => setPgForm({ ...pgForm, port: e.target.value })} placeholder="Port" className="h-9 rounded-lg border px-2.5" />
            <input value={pgForm.database} onChange={(e) => setPgForm({ ...pgForm, database: e.target.value })} placeholder="Database" className="h-9 rounded-lg border px-2.5" />
            <input value={pgForm.user} onChange={(e) => setPgForm({ ...pgForm, user: e.target.value })} placeholder="Username" className="h-9 rounded-lg border px-2.5" />
            <input type="password" value={pgForm.password} onChange={(e) => setPgForm({ ...pgForm, password: e.target.value })} placeholder="Password (encrypted on server)" className="h-9 rounded-lg border px-2.5" />
            <select value={pgForm.sslMode} onChange={(e) => setPgForm({ ...pgForm, sslMode: e.target.value })} className="h-9 rounded-lg border bg-white px-2.5">
              <option value="require">SSL: require</option>
              <option value="no-verify">SSL: no-verify</option>
              <option value="disable">SSL: disable</option>
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" loading={testingPg} onClick={async () => { try { const r = await testPg(pgForm).unwrap(); r.ok ? toast.success(`PostgreSQL OK (${r.latencyMs}ms)`) : toast.error("Failed", r.error); } catch (err) { toast.error("Test failed", (err as { message?: string })?.message); } }}>Test</Button>
            <Button size="sm" loading={connectingPg} onClick={async () => { try { await connectPg(pgForm).unwrap(); toast.success("PostgreSQL connected & saved encrypted"); setPgForm({ ...pgForm, password: "" }); } catch (err) { toast.error("Connect failed", (err as { message?: string })?.message); } }}>Save &amp; Connect</Button>
            <Button size="sm" variant="outline" onClick={async () => { try { await reconnectPg().unwrap(); toast.success("Reconnected"); } catch (err) { toast.error("Reconnect failed", (err as { message?: string })?.message); } }}>Reconnect</Button>
            <Button size="sm" variant="outline" onClick={async () => { await disconnectPg(); toast.info("Disconnected"); }}>Disconnect</Button>
            <Button size="sm" variant="outline" loading={migratingSchema} onClick={async () => { try { const r = await applyMigrations().unwrap(); toast.success("Migrations applied", r.applied.join(", ")); } catch (err) { toast.error("Migration failed", (err as { message?: string })?.message); } }}>Run SQL Migrations</Button>
          </div>
        </Card>
      </div>

      <Card className="p-0 overflow-hidden">
        <div className="border-b bg-slate-50 px-5 py-3 text-sm font-bold">Module Database Mapping</div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase"><tr><th className="px-4 py-2">Module</th><th className="px-4 py-2">Current DB</th><th className="px-4 py-2">Migration Status</th><th className="px-4 py-2">Switch</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {modules.map((m) => {
                const activeDb = String(m.activeDb);
                const targetDb = activeDb === "mongodb" ? "postgresql" : "mongodb";
                return (
                  <tr key={String(m.key)}>
                    <td className="px-4 py-3"><p className="font-semibold text-slate-900">{String(m.label)}</p><p className="text-[11px] text-slate-500">{String(m.description)}</p></td>
                    <td className="px-4 py-3"><Badge variant="info">{activeDb}</Badge></td>
                    <td className="px-4 py-3"><Badge variant="neutral">{String(m.migrationStatus)}</Badge></td>
                    <td className="px-4 py-3">
                      {m.switchable ? (
                        <Button size="sm" variant="outline" loading={previewing} onClick={async () => { try { const p = await previewMig({ moduleKey: String(m.key), targetDb }).unwrap(); setPreviewData(p); setConfirmText(""); } catch (err) { toast.error("Cannot preview", (err as { message?: string })?.message); } }}>
                          Preview → {targetDb}
                        </Button>
                      ) : (
                        <span className="text-[11px] text-slate-500">{String(m.lockReason ?? "Locked")}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {previewData && (
        <Card className="border-amber-300 bg-amber-50 space-y-3 text-sm">
          <p className="font-bold">Migration Preview: {String(previewData.label)} ({String(previewData.sourceDb)} → {String(previewData.targetDb)})</p>
          <p className="text-xs">Estimated source records: <strong>{String(previewData.estimatedRecords)}</strong> • Existing target records: <strong>{String(previewData.existingTargetRecords)}</strong></p>
          <p className="text-xs text-amber-900">{String(previewData.warning)}</p>
          <div className="flex flex-wrap items-center gap-2">
            <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="Type MIGRATE_MODULE" className="h-9 rounded-lg border bg-white px-3 text-sm font-mono" />
            <Button size="sm" loading={executing} disabled={confirmText !== "MIGRATE_MODULE"} onClick={async () => { try { await execMig({ moduleKey: String(previewData.moduleKey), targetDb: previewData.targetDb as "mongodb" | "postgresql", confirm: "MIGRATE_MODULE" }).unwrap(); toast.success("Migration verified & cutover complete"); setPreviewData(null); } catch (err) { toast.error("Migration failed", (err as { message?: string })?.message); } }}>Execute Migration</Button>
            <Button size="sm" variant="ghost" onClick={() => setPreviewData(null)}>Cancel</Button>
          </div>
        </Card>
      )}

      <Card className="p-0 overflow-hidden">
        <div className="border-b bg-slate-50 px-5 py-3 text-sm font-bold">Migration History</div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase"><tr><th className="px-4 py-2">Module</th><th className="px-4 py-2">Direction</th><th className="px-4 py-2">Counts</th><th className="px-4 py-2">Status</th><th className="px-4 py-2">Action</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {(history?.items ?? []).map((h) => (
                <tr key={String(h._id)}>
                  <td className="px-4 py-2 font-semibold">{String(h.moduleKey)}</td>
                  <td className="px-4 py-2">{String(h.sourceDb)} → {String(h.targetDb)}</td>
                  <td className="px-4 py-2">Migrated: {String(h.migratedCount)} / Source: {String(h.sourceCount)}</td>
                  <td className="px-4 py-2"><Badge variant={h.status === "verified" ? "success" : h.status === "failed" ? "danger" : "warning"}>{String(h.status)}</Badge></td>
                  <td className="px-4 py-2">{h.status === "verified" && <Button size="sm" variant="outline" onClick={async () => { await rollbackMig(String(h._id)); toast.success("Rolled back"); }}>Rollback</Button>}</td>
                </tr>
              ))}
              {(history?.items ?? []).length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">No migrations run yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
