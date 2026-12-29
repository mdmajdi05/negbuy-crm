import { Router } from "express";
import {
  createStatus,
  getStatusHistory,
  listStatuses,
  previewRetireStatus,
  resetStatusColors,
  retireAndReassignStatus,
  updateEmailWorkflowStatus,
  updateStatus,
} from "../../controller/crm/statuses.controller.ts";
import { requireAuth, requireModule, requireRole } from "../../middleware/auth.ts";
import { requireFeature } from "../../middleware/featureAuth.ts";

export const statusesRouter = Router();
statusesRouter.use(requireAuth, requireModule("CRM"));

const adminOnly = requireRole("SUPER_ADMIN", "ADMIN");

statusesRouter.get("/", listStatuses);
statusesRouter.get("/history", getStatusHistory);
statusesRouter.post("/", adminOnly, requireFeature("statuses:manage"), createStatus);
statusesRouter.patch("/:id", adminOnly, requireFeature("statuses:manage"), updateStatus);
statusesRouter.post("/:id/retire-preview", adminOnly, requireFeature("statuses:manage"), previewRetireStatus);
statusesRouter.post("/:id/retire", adminOnly, requireFeature("statuses:manage"), retireAndReassignStatus);
statusesRouter.post("/reset-colors", adminOnly, requireFeature("statuses:manage"), resetStatusColors);
statusesRouter.patch("/emails/:id/workflow", requireFeature("mail:status"), updateEmailWorkflowStatus);
