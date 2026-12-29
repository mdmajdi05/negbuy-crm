import type { NextFunction, Response } from "express";
import { getEffectiveFeaturesForUser } from "../controller/crm/permissions.controller.ts";
import { recordAuditLog } from "../models/auditLog.model.ts";
import type { AuthedRequest } from "./auth.ts";

/**
 * Centralized backend feature-level authorization middleware.
 * Evaluates: authentication -> SUPER_ADMIN override -> role defaults -> role overrides -> user overrides.
 * Logs every denied sensitive access to AuditLog.
 */
export function requireFeature(featureKey: string) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const user = req.user;
      if (!user) {
        res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Not authenticated" } });
        return;
      }
      if (user.role === "SUPER_ADMIN") {
        next();
        return;
      }

      const effective = await getEffectiveFeaturesForUser(String(user._id), user.role);
      if (!effective.includes(featureKey)) {
        await recordAuditLog(req, {
          action: "auth.feature_denied",
          targetType: "permission",
          targetId: featureKey,
          details: { method: req.method, path: req.originalUrl, role: user.role },
        });
        res.status(403).json({
          error: {
            code: "FEATURE_PERMISSION_DENIED",
            message: `Missing required permission: ${featureKey}`,
          },
        });
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
