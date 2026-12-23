import { Router } from "express";
import { authRouter } from "./auth.routes.ts";
import { cmsRouter, uploadsRouter } from "./cms/cms.routes.ts";
import { crmRouter } from "./crm/crm.routes.ts";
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
apiRouter.use("/cms", cmsRouter);
apiRouter.use("/uploads", uploadsRouter);
