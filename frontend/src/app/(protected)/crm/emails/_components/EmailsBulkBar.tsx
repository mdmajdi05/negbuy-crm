"use client";

import { Send } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { EmailLabel, UserRecord } from "@/types/api";

interface EmailsBulkBarProps {
  selectedCount: number;
  isLabelling: boolean;
  isAssigning: boolean;
  isTeamLeaderActor: boolean;
  assignMemberId: string;
  assignableUsers: UserRecord[];
  onClearSelection: () => void;
  onBulkLabel: (label: EmailLabel) => void;
  onAssignMemberChange: (id: string) => void;
  onBulkSend: () => void;
}

export function EmailsBulkBar({
  selectedCount,
  isLabelling,
  isAssigning,
  isTeamLeaderActor,
  assignMemberId,
  assignableUsers,
  onClearSelection,
  onBulkLabel,
  onAssignMemberChange,
  onBulkSend,
}: EmailsBulkBarProps) {
  if (selectedCount === 0) return null;

  return (
    <Card className="flex flex-col gap-3 border-blue-300 bg-blue-50/90 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex items-center gap-3">
        <p className="text-sm font-semibold text-blue-950">
          {selectedCount} email{selectedCount === 1 ? "" : "s"} selected
        </p>
        <button
          type="button"
          onClick={onClearSelection}
          className="text-xs font-medium text-blue-700 hover:underline"
        >
          Clear selection
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-blue-900/70">
          Review:
        </span>
        <Button
          size="sm"
          className="bg-green-700 hover:bg-green-800"
          loading={isLabelling}
          onClick={() => onBulkLabel("VALID")}
        >
          Mark Valid
        </Button>
        <Button
          size="sm"
          variant="danger"
          loading={isLabelling}
          onClick={() => onBulkLabel("SPAM")}
        >
          Mark Spam
        </Button>
        <Button
          size="sm"
          variant="outline"
          loading={isLabelling}
          onClick={() => onBulkLabel("UNREVIEWED")}
        >
          Reset Status
        </Button>

        <span className="mx-1 hidden h-5 w-px bg-blue-200 sm:inline-block" />
        <span className="text-xs font-semibold uppercase tracking-wide text-blue-900/70">
          Send To:
        </span>

        <div className="flex items-center gap-1.5">
          <select
            aria-label={
              isTeamLeaderActor
                ? "Send selected emails to team member"
                : "Send selected emails to team leader"
            }
            value={assignMemberId}
            onChange={(e) => onAssignMemberChange(e.target.value)}
            className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800"
          >
            <option value="">
              {isTeamLeaderActor ? "Select Team Member..." : "Select Team Leader..."}
            </option>
            {assignableUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
                {u.department ? ` (${u.department})` : ""}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            disabled={!assignMemberId}
            loading={isAssigning}
            onClick={onBulkSend}
          >
            <Send className="h-3.5 w-3.5" />
            Send
          </Button>
        </div>
      </div>
    </Card>
  );
}
