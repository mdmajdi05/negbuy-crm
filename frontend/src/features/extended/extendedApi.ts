import { baseApi } from "@/store/baseApi";

export interface LeadFormField {
  label: string;
  name: string;
  type: "text" | "email" | "phone" | "textarea" | "number" | "select" | "checkbox" | "radio" | "url" | "file";
  required: boolean;
  placeholder?: string;
  maxLength?: number;
  options?: string[];
  displayOrder: number;
  mapTo: string;
}

export interface LeadIntegrationItem {
  id: string;
  websiteId: string;
  websiteDomain: string;
  websiteName: string;
  formName: string;
  description?: string;
  publicFormKey: string;
  integrationMode: "browser" | "server";
  hasPrivateKey?: boolean;
  oneTimePrivateKey?: string;
  isActive: boolean;
  allowedOrigins: string[];
  honeypotField: string;
  rateLimitPerMinute: number;
  duplicateWindowMinutes: number;
  defaultDepartment: "SALES" | "PURCHASE";
  defaultSourceType: string;
  webhookUrl?: string | null;
  hasWebhookSecret?: boolean;
  fields: LeadFormField[];
  stats: {
    total: number;
    success: number;
    rejected: number;
    spam: number;
    duplicate: number;
    lastSubmissionAt?: string | null;
  };
  endpointUrl: string;
  snippets: {
    endpointUrl: string;
    method: string;
    headers: Record<string, string>;
    jsonExample: string;
    htmlForm: string;
    jsFetch: string;
    phpExample: string;
    nextjsExample: string;
    wordpressGuidance: string;
  };
}

export interface LeadItem {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  company?: string | null;
  product?: string | null;
  partNumber?: string | null;
  quantity?: number | null;
  message?: string | null;
  status: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  department: "SALES" | "PURCHASE";
  sourceType: string;
  websiteId?: string | null;
  websiteDomain?: string | null;
  websiteName?: string | null;
  formName?: string | null;
  submissionId?: string | null;
  landingPageUrl?: string | null;
  referrerUrl?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmTerm?: string | null;
  utmContent?: string | null;
  assignedTeamId?: string | null;
  assignedUserId?: string | null;
  followUpDate?: string | null;
  isDuplicate: boolean;
  spamScore: number;
  notes: Array<{ authorName: string; text: string; createdAt: string }>;
  assignmentHistory: Array<{
    assignedByName: string;
    newUserName?: string | null;
    reason?: string | null;
    createdAt: string;
  }>;
  statusHistory: Array<{
    previousStatus?: string | null;
    newStatus: string;
    changedByName: string;
    reason?: string | null;
    source: string;
    changedAt: string;
  }>;
  submittedAt: string;
  createdAt: string;
}

export interface StatusConfigItem {
  _id: string;
  entityType: "LEAD" | "EMAIL_WORKFLOW";
  code: string;
  label: string;
  description?: string;
  bgColor: string;
  textColor: string;
  borderColor?: string;
  order: number;
  isDefault: boolean;
  isTerminal: boolean;
  isActive: boolean;
  isSystem?: boolean;
}

export const extendedApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    // Database Management (SUPER_ADMIN)
    getDbOverview: builder.query<Record<string, unknown>, void>({
      query: () => ({ url: "/settings/database/overview", method: "GET" }),
      providesTags: ["DbOverview"],
    }),
    testMongo: builder.mutation<{ ok: boolean; latencyMs: number; databaseName?: string; error?: string }, { uri?: string } | void>({
      query: (body) => ({ url: "/settings/database/mongodb/test", method: "POST", data: body ?? {} }),
    }),
    testPostgres: builder.mutation<{ ok: boolean; latencyMs: number; serverVersion?: string; error?: string }, Record<string, unknown>>({
      query: (body) => ({ url: "/settings/database/postgresql/test", method: "POST", data: body }),
    }),
    connectPostgres: builder.mutation<Record<string, unknown>, Record<string, unknown>>({
      query: (body) => ({ url: "/settings/database/postgresql/connect", method: "POST", data: body }),
      invalidatesTags: ["DbOverview"],
    }),
    reconnectPostgres: builder.mutation<{ ok: boolean }, void>({
      query: () => ({ url: "/settings/database/postgresql/reconnect", method: "POST" }),
      invalidatesTags: ["DbOverview"],
    }),
    disconnectPostgres: builder.mutation<{ ok: boolean }, void>({
      query: () => ({ url: "/settings/database/postgresql/disconnect", method: "POST" }),
      invalidatesTags: ["DbOverview"],
    }),
    applyPgMigrations: builder.mutation<{ applied: string[] }, void>({
      query: () => ({ url: "/settings/database/postgresql/migrate", method: "POST" }),
      invalidatesTags: ["DbOverview"],
    }),
    previewDbMigration: builder.mutation<Record<string, unknown>, { moduleKey: string; targetDb: "mongodb" | "postgresql" }>({
      query: (body) => ({ url: "/settings/database/migrations/preview", method: "POST", data: body }),
    }),
    executeDbMigration: builder.mutation<Record<string, unknown>, { moduleKey: string; targetDb: "mongodb" | "postgresql"; confirm: "MIGRATE_MODULE" }>({
      query: (body) => ({ url: "/settings/database/migrations/execute", method: "POST", data: body }),
      invalidatesTags: ["DbOverview", "MigrationHistory", "Lead"],
    }),
    getMigrationHistory: builder.query<{ items: Array<Record<string, unknown>> }, void>({
      query: () => ({ url: "/settings/database/migrations/history", method: "GET" }),
      providesTags: ["MigrationHistory"],
    }),
    rollbackDbMigration: builder.mutation<Record<string, unknown>, string>({
      query: (id) => ({ url: `/settings/database/migrations/${id}/rollback`, method: "POST" }),
      invalidatesTags: ["DbOverview", "MigrationHistory", "Lead"],
    }),

    // Leads
    getLeads: builder.query<
      { items: LeadItem[]; engine: string; meta: { page: number; limit: number; total: number; totalPages: number } },
      Record<string, string | number | undefined>
    >({
      query: (params) => ({ url: "/leads", method: "GET", params }),
      providesTags: ["Lead"],
    }),
    createLead: builder.mutation<LeadItem, Record<string, unknown>>({
      query: (data) => ({ url: "/leads", method: "POST", data }),
      invalidatesTags: ["Lead", "RoleDashboard", "Report"],
    }),
    updateLead: builder.mutation<LeadItem, { id: string } & Record<string, unknown>>({
      query: ({ id, ...data }) => ({ url: `/leads/${id}`, method: "PATCH", data }),
      invalidatesTags: ["Lead", "RoleDashboard", "Report"],
    }),
    deleteLead: builder.mutation<{ ok: boolean }, string>({
      query: (id) => ({ url: `/leads/${id}`, method: "DELETE" }),
      invalidatesTags: ["Lead", "RoleDashboard", "Report"],
    }),

    // Lead API Integrations & Logs
    getLeadIntegrations: builder.query<{ items: LeadIntegrationItem[] }, { websiteId?: string } | void>({
      query: (params) => ({ url: "/lead-integrations", method: "GET", params: params || undefined }),
      providesTags: ["LeadIntegration"],
    }),
    createLeadIntegration: builder.mutation<LeadIntegrationItem, Record<string, unknown>>({
      query: (data) => ({ url: "/lead-integrations", method: "POST", data }),
      invalidatesTags: ["LeadIntegration"],
    }),
    updateLeadIntegration: builder.mutation<LeadIntegrationItem, { id: string } & Record<string, unknown>>({
      query: ({ id, ...data }) => ({ url: `/lead-integrations/${id}`, method: "PATCH", data }),
      invalidatesTags: ["LeadIntegration"],
    }),
    regenerateLeadKey: builder.mutation<LeadIntegrationItem, string>({
      query: (id) => ({ url: `/lead-integrations/${id}/regenerate-key`, method: "POST" }),
      invalidatesTags: ["LeadIntegration"],
    }),
    getSubmissionLogs: builder.query<{ items: Array<Record<string, unknown>> }, void>({
      query: () => ({ url: "/lead-integrations/logs/submissions", method: "GET" }),
      providesTags: ["LeadLog"],
    }),
    getWebhookLogs: builder.query<{ items: Array<Record<string, unknown>> }, void>({
      query: () => ({ url: "/lead-integrations/logs/webhooks", method: "GET" }),
      providesTags: ["LeadLog"],
    }),

    // Status Management
    getStatuses: builder.query<{ items: StatusConfigItem[] }, { entityType?: "LEAD" | "EMAIL_WORKFLOW" } | void>({
      query: (params) => ({ url: "/statuses", method: "GET", params: params || undefined }),
      providesTags: ["StatusConfig"],
    }),
    createStatus: builder.mutation<StatusConfigItem, Record<string, unknown>>({
      query: (data) => ({ url: "/statuses", method: "POST", data }),
      invalidatesTags: ["StatusConfig"],
    }),
    updateStatus: builder.mutation<StatusConfigItem, { id: string } & Record<string, unknown>>({
      query: ({ id, ...data }) => ({ url: `/statuses/${id}`, method: "PATCH", data }),
      invalidatesTags: ["StatusConfig"],
    }),
    resetStatusColors: builder.mutation<{ items: StatusConfigItem[] }, { entityType: "LEAD" | "EMAIL_WORKFLOW" }>({
      query: (data) => ({ url: "/statuses/reset-colors", method: "POST", data }),
      invalidatesTags: ["StatusConfig"],
    }),
    previewRetireStatus: builder.mutation<{ statusId: string; code: string; label: string; entityType: string; affectedCount: number }, string>({
      query: (id) => ({ url: `/statuses/${id}/retire-preview`, method: "POST" }),
    }),
    retireStatus: builder.mutation<{ ok: boolean; retiredCode: string; replacementCode: string; reassignedCount: number }, { id: string; replacementCode: string; reason?: string }>({
      query: ({ id, ...data }) => ({ url: `/statuses/${id}/retire`, method: "POST", data }),
      invalidatesTags: ["StatusConfig", "Lead", "Email"],
    }),
    retryWebhookLog: builder.mutation<Record<string, unknown>, string>({
      query: (id) => ({ url: `/lead-integrations/logs/webhooks/${id}/retry`, method: "POST" }),
      invalidatesTags: ["LeadLog"],
    }),
    getNotifications: builder.query<{ items: Array<Record<string, unknown>>; unreadCount: number }, void>({
      query: () => ({ url: "/notifications", method: "GET" }),
      providesTags: ["Notification"],
    }),
    markNotificationRead: builder.mutation<{ ok: boolean }, string>({
      query: (id) => ({ url: `/notifications/${id}/read`, method: "PATCH" }),
      invalidatesTags: ["Notification"],
    }),
    markAllNotificationsRead: builder.mutation<{ ok: boolean }, void>({
      query: () => ({ url: "/notifications/read-all", method: "POST" }),
      invalidatesTags: ["Notification"],
    }),

    // Permissions & Dashboards
    getPermissionMatrix: builder.query<Record<string, unknown>, void>({
      query: () => ({ url: "/permissions/matrix", method: "GET" }),
      providesTags: ["PermissionMatrix"],
    }),
    setFeatureOverride: builder.mutation<Record<string, unknown>, { targetType: "ROLE" | "USER"; targetKey: string; featureKey: string; granted: boolean }>({
      query: (data) => ({ url: "/permissions/override", method: "POST", data }),
      invalidatesTags: ["PermissionMatrix"],
    }),
    resetPermissionOverrides: builder.mutation<{ ok: boolean }, { targetType: "ROLE" | "USER"; targetKey: string }>({
      query: (data) => ({ url: "/permissions/reset", method: "POST", data }),
      invalidatesTags: ["PermissionMatrix"],
    }),
    getRoleDashboard: builder.query<Record<string, unknown>, void>({
      query: () => ({ url: "/dashboards/role", method: "GET" }),
      providesTags: ["RoleDashboard"],
    }),

    // Automations & Reports
    getAutomations: builder.query<{ rules: Array<Record<string, unknown>>; logs: Array<Record<string, unknown>> }, void>({
      query: () => ({ url: "/automations", method: "GET" }),
      providesTags: ["Automation"],
    }),
    createAutomation: builder.mutation<Record<string, unknown>, Record<string, unknown>>({
      query: (data) => ({ url: "/automations", method: "POST", data }),
      invalidatesTags: ["Automation"],
    }),
    toggleAutomation: builder.mutation<Record<string, unknown>, { id: string; isActive: boolean }>({
      query: ({ id, isActive }) => ({ url: `/automations/${id}/toggle`, method: "PATCH", data: { isActive } }),
      invalidatesTags: ["Automation"],
    }),
    getCrmReports: builder.query<Record<string, unknown>, { from?: string; to?: string } | void>({
      query: (params) => ({ url: "/reports", method: "GET", params: params || undefined }),
      providesTags: ["Report"],
    }),
  }),
});

export const {
  useGetDbOverviewQuery,
  useTestMongoMutation,
  useTestPostgresMutation,
  useConnectPostgresMutation,
  useReconnectPostgresMutation,
  useDisconnectPostgresMutation,
  useApplyPgMigrationsMutation,
  usePreviewDbMigrationMutation,
  useExecuteDbMigrationMutation,
  useGetMigrationHistoryQuery,
  useRollbackDbMigrationMutation,
  useGetLeadsQuery,
  useCreateLeadMutation,
  useUpdateLeadMutation,
  useDeleteLeadMutation,
  useGetLeadIntegrationsQuery,
  useCreateLeadIntegrationMutation,
  useUpdateLeadIntegrationMutation,
  useRegenerateLeadKeyMutation,
  useGetSubmissionLogsQuery,
  useGetWebhookLogsQuery,
  useGetStatusesQuery,
  useCreateStatusMutation,
  useUpdateStatusMutation,
  useResetStatusColorsMutation,
  usePreviewRetireStatusMutation,
  useRetireStatusMutation,
  useRetryWebhookLogMutation,
  useGetNotificationsQuery,
  useMarkNotificationReadMutation,
  useMarkAllNotificationsReadMutation,
  useGetPermissionMatrixQuery,
  useSetFeatureOverrideMutation,
  useResetPermissionOverridesMutation,
  useGetRoleDashboardQuery,
  useGetAutomationsQuery,
  useCreateAutomationMutation,
  useToggleAutomationMutation,
  useGetCrmReportsQuery,
} = extendedApi;
