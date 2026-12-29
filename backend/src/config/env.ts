import fs from "node:fs";
import path from "node:path";

// Lightweight .env loader (no external dependency required)
const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

export const env = {
  port: Number(process.env.PORT ?? 4000),
  isProd: process.env.NODE_ENV === "production",
  mongodbUri: process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/erp_crm",
  superAdminEmail: process.env.SUPER_ADMIN_EMAIL ?? "admin@erp.local",
  superAdminPassword: process.env.SUPER_ADMIN_PASSWORD ?? "Admin@1234",
  smtpHost: process.env.SMTP_HOST ?? "smtp.gmail.com",
  smtpPort: Number(process.env.SMTP_PORT ?? 465),
  smtpUser: process.env.SMTP_USER ?? "",
  smtpFrom: process.env.SMTP_FROM ?? process.env.SMTP_USER ?? "",
  imapHost: process.env.IMAP_HOST ?? "imap.gmail.com",
  imapPort: Number(process.env.IMAP_PORT ?? 993),
  appPassword: process.env.APP_PASSWORD ?? "",
  redisUrl: process.env.REDIS_URL ?? "",
  mailApiBaseUrl: (process.env.MAIL_API_BASE_URL ?? "").trim(),
  mailApiToken: (process.env.MAIL_API_TOKEN ?? "").trim(),
  mailCrmIdentitySecret: (process.env.MAIL_CRM_IDENTITY_SECRET ?? "").trim(),
  mailAllowInsecureHttp: process.env.MAIL_ALLOW_INSECURE_HTTP === "true",
  mailApiBodyLimit: (process.env.MAIL_API_BODY_LIMIT ?? "40mb").trim(),
  crmConfigEncryptionKey: (process.env.CRM_CONFIG_ENCRYPTION_KEY ?? "").trim(),
  publicCrmBaseUrl: (process.env.PUBLIC_CRM_BASE_URL ?? "").trim(),
};

/**
 * Validates critical environment variables in production so the backend fails fast
 * instead of silently running with insecure defaults or partial mail integration config.
 */
export function validateProductionEnv(): void {
  if (!env.isProd) return;
  const errors: string[] = [];
  if (!process.env.MONGODB_URI?.trim()) {
    errors.push("MONGODB_URI is required in production.");
  }
  if (env.crmConfigEncryptionKey.length < 32) {
    errors.push("CRM_CONFIG_ENCRYPTION_KEY (min 32 random chars) is required in production.");
  }
  if (env.mailApiBaseUrl) {
    if (!env.mailApiBaseUrl.startsWith("https://")) {
      errors.push("MAIL_API_BASE_URL must use https:// in production.");
    }
    if (env.mailApiToken.length < 32) {
      errors.push("MAIL_API_TOKEN (min 32 chars) must be set when MAIL_API_BASE_URL is configured.");
    }
    if (env.mailCrmIdentitySecret.length < 32) {
      errors.push("MAIL_CRM_IDENTITY_SECRET (min 32 chars) must be set when MAIL_API_BASE_URL is configured.");
    }
  }
  if (errors.length > 0) {
    throw new Error(`[ENV] Production configuration invalid:\n - ${errors.join("\n - ")}`);
  }
}
