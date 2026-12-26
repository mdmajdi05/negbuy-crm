import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.ts";
import { apiGeneralLimiter } from "./middleware/rateLimit.ts";
import { apiRouter } from "./routes/index.ts";

export function createApp() {
  const app = express();

  app.set("trust proxy", 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(express.json({ limit: "10mb" }));
  app.use(cookieParser());

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      dbReadyState: mongoose.connection.readyState,
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  app.use("/api/v1", apiGeneralLimiter, apiRouter);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
