import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  S3_BUCKET: z.string().min(1),
  S3_REGION: z.string().default("us-east-1"),
  S3_ENDPOINT: z.string().optional(),
  S3_FORCE_PATH_STYLE: z.enum(["true", "false"]).default("false"),
  API_TOKEN: z.string().min(32),
  API_HOST: z.string().default("127.0.0.1"),
  API_PORT: z.coerce.number().default(3000),
  LMTP_HOST: z.string().default("127.0.0.1"),
  LMTP_PORT: z.coerce.number().default(2424),
  SMTP_RELAY_HOST: z.string().default("127.0.0.1"),
  SMTP_RELAY_PORT: z.coerce.number().default(25),
  RSPAMD_MILTER_HOST: z.string().default("127.0.0.1"),
  RSPAMD_MILTER_PORT: z.coerce.number().default(11332),
  MAX_MESSAGE_MB: z.coerce.number().default(25),
  MAIL_HOSTNAME: z.string().optional(),
  MAIL_PUBLIC_IPV4: z.string().optional(),
  SES_SPF_INCLUDE: z.string().default('amazonses.com'),
  DOMAIN_PROVISIONER_URL: z.string().url().optional(),
  DOMAIN_PROVISIONER_TOKEN: z.string().optional(),
  RSPAMD_DKIM_DIR: z.string().default('/var/lib/rspamd/dkim'),
  RETENTION_WORKER_ENABLED: z.enum(['true', 'false']).default('false'),
  RETENTION_INTERVAL_MINUTES: z.coerce.number().min(5).default(60),
  SES_EVENT_SECRET: z.string().optional(),
  SES_SNS_TOPIC_ARN: z.string().optional(),
  MAIL_SES_ENCRYPTION_KEY: z.string().optional(),
  CRM_IDENTITY_SECRET: z.string().optional(),
});

export const config = schema.parse(process.env);

if (process.env.NODE_ENV === "production") {
  const errs: string[] = [];
  if (!config.CRM_IDENTITY_SECRET || config.CRM_IDENTITY_SECRET.length < 32) {
    errs.push("CRM_IDENTITY_SECRET (min 32 random chars) is required in production.");
  }
  if (!config.MAIL_PUBLIC_IPV4) {
    errs.push("MAIL_PUBLIC_IPV4 is required in production for domain onboarding.");
  }
  if (errs.length > 0) {
    throw new Error(`[MAIL-SERVER ENV] Invalid production config:\n - ${errs.join("\n - ")}`);
  }
}