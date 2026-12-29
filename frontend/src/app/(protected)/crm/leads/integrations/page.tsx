"use client";

import { Copy, Plus, RefreshCw } from "lucide-react";
import { useState } from "react";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { useGetMeQuery } from "@/features/auth/authApi";
import { useGetWebsitesQuery } from "@/features/cms/cmsApi";
import {
  type LeadFormField,
  type LeadIntegrationItem,
  useCreateLeadIntegrationMutation,
  useGetLeadIntegrationsQuery,
  useRegenerateLeadKeyMutation,
  useUpdateLeadIntegrationMutation,
} from "@/features/extended/extendedApi";
import { isAdminLike } from "@/lib/permissions";
import { useToast } from "@/lib/useToast";

const DEFAULT_FIELDS: LeadFormField[] = [
  { label: "Full Name", name: "name", type: "text", required: true, placeholder: "John Smith", maxLength: 150, displayOrder: 0, mapTo: "name" },
  { label: "Email", name: "email", type: "email", required: true, placeholder: "john@example.com", maxLength: 200, displayOrder: 1, mapTo: "email" },
  { label: "Phone", name: "phone", type: "phone", required: false, placeholder: "+1234567890", maxLength: 50, displayOrder: 2, mapTo: "phone" },
  { label: "Company", name: "company", type: "text", required: false, placeholder: "Example Industries", maxLength: 200, displayOrder: 3, mapTo: "company" },
  { label: "Product / Part", name: "product", type: "text", required: false, placeholder: "PLC Module", maxLength: 200, displayOrder: 4, mapTo: "product" },
  { label: "Message", name: "message", type: "textarea", required: true, placeholder: "Please send your quotation.", maxLength: 5000, displayOrder: 5, mapTo: "message" },
];

export default function LeadIntegrationsPage() {
  const { data: me } = useGetMeQuery();
  const toast = useToast();
  const admin = isAdminLike(me);

  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<LeadIntegrationItem | null>(null);
  const [snippetTab, setSnippetTab] = useState<"htmlForm" | "jsFetch" | "phpExample" | "nextjsExample" | "wordpressGuidance" | "jsonExample">("htmlForm");

  const [websiteId, setWebsiteId] = useState("");
  const [formName, setFormName] = useState("");
  const [integrationMode, setIntegrationMode] = useState<"browser" | "server">("browser");
  const [allowedOrigins, setAllowedOrigins] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [fields, setFields] = useState<LeadFormField[]>(DEFAULT_FIELDS);
  const [oneTimeSecret, setOneTimeSecret] = useState<string | null>(null);

  const { data: websitesData } = useGetWebsitesQuery({ page: 1 }, { skip: !admin });
  const { data, isLoading, refetch } = useGetLeadIntegrationsQuery(undefined, { skip: !admin });
  const [createInt, { isLoading: creating }] = useCreateLeadIntegrationMutation();
  const [updateInt] = useUpdateLeadIntegrationMutation();
  const [regenKey] = useRegenerateLeadKeyMutation();

  if (me && !admin) return <AccessDenied description="Only Admin and Super Admin can manage Lead API Integrations." />;

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    toast.success("Copied to clipboard");
  };

  const addField = () => {
    setFields((prev) => [
      ...prev,
      { label: "Custom Field", name: `field_${prev.length + 1}`, type: "text", required: false, maxLength: 500, displayOrder: prev.length, mapTo: "customFields" },
    ]);
  };

  const handleCreate = async () => {
    const siteId = websiteId || websitesData?.items?.[0]?.id;
    if (!siteId || !formName.trim()) {
      toast.error("Select a website and enter a form name");
      return;
    }
    try {
      const res = await createInt({
        websiteId: siteId,
        formName: formName.trim(),
        integrationMode,
        allowedOrigins: allowedOrigins.split(",").map((s) => s.trim()).filter(Boolean),
        webhookUrl: webhookUrl.trim() || undefined,
        fields,
      }).unwrap();
      if (res.oneTimePrivateKey) setOneTimeSecret(res.oneTimePrivateKey);
      setSelected(res);
      setCreateOpen(false);
      setFormName("");
      toast.success("Lead API integration created");
    } catch (err) {
      toast.error("Create failed", (err as { message?: string })?.message);
    }
  };

  const items = data?.items ?? [];
  const active = selected ? items.find((i) => i.id === selected.id) ?? selected : items[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Lead API Generator &amp; Form Builder</h1>
          <p className="mt-1 text-sm text-slate-600">Generate unique public endpoints per website form. Zero private secrets exposed in browser code.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => refetch()}><RefreshCw className="h-4 w-4" /> Refresh</Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" /> New Form Integration</Button>
        </div>
      </div>

      {oneTimeSecret && (
        <div className="rounded-xl border border-amber-400 bg-amber-50 p-4 text-xs text-amber-950 space-y-2">
          <p className="font-bold">Save this server-to-server private key now (shown once):</p>
          <div className="flex items-center gap-2">
            <code className="rounded bg-white px-2 py-1 font-mono break-all">{oneTimeSecret}</code>
            <Button size="sm" variant="outline" onClick={() => copy(oneTimeSecret)}><Copy className="h-3.5 w-3.5" /> Copy</Button>
            <Button size="sm" variant="ghost" onClick={() => setOneTimeSecret(null)}>Dismiss</Button>
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="p-0 lg:col-span-4 overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold uppercase text-slate-600">Form Integrations ({items.length})</div>
          <div className="divide-y divide-slate-100">
            {isLoading && <p className="p-4 text-sm text-slate-500">Loading…</p>}
            {!isLoading && items.length === 0 && <p className="p-6 text-center text-sm text-slate-500">No form integrations yet.</p>}
            {items.map((item) => (
              <button key={item.id} type="button" onClick={() => setSelected(item)} className={`w-full px-4 py-3 text-left cursor-pointer ${active?.id === item.id ? "bg-blue-50" : "hover:bg-slate-50"}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{item.formName}</span>
                  <Badge variant={item.isActive ? "success" : "danger"}>{item.isActive ? "Active" : "Disabled"}</Badge>
                </div>
                <p className="text-xs font-mono text-slate-600">{item.websiteDomain}</p>
                <p className="mt-1 text-[11px] text-slate-500">Total: {item.stats.total} • OK: {item.stats.success} • Spam: {item.stats.spam}</p>
              </button>
            ))}
          </div>
        </Card>

        <Card className="lg:col-span-8 space-y-4">
          {!active ? (
            <p className="py-12 text-center text-sm text-slate-500">Select or create a form integration to view generated endpoint and embed code.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{active.formName}</h2>
                  <p className="text-xs text-slate-600">{active.websiteDomain} • Mode: <strong>{active.integrationMode}</strong> • Rate limit: {active.rateLimitPerMinute}/min</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={async () => { await updateInt({ id: active.id, isActive: !active.isActive }); toast.success(active.isActive ? "Disabled" : "Enabled"); }}>
                    {active.isActive ? "Disable" : "Enable"}
                  </Button>
                  <Button size="sm" variant="outline" onClick={async () => { const res = await regenKey(active.id).unwrap(); if (res.oneTimePrivateKey) setOneTimeSecret(res.oneTimePrivateKey); toast.success("Key regenerated"); }}>
                    Regenerate Key
                  </Button>
                </div>
              </div>

              <div className="rounded-lg bg-slate-950 p-3 text-xs text-slate-100 flex items-center justify-between gap-2">
                <code className="break-all">POST {active.endpointUrl}</code>
                <Button size="sm" variant="outline" onClick={() => copy(active.endpointUrl)}><Copy className="h-3.5 w-3.5" /></Button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {([
                  ["htmlForm", "HTML Form"],
                  ["jsFetch", "JS Fetch"],
                  ["phpExample", "PHP"],
                  ["nextjsExample", "Next.js"],
                  ["wordpressGuidance", "WordPress"],
                  ["jsonExample", "JSON"],
                ] as const).map(([k, lbl]) => (
                  <button key={k} type="button" onClick={() => setSnippetTab(k)} className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${snippetTab === k ? "bg-blue-700 text-white" : "bg-slate-100 text-slate-700"}`}>{lbl}</button>
                ))}
              </div>

              <div className="relative">
                <button type="button" onClick={() => copy(active.snippets[snippetTab])} className="absolute right-2 top-2 rounded bg-slate-800 px-2 py-1 text-[11px] text-white hover:bg-slate-700 cursor-pointer">Copy</button>
                <pre className="max-h-[380px] overflow-auto rounded-lg bg-slate-950 p-4 text-xs text-slate-100">{active.snippets[snippetTab]}</pre>
              </div>
            </>
          )}
        </Card>
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Lead Form Integration" size="xl" footer={<><Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button><Button onClick={handleCreate} loading={creating}>Create Integration</Button></>}>
        <div className="space-y-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Website</label>
              <select value={websiteId} onChange={(e) => setWebsiteId(e.target.value)} className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3">
                {(websitesData?.items ?? []).map((w) => <option key={w.id} value={w.id}>{w.domain} ({w.title})</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Form Name</label>
              <input value={formName} onChange={(e) => setFormName(e.target.value)} placeholder="Request a Quote Form" className="h-10 w-full rounded-lg border border-slate-300 px-3" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Mode</label>
              <select value={integrationMode} onChange={(e) => setIntegrationMode(e.target.value as "browser" | "server")} className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3">
                <option value="browser">Browser Form (public key + honeypot + origin)</option>
                <option value="server">Server-to-Server (adds private X-Lead-Secret)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Allowed Origins (comma-separated)</label>
              <input value={allowedOrigins} onChange={(e) => setAllowedOrigins(e.target.value)} placeholder="evaflux.com, www.evaflux.com" className="h-10 w-full rounded-lg border border-slate-300 px-3" />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold">Outgoing Webhook URL (optional)</label>
              <input value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} placeholder="https://hooks.example.com/crm-lead" className="h-10 w-full rounded-lg border border-slate-300 px-3" />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase text-slate-600">Form Field Builder ({fields.length})</p>
              <Button size="sm" variant="outline" onClick={addField}><Plus className="h-3.5 w-3.5" /> Add Field</Button>
            </div>
            {fields.map((f, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-5 items-center rounded-lg border border-slate-200 p-2 text-xs">
                <input value={f.label} onChange={(e) => setFields(fields.map((x, i) => i === idx ? { ...x, label: e.target.value } : x))} placeholder="Label" className="h-8 rounded border px-2" />
                <input value={f.name} onChange={(e) => setFields(fields.map((x, i) => i === idx ? { ...x, name: e.target.value } : x))} placeholder="apiName" className="h-8 rounded border px-2 font-mono" />
                <select value={f.type} onChange={(e) => setFields(fields.map((x, i) => i === idx ? { ...x, type: e.target.value as LeadFormField["type"] } : x))} className="h-8 rounded border bg-white px-2">
                  {["text","email","phone","textarea","number","select","checkbox","radio","url"].map((t) => <option key={t}>{t}</option>)}
                </select>
                <label className="inline-flex items-center gap-1"><input type="checkbox" checked={f.required} onChange={(e) => setFields(fields.map((x, i) => i === idx ? { ...x, required: e.target.checked } : x))} /> Required</label>
                <button type="button" onClick={() => setFields(fields.filter((_, i) => i !== idx))} className="text-red-700 hover:underline text-right cursor-pointer">Remove</button>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
