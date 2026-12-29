import { StatusConfig } from "../models/crm/statusConfig.model.ts";

export const DEFAULT_LEAD_STATUSES = [
  { code: "NEW", label: "New / Unreviewed", bgColor: "#FEF3C7", textColor: "#92400E", borderColor: "#FCD34D", order: 1, isDefault: true, isTerminal: false },
  { code: "UNDER_REVIEW", label: "Under Review", bgColor: "#E0F2FE", textColor: "#075985", borderColor: "#7DD3FC", order: 2, isDefault: false, isTerminal: false },
  { code: "UNDER_PROCESS", label: "Under Process", bgColor: "#DBEAFE", textColor: "#1E40AF", borderColor: "#93C5FD", order: 3, isDefault: false, isTerminal: false },
  { code: "CONTACTED", label: "Contacted", bgColor: "#F3E8FF", textColor: "#6B21A8", borderColor: "#D8B4FE", order: 4, isDefault: false, isTerminal: false },
  { code: "QUALIFIED", label: "Qualified", bgColor: "#CCFBF1", textColor: "#115E59", borderColor: "#5EEAD4", order: 5, isDefault: false, isTerminal: false },
  { code: "QUOTATION_SENT", label: "Quotation Sent", bgColor: "#E0E7FF", textColor: "#3730A3", borderColor: "#A5B4FC", order: 6, isDefault: false, isTerminal: false },
  { code: "NEGOTIATION", label: "Negotiation", bgColor: "#FFEDD5", textColor: "#9A3412", borderColor: "#FDBA74", order: 7, isDefault: false, isTerminal: false },
  { code: "WON", label: "Won", bgColor: "#DCFCE7", textColor: "#166534", borderColor: "#86EFAC", order: 8, isDefault: false, isTerminal: true },
  { code: "LOST", label: "Lost / Failed", bgColor: "#FEE2E2", textColor: "#991B1B", borderColor: "#FCA5A5", order: 9, isDefault: false, isTerminal: true },
  { code: "SPAM", label: "Spam", bgColor: "#7F1D1D", textColor: "#FFFFFF", borderColor: "#450A0A", order: 10, isDefault: false, isTerminal: true },
  { code: "ON_HOLD", label: "On Hold", bgColor: "#F1F5F9", textColor: "#334155", borderColor: "#CBD5E1", order: 11, isDefault: false, isTerminal: false },
];

export const DEFAULT_EMAIL_WORKFLOW_STATUSES = [
  { code: "UNREAD", label: "Unread", bgColor: "#FEF3C7", textColor: "#92400E", borderColor: "#FCD34D", order: 1, isDefault: true, isTerminal: false },
  { code: "READ", label: "Read", bgColor: "#F1F5F9", textColor: "#334155", borderColor: "#CBD5E1", order: 2, isDefault: false, isTerminal: false },
  { code: "PENDING_REVIEW", label: "Pending Review", bgColor: "#FFEDD5", textColor: "#9A3412", borderColor: "#FDBA74", order: 3, isDefault: false, isTerminal: false },
  { code: "UNDER_PROCESS", label: "Under Process", bgColor: "#DBEAFE", textColor: "#1E40AF", borderColor: "#93C5FD", order: 4, isDefault: false, isTerminal: false },
  { code: "REPLIED", label: "Replied", bgColor: "#DCFCE7", textColor: "#166534", borderColor: "#86EFAC", order: 5, isDefault: false, isTerminal: false },
  { code: "FOLLOW_UP_REQUIRED", label: "Follow-up Required", bgColor: "#F3E8FF", textColor: "#6B21A8", borderColor: "#D8B4FE", order: 6, isDefault: false, isTerminal: false },
  { code: "RESOLVED", label: "Resolved", bgColor: "#BBF7D0", textColor: "#14532D", borderColor: "#4ADE80", order: 7, isDefault: false, isTerminal: true },
  { code: "ARCHIVED", label: "Archived", bgColor: "#E2E8F0", textColor: "#475569", borderColor: "#94A3B8", order: 8, isDefault: false, isTerminal: true },
  { code: "SPAM", label: "Spam", bgColor: "#7F1D1D", textColor: "#FFFFFF", borderColor: "#450A0A", order: 9, isDefault: false, isTerminal: true },
  { code: "FAILED", label: "Failed", bgColor: "#FEE2E2", textColor: "#991B1B", borderColor: "#FCA5A5", order: 10, isDefault: false, isTerminal: true },
];

export const FEATURE_CATALOG = [
  // Leads
  { key: "leads:view", group: "Leads", category: "View", label: "View Leads" },
  { key: "leads:create", group: "Leads", category: "Create", label: "Create Lead" },
  { key: "leads:edit", group: "Leads", category: "Edit", label: "Edit Lead" },
  { key: "leads:assign", group: "Leads", category: "Assign", label: "Assign / Reassign Lead" },
  { key: "leads:status", group: "Leads", category: "Edit", label: "Change Lead Status" },
  { key: "leads:export", group: "Leads", category: "Export", label: "Export Leads" },
  { key: "leads:delete", group: "Leads", category: "Delete", label: "Delete Lead" },
  { key: "leads:integrations", group: "Leads", category: "Configure", label: "Manage Lead API Integrations" },
  // Mail
  { key: "mail:inbox", group: "Mail", category: "View", label: "View Inbox" },
  { key: "mail:sent", group: "Mail", category: "View", label: "View Sent" },
  { key: "mail:spam", group: "Mail", category: "View", label: "View Spam" },
  { key: "mail:compose", group: "Mail", category: "Create", label: "Compose Email" },
  { key: "mail:reply", group: "Mail", category: "Create", label: "Reply / Reply All" },
  { key: "mail:forward", group: "Mail", category: "Create", label: "Forward Email" },
  { key: "mail:status", group: "Mail", category: "Edit", label: "Change Email Workflow Status" },
  { key: "mail:mailboxes", group: "Mail", category: "Manage Settings", label: "Manage Mailboxes" },
  { key: "mail:domains", group: "Mail", category: "Manage Settings", label: "Manage Domains & DNS" },
  { key: "mail:retention", group: "Mail", category: "Manage Settings", label: "Manage Retention & Cleanup" },
  // Other CRM Modules
  { key: "products:view", group: "CMS & Catalog", category: "View", label: "Products" },
  { key: "quotations:manage", group: "Templates", category: "Edit", label: "Quotations & Templates" },
  { key: "contacts:view", group: "CMS & Catalog", category: "View", label: "Contacts" },
  { key: "tasks:manage", group: "Tasks", category: "Edit", label: "Tasks" },
  { key: "reports:view", group: "Reports", category: "View", label: "Reports & Analytics" },
  { key: "reports:export", group: "Reports", category: "Export", label: "Export Reports" },
  { key: "teams:manage", group: "Teams", category: "Manage Settings", label: "Teams" },
  { key: "users:manage", group: "Users", category: "Manage Settings", label: "Users" },
  { key: "statuses:manage", group: "Settings", category: "Configure", label: "Status Management" },
  { key: "database:manage", group: "Settings", category: "Manage Settings", label: "Database Management" },
  { key: "permissions:manage", group: "Settings", category: "Manage Settings", label: "Feature Assignment" },
  { key: "automations:manage", group: "Settings", category: "Configure", label: "Automations & Rules" },
] as const;

export const DEFAULT_ROLE_FEATURES: Record<string, string[]> = {
  SUPER_ADMIN: FEATURE_CATALOG.map((f) => f.key),
  ADMIN: FEATURE_CATALOG.filter((f) => f.key !== "database:manage" && f.key !== "permissions:manage").map((f) => f.key),
  TEAM_LEADER: [
    "leads:view", "leads:create", "leads:edit", "leads:assign", "leads:status",
    "mail:inbox", "mail:sent", "mail:spam", "mail:compose", "mail:reply", "mail:forward", "mail:status",
    "tasks:manage", "reports:view",
  ],
  MEMBER: [
    "leads:view", "leads:edit", "leads:status",
    "mail:inbox", "mail:sent", "mail:reply", "mail:status",
    "tasks:manage",
  ],
};

export async function seedDefaultStatuses(): Promise<void> {
  const leadOps = DEFAULT_LEAD_STATUSES.map((s) =>
    StatusConfig.updateOne(
      { entityType: "LEAD", code: s.code },
      { $setOnInsert: { ...s, entityType: "LEAD", isActive: true, isSystem: true } },
      { upsert: true },
    ),
  );
  const emailOps = DEFAULT_EMAIL_WORKFLOW_STATUSES.map((s) =>
    StatusConfig.updateOne(
      { entityType: "EMAIL_WORKFLOW", code: s.code },
      { $setOnInsert: { ...s, entityType: "EMAIL_WORKFLOW", isActive: true, isSystem: true } },
      { upsert: true },
    ),
  );
  await Promise.all([...leadOps, ...emailOps]);
}
