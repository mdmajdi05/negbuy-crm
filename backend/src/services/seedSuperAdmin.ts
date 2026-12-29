import { connectMongo } from "../config/db.ts";
import { env } from "../config/env.ts";
import { getPermissionsForRoleAndModules } from "../middleware/auth.ts";
import { User } from "../models/user.model.ts";
import { hashPassword } from "../utils/hash.ts";

const FORBIDDEN_DEFAULT_PASSWORDS = new Set([
  "admin@1234",
  "admin@123",
  "password",
  "password123",
  "changeme",
  "123456789012",
]);

export interface BootstrapAdminOptions {
  email?: string;
  password?: string;
  name?: string;
  phone?: string;
  forceUpdate?: boolean;
}

/**
 * Manual, one-time Super Admin bootstrap helper.
 * NEVER invoked automatically during server startup.
 * Refuses missing, weak, or placeholder credentials and refuses to overwrite
 * an existing user unless forceUpdate is explicitly true.
 */
export async function seedSuperAdmin(options: BootstrapAdminOptions = {}): Promise<void> {
  const email = (options.email ?? env.superAdminEmail).trim().toLowerCase();
  const password = options.password ?? env.superAdminPassword;
  const name = (options.name ?? process.env.SUPER_ADMIN_NAME ?? "Super Admin").trim();
  const phone = (options.phone ?? process.env.SUPER_ADMIN_PHONE ?? "").trim();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("A valid SUPER_ADMIN_EMAIL is required for admin bootstrap.");
  }
  if (!password || password.length < 12) {
    throw new Error("SUPER_ADMIN_PASSWORD must be at least 12 characters long.");
  }
  if (
    password.startsWith("CHANGE_ME") ||
    FORBIDDEN_DEFAULT_PASSWORDS.has(password.toLowerCase())
  ) {
    throw new Error("Refusing to bootstrap admin with a weak or placeholder password.");
  }

  await connectMongo();

  const permissions = getPermissionsForRoleAndModules("SUPER_ADMIN", ["CRM", "CMS", "HRMS"]);
  const existing = await User.findOne({ email });

  if (existing) {
    if (!options.forceUpdate) {
      throw new Error(
        `User already exists for ${email}. Pass --force explicitly if you intend to update role/password.`,
      );
    }
    existing.name = name || existing.name;
    if (phone) existing.phone = phone;
    existing.passwordHash = hashPassword(password);
    existing.role = "SUPER_ADMIN";
    existing.modules = ["CRM", "CMS", "HRMS"];
    existing.permissions = permissions;
    existing.isActive = true;
    existing.isVerified = true;
    await existing.save();
    console.log(`[BOOTSTRAP] Updated existing Super Admin in MongoDB: ${email}`);
    return;
  }

  await User.create({
    email,
    name: name || "Super Admin",
    phone: phone || "+0 000 0000",
    passwordHash: hashPassword(password),
    role: "SUPER_ADMIN",
    modules: ["CRM", "CMS", "HRMS"],
    permissions,
    isActive: true,
    isVerified: true,
  });

  console.log(`[BOOTSTRAP] Created initial Super Admin in MongoDB: ${email}`);
}
