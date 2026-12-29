import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { env } from "./config/env.ts";
import { submitPublicLead } from "./controller/crm/leads.controller.ts";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.ts";
import { apiGeneralLimiter, publicEnquiryLimiter } from "./middleware/rateLimit.ts";
import { apiRouter } from "./routes/index.ts";

export function createApp() {
  const app = express();

  app.set("trust proxy", 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  // Larger JSON body limit strictly for Mail Server attachment proxy routes; all other APIs remain at 10mb.
  app.use("/api/v1/mail", express.json({ limit: env.mailApiBodyLimit }));
  app.use(express.json({ limit: "10mb" }));
  app.use(cookieParser());

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      dbReadyState: mongoose.connection.readyState,
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  // Public website Lead API Generator endpoint (no CRM login required; protected by key, origin, honeypot, rate-limit, spam checks)
  app.post("/api/public/v1/leads/submit/:publicFormKey", publicEnquiryLimiter, submitPublicLead);

  app.use("/api/v1", apiGeneralLimiter, apiRouter);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
