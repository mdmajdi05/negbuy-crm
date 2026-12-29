import { Router } from "express";
import {
  assignWebsiteLeader,
  getCrmDashboard,
  listCrmWebsites,
} from "../../controller/crm/dashboard.controller.ts";
import {
  bulkAssignEmails,
  bulkLabelEmails,
  createManualLead,
  getEmailDetail,
  listEmails,
  replyToEmail,
  sendTemplateEmail,
  triggerInboxSync,
  updateLeadStatus,
} from "../../controller/crm/emails.controller.ts";
import { createTask, listTasks, listTemplates, updateTaskStatus } from "../../controller/crm/tasks.controller.ts";
import {
  addTeamMember,
  createTeam,
  getTeamDetail,
  listTeams,
  removeTeamMember,
  updateTeam,
} from "../../controller/crm/teams.controller.ts";
import { requireAuth, requireModule } from "../../middleware/auth.ts";
import { requireFeature } from "../../middleware/featureAuth.ts";

export const crmRouter = Router();
crmRouter.use(requireAuth, requireModule("CRM"));

crmRouter.get("/websites", listCrmWebsites);
crmRouter.patch("/websites/:id/assign-leader", requireFeature("teams:manage"), assignWebsiteLeader);
crmRouter.get("/dashboard", getCrmDashboard);

crmRouter.get("/teams", listTeams);
crmRouter.get("/teams/:id", getTeamDetail);
crmRouter.post("/teams", requireFeature("teams:manage"), createTeam);
crmRouter.patch("/teams/:id", requireFeature("teams:manage"), updateTeam);
crmRouter.post("/teams/:id/members", requireFeature("teams:manage"), addTeamMember);
crmRouter.delete("/teams/:id/members/:userId", requireFeature("teams:manage"), removeTeamMember);

crmRouter.get("/emails", listEmails);
crmRouter.get("/emails/:id", getEmailDetail);
crmRouter.post("/emails", requireFeature("leads:create"), createManualLead);
crmRouter.patch("/emails/bulk-label", requireFeature("mail:status"), bulkLabelEmails);
crmRouter.patch("/emails/bulk-assign", requireFeature("leads:assign"), bulkAssignEmails);
crmRouter.patch("/emails/:id/status", requireFeature("leads:status"), updateLeadStatus);
crmRouter.post("/emails/:id/reply", requireFeature("mail:reply"), replyToEmail);
crmRouter.post("/emails/send", requireFeature("mail:compose"), sendTemplateEmail);
crmRouter.post("/emails/sync", requireFeature("mail:inbox"), triggerInboxSync);

crmRouter.get("/templates", listTemplates);

crmRouter.get("/tasks", listTasks);
crmRouter.post("/tasks", requireFeature("tasks:manage"), createTask);
crmRouter.patch("/tasks/:id", requireFeature("tasks:manage"), updateTaskStatus);
