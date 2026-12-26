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

export const crmRouter = Router();
crmRouter.use(requireAuth, requireModule("CRM"));

crmRouter.get("/websites", listCrmWebsites);
crmRouter.patch("/websites/:id/assign-leader", assignWebsiteLeader);
crmRouter.get("/dashboard", getCrmDashboard);

crmRouter.get("/teams", listTeams);
crmRouter.get("/teams/:id", getTeamDetail);
crmRouter.post("/teams", createTeam);
crmRouter.patch("/teams/:id", updateTeam);
crmRouter.post("/teams/:id/members", addTeamMember);
crmRouter.delete("/teams/:id/members/:userId", removeTeamMember);

crmRouter.get("/emails", listEmails);
crmRouter.get("/emails/:id", getEmailDetail);
crmRouter.post("/emails", createManualLead);
crmRouter.patch("/emails/bulk-label", bulkLabelEmails);
crmRouter.patch("/emails/bulk-assign", bulkAssignEmails);
crmRouter.patch("/emails/:id/status", updateLeadStatus);
crmRouter.post("/emails/:id/reply", replyToEmail);
crmRouter.post("/emails/send", sendTemplateEmail);
crmRouter.post("/emails/sync", triggerInboxSync);

crmRouter.get("/templates", listTemplates);

crmRouter.get("/tasks", listTasks);
crmRouter.post("/tasks", createTask);
crmRouter.patch("/tasks/:id", updateTaskStatus);
