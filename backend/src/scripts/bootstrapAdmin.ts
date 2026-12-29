import mongoose from "mongoose";
import { seedSuperAdmin } from "../services/seedSuperAdmin.ts";

/**
 * One-time CLI bootstrap for the initial Super Admin account.
 *
 * Example (production Docker):
 *   docker compose -f backend/docker-compose.yml exec \
 *     -e SUPER_ADMIN_EMAIL="you@negbuy.tech" \
 *     -e SUPER_ADMIN_PASSWORD="<strong-12+-char-password>" \
 *     -e SUPER_ADMIN_NAME="Negbuy Admin" \
 *     crm-backend node --experimental-strip-types src/scripts/bootstrapAdmin.ts
 *
 * Pass --force only if you intentionally want to rotate an existing user to SUPER_ADMIN.
 */
const forceUpdate = process.argv.includes("--force");

try {
  await seedSuperAdmin({ forceUpdate });
} catch (err) {
  console.error("[BOOTSTRAP] Failed:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close().catch(() => {});
  }
}
