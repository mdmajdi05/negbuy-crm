export type DatabaseEngine = "mongodb" | "postgresql";

export interface ModuleRegistryEntry {
  key: string;
  label: string;
  description: string;
  defaultDb: DatabaseEngine;
  supportedDbs: DatabaseEngine[];
  switchable: boolean;
  migrationSupported: boolean;
  dependencies: string[];
  lockReason?: string;
}

export const MODULE_REGISTRY: ModuleRegistryEntry[] = [
  {
    key: "users",
    label: "Users & Roles",
    description: "Core user accounts, hierarchy, modules, and permission overrides.",
    defaultDb: "mongodb",
    supportedDbs: ["mongodb"],
    switchable: false,
    migrationSupported: false,
    dependencies: [],
    lockReason: "Control-plane identity store stays in MongoDB to prevent authentication lockout.",
  },
  {
    key: "auth",
    label: "Authentication & Sessions",
    description: "Login sessions, cookies, OTP verification, and audit trails.",
    defaultDb: "mongodb",
    supportedDbs: ["mongodb"],
    switchable: false,
    migrationSupported: false,
    dependencies: ["users"],
    lockReason: "Required to authenticate administrators during database maintenance.",
  },
  {
    key: "leads",
    label: "Leads & Source Attribution",
    description: "Website form leads, manual leads, attribution, UTMs, pipeline, notes, and follow-ups.",
    defaultDb: "mongodb",
    supportedDbs: ["mongodb", "postgresql"],
    switchable: true,
    migrationSupported: true,
    dependencies: ["users", "websites"],
  },
  {
    key: "tasks",
    label: "Tasks",
    description: "Follow-up tasks linked to leads, emails, and team members.",
    defaultDb: "mongodb",
    supportedDbs: ["mongodb", "postgresql"],
    switchable: true,
    migrationSupported: true,
    dependencies: ["users"],
  },
  {
    key: "emails",
    label: "CRM Enquiries (Legacy IMAP)",
    description: "Existing IMAP/SMTP enquiries and email threads.",
    defaultDb: "mongodb",
    supportedDbs: ["mongodb"],
    switchable: false,
    migrationSupported: false,
    dependencies: ["users", "websites"],
    lockReason: "Legacy Mongoose references retained intact for backward compatibility.",
  },
  {
    key: "mail_server",
    label: "Mail Server (mail.negbuy.tech)",
    description: "Standalone Postfix/Rspamd/S3 mail server connected over HTTPS API.",
    defaultDb: "postgresql",
    supportedDbs: ["postgresql"],
    switchable: false,
    migrationSupported: false,
    dependencies: [],
    lockReason: "Managed externally by the standalone Mail Server API on PostgreSQL.",
  },
  {
    key: "contacts",
    label: "Contacts & Mailboxes (CMS)",
    description: "Website contact info, social links, and mailbox directory.",
    defaultDb: "mongodb",
    supportedDbs: ["mongodb"],
    switchable: false,
    migrationSupported: false,
    dependencies: ["websites"],
    lockReason: "Coupled to existing CMS Website ObjectId references; PG repository not yet migrated.",
  },
  {
    key: "products",
    label: "Products (CMS)",
    description: "Multi-website product catalogs, specs, and datasheets.",
    defaultDb: "mongodb",
    supportedDbs: ["mongodb"],
    switchable: false,
    migrationSupported: false,
    dependencies: ["websites", "categories", "brands"],
    lockReason: "Coupled to existing CMS Website/Category/Brand references.",
  },
  {
    key: "quotations",
    label: "Quotations & Templates",
    description: "Email quotation templates and outbound template logs.",
    defaultDb: "mongodb",
    supportedDbs: ["mongodb"],
    switchable: false,
    migrationSupported: false,
    dependencies: ["users", "leads"],
    lockReason: "Templates share MongoDB schema with existing CRM emails module.",
  },
];

export function getRegistryEntry(moduleKey: string): ModuleRegistryEntry | undefined {
  return MODULE_REGISTRY.find((m) => m.key === moduleKey);
}
