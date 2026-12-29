import { pool } from "./db";
import { writeAudit } from "./audit";
import { config } from "./config";

let timer: NodeJS.Timeout | undefined;

export async function runRetentionSweep() {
  const { rows: settingsRows } = await pool.query(
    "SELECT enabled, retention_days FROM retention_settings WHERE id = 1"
  );
  const settings = settingsRows[0];
  if (!settings?.enabled) return { skipped: true, reason: "retention_disabled", deleted: 0 };

  const { rows } = await pool.query(
    `WITH candidates AS (
       SELECT m.id FROM messages m
       WHERE m.deleted_at IS NULL
         AND m.received_at < now() - ($1::int * interval '1 day')
         AND NOT EXISTS (
           SELECT 1 FROM protected_senders p
           WHERE lower(p.sender::text) = lower(coalesce(m.from_addr,''))
              OR (p.sender::text LIKE '@%' AND lower(m.from_addr) LIKE '%' || lower(p.sender::text))
         )
       ORDER BY m.received_at ASC
       LIMIT 5000
     )
     UPDATE messages m SET deleted_at = now(), deleted_by = 'retention-worker', original_folder = m.folder
     FROM candidates c WHERE m.id = c.id
     RETURNING m.id`,
    [settings.retention_days]
  );
  if (rows.length) {
    await writeAudit({ action: "retention.soft_delete", resourceType: "message_batch", details: { count: rows.length, retentionDays: settings.retention_days } });
  }
  return { skipped: false, deleted: rows.length };
}

export function startRetentionWorker() {
  if (config.RETENTION_WORKER_ENABLED !== "true" || timer) return;
  const interval = config.RETENTION_INTERVAL_MINUTES * 60_000;
  timer = setInterval(() => {
    runRetentionSweep().catch((error) => console.error("retention sweep failed", error));
  }, interval);
  timer.unref();
  runRetentionSweep().catch((error) => console.error("initial retention sweep failed", error));
}
