import { connectMongo } from "../config/db.ts";
import { env } from "../config/env.ts";
import { getPermissionsForRoleAndModules } from "../middleware/auth.ts";
import { User } from "../models/user.model.ts";
import { hashPassword } from "../utils/hash.ts";

/**
 * Single initial function to create the Super Admin user from backend/.env
 * and store it in MongoDB. Comment out the call in src/server.ts once created.
 */
export async function seedSuperAdmin(): Promise<void> {
  await connectMongo();

  const email = env.superAdminEmail.trim().toLowerCase();
  const password = env.superAdminPassword;

  if (!email || !password) {
    console.warn("[SEED] SUPER_ADMIN_EMAIL or SUPER_ADMIN_PASSWORD missing in .env");
    return;
  }

  const permissions = getPermissionsForRoleAndModules("SUPER_ADMIN", ["CRM", "CMS", "HRMS"]);
  const existing = await User.findOne({ email });

  if (existing) {
    existing.role = "SUPER_ADMIN";
    existing.modules = ["CRM", "CMS", "HRMS"];
    existing.permissions = permissions;
    existing.isActive = true;
    existing.isVerified = true;
    await existing.save();
    console.log(`[SEED] Super Admin already in MongoDB: ${email}`);
    return;
  }

  await User.create({
    email,
    name: "Super Admin",
    phone: "+1 555 0100",
    passwordHash: hashPassword(password),
    role: "SUPER_ADMIN",
    modules: ["CRM", "CMS", "HRMS"],
    permissions,
    isActive: true,
    isVerified: true,
  });

  console.log(`[SEED] Created Super Admin in MongoDB: ${email}`);
}
