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
};
