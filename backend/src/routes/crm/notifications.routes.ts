import { Router } from "express";
import {
  createAutomation,
  getCrmReports,
  getNotificationPreferences,
  listAutomations,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  toggleAutomation,
  updateNotificationPreferences,
} from "../../controller/crm/notifications.controller.ts";
import { requireAuth, requireModule, requireRole } from "../../middleware/auth.ts";
import { requireFeature } from "../../middleware/featureAuth.ts";

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get("/", listNotifications);
notificationsRouter.patch("/:id/read", markNotificationRead);
notificationsRouter.post("/read-all", markAllNotificationsRead);
notificationsRouter.get("/preferences", getNotificationPreferences);
notificationsRouter.put("/preferences", updateNotificationPreferences);

export const automationsRouter = Router();
automationsRouter.use(requireAuth, requireModule("CRM"), requireRole("SUPER_ADMIN", "ADMIN"), requireFeature("automations:manage"));

automationsRouter.get("/", listAutomations);
automationsRouter.post("/", createAutomation);
automationsRouter.patch("/:id/toggle", toggleAutomation);

export const reportsRouter = Router();
reportsRouter.use(requireAuth, requireModule("CRM"), requireRole("SUPER_ADMIN", "ADMIN", "TEAM_LEADER"), requireFeature("reports:view"));

reportsRouter.get("/", getCrmReports);
