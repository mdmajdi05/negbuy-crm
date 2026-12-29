import { Router } from "express";
import {
  bulkAssignLeads,
  createLeadIntegration,
  createManualLeadRecord,
  deleteLeadRecord,
  exportLeadsCsv,
  getLeadDetail,
  listLeadIntegrations,
  listLeads,
  listSubmissionLogs,
  listWebhookLogs,
  regenerateIntegrationKey,
  retryWebhookLog,
  updateLeadIntegration,
  updateLeadRecord,
} from "../../controller/crm/leads.controller.ts";
import { requireAuth, requireModule, requireRole } from "../../middleware/auth.ts";
import { requireFeature } from "../../middleware/featureAuth.ts";

export const leadsRouter = Router();
leadsRouter.use(requireAuth, requireModule("CRM"));

const adminOnly = requireRole("SUPER_ADMIN", "ADMIN");
const superAdminOnly = requireRole("SUPER_ADMIN");

leadsRouter.get("/", requireFeature("leads:view"), listLeads);
leadsRouter.get("/export", requireFeature("leads:export"), exportLeadsCsv);
leadsRouter.post("/bulk-assign", requireFeature("leads:assign"), bulkAssignLeads);
leadsRouter.post("/", requireFeature("leads:create"), createManualLeadRecord);
leadsRouter.get("/:id", requireFeature("leads:view"), getLeadDetail);
leadsRouter.patch("/:id", requireFeature("leads:edit"), updateLeadRecord);
leadsRouter.delete("/:id", superAdminOnly, requireFeature("leads:delete"), deleteLeadRecord);

export const leadIntegrationsRouter = Router();
leadIntegrationsRouter.use(requireAuth, requireModule("CRM"), adminOnly, requireFeature("leads:integrations"));

leadIntegrationsRouter.get("/", listLeadIntegrations);
leadIntegrationsRouter.post("/", createLeadIntegration);
leadIntegrationsRouter.patch("/:id", updateLeadIntegration);
leadIntegrationsRouter.post("/:id/regenerate-key", regenerateIntegrationKey);
leadIntegrationsRouter.get("/logs/submissions", listSubmissionLogs);
leadIntegrationsRouter.get("/logs/webhooks", listWebhookLogs);
leadIntegrationsRouter.post("/logs/webhooks/:id/retry", retryWebhookLog);
