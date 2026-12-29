import { Router } from "express";
import { authRouter } from "./auth.routes.ts";
import { cmsRouter, uploadsRouter } from "./cms/cms.routes.ts";
import { crmRouter } from "./crm/crm.routes.ts";
import { databaseRouter } from "./crm/database.routes.ts";
import { leadIntegrationsRouter, leadsRouter } from "./crm/leads.routes.ts";
import { mailServerRouter } from "./crm/mailServer.routes.ts";
import {
  automationsRouter,
  notificationsRouter,
  reportsRouter,
} from "./crm/notifications.routes.ts";
import { dashboardsRouter, permissionsRouter } from "./crm/permissions.routes.ts";
import { statusesRouter } from "./crm/statuses.routes.ts";
import { publicRouter } from "./public.routes.ts";
import { meRouter, usersRouter } from "./users.routes.ts";

export const apiRouter = Router();

apiRouter.get("/health", (_req, res) => {
  res.json({ data: { ok: true } });
});

apiRouter.use("/public", publicRouter);
apiRouter.use("/auth", authRouter);
apiRouter.use("/users", usersRouter);
apiRouter.use("/me", meRouter);
apiRouter.use("/crm", crmRouter);
apiRouter.use("/mail", mailServerRouter);
apiRouter.use("/leads", leadsRouter);
apiRouter.use("/lead-integrations", leadIntegrationsRouter);
apiRouter.use("/settings/database", databaseRouter);
apiRouter.use("/statuses", statusesRouter);
apiRouter.use("/permissions", permissionsRouter);
apiRouter.use("/dashboards", dashboardsRouter);
apiRouter.use("/notifications", notificationsRouter);
apiRouter.use("/automations", automationsRouter);
apiRouter.use("/reports", reportsRouter);
apiRouter.use("/cms", cmsRouter);
apiRouter.use("/uploads", uploadsRouter);
