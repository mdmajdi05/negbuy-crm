export type Role = "SUPER_ADMIN" | "ADMIN" | "TEAM_LEADER" | "MEMBER";

export type ModuleKey = "HRMS" | "CMS" | "CRM";

export type Permission =
  | "crm:read"
  | "crm:dashboard:read"
  | "crm:teams:read"
  | "crm:teams:write"
  | "crm:emails:read"
  | "crm:emails:write"
  | "crm:emails:label"
  | "crm:emails:assign_team"
  | "crm:emails:assign_member"
  | "crm:templates:read"
  | "crm:templates:send"
  | "crm:tasks:read"
  | "crm:tasks:write"
  | "cms:read"
  | "cms:write"
  | "cms:mailboxes:write"
  | "hrms:read"
  | "users:read"
  | "users:write"
  | "users:create_admin"
  | "users:create_leader"
  | "users:create_member"
  | "admins:write"
  | (string & {});

export interface ApiError {
  status?: number;
  code: string;
  message: string;
  details?: Record<string, string[] | string> | unknown;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Paged<T> {
  items: T[];
  meta: PageMeta;
}

export interface TeamMembership {
  teamId: string;
  teamName: string;
  department: Department;
  role: "LEADER" | "MEMBER";
}

export interface Me {
  id: string;
  email: string;
  name: string;
  phone?: string | null;
  avatarUrl?: string | null;
  role: Role;
  department?: Department | null;
  teamId?: string | null;
  modules: ModuleKey[];
  memberships: TeamMembership[];
  permissions: Permission[];
  createdAt?: string;
}

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  phone?: string | null;
  role: Role;
  department?: Department | null;
  teamId?: string | null;
  modules: ModuleKey[];
  isActive: boolean;
  isVerified: boolean;
  createdAt: string;
}

export type Department = "SALES" | "PURCHASE";
export type EmailCategory = "LEAD" | "ENQUIRY" | "UNCLASSIFIED";
export type EmailLabel = "VALID" | "SPAM" | "UNREVIEWED";
export type LeadStatus = "NEW" | "CONTACTED" | "QUOTED" | "WON" | "LOST";
export type ReplyStatus = "PENDING" | "SENT" | "REJECTED";

export interface EmailAttachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  url: string;
}

export interface EmailAssignmentHistory {
  id: string;
  assignedByName: string;
  assignedToTeamName?: string | null;
  assignedToUserName?: string | null;
  createdAt: string;
}

export interface EmailReply {
  id: string;
  senderName: string;
  senderEmail: string;
  subject: string;
  bodyText: string;
  sentAt: string;
}

export interface Email {
  id: string;
  websiteId: string;
  websiteDomain?: string;
  fromName?: string | null;
  fromEmail: string;
  toEmail: string;
  subject: string;
  snippet?: string;
  sanitizedHtml?: string;
  bodyText?: string;
  category: EmailCategory;
  department: Department;
  label: EmailLabel;
  leadStatus: LeadStatus;
  replyStatus?: ReplyStatus;
  replyError?: string | null;
  lastRepliedAt?: string | null;
  teamId?: string | null;
  teamName?: string | null;
  assigneeId?: string | null;
  assigneeName?: string | null;
  receivedAt: string;
  attachments?: EmailAttachment[];
  assignmentHistory?: EmailAssignmentHistory[];
  replies?: EmailReply[];
  contactName?: string | null;
  contactPhone?: string | null;
  companyName?: string | null;
  source?: "EMAIL" | "PHONE" | "IN_PERSON";
}

export interface EmailFilters {
  websiteId?: string;
  category?: EmailCategory | "";
  department?: Department | "";
  label?: EmailLabel | "";
  replyStatus?: ReplyStatus | "";
  teamId?: string;
  assigneeId?: string;
  q?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface TeamMemberSummary {
  userId: string;
  name: string;
  email: string;
  role: "LEADER" | "MEMBER";
  openEmailsCount: number;
  openTasksCount: number;
}

export interface Team {
  id: string;
  name: string;
  department: Department;
  isActive: boolean;
  leaderId: string;
  leaderName: string;
  adminId?: string;
  adminName?: string;
  memberCount: number;
  openEmailsCount?: number;
  createdAt: string;
}

export interface TeamDetail extends Team {
  members: TeamMemberSummary[];
}

export interface EmailTemplate {
  id: string;
  name: string;
  slug: string;
  subject: string;
  body: string;
  isDefault?: boolean;
  variables: string[];
  updatedAt?: string;
}

export type TaskStatus = "TODO" | "IN_PROGRESS" | "DONE";
export type TaskPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";

export interface Task {
  id: string;
  title: string;
  description?: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate?: string | null;
  assigneeId: string;
  assigneeName: string;
  teamId?: string | null;
  emailId?: string | null;
  emailSubject?: string | null;
  createdAt: string;
}

export interface CrmDashboardFilters {
  websiteId?: string;
  department?: Department | "";
  teamId?: string;
  sourceType?: string;
  from?: string;
  to?: string;
}

export interface CrmDashboardStats {
  totalLeads: number;
  totalEmailEnquiries: number;
  totalEnquiries: number | null;
  totalIncomingEmails: number | null;
  totalTeams: number;
  salesTeams: number;
  purchaseTeams: number;
  unassignedEmails: number | null;
  validEmails: number | null;
  spamEmails: number | null;
  pendingReplies: number | null;
  openTasks: number;
  dailyVolume: Array<{ date: string; leads: number; enquiries: number }>;
  leadsByStatus: Array<{ status: LeadStatus; count: number }>;
  volumeByWebsite: Array<{ websiteId: string; domain: string; count: number }>;
  mailServerStatus?: {
    configured: boolean;
    available: boolean;
    error: string | null;
  };
}

export interface Website {
  id: string;
  domain: string;
  title: string;
  metaDescription?: string | null;
  logoUrl?: string | null;
  isActive?: boolean;
  mailboxes?: Array<{ address: string; department: Department }>;
  defaultLeaderId?: string | null;
  defaultLeaderName?: string | null;
  defaultTeamId?: string | null;
  defaultTeamName?: string | null;
  salesLeaderId?: string | null;
  salesLeaderName?: string | null;
  salesTeamId?: string | null;
  salesTeamName?: string | null;
  purchaseLeaderId?: string | null;
  purchaseLeaderName?: string | null;
  purchaseTeamId?: string | null;
  purchaseTeamName?: string | null;
  createdAt?: string;
}

export interface PageSeo {
  id: string;
  websiteId: string;
  path: string;
  title: string;
  metaDescription?: string | null;
  ogImageUrl?: string | null;
  updatedAt?: string;
}

export interface Product {
  id: string;
  websiteId: string;
  sku: string;
  partNumber: string;
  nsn?: string | null;
  name: string;
  slug: string;
  categorySlug?: string | null;
  brandSlug?: string | null;
  shortDescription?: string | null;
  description?: string | null;
  specifications?: Record<string, string>;
  imageUrl?: string | null;
  datasheetUrl?: string | null;
  isPublished: boolean;
  updatedAt?: string;
}

export interface Category {
  id: string;
  websiteId: string;
  name: string;
  slug: string;
  group?: string | null;
  description?: string | null;
  partCount: number;
  imageUrl?: string | null;
  icon?: string | null;
  features: string[];
}

export interface Brand {
  id: string;
  name: string;
  slug: string;
  group?: string | null;
  categories: string[];
  description?: string | null;
  aliases: string[];
  websiteIds: string[];
}

export interface BlogPost {
  id: string;
  websiteId: string;
  title: string;
  slug: string;
  excerpt?: string | null;
  content: string;
  coverUrl?: string | null;
  status: "DRAFT" | "PUBLISHED";
  publishedAt?: string | null;
  updatedAt?: string;
}

export interface ContactInfo {
  websiteId: string;
  socialLinks: Array<{ platform: string; url: string }>;
  emails: string[];
  phoneNumbers: string[];
  addresses: string[];
}

export interface Mailbox {
  id: string;
  websiteId: string;
  address: string;
  department: Department;
  isActive: boolean;
}
