import { baseApi } from "@/store/baseApi";
import type {
  CrmDashboardFilters,
  CrmDashboardStats,
  Department,
  Email,
  EmailFilters,
  EmailLabel,
  EmailTemplate,
  LeadStatus,
  Paged,
  Task,
  TaskPriority,
  TaskStatus,
  Team,
  TeamDetail,
  Website,
} from "@/types/api";

export interface CreateManualLeadPayload {
  websiteId: string;
  department: Department;
  source: "PHONE" | "IN_PERSON";
  contactName: string;
  fromEmail: string;
  contactPhone?: string;
  companyName?: string;
  subject: string;
  bodyText: string;
}

export interface SendEmailAttachmentPayload {
  filename: string;
  content: string;
  contentType?: string;
}

export interface SendEmailPayload {
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  body: string;
  emailId?: string;
  websiteId?: string;
  templateId?: string;
  leadStatus?: LeadStatus;
  attachments?: SendEmailAttachmentPayload[];
}

export const crmApi = baseApi.injectEndpoints({
  overrideExisting: true,
  endpoints: (b) => ({
    getCrmDashboard: b.query<CrmDashboardStats, CrmDashboardFilters | void>({
      query: (params) => ({ url: "/crm/dashboard", method: "GET", params: params ?? undefined }),
      providesTags: ["Dashboard"],
    }),
    getCrmWebsites: b.query<Website[], void>({
      query: () => ({ url: "/crm/websites", method: "GET" }),
      transformResponse: (res: Website[] | { items?: Website[] }) =>
        Array.isArray(res) ? res : (res.items ?? []),
      providesTags: ["Website"],
    }),
    assignWebsiteLeader: b.mutation<
      {
        websiteId: string;
        department: Department;
        leaderId: string | null;
        leaderName: string | null;
        updatedEmailsCount: number;
      },
      {
        websiteId: string;
        department: Department;
        leaderId: string | null;
        applyToUnassigned?: boolean;
      }
    >({
      query: ({ websiteId, ...data }) => ({
        url: `/crm/websites/${websiteId}/assign-leader`,
        method: "PATCH",
        data,
      }),
      invalidatesTags: ["Website", "Email", "Dashboard", "Team"],
    }),
    getTeams: b.query<Team[], { department?: Department | "" } | void>({
      query: (params) => ({ url: "/crm/teams", method: "GET", params: params ?? undefined }),
      transformResponse: (res: Team[] | { items?: Team[] }) =>
        Array.isArray(res) ? res : (res.items ?? []),
      providesTags: ["Team"],
    }),
    getTeamDetail: b.query<TeamDetail, string>({
      query: (id) => ({ url: `/crm/teams/${id}`, method: "GET" }),
      providesTags: (_result, _err, id) => [{ type: "Team", id }],
    }),
    createTeam: b.mutation<Team, { name: string; department: Department; leaderId: string }>({
      query: (data) => ({ url: "/crm/teams", method: "POST", data }),
      invalidatesTags: ["Team", "Dashboard"],
    }),
    updateTeam: b.mutation<
      Team,
      { id: string; name?: string; leaderId?: string; isActive?: boolean }
    >({
      query: ({ id, ...data }) => ({ url: `/crm/teams/${id}`, method: "PATCH", data }),
      invalidatesTags: (_r, _e, { id }) => ["Team", { type: "Team", id }, "Dashboard"],
    }),
    addTeamMember: b.mutation<void, { teamId: string; userId: string }>({
      query: ({ teamId, userId }) => ({
        url: `/crm/teams/${teamId}/members`,
        method: "POST",
        data: { userId },
      }),
      invalidatesTags: (_r, _e, { teamId }) => ["Team", { type: "Team", id: teamId }],
    }),
    removeTeamMember: b.mutation<void, { teamId: string; userId: string }>({
      query: ({ teamId, userId }) => ({
        url: `/crm/teams/${teamId}/members/${userId}`,
        method: "DELETE",
      }),
      invalidatesTags: (_r, _e, { teamId }) => ["Team", { type: "Team", id: teamId }],
    }),
    getEmails: b.query<Paged<Email>, EmailFilters>({
      query: (params) => ({ url: "/crm/emails", method: "GET", params }),
      transformResponse: (items: Email[], meta) => ({
        items: Array.isArray(items) ? items : [],
        meta: meta?.meta ?? { page: 1, limit: 20, total: 0, totalPages: 1 },
      }),
      providesTags: ["Email"],
    }),
    getEmailDetail: b.query<Email, string>({
      query: (id) => ({ url: `/crm/emails/${id}`, method: "GET" }),
      providesTags: (_r, _e, id) => [{ type: "Email", id }],
    }),
    createManualLead: b.mutation<Email, CreateManualLeadPayload>({
      query: (data) => ({ url: "/crm/emails", method: "POST", data }),
      invalidatesTags: ["Email", "Dashboard"],
    }),
    labelEmails: b.mutation<void, { ids: string[]; label: EmailLabel }>({
      query: (data) => ({ url: "/crm/emails/bulk-label", method: "PATCH", data }),
      invalidatesTags: ["Email", "Dashboard"],
    }),
    assignEmails: b.mutation<void, { ids: string[]; teamId?: string; assigneeId?: string }>({
      query: (data) => ({ url: "/crm/emails/bulk-assign", method: "PATCH", data }),
      invalidatesTags: ["Email", "Dashboard", "Team"],
    }),
    updateLeadStatus: b.mutation<Email, { id: string; leadStatus: LeadStatus }>({
      query: ({ id, leadStatus }) => ({
        url: `/crm/emails/${id}/status`,
        method: "PATCH",
        data: { leadStatus },
      }),
      invalidatesTags: (_r, _e, { id }) => ["Email", { type: "Email", id }, "Dashboard"],
    }),
    replyToEmail: b.mutation<void, { id: string; subject: string; body: string; force?: boolean }>({
      query: ({ id, ...data }) => ({
        url: `/crm/emails/${id}/reply`,
        method: "POST",
        data,
      }),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Email", id }],
    }),
    getTemplates: b.query<EmailTemplate[], void>({
      query: () => ({ url: "/crm/templates", method: "GET" }),
      transformResponse: (res: EmailTemplate[] | { items?: EmailTemplate[] }) =>
        Array.isArray(res) ? res : (res.items ?? []),
      providesTags: ["Template"],
    }),
    sendTemplateEmail: b.mutation<void, SendEmailPayload>({
      query: (data) => ({ url: "/crm/emails/send", method: "POST", data }),
      invalidatesTags: ["Email", "Dashboard"],
    }),
    syncInbox: b.mutation<{ imported: number; skipped: number }, void>({
      query: () => ({ url: "/crm/emails/sync", method: "POST" }),
      invalidatesTags: ["Email", "Dashboard"],
    }),
    getTasks: b.query<Paged<Task>, { status?: TaskStatus | ""; page?: number }>({
      query: (params) => ({ url: "/crm/tasks", method: "GET", params }),
      transformResponse: (items: Task[], meta) => ({
        items: Array.isArray(items) ? items : [],
        meta: meta?.meta ?? { page: 1, limit: 20, total: 0, totalPages: 1 },
      }),
      providesTags: ["Task"],
    }),
    createTask: b.mutation<
      Task,
      {
        title: string;
        description?: string;
        priority: TaskPriority;
        dueDate?: string;
        assigneeId: string;
        emailId?: string;
      }
    >({
      query: (data) => ({ url: "/crm/tasks", method: "POST", data }),
      invalidatesTags: ["Task", "Dashboard"],
    }),
    updateTaskStatus: b.mutation<Task, { id: string; status: TaskStatus }>({
      query: ({ id, status }) => ({
        url: `/crm/tasks/${id}`,
        method: "PATCH",
        data: { status },
      }),
      invalidatesTags: ["Task", "Dashboard"],
    }),
  }),
});

export const {
  useGetCrmDashboardQuery,
  useGetCrmWebsitesQuery,
  useAssignWebsiteLeaderMutation,
  useGetTeamsQuery,
  useGetTeamDetailQuery,
  useCreateTeamMutation,
  useUpdateTeamMutation,
  useAddTeamMemberMutation,
  useRemoveTeamMemberMutation,
  useGetEmailsQuery,
  useGetEmailDetailQuery,
  useCreateManualLeadMutation,
  useLabelEmailsMutation,
  useAssignEmailsMutation,
  useUpdateLeadStatusMutation,
  useReplyToEmailMutation,
  useGetTemplatesQuery,
  useSendTemplateEmailMutation,
  useSyncInboxMutation,
  useGetTasksQuery,
  useCreateTaskMutation,
  useUpdateTaskStatusMutation,
} = crmApi;
