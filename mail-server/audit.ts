import { pool } from "./db";

export async function writeAudit(input: {
  actorId?: string;
  actorRole?: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string;
}) {
  await pool.query(
    `INSERT INTO audit_logs (actor_id, actor_role, action, resource_type, resource_id, details, ip_address)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [input.actorId ?? "system", input.actorRole ?? "system", input.action,
      input.resourceType, input.resourceId ?? null, JSON.stringify(input.details ?? {}), input.ipAddress ?? null]
  );
}
