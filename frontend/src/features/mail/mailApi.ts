import { baseApi } from "@/store/baseApi";

export type MailFolder = "inbox" | "sent" | "spam" | "trash";

export interface MailConnectionSummary {
  configured: boolean;
  baseUrlHost: string | null;
  isHttps: boolean;
  httpsPolicyOk: boolean;
  hasToken: boolean;
  tokenLengthValid: boolean;
  hasIdentitySecret: boolean;
  identitySecretValid: boolean;
  source: "env";
  healthz?: {
    reachable: boolean;
    statusCode?: number;
    data?: unknown;
    error?: string;
  } | null;
}

export interface MailHealthCheckItem {
  status: string;
  detail?: string;
}

export interface MailReadinessResponse {
  status: "failed" | "local_dependencies_healthy" | "not_configured";
  externalMailDelivery: string;
  mailHostname?: string | null;
  mailPublicIpv4Configured?: boolean;
  crmIdentitySecretConfigured?: boolean;
  connection?: MailConnectionSummary;
  checks: Record<string, MailHealthCheckItem>;
  checkedAt: string;
  note?: string;
}

export interface MailDomain {
  id: string;
  domain: string;
  dkim_selector: string;
  active: boolean;
  status: "pending_dns" | "dns_verified" | "active" | "disabled" | "error";
  provisioning_status: string;
  provisioning_error?: string | null;
  mail_hostname?: string | null;
  public_dkim_value?: string | null;
  dns_verified_at?: string | null;
  outbound_mode?: "POSTFIX" | "SES";
  ses_identity_status?: string;
  ses_dkim_status?: string;
  ses_identity_created_at?: string | null;
  ses_last_verified_at?: string | null;
  ses_setup_error?: string | null;
  mailbox_count?: number;
  message_count?: number;
  created_at?: string;
}

export type AwsCredentialSource = "database" | "environment_fallback" | "none";

export interface MailSesSettings {
  encryptionKeyConfigured: boolean;
  awsRegion: string | null;
  credentialsConfigured: boolean;
  smtpUsernameHint: string | null;
  smtpEndpointHost: string | null;
  smtpPort: number;
  smtpEncryption?: "STARTTLS";
  connectionStatus: "not_configured" | "configured" | "healthy" | "failed";
  connectionError: string | null;
  lastTestedAt: string | null;
  configVersion: number;
  awsCredentialsConfigured?: boolean;
  awsAccessKeyHint?: string | null;
  awsCredentialSource?: AwsCredentialSource;
  awsConnectionStatus?: "not_configured" | "configured" | "healthy" | "failed";
  awsLastTestedAt?: string | null;
  awsLastError?: string | null;
  awsConfigVersion?: number;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface AwsSesApiTestResult {
  ok: boolean;
  awsRegion: string | null;
  credentialSource: AwsCredentialSource;
  sendingEnabled?: boolean;
  productionAccessEnabled?: boolean;
  max24HourSend?: number | null;
  testedAt: string;
  error?: string;
}

export interface MailSesDkimRecord {
  id?: string;
  type: "CNAME";
  host: string;
  value: string;
  purpose: string;
  status: string;
  observedValue?: string | null;
  checkedAt?: string | null;
}

export interface MailDomainSesStatus {
  domainId: string;
  domain: string;
  domainStatus: string;
  domainActive: boolean;
  outboundMode: "POSTFIX" | "SES";
  identityStatus: string;
  dkimStatus: string;
  dkimTokens: string[];
  dkimRecords: MailSesDkimRecord[];
  identityCreatedAt: string | null;
  lastVerifiedAt: string | null;
  setupError: string | null;
  canEnableSes: boolean;
  enableBlockers: string[];
  globalSesConfigured: boolean;
}

export interface MailDomainRoutingStatus {
  domainId: string;
  domain: string;
  outboundMode: "POSTFIX" | "SES";
  identityStatus: string;
  dkimStatus: string;
  canEnableSes: boolean;
  enableBlockers: string[];
  globalSesConfigured: boolean;
}

export interface MailDnsRecord {
  id?: string;
  record_type?: string;
  type?: string;
  host: string;
  value: string;
  priority?: number | null;
  purpose: string;
  source: string;
  required: boolean;
  last_status?: "pending" | "found" | "mismatch" | "error" | "not_configured";
  observed_value?: string | null;
  checked_at?: string | null;
}

export interface MailDomainReadiness {
  domain: MailDomain;
  dns: { required_count: number; found_count: number };
  activeMailboxes: number;
  tests: {
    inbound: MailTestRun | null;
    outbound: MailTestRun | null;
    reply: MailTestRun | null;
  };
  productionReady: boolean;
  readinessStatus: "production_ready" | "setup_incomplete";
}

export interface MailMailbox {
  id: string;
  domain_id: string;
  domain?: string;
  address: string;
  display_name?: string | null;
  active: boolean;
  created_at?: string;
  total_messages?: number;
  inbox_count?: number;
  sent_count?: number;
  unread_messages?: number;
  spam_messages?: number;
  last_received_at?: string | null;
  last_sent_at?: string | null;
  storage_bytes?: string | number;
}

export interface MailMessageListItem {
  id: string;
  mailbox_id: string;
  mailbox_address: string;
  domain: string;
  folder: MailFolder;
  direction: "inbound" | "outbound";
  status: string;
  delivery_status: string;
  from_addr: string | null;
  from_name: string | null;
  to_addrs: Array<{ name?: string; address?: string }>;
  subject: string | null;
  snippet: string | null;
  is_read: boolean;
  spam: boolean;
  received_at: string;
  sent_at?: string | null;
  has_attachments: boolean;
}

export interface MailAttachment {
  id: string;
  filename: string;
  content_type: string | null;
  size_bytes: number | null;
  content_id: string | null;
  downloadUrl: string | null;
}

export interface MailMessageDetail extends MailMessageListItem {
  message_id?: string | null;
  in_reply_to?: string | null;
  cc_addrs?: Array<{ name?: string; address?: string }>;
  text_body?: string | null;
  html_body?: string | null;
  delivered_at?: string | null;
  bounced_at?: string | null;
  last_delivery_error?: string | null;
  rawUrl?: string | null;
  attachments: MailAttachment[];
}

export interface MailCrmMeta {
  mailMessageId: string;
  mailboxAddress: string;
  domain: string;
  department: "SALES" | "PURCHASE" | null;
  assignedTeamId: string | null;
  assignedTeamName: string | null;
  assignedUserId: string | null;
  assignedUserName: string | null;
  convertedLeadId: string | null;
}

export interface MailAttachmentInput {
  filename: string;
  contentBase64: string;
  contentType?: string;
}

export interface MailRetentionSettings {
  enabled: boolean;
  retention_days: number;
  updated_at?: string;
  updated_by?: string | null;
}

export interface MailProtectedSender {
  id: string;
  sender: string;
  note?: string | null;
  created_by?: string | null;
  created_at: string;
}

export interface MailDeletedMessage {
  id: string;
  mailbox_id: string;
  mailbox_address: string;
  domain: string;
  from_addr: string | null;
  subject: string | null;
  folder: string;
  original_folder: string | null;
  deleted_at: string;
  deleted_by: string | null;
  received_at: string;
}

export interface MailAuditLog {
  id: number;
  actor_id: string;
  actor_role: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  details: Record<string, unknown>;
  ip_address: string | null;
  created_at: string;
}

export interface MailTestRun {
  id?: string;
  testRunId?: string;
  direction?: "inbound" | "outbound";
  test_type?: "inbound" | "outbound" | "reply" | string;
  mailbox?: string;
  sendTo?: string;
  from?: string;
  recipient?: string;
  subject?: string;
  expected_subject?: string;
  message_id?: string | null;
  messageId?: string | null;
  status: "pending" | "queued" | "passed" | "bounced" | "failed" | "expired";
  instructions?: string;
  note?: string;
  created_at?: string;
  completed_at?: string | null;
}

export const mailApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    // Health & Connection
    getMailConnection: builder.query<MailConnectionSummary, void>({
      query: () => ({ url: "/mail/connection", method: "GET" }),
      providesTags: ["MailHealth"],
    }),
    getMailReadiness: builder.query<MailReadinessResponse, void>({
      query: () => ({ url: "/mail/health/ready", method: "GET" }),
      providesTags: ["MailHealth"],
    }),

    // Domains & DNS
    getMailDomains: builder.query<{ domains: MailDomain[] }, void>({
      query: () => ({ url: "/mail/domains", method: "GET" }),
      providesTags: ["MailDomain"],
    }),
    createMailDomain: builder.mutation<
      {
        domainId: string;
        domain: string;
        status: string;
        provisioning: string;
        provisioningError?: string | null;
        dnsRecords: MailDnsRecord[];
      },
      { domain: string; selector?: string }
    >({
      query: (body) => ({ url: "/mail/domains", method: "POST", data: body }),
      invalidatesTags: ["MailDomain", "MailAudit"],
    }),
    provisionMailDomain: builder.mutation<
      { provisioning: string; error?: string | null; dkimRecord?: MailDnsRecord | null },
      string
    >({
      query: (id) => ({ url: `/mail/domains/${id}/provision`, method: "POST" }),
      invalidatesTags: ["MailDomain", "MailAudit"],
    }),
    getMailDomainDns: builder.query<{ records: MailDnsRecord[] }, string>({
      query: (id) => ({ url: `/mail/domains/${id}/dns-records`, method: "GET" }),
      providesTags: (_res, _err, id) => [{ type: "MailDomain", id: `dns-${id}` }],
    }),
    addMailDomainDns: builder.mutation<
      MailDnsRecord,
      {
        id: string;
        recordType: "TXT" | "CNAME" | "MX" | "A";
        host: string;
        value: string;
        priority?: number;
        purpose: string;
        required?: boolean;
      }
    >({
      query: ({ id, ...body }) => ({
        url: `/mail/domains/${id}/dns-records`,
        method: "POST",
        data: body,
      }),
      invalidatesTags: (_res, _err, arg) => [
        { type: "MailDomain", id: `dns-${arg.id}` },
        "MailDomain",
        "MailAudit",
      ],
    }),
    deleteMailDomainDns: builder.mutation<
      { ok: boolean; deleted?: MailDnsRecord },
      { domainId: string; recordId: string }
    >({
      query: ({ domainId, recordId }) => ({
        url: `/mail/domains/${domainId}/dns-records/${recordId}`,
        method: "DELETE",
      }),
      invalidatesTags: (_res, _err, arg) => [
        { type: "MailDomain", id: `dns-${arg.domainId}` },
        { type: "MailDomain", id: `ready-${arg.domainId}` },
        "MailDomain",
        "MailAudit",
      ],
    }),
    verifyMailDomainDns: builder.mutation<
      { verified: boolean; status: string; records: unknown[] },
      string
    >({
      query: (id) => ({ url: `/mail/domains/${id}/verify`, method: "POST" }),
      invalidatesTags: (_res, _err, id) => [
        { type: "MailDomain", id: `dns-${id}` },
        { type: "MailDomain", id: `ready-${id}` },
        "MailDomain",
        "MailAudit",
      ],
    }),
    activateMailDomain: builder.mutation<{ ok: boolean; status: string }, string>({
      query: (id) => ({ url: `/mail/domains/${id}/activate`, method: "POST" }),
      invalidatesTags: (_res, _err, id) => [
        { type: "MailDomain", id: `ready-${id}` },
        "MailDomain",
        "MailAudit",
      ],
    }),
    disableMailDomain: builder.mutation<{ ok: boolean; status: string }, string>({
      query: (id) => ({ url: `/mail/domains/${id}`, method: "PATCH", data: { active: false } }),
      invalidatesTags: ["MailDomain", "MailAudit"],
    }),
    getMailDomainReadiness: builder.query<MailDomainReadiness, string>({
      query: (id) => ({ url: `/mail/domains/${id}/readiness`, method: "GET" }),
      providesTags: (_res, _err, id) => [{ type: "MailDomain", id: `ready-${id}` }],
    }),

    // Centralized Amazon SES & Domain-Wise Outbound Routing
    getMailSesSettings: builder.query<MailSesSettings, void>({
      query: () => ({ url: "/mail/ses/settings", method: "GET" }),
      providesTags: ["MailSes"],
    }),
    saveMailSesSettings: builder.mutation<
      MailSesSettings,
      { awsRegion: string; smtpUsername?: string; smtpPassword?: string }
    >({
      query: (body) => ({ url: "/mail/ses/settings", method: "PUT", data: body }),
      invalidatesTags: ["MailSes", "MailDomain", "MailAudit"],
    }),
    testMailSesConnection: builder.mutation<
      { ok: boolean; smtpHost: string; smtpPort: number; error?: string },
      void
    >({
      query: () => ({ url: "/mail/ses/test-connection", method: "POST" }),
      invalidatesTags: ["MailSes", "MailAudit"],
    }),
    saveMailSesAwsCredentials: builder.mutation<
      MailSesSettings,
      { awsRegion?: string; awsAccessKeyId?: string; awsSecretAccessKey?: string }
    >({
      query: (body) => ({ url: "/mail/ses/aws-credentials", method: "PUT", data: body }),
      invalidatesTags: ["MailSes", "MailDomain", "MailAudit"],
    }),
    testMailSesAwsCredentials: builder.mutation<AwsSesApiTestResult, void>({
      query: () => ({ url: "/mail/ses/aws-credentials/test", method: "POST" }),
      invalidatesTags: ["MailSes", "MailAudit"],
    }),
    deleteMailSesAwsCredentials: builder.mutation<MailSesSettings, void>({
      query: () => ({ url: "/mail/ses/aws-credentials", method: "DELETE" }),
      invalidatesTags: ["MailSes", "MailDomain", "MailAudit"],
    }),
    getMailDomainSes: builder.query<MailDomainSesStatus, string>({
      query: (id) => ({ url: `/mail/domains/${id}/ses`, method: "GET" }),
      providesTags: (_res, _err, id) => [{ type: "MailSes", id: `domain-${id}` }],
    }),
    getMailDomainRouting: builder.query<MailDomainRoutingStatus, string>({
      query: (id) => ({ url: `/mail/domains/${id}/routing`, method: "GET" }),
      providesTags: (_res, _err, id) => [{ type: "MailSes", id: `routing-${id}` }],
    }),
    setupMailDomainSes: builder.mutation<MailDomainSesStatus, string>({
      query: (id) => ({ url: `/mail/domains/${id}/ses/setup`, method: "POST" }),
      invalidatesTags: (_res, _err, id) => [
        { type: "MailSes", id: `domain-${id}` },
        { type: "MailSes", id: `routing-${id}` },
        { type: "MailDomain", id: `dns-${id}` },
        "MailDomain",
        "MailAudit",
      ],
    }),
    verifyMailDomainSes: builder.mutation<MailDomainSesStatus, string>({
      query: (id) => ({ url: `/mail/domains/${id}/ses/verify`, method: "POST" }),
      invalidatesTags: (_res, _err, id) => [
        { type: "MailSes", id: `domain-${id}` },
        { type: "MailSes", id: `routing-${id}` },
        { type: "MailDomain", id: `dns-${id}` },
        "MailDomain",
        "MailAudit",
      ],
    }),
    enableMailDomainSes: builder.mutation<
      { ok: boolean; outboundMode: "SES"; status: MailDomainSesStatus },
      string
    >({
      query: (id) => ({ url: `/mail/domains/${id}/ses/enable`, method: "POST" }),
      invalidatesTags: (_res, _err, id) => [
        { type: "MailSes", id: `domain-${id}` },
        { type: "MailSes", id: `routing-${id}` },
        "MailDomain",
        "MailAudit",
      ],
    }),
    disableMailDomainSes: builder.mutation<
      { ok: boolean; outboundMode: "POSTFIX"; status: MailDomainSesStatus },
      string
    >({
      query: (id) => ({ url: `/mail/domains/${id}/ses/disable`, method: "POST" }),
      invalidatesTags: (_res, _err, id) => [
        { type: "MailSes", id: `domain-${id}` },
        { type: "MailSes", id: `routing-${id}` },
        "MailDomain",
        "MailAudit",
      ],
    }),

    // Mailboxes
    getMailMailboxes: builder.query<
      { mailboxes: MailMailbox[] },
      { domainId?: string; domain?: string } | void
    >({
      query: (params) => ({
        url: "/mail/mailboxes",
        method: "GET",
        params: params || undefined,
      }),
      providesTags: ["MailMailbox"],
    }),
    createMailMailbox: builder.mutation<
      MailMailbox,
      { address: string; displayName?: string }
    >({
      query: (body) => ({ url: "/mail/mailboxes", method: "POST", data: body }),
      invalidatesTags: ["MailMailbox", "MailDomain", "MailAudit"],
    }),
    updateMailMailbox: builder.mutation<
      MailMailbox,
      { id: string; displayName?: string | null; active?: boolean }
    >({
      query: ({ id, ...body }) => ({
        url: `/mail/mailboxes/${id}`,
        method: "PATCH",
        data: body,
      }),
      invalidatesTags: ["MailMailbox", "MailDomain", "MailAudit"],
    }),
    syncMailboxesWithCrm: builder.mutation<
      {
        createdInCrm: Array<{ address: string; domain: string; department: string }>;
        alreadyMatchedCount: number;
        skippedNoMatchingWebsite: Array<{ address: string; domain: string }>;
        crmOnlyMailboxes: string[];
        activeMismatchCount: number;
        note: string;
      },
      { defaultDepartment?: "SALES" | "PURCHASE" } | void
    >({
      query: (body) => ({
        url: "/mail/mailboxes/sync",
        method: "POST",
        data: body ?? {},
      }),
      invalidatesTags: ["MailMailbox", "MailAudit"],
    }),

    // Messages
    getMailMessages: builder.query<
      { messages: MailMessageListItem[]; nextBefore: string | null },
      {
        domainId?: string;
        mailboxId?: string;
        mailbox?: string;
        folder?: MailFolder;
        limit?: number;
        before?: string;
        search?: string;
      }
    >({
      query: (params) => ({ url: "/mail/messages", method: "GET", params }),
      providesTags: ["MailMessage"],
    }),
    getMailMessageDetail: builder.query<MailMessageDetail, string>({
      query: (id) => ({ url: `/mail/messages/${id}`, method: "GET" }),
      providesTags: (_res, _err, id) => [{ type: "MailMessage", id }],
    }),
    getMailMessageMetaMap: builder.query<{ meta: Record<string, MailCrmMeta> }, string[]>({
      query: (ids) => ({
        url: "/mail/messages/meta",
        method: "GET",
        params: { ids: ids.join(",") },
      }),
      providesTags: ["MailMessage"],
    }),
    updateMailMessageCrmMeta: builder.mutation<
      MailCrmMeta,
      {
        id: string;
        assignedTeamId?: string | null;
        assignedUserId?: string | null;
        department?: "SALES" | "PURCHASE" | null;
      }
    >({
      query: ({ id, ...body }) => ({
        url: `/mail/messages/${id}/crm-meta`,
        method: "PATCH",
        data: body,
      }),
      invalidatesTags: ["MailMessage", "Dashboard"],
    }),
    convertMailMessageToLead: builder.mutation<
      { lead: { id: string; status: string; sourceType: string }; alreadyConverted: boolean; engine: string },
      {
        id: string;
        department?: "SALES" | "PURCHASE";
        priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
      }
    >({
      query: ({ id, ...body }) => ({
        url: `/mail/messages/${id}/convert-to-lead`,
        method: "POST",
        data: body,
      }),
      invalidatesTags: ["MailMessage", "Lead", "Dashboard"],
    }),
    updateMailMessage: builder.mutation<
      { ok: boolean },
      { id: string; isRead?: boolean; folder?: MailFolder }
    >({
      query: ({ id, ...body }) => ({ url: `/mail/messages/${id}`, method: "PATCH", data: body }),
      invalidatesTags: (_res, _err, arg) => [
        "MailMessage",
        "MailMailbox",
        { type: "MailMessage", id: arg.id },
      ],
    }),
    sendMail: builder.mutation<
      { id?: string; messageId: string; status: string },
      {
        from: string;
        to: string[];
        cc?: string[];
        bcc?: string[];
        subject: string;
        text?: string;
        html?: string;
        attachments?: MailAttachmentInput[];
      }
    >({
      query: (body) => ({ url: "/mail/send", method: "POST", data: body }),
      invalidatesTags: ["MailMessage", "MailMailbox"],
    }),
    replyMail: builder.mutation<
      { id?: string; messageId: string; status: string },
      {
        id: string;
        mode: "reply" | "reply_all";
        text?: string;
        html?: string;
        attachments?: MailAttachmentInput[];
      }
    >({
      query: ({ id, ...body }) => ({
        url: `/mail/messages/${id}/reply`,
        method: "POST",
        data: body,
      }),
      invalidatesTags: ["MailMessage", "MailMailbox", "MailAudit"],
    }),
    forwardMail: builder.mutation<
      { id?: string; messageId: string; status: string },
      {
        id: string;
        from: string;
        to: string[];
        cc?: string[];
        text?: string;
        html?: string;
      }
    >({
      query: ({ id, ...body }) => ({
        url: `/mail/messages/${id}/forward`,
        method: "POST",
        data: body,
      }),
      invalidatesTags: ["MailMessage", "MailMailbox", "MailAudit"],
    }),

    // Retention, Protected Senders, Deleted, Cleanup, Purge, Audit
    getMailRetention: builder.query<MailRetentionSettings, void>({
      query: () => ({ url: "/mail/retention", method: "GET" }),
      providesTags: ["MailRetention"],
    }),
    updateMailRetention: builder.mutation<
      MailRetentionSettings,
      { enabled: boolean; retentionDays: number }
    >({
      query: (body) => ({ url: "/mail/retention", method: "PATCH", data: body }),
      invalidatesTags: ["MailRetention", "MailAudit"],
    }),
    getMailProtectedSenders: builder.query<{ senders: MailProtectedSender[] }, void>({
      query: () => ({ url: "/mail/protected-senders", method: "GET" }),
      providesTags: ["MailProtectedSender"],
    }),
    addMailProtectedSender: builder.mutation<
      MailProtectedSender,
      { sender: string; note?: string }
    >({
      query: (body) => ({ url: "/mail/protected-senders", method: "POST", data: body }),
      invalidatesTags: ["MailProtectedSender", "MailAudit"],
    }),
    removeMailProtectedSender: builder.mutation<{ ok: boolean }, string>({
      query: (id) => ({ url: `/mail/protected-senders/${id}`, method: "DELETE" }),
      invalidatesTags: ["MailProtectedSender", "MailAudit"],
    }),
    getMailDeletedMessages: builder.query<
      { messages: MailDeletedMessage[]; nextBefore: string | null },
      { limit?: number; before?: string; search?: string } | void
    >({
      query: (params) => ({
        url: "/mail/deleted-messages",
        method: "GET",
        params: params || undefined,
      }),
      providesTags: ["MailDeleted"],
    }),
    restoreMailDeletedMessage: builder.mutation<{ ok: boolean }, string>({
      query: (id) => ({ url: `/mail/deleted-messages/${id}/restore`, method: "POST" }),
      invalidatesTags: ["MailDeleted", "MailMessage", "MailMailbox", "MailAudit"],
    }),
    previewMailCleanup: builder.mutation<
      { preview: { count: number; oldest: string | null }; action: string; protectedSendersExcluded: boolean },
      { olderThanDays: number; domainId?: string; mailboxId?: string; includeSpam?: boolean }
    >({
      query: (body) => ({ url: "/mail/cleanup/preview", method: "POST", data: body }),
    }),
    executeMailCleanup: builder.mutation<
      { softDeleted: number },
      {
        olderThanDays: number;
        domainId?: string;
        mailboxId?: string;
        includeSpam?: boolean;
        confirm: "SOFT_DELETE";
      }
    >({
      query: (body) => ({ url: "/mail/cleanup/execute", method: "POST", data: body }),
      invalidatesTags: ["MailMessage", "MailDeleted", "MailMailbox", "MailAudit"],
    }),
    previewMailPurge: builder.mutation<
      { preview: { count: number; oldest: string | null }; warning: string },
      { olderThanDays: number }
    >({
      query: (body) => ({ url: "/mail/purge/preview", method: "POST", data: body }),
    }),
    executeMailPurge: builder.mutation<
      { purged: number; limit: number; moreMayRemain: boolean },
      { olderThanDays: number; confirm: "PERMANENTLY_PURGE" }
    >({
      query: (body) => ({ url: "/mail/purge/execute", method: "POST", data: body }),
      invalidatesTags: ["MailDeleted", "MailAudit"],
    }),
    getMailAuditLogs: builder.query<
      { logs: MailAuditLog[]; nextBeforeId: number | null },
      { limit?: number; beforeId?: number } | void
    >({
      query: (params) => ({
        url: "/mail/audit-logs",
        method: "GET",
        params: params || undefined,
      }),
      providesTags: ["MailAudit"],
    }),

    // End-to-End Test Workflows
    startMailInboundTest: builder.mutation<MailTestRun, { mailbox: string }>({
      query: (body) => ({ url: "/mail/test/inbound", method: "POST", data: body }),
      invalidatesTags: ["MailDomain", "MailAudit"],
    }),
    startMailOutboundTest: builder.mutation<MailTestRun, { from: string; recipient: string }>({
      query: (body) => ({ url: "/mail/test/outbound", method: "POST", data: body }),
      invalidatesTags: ["MailDomain", "MailAudit"],
    }),
    startMailReplyTest: builder.mutation<MailTestRun, { messageId: string }>({
      query: (body) => ({ url: "/mail/test/reply", method: "POST", data: body }),
      invalidatesTags: ["MailDomain", "MailAudit"],
    }),
    getMailTestRun: builder.query<MailTestRun, string>({
      query: (id) => ({ url: `/mail/test/runs/${id}`, method: "GET" }),
    }),
  }),
});

export const {
  useGetMailConnectionQuery,
  useGetMailReadinessQuery,
  useGetMailDomainsQuery,
  useCreateMailDomainMutation,
  useProvisionMailDomainMutation,
  useGetMailDomainDnsQuery,
  useAddMailDomainDnsMutation,
  useDeleteMailDomainDnsMutation,
  useVerifyMailDomainDnsMutation,
  useActivateMailDomainMutation,
  useDisableMailDomainMutation,
  useGetMailDomainReadinessQuery,
  useGetMailSesSettingsQuery,
  useSaveMailSesSettingsMutation,
  useTestMailSesConnectionMutation,
  useSaveMailSesAwsCredentialsMutation,
  useTestMailSesAwsCredentialsMutation,
  useDeleteMailSesAwsCredentialsMutation,
  useGetMailDomainSesQuery,
  useGetMailDomainRoutingQuery,
  useSetupMailDomainSesMutation,
  useVerifyMailDomainSesMutation,
  useEnableMailDomainSesMutation,
  useDisableMailDomainSesMutation,
  useGetMailMailboxesQuery,
  useCreateMailMailboxMutation,
  useUpdateMailMailboxMutation,
  useSyncMailboxesWithCrmMutation,
  useGetMailMessagesQuery,
  useGetMailMessageDetailQuery,
  useGetMailMessageMetaMapQuery,
  useUpdateMailMessageCrmMetaMutation,
  useConvertMailMessageToLeadMutation,
  useUpdateMailMessageMutation,
  useSendMailMutation,
  useReplyMailMutation,
  useForwardMailMutation,
  useGetMailRetentionQuery,
  useUpdateMailRetentionMutation,
  useGetMailProtectedSendersQuery,
  useAddMailProtectedSenderMutation,
  useRemoveMailProtectedSenderMutation,
  useGetMailDeletedMessagesQuery,
  useRestoreMailDeletedMessageMutation,
  usePreviewMailCleanupMutation,
  useExecuteMailCleanupMutation,
  usePreviewMailPurgeMutation,
  useExecuteMailPurgeMutation,
  useGetMailAuditLogsQuery,
  useStartMailInboundTestMutation,
  useStartMailOutboundTestMutation,
  useStartMailReplyTestMutation,
  useLazyGetMailTestRunQuery,
} = mailApi;
