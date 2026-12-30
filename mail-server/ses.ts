import {
  CreateEmailIdentityCommand,
  GetEmailIdentityCommand,
  SESv2Client,
} from "@aws-sdk/client-sesv2";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { config } from "./config";
import { pool } from "./db";

export type OutboundMode = "POSTFIX" | "SES";
export type SesVerificationState =
  | "not_started"
  | "pending"
  | "verified"
  | "failed"
  | "temporary_failure";
export type SesConnectionState = "not_configured" | "configured" | "healthy" | "failed";

export interface GlobalSesStatus {
  encryptionKeyConfigured: boolean;
  awsRegion: string | null;
  credentialsConfigured: boolean;
  smtpUsernameHint: string | null;
  smtpEndpointHost: string | null;
  smtpPort: number;
  connectionStatus: SesConnectionState;
  connectionError: string | null;
  lastTestedAt: string | null;
  configVersion: number;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface GlobalSesSmtpCredentials {
  awsRegion: string;
  smtpHost: string;
  smtpPort: number;
  username: string;
  password: string;
  configVersion: number;
}

export interface SesDkimRecord {
  type: "CNAME";
  host: string;
  value: string;
  purpose: string;
  status: string;
  observedValue?: string | null;
  checkedAt?: string | null;
}

export interface DomainSesIdentityInfo {
  domain: string;
  identityExists: boolean;
  identityStatus: SesVerificationState;
  dkimStatus: SesVerificationState;
  dkimTokens: string[];
  dkimRecords: SesDkimRecord[];
  error: string | null;
}

const REGION_REGEX = /^[a-z]{2}(?:-[a-z]+)+-\d+$/;
export const SES_SMTP_PORT = 587;

export function isValidAwsRegion(region: string): boolean {
  return REGION_REGEX.test(region.trim());
}

export function getSesSmtpHost(region: string): string {
  return `email-smtp.${region.trim()}.amazonaws.com`;
}

// ── AES-256-GCM Credential Encryption (MAIL_SES_ENCRYPTION_KEY) ──────────────
function getSesEncryptionKey(explicitKey?: string): Buffer {
  const raw = (explicitKey ?? config.MAIL_SES_ENCRYPTION_KEY ?? "").trim();
  if (!raw) {
    throw Object.assign(
      new Error("MAIL_SES_ENCRYPTION_KEY is not configured on the Mail Server"),
      { statusCode: 503 },
    );
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }
  if (raw.length < 32) {
    throw Object.assign(
      new Error("MAIL_SES_ENCRYPTION_KEY must be at least 32 characters (or 64 hex chars)"),
      { statusCode: 503 },
    );
  }
  return createHash("sha256").update(raw, "utf8").digest();
}

export function isSesEncryptionKeyConfigured(explicitKey?: string): boolean {
  try {
    getSesEncryptionKey(explicitKey);
    return true;
  } catch {
    return false;
  }
}

export function encryptSesSecret(plaintext: string, explicitKey?: string): string {
  const key = getSesEncryptionKey(explicitKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSesSecret(ciphertext: string, explicitKey?: string): string {
  const parts = ciphertext.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted SES secret format");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error("Corrupted encrypted SES secret payload");
  }
  const key = getSesEncryptionKey(explicitKey);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function maskSmtpUsername(username: string): string {
  const clean = username.trim();
  if (clean.length <= 8) return "****";
  return `${clean.slice(0, 4)}****${clean.slice(-4)}`;
}

// ── AWS SESv2 Client Factory (IAM Role / Default Credential Chain) ───────────
export interface SesApiLike {
  getIdentity(domain: string): Promise<{
    exists: boolean;
    verifiedForSending: boolean;
    verificationStatus?: string;
    dkimStatus?: string;
    dkimTokens: string[];
  }>;
  createIdentity(domain: string): Promise<void>;
}

type SesClientFactory = (region: string) => SesApiLike;

function mapAwsStatus(raw?: string, verifiedBool?: boolean): SesVerificationState {
  if (verifiedBool === true) return "verified";
  const s = (raw ?? "").toUpperCase();
  if (s === "SUCCESS") return "verified";
  if (s === "PENDING") return "pending";
  if (s === "FAILED") return "failed";
  if (s === "TEMPORARY_FAILURE") return "temporary_failure";
  return "pending";
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  return (
    e.name === "NotFoundException" ||
    e.Code === "NotFoundException" ||
    e.$metadata?.httpStatusCode === 404
  );
}

function defaultSesClientFactory(region: string): SesApiLike {
  // Uses default AWS SDK credential chain (IAM instance role / ECS task role / least-privilege env credentials).
  const client = new SESv2Client({ region });
  return {
    async getIdentity(domain: string) {
      try {
        const res = await client.send(new GetEmailIdentityCommand({ EmailIdentity: domain }));
        return {
          exists: true,
          verifiedForSending: Boolean(res.VerifiedForSendingStatus),
          verificationStatus: res.VerificationStatus,
          dkimStatus: res.DkimAttributes?.Status,
          dkimTokens: (res.DkimAttributes?.Tokens ?? []).filter(Boolean),
        };
      } catch (err) {
        if (isNotFoundError(err)) {
          return { exists: false, verifiedForSending: false, dkimTokens: [] };
        }
        throw err;
      }
    },
    async createIdentity(domain: string) {
      await client.send(
        new CreateEmailIdentityCommand({
          EmailIdentity: domain,
          DkimSigningAttributes: {
            NextSigningKeyLength: "RSA_2048_BIT",
          },
        }),
      );
    },
  };
}

let sesClientFactory: SesClientFactory = defaultSesClientFactory;

export function setSesClientFactoryForTests(factory?: SesClientFactory) {
  sesClientFactory = factory ?? defaultSesClientFactory;
}

export function buildSesDkimRecords(domain: string, tokens: string[], dkimStatus: string): SesDkimRecord[] {
  const cleanDomain = domain.trim().replace(/\.$/, "").toLowerCase();
  const status = dkimStatus === "verified" ? "found" : dkimStatus === "failed" ? "error" : "pending";
  return tokens
    .map((t) => t.trim().replace(/\.$/, ""))
    .filter(Boolean)
    .slice(0, 3)
    .map((token, idx) => ({
      type: "CNAME",
      host: `${token}._domainkey.${cleanDomain}`,
      value: `${token}.dkim.amazonses.com`,
      purpose: `SES DKIM ${idx + 1}`,
      status,
    }));
}

// ── Global SES Settings Storage (PostgreSQL) ─────────────────────────────────
interface SesSettingsRow {
  aws_region: string | null;
  smtp_username_encrypted: string | null;
  smtp_password_encrypted: string | null;
  smtp_username_hint: string | null;
  credentials_configured: boolean;
  connection_status: SesConnectionState;
  connection_error: string | null;
  last_tested_at: string | Date | null;
  config_version: number;
  updated_at: string | Date | null;
  updated_by: string | null;
}

function toIsoOrNull(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

export function sanitizeSesError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  // Redact any accidental credential or AWS access-key fragments before storing or returning.
  return msg
    .replace(/password[=:]\s*\S+/gi, "password=***")
    .replace(/auth[=:]\s*\S+/gi, "auth=***")
    .replace(/\b(A[KS]IA)[0-9A-Z]{16}\b/g, "$1****************")
    .slice(0, 500);
}

export async function getGlobalSesStatus(): Promise<GlobalSesStatus> {
  const { rows } = await pool.query<SesSettingsRow>(
    `SELECT aws_region, smtp_username_hint, credentials_configured,
            connection_status, connection_error, last_tested_at,
            config_version, updated_at, updated_by
     FROM ses_settings WHERE id = 1`,
  );
  const row = rows[0];
  const awsRegion = row?.aws_region ?? null;
  return {
    encryptionKeyConfigured: isSesEncryptionKeyConfigured(),
    awsRegion,
    credentialsConfigured: Boolean(row?.credentials_configured),
    smtpUsernameHint: row?.smtp_username_hint ?? null,
    smtpEndpointHost: awsRegion ? getSesSmtpHost(awsRegion) : null,
    smtpPort: SES_SMTP_PORT,
    connectionStatus: row?.connection_status ?? "not_configured",
    connectionError: row?.connection_error ?? null,
    lastTestedAt: toIsoOrNull(row?.last_tested_at),
    configVersion: Number(row?.config_version ?? 1),
    updatedAt: toIsoOrNull(row?.updated_at),
    updatedBy: row?.updated_by ?? null,
  };
}

export async function saveGlobalSesConfig(input: {
  awsRegion: string;
  smtpUsername?: string;
  smtpPassword?: string;
  actorId: string;
}): Promise<GlobalSesStatus> {
  const region = input.awsRegion.trim().toLowerCase();
  if (!isValidAwsRegion(region)) {
    throw Object.assign(
      new Error(`Invalid AWS region "${region}". Example: us-east-1, ap-south-1, eu-west-1`),
      { statusCode: 400 },
    );
  }

  const existingRes = await pool.query<SesSettingsRow>(
    `SELECT smtp_username_encrypted, smtp_password_encrypted, smtp_username_hint, credentials_configured
     FROM ses_settings WHERE id = 1`,
  );
  const existing = existingRes.rows[0];

  const hasNewUser = typeof input.smtpUsername === "string" && input.smtpUsername.trim().length > 0;
  const hasNewPass = typeof input.smtpPassword === "string" && input.smtpPassword.length > 0;
  if (hasNewUser !== hasNewPass) {
    throw Object.assign(
      new Error("Provide both SES SMTP username and password together when updating credentials."),
      { statusCode: 400 },
    );
  }

  let userEnc = existing?.smtp_username_encrypted ?? null;
  let passEnc = existing?.smtp_password_encrypted ?? null;
  let userHint = existing?.smtp_username_hint ?? null;
  let credentialsConfigured = Boolean(existing?.credentials_configured);

  if (hasNewUser && hasNewPass) {
    // Throws 503 if MAIL_SES_ENCRYPTION_KEY is missing or weak — never stores plaintext!
    userEnc = encryptSesSecret(input.smtpUsername!.trim());
    passEnc = encryptSesSecret(input.smtpPassword!);
    userHint = maskSmtpUsername(input.smtpUsername!.trim());
    credentialsConfigured = true;
  }

  const nextConnectionStatus: SesConnectionState = credentialsConfigured
    ? "configured"
    : "not_configured";

  await pool.query(
    `INSERT INTO ses_settings (
       id, aws_region, smtp_username_encrypted, smtp_password_encrypted, smtp_username_hint,
       credentials_configured, connection_status, connection_error, config_version, updated_at, updated_by
     ) VALUES (1, $1, $2, $3, $4, $5, $6, NULL, 1, now(), $7)
     ON CONFLICT (id) DO UPDATE SET
       aws_region = EXCLUDED.aws_region,
       smtp_username_encrypted = EXCLUDED.smtp_username_encrypted,
       smtp_password_encrypted = EXCLUDED.smtp_password_encrypted,
       smtp_username_hint = EXCLUDED.smtp_username_hint,
       credentials_configured = EXCLUDED.credentials_configured,
       connection_status = EXCLUDED.connection_status,
       connection_error = NULL,
       config_version = ses_settings.config_version + 1,
       updated_at = now(),
       updated_by = EXCLUDED.updated_by`,
    [region, userEnc, passEnc, userHint, credentialsConfigured, nextConnectionStatus, input.actorId],
  );

  return getGlobalSesStatus();
}

export async function getGlobalSesSmtpCredentials(): Promise<GlobalSesSmtpCredentials> {
  const { rows } = await pool.query<SesSettingsRow>(
    `SELECT aws_region, smtp_username_encrypted, smtp_password_encrypted,
            credentials_configured, config_version
     FROM ses_settings WHERE id = 1`,
  );
  const row = rows[0];
  if (!row || !row.aws_region) {
    throw Object.assign(new Error("Global Amazon SES AWS region is not configured."), {
      statusCode: 409,
    });
  }
  if (!row.credentials_configured || !row.smtp_username_encrypted || !row.smtp_password_encrypted) {
    throw Object.assign(new Error("Global Amazon SES SMTP credentials are not configured."), {
      statusCode: 409,
    });
  }
  const username = decryptSesSecret(row.smtp_username_encrypted);
  const password = decryptSesSecret(row.smtp_password_encrypted);
  return {
    awsRegion: row.aws_region,
    smtpHost: getSesSmtpHost(row.aws_region),
    smtpPort: SES_SMTP_PORT,
    username,
    password,
    configVersion: Number(row.config_version ?? 1),
  };
}

export async function recordSesConnectionTest(ok: boolean, errorMessage?: string | null) {
  await pool.query(
    `UPDATE ses_settings
     SET connection_status = $1,
         connection_error = $2,
         last_tested_at = now(),
         updated_at = now()
     WHERE id = 1`,
    [ok ? "healthy" : "failed", ok ? null : (errorMessage ?? "Connection test failed").slice(0, 500)],
  );
}

type Queryable = {
  query: (text: string, values?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }>;
};

async function withDbTransaction<T>(fn: (client: Queryable) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client as unknown as Queryable);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// ── Domain Identity Creation, Verification & Record Persistence ──────────────
async function syncSesDkimDnsRecords(
  client: Queryable,
  domainId: string,
  domain: string,
  tokens: string[],
  dkimStatus: SesVerificationState,
) {
  const records = buildSesDkimRecords(domain, tokens, dkimStatus);
  const dbStatus = dkimStatus === "verified" ? "found" : dkimStatus === "failed" ? "error" : "pending";
  for (const r of records) {
    // Only touches source='ses' CNAME records; never overwrites MX/A/SPF/Rspamd-DKIM/DMARC records.
    await client.query(
      `INSERT INTO domain_dns_records (domain_id, record_type, host, value, purpose, source, required, last_status, checked_at)
       VALUES ($1, 'CNAME', $2, $3, $4, 'ses', false, $5, now())
       ON CONFLICT (domain_id, record_type, host, value)
       DO UPDATE SET
         purpose = EXCLUDED.purpose,
         source = 'ses',
         last_status = EXCLUDED.last_status,
         checked_at = now()`,
      [domainId, r.host, r.value, r.purpose, dbStatus],
    );
  }
  return records;
}

export async function setupDomainSesIdentity(domainId: string, domain: string): Promise<DomainSesIdentityInfo> {
  const status = await getGlobalSesStatus();
  if (!status.awsRegion) {
    throw Object.assign(
      new Error("Configure the global Amazon SES AWS region first before setting up a domain identity."),
      { statusCode: 409 },
    );
  }

  const ses = sesClientFactory(status.awsRegion);
  const cleanDomain = domain.trim().toLowerCase();

  try {
    let identity = await ses.getIdentity(cleanDomain);
    let createdNow = false;
    if (!identity.exists) {
      await ses.createIdentity(cleanDomain);
      createdNow = true;
      identity = await ses.getIdentity(cleanDomain);
    }

    const identityStatus = mapAwsStatus(identity.verificationStatus, identity.verifiedForSending);
    const dkimStatus = mapAwsStatus(identity.dkimStatus);
    const tokens = identity.dkimTokens.slice(0, 3);

    const dkimRecords = await withDbTransaction(async (client) => {
      await client.query(
        `UPDATE domains
         SET ses_identity_status = $2,
             ses_dkim_status = $3,
             ses_dkim_tokens = $4,
             ses_identity_created_at = CASE WHEN $5::boolean OR ses_identity_created_at IS NULL THEN now() ELSE ses_identity_created_at END,
             ses_last_verified_at = now(),
             ses_setup_error = NULL,
             updated_at = now()
         WHERE id = $1`,
        [domainId, identityStatus, dkimStatus, tokens, createdNow],
      );
      return syncSesDkimDnsRecords(client, domainId, cleanDomain, tokens, dkimStatus);
    });

    return {
      domain: cleanDomain,
      identityExists: identity.exists,
      identityStatus,
      dkimStatus,
      dkimTokens: tokens,
      dkimRecords,
      error: null,
    };
  } catch (err) {
    const message = sanitizeSesError(err);
    await pool.query(
      `UPDATE domains
       SET ses_setup_error = $2,
           updated_at = now()
       WHERE id = $1`,
      [domainId, message],
    );
    throw Object.assign(new Error(`AWS SES setup failed: ${message}`), { statusCode: 502 });
  }
}

export async function verifyDomainSesIdentity(domainId: string, domain: string): Promise<DomainSesIdentityInfo> {
  const status = await getGlobalSesStatus();
  if (!status.awsRegion) {
    throw Object.assign(new Error("Global Amazon SES AWS region is not configured."), {
      statusCode: 409,
    });
  }

  const ses = sesClientFactory(status.awsRegion);
  const cleanDomain = domain.trim().toLowerCase();

  try {
    const identity = await ses.getIdentity(cleanDomain);
    if (!identity.exists) {
      await pool.query(
        `UPDATE domains
         SET ses_identity_status = 'not_started',
             ses_dkim_status = 'not_started',
             ses_last_verified_at = now(),
             ses_setup_error = 'SES domain identity does not exist in AWS yet. Click "Set up Amazon SES".',
             updated_at = now()
         WHERE id = $1`,
        [domainId],
      );
      return {
        domain: cleanDomain,
        identityExists: false,
        identityStatus: "not_started",
        dkimStatus: "not_started",
        dkimTokens: [],
        dkimRecords: [],
        error: 'SES domain identity does not exist in AWS yet. Click "Set up Amazon SES".',
      };
    }

    const identityStatus = mapAwsStatus(identity.verificationStatus, identity.verifiedForSending);
    const dkimStatus = mapAwsStatus(identity.dkimStatus);
    const tokens = identity.dkimTokens.slice(0, 3);

    const dkimRecords = await withDbTransaction(async (client) => {
      await client.query(
        `UPDATE domains
         SET ses_identity_status = $2,
             ses_dkim_status = $3,
             ses_dkim_tokens = $4,
             ses_identity_created_at = COALESCE(ses_identity_created_at, now()),
             ses_last_verified_at = now(),
             ses_setup_error = NULL,
             updated_at = now()
         WHERE id = $1`,
        [domainId, identityStatus, dkimStatus, tokens],
      );
      return syncSesDkimDnsRecords(client, domainId, cleanDomain, tokens, dkimStatus);
    });

    return {
      domain: cleanDomain,
      identityExists: true,
      identityStatus,
      dkimStatus,
      dkimTokens: tokens,
      dkimRecords,
      error: null,
    };
  } catch (err) {
    const message = sanitizeSesError(err);
    await pool.query(
      `UPDATE domains
       SET ses_setup_error = $2,
           ses_last_verified_at = now(),
           updated_at = now()
       WHERE id = $1`,
      [domainId, message],
    );
    throw Object.assign(new Error(`AWS SES verification failed: ${message}`), { statusCode: 502 });
  }
}

export async function getDomainSesStatus(domainId: string) {
  const { rows } = await pool.query<{
    id: string;
    domain: string;
    active: boolean;
    status: string;
    outbound_mode: OutboundMode;
    ses_identity_status: SesVerificationState;
    ses_dkim_status: SesVerificationState;
    ses_dkim_tokens: string[];
    ses_identity_created_at: string | Date | null;
    ses_last_verified_at: string | Date | null;
    ses_setup_error: string | null;
  }>(
    `SELECT id, domain, active, status, outbound_mode,
            ses_identity_status, ses_dkim_status, ses_dkim_tokens,
            ses_identity_created_at, ses_last_verified_at, ses_setup_error
     FROM domains WHERE id = $1`,
    [domainId],
  );
  const d = rows[0];
  if (!d) return null;

  const { rows: dkimRows } = await pool.query<{
    id: string;
    record_type: string;
    host: string;
    value: string;
    purpose: string;
    last_status: string;
    observed_value: string | null;
    checked_at: string | Date | null;
  }>(
    `SELECT id, record_type, host, value, purpose, last_status, observed_value, checked_at
     FROM domain_dns_records
     WHERE domain_id = $1 AND record_type = 'CNAME' AND (source = 'ses' OR purpose ILIKE 'SES DKIM%')
     ORDER BY purpose, host`,
    [domainId],
  );

  const globalStatus = await getGlobalSesStatus();
  const blockers = computeStaticEnableBlockers(d, globalStatus);

  return {
    domainId: d.id,
    domain: d.domain,
    domainStatus: d.status,
    domainActive: d.active,
    outboundMode: d.outbound_mode ?? "POSTFIX",
    identityStatus: d.ses_identity_status ?? "not_started",
    dkimStatus: d.ses_dkim_status ?? "not_started",
    dkimTokens: d.ses_dkim_tokens ?? [],
    dkimRecords: dkimRows.map((r) => ({
      id: r.id,
      type: "CNAME" as const,
      host: r.host,
      value: r.value,
      purpose: r.purpose,
      status: r.last_status,
      observedValue: r.observed_value,
      checkedAt: toIsoOrNull(r.checked_at),
    })),
    identityCreatedAt: toIsoOrNull(d.ses_identity_created_at),
    lastVerifiedAt: toIsoOrNull(d.ses_last_verified_at),
    setupError: d.ses_setup_error ?? null,
    canEnableSes: blockers.length === 0,
    enableBlockers: blockers,
    globalSesConfigured: Boolean(globalStatus.awsRegion && globalStatus.credentialsConfigured),
  };
}

export function computeStaticEnableBlockers(
  domainRow: {
    active?: boolean | null;
    status?: string | null;
    ses_identity_status?: string | null;
    ses_dkim_status?: string | null;
    ses_identity_created_at?: unknown;
  },
  globalStatus: GlobalSesStatus,
): string[] {
  const blockers: string[] = [];
  if (domainRow.active === false || (domainRow.status && domainRow.status !== "active")) {
    blockers.push(
      `Domain must be active before enabling SES (current status: "${domainRow.status ?? "inactive"}").`,
    );
  }
  if (!globalStatus.encryptionKeyConfigured) {
    blockers.push("MAIL_SES_ENCRYPTION_KEY is not configured on the Mail Server.");
  }
  if (!globalStatus.awsRegion) {
    blockers.push("Global Amazon SES AWS region is not configured.");
  }
  if (!globalStatus.credentialsConfigured) {
    blockers.push("Global Amazon SES SMTP credentials are not configured.");
  }
  if (!domainRow.ses_identity_created_at && (domainRow.ses_identity_status ?? "not_started") === "not_started") {
    blockers.push('Domain SES identity does not exist yet. Click "Set up Amazon SES".');
  }
  if (domainRow.ses_identity_status !== "verified") {
    blockers.push(
      `Domain identity verification is "${domainRow.ses_identity_status ?? "not_started"}" (must be "verified").`,
    );
  }
  if (domainRow.ses_dkim_status !== "verified") {
    blockers.push(
      `Domain Easy DKIM verification is "${domainRow.ses_dkim_status ?? "not_started"}" (must be "verified").`,
    );
  }
  return blockers;
}

export async function validateAndEnableDomainSes(domainId: string, domain: string) {
  const globalStatus = await getGlobalSesStatus();
  const blockers: string[] = [];

  const domStateRes = await pool.query<{ active: boolean; status: string }>(
    `SELECT active, status FROM domains WHERE id = $1`,
    [domainId],
  );
  const domState = domStateRes.rows[0];
  if (!domState || !domState.active || domState.status !== "active") {
    blockers.push(
      `Domain must be active before enabling SES (current status: "${domState?.status ?? "not_found"}").`,
    );
  }

  if (!globalStatus.encryptionKeyConfigured) {
    blockers.push("MAIL_SES_ENCRYPTION_KEY is not configured on the Mail Server.");
  }
  if (!globalStatus.awsRegion) {
    blockers.push("Global Amazon SES AWS region is not configured.");
  }
  if (!globalStatus.credentialsConfigured) {
    blockers.push("Global Amazon SES SMTP credentials are not configured.");
  }

  // Always verify live AWS API auth + identity + DKIM status before allowing SES activation.
  let liveInfo: DomainSesIdentityInfo | null = null;
  if (globalStatus.awsRegion) {
    try {
      liveInfo = await verifyDomainSesIdentity(domainId, domain);
      if (!liveInfo.identityExists) {
        blockers.push('Domain identity does not exist in AWS SES. Click "Set up Amazon SES".');
      } else {
        if (liveInfo.identityStatus !== "verified") {
          blockers.push(`AWS SES identity verification is "${liveInfo.identityStatus}" (must be "verified").`);
        }
        if (liveInfo.dkimStatus !== "verified") {
          blockers.push(`AWS SES DKIM verification is "${liveInfo.dkimStatus}" (must be "verified").`);
        }
      }
    } catch (err) {
      blockers.push(sanitizeSesError(err));
    }
  }

  if (blockers.length > 0) {
    return { enabled: false as const, outboundMode: "POSTFIX" as const, blockers };
  }

  const { rowCount } = await pool.query(
    `UPDATE domains SET outbound_mode = 'SES', ses_setup_error = NULL, updated_at = now()
     WHERE id = $1 AND active = true AND status = 'active'`,
    [domainId],
  );
  if (!rowCount) {
    return {
      enabled: false as const,
      outboundMode: "POSTFIX" as const,
      blockers: ["Domain became inactive before SES could be enabled."],
    };
  }
  return { enabled: true as const, outboundMode: "SES" as const, blockers: [] as string[], identity: liveInfo };
}

export async function disableDomainSes(domainId: string) {
  const { rowCount } = await pool.query(
    `UPDATE domains SET outbound_mode = 'POSTFIX', updated_at = now() WHERE id = $1`,
    [domainId],
  );
  if (!rowCount) return false;
  return true;
}
