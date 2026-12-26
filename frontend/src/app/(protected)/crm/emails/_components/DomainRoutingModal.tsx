"use client";

import { Globe } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import type { Department, UserRecord, Website } from "@/types/api";

interface DomainRoutingModalProps {
  open: boolean;
  onClose: () => void;
  websites: Website[];
  assignableUsers: UserRecord[];
  applyToUnassigned: boolean;
  onToggleApplyToUnassigned: (checked: boolean) => void;
  drafts: Record<string, string>;
  onDraftChange: (key: string, value: string) => void;
  isSaving: boolean;
  onSave: (siteId: string, dept: Department, currentLeaderId?: string | null) => void;
}

export function DomainRoutingModal({
  open,
  onClose,
  websites,
  assignableUsers,
  applyToUnassigned,
  onToggleApplyToUnassigned,
  drafts,
  onDraftChange,
  isSaving,
  onSave,
}: DomainRoutingModalProps) {
  const salesLeaders = assignableUsers.filter(
    (u) => !u.department || u.department === "SALES",
  );
  const purchaseLeaders = assignableUsers.filter(
    (u) => !u.department || u.department === "PURCHASE",
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Domain Auto-Routing (Website → Team Leader)"
      description="Assign a website once so all existing unassigned and future incoming emails from that domain automatically route to that Team Leader."
      size="lg"
    >
      <div className="space-y-4">
        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={applyToUnassigned}
            onChange={(e) => onToggleApplyToUnassigned(e.target.checked)}
            className="h-4 w-4"
          />
          <span>Also auto-assign all existing unassigned emails on that website</span>
        </label>

        {websites.length === 0 ? (
          <p className="text-sm text-slate-500">No websites found in CMS yet.</p>
        ) : (
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
            {websites.map((site) => {
              const salesKey = `${site.id}:SALES`;
              const purchaseKey = `${site.id}:PURCHASE`;
              const salesVal =
                drafts[salesKey] !== undefined ? drafts[salesKey] : (site.salesLeaderId ?? "");
              const purchaseVal =
                drafts[purchaseKey] !== undefined
                  ? drafts[purchaseKey]
                  : (site.purchaseLeaderId ?? "");

              return (
                <div key={site.id} className="space-y-3 p-4">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                    <Globe className="h-4 w-4 shrink-0 text-blue-600" />
                    <span className="truncate">{site.domain}</span>
                  </p>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <Badge variant="info">SALES</Badge>
                        <span className="truncate text-slate-500">
                          {site.salesLeaderName ? (
                            <span className="font-medium text-emerald-700">
                              {site.salesLeaderName}
                            </span>
                          ) : (
                            "Not routed"
                          )}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={`Sales Team Leader for ${site.domain}`}
                          value={salesVal}
                          onChange={(e) => onDraftChange(salesKey, e.target.value)}
                          className="h-8 flex-1 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-800"
                        >
                          <option value="">No auto-routing</option>
                          {salesLeaders.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                        </select>
                        <Button
                          size="sm"
                          loading={isSaving}
                          onClick={() => onSave(site.id, "SALES", site.salesLeaderId)}
                        >
                          Save
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <Badge variant="neutral">PURCHASE</Badge>
                        <span className="truncate text-slate-500">
                          {site.purchaseLeaderName ? (
                            <span className="font-medium text-emerald-700">
                              {site.purchaseLeaderName}
                            </span>
                          ) : (
                            "Not routed"
                          )}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={`Purchase Team Leader for ${site.domain}`}
                          value={purchaseVal}
                          onChange={(e) => onDraftChange(purchaseKey, e.target.value)}
                          className="h-8 flex-1 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-800"
                        >
                          <option value="">No auto-routing</option>
                          {purchaseLeaders.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                        </select>
                        <Button
                          size="sm"
                          loading={isSaving}
                          onClick={() => onSave(site.id, "PURCHASE", site.purchaseLeaderId)}
                        >
                          Save
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
