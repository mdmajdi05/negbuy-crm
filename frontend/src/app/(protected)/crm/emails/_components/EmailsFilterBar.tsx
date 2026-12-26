"use client";

import { ChevronDown, ChevronUp, RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import type { Department, EmailCategory, EmailLabel, ReplyStatus, Team, Website } from "@/types/api";

interface EmailsFilterBarProps {
  q: string;
  websiteId: string;
  label: EmailLabel | "";
  replyStatus: ReplyStatus | "";
  category: EmailCategory | "";
  department: Department | "";
  teamId: string;
  from: string;
  to: string;
  websites: Website[];
  teams: Team[];
  activeFilterCount: number;
  extraFilterCount: number;
  moreFiltersExpanded: boolean;
  onToggleMore: () => void;
  onUpdateFilters: (patch: Record<string, string | number | undefined>) => void;
  onResetFilters: () => void;
}

export function EmailsFilterBar({
  q,
  websiteId,
  label,
  replyStatus,
  category,
  department,
  teamId,
  from,
  to,
  websites,
  teams,
  activeFilterCount,
  extraFilterCount,
  moreFiltersExpanded,
  onToggleMore,
  onUpdateFilters,
  onResetFilters,
}: EmailsFilterBarProps) {
  return (
    <div className="space-y-3 rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-2xs">
      <div className="grid items-end gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
        <div className="relative lg:col-span-4">
          <Search className="pointer-events-none absolute left-3 top-9 h-4 w-4 text-slate-400" />
          <Input
            label="Search"
            value={q}
            onChange={(e) => onUpdateFilters({ q: e.target.value, page: 1 })}
            placeholder="Sender, subject, part #..."
            className="pl-9"
          />
        </div>
        <div className="lg:col-span-2">
          <Select
            label="Website"
            value={websiteId}
            onChange={(e) => onUpdateFilters({ websiteId: e.target.value, page: 1 })}
            options={[
              { label: "All websites", value: "" },
              ...websites.map((w) => ({ label: w.domain, value: w.id })),
            ]}
          />
        </div>
        <div className="lg:col-span-2">
          <Select
            label="Status"
            value={label}
            onChange={(e) => onUpdateFilters({ label: e.target.value, page: 1 })}
            options={[
              { label: "All statuses", value: "" },
              { label: "Valid", value: "VALID" },
              { label: "Spam", value: "SPAM" },
              { label: "Unreviewed", value: "UNREVIEWED" },
            ]}
          />
        </div>
        <div className="lg:col-span-2">
          <Select
            label="Reply Status"
            value={replyStatus}
            onChange={(e) => onUpdateFilters({ replyStatus: e.target.value, page: 1 })}
            options={[
              { label: "All replies", value: "" },
              { label: "Pending", value: "PENDING" },
              { label: "Sent", value: "SENT" },
              { label: "Rejected", value: "REJECTED" },
            ]}
          />
        </div>
        <div className="flex items-center justify-end gap-1.5 lg:col-span-2">
          <Button
            variant={moreFiltersExpanded ? "secondary" : "outline"}
            size="sm"
            aria-label={moreFiltersExpanded ? "Hide extra filters" : "Show extra filters"}
            title={moreFiltersExpanded ? "Hide extra filters" : "Show extra filters"}
            aria-expanded={moreFiltersExpanded}
            className="h-10 px-3"
            onClick={onToggleMore}
          >
            {moreFiltersExpanded ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
            {extraFilterCount > 0 && (
              <span className="ml-1 rounded-full bg-blue-600 px-1.5 py-0.2 text-[10px] font-semibold text-white">
                {extraFilterCount}
              </span>
            )}
          </Button>
          {activeFilterCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              title="Reset all filters"
              className="h-10 px-2.5"
              onClick={onResetFilters}
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      {moreFiltersExpanded && (
        <div className="grid gap-2.5 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-5">
          <Select
            label="Category"
            value={category}
            onChange={(e) => onUpdateFilters({ category: e.target.value, page: 1 })}
            options={[
              { label: "All categories", value: "" },
              { label: "Lead", value: "LEAD" },
              { label: "Enquiry", value: "ENQUIRY" },
              { label: "Unclassified", value: "UNCLASSIFIED" },
            ]}
          />
          <Select
            label="Department"
            value={department}
            onChange={(e) => onUpdateFilters({ department: e.target.value, page: 1 })}
            options={[
              { label: "All departments", value: "" },
              { label: "Sales", value: "SALES" },
              { label: "Purchase", value: "PURCHASE" },
            ]}
          />
          <Select
            label="Team"
            value={teamId}
            onChange={(e) => onUpdateFilters({ teamId: e.target.value, page: 1 })}
            options={[
              { label: "All teams", value: "" },
              ...teams.map((t) => ({ label: t.name, value: t.id })),
            ]}
          />
          <Input
            label="From Date"
            type="date"
            value={from}
            onChange={(e) => onUpdateFilters({ from: e.target.value, page: 1 })}
          />
          <Input
            label="To Date"
            type="date"
            value={to}
            onChange={(e) => onUpdateFilters({ to: e.target.value, page: 1 })}
          />
        </div>
      )}
    </div>
  );
}
