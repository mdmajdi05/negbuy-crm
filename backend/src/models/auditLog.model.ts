import mongoose, { Schema } from "mongoose";
import type { AuthedRequest } from "../middleware/auth.ts";

const auditLogSchema = new Schema(
  {
    actorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    actorName: { type: String, required: true },
    actorRole: { type: String, default: "SYSTEM" },
    action: { type: String, required: true, index: true },
    targetType: { type: String, required: true },
    targetId: { type: String, default: null },
    details: { type: Schema.Types.Mixed, default: {} },
    ip: { type: String, default: null },
  },
  { timestamps: true },
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });

export const AuditLog = mongoose.models.AuditLog || mongoose.model("AuditLog", auditLogSchema);

export async function recordAuditLog(
  req: AuthedRequest,
  params: {
    action: string;
    targetType: string;
    targetId?: string | null;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    await AuditLog.create({
      actorId: req.user?._id ?? null,
      actorName: req.user?.name ?? "System",
      actorRole: req.user?.role ?? "SYSTEM",
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId ?? null,
      details: params.details ?? {},
      ip: req.ip ?? null,
    });
  } catch (err) {
    console.warn("[AuditLog] Failed to record audit log:", err);
  }
}
