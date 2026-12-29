import { Router } from "express";
import {
  getDashboardPreference,
  getPermissionMatrix,
  getRoleDashboard,
  resetRoleOverrides,
  saveDashboardPreference,
  setFeatureOverride,
} from "../../controller/crm/permissions.controller.ts";
import { requireAuth, requireModule, requireRole } from "../../middleware/auth.ts";
import { requireFeature } from "../../middleware/featureAuth.ts";

export const permissionsRouter = Router();
permissionsRouter.use(requireAuth);

permissionsRouter.get("/matrix", getPermissionMatrix);
permissionsRouter.post("/override", requireRole("SUPER_ADMIN", "ADMIN"), requireFeature("permissions:manage"), setFeatureOverride);
permissionsRouter.post("/reset", requireRole("SUPER_ADMIN"), requireFeature("permissions:manage"), resetRoleOverrides);

export const dashboardsRouter = Router();
dashboardsRouter.use(requireAuth, requireModule("CRM"));

dashboardsRouter.get("/role", getRoleDashboard);
dashboardsRouter.get("/preferences", getDashboardPreference);
dashboardsRouter.put("/preferences", saveDashboardPreference);
