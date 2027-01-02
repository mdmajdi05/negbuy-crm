import Fastify, { FastifyRequest } from "fastify";
import sanitizeHtml from "sanitize-html";
import { z } from "zod";
import { timingSafeEqual, createHmac, createVerify, randomUUID } from "node:crypto";
import { resolve4, resolveMx, resolveTxt, resolveCname } from "node:dns/promises";
import { connect as netConnect } from "node:net";
import { config } from "./config";
import { pool } from "./db";
import { presign, checkS3, deleteObject, getObjectBuffer } from "./s3";
import { sendMail, invalidateSesTransportCache, testSesSmtpConnection } from "./outbound";
import { provisionDomain } from "./domain-provisioning";
import { writeAudit } from "./audit";
import {
  deleteGlobalAwsApiConfig,
  disableDomainSes,
  getDomainSesStatus,
  getGlobalSesStatus,
  isSesEncryptionKeyConfigured,
  saveGlobalAwsApiConfig,
  saveGlobalSesConfig,
  setupDomainSesIdentity,
  testAwsSesApiConnection,
  validateAndEnableDomainSes,
  verifyDomainSesIdentity,
} from "./ses";

const CREDENTIAL_TEST_WINDOW_MS = 15 * 60 * 1000;
const CREDENTIAL_TEST_MAX_PER_ACTOR = 10;
const CREDENTIAL_TEST_MAX_GLOBAL = 20;
const CREDENTIAL_TEST_MAP_CAP = 500;
const credentialTestHits = new Map<string, number[]>();

export function resetRateLimitsForTests() {
  credentialTestHits.clear();
}

function pruneExpiredHits(cutoff: number) {
  for (const [k, timestamps] of credentialTestHits.entries()) {
    const active = timestamps.filter((t) => t > cutoff);
    if (active.length === 0) credentialTestHits.delete(k);
    else if (active.length !== timestamps.length) credentialTestHits.set(k, active);
  }
  if (credentialTestHits.size > CREDENTIAL_TEST_MAP_CAP) {
    // Evict oldest non-global entries if somehow flooded.
    for (const k of credentialTestHits.keys()) {
      if (k.startsWith("global:")) continue;
      credentialTestHits.delete(k);
      if (credentialTestHits.size <= CREDENTIAL_TEST_MAP_CAP) break;
    }
  }
}

function checkBucket(key: string, max: number, now: number, cutoff: number): { allowed: boolean; retryAfterSec: number; recent: number[] } {
  const recent = (credentialTestHits.get(key) ?? []).filter((t) => t > cutoff);
  if (recent.length >= max) {
    const oldest = recent[0] ?? now;
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((oldest + CREDENTIAL_TEST_WINDOW_MS - now) / 1000)),
      recent,
    };
  }
  return { allowed: true, retryAfterSec: 0, recent };
}

function checkCredentialTestRateLimit(actorId: string, bucket: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - CREDENTIAL_TEST_WINDOW_MS;
  pruneExpiredHits(cutoff);

  const actorKey = `actor:${bucket}:${actorId}`;
  const globalKey = `global:${bucket}`;
  const actorCheck = checkBucket(actorKey, CREDENTIAL_TEST_MAX_PER_ACTOR, now, cutoff);
  if (!actorCheck.allowed) return { allowed: false, retryAfterSec: actorCheck.retryAfterSec };
  const globalCheck = checkBucket(globalKey, CREDENTIAL_TEST_MAX_GLOBAL, now, cutoff);
  if (!globalCheck.allowed) return { allowed: false, retryAfterSec: globalCheck.retryAfterSec };

  actorCheck.recent.push(now);
  globalCheck.recent.push(now);
  credentialTestHits.set(actorKey, actorCheck.recent);
  credentialTestHits.set(globalKey, globalCheck.recent);
  return { allowed: true, retryAfterSec: 0 };
}

const emailSchema = z.string().email().transform((v) => v.toLowerCase());
const uuidSchema = z.string().uuid();
const domainSchema = z.string().trim().toLowerCase().regex(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/);
const folderSchema = z.enum(["inbox", "sent", "spam", "trash"]);
const cryptoRandomToken = () => randomUUID().replace(/-/g, "");

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sanitizeEmailHtml(rawHtml: string): string {
  return sanitizeHtml(rawHtml, {
    allowedTags: [
      "p", "br", "b", "strong", "i", "em", "u", "s", "a",
      "ul", "ol", "li", "blockquote", "pre", "code", "hr",
      "h1", "h2", "h3", "h4", "h5", "h6",
      "table", "thead", "tbody", "tfoot", "tr", "th", "td",
      "div", "span", "img",
    ],
    allowedAttributes: {
      a: ["href", "target", "rel"],
      img: ["src", "alt", "width", "height"],
      "*": ["style", "class"],
    },
    allowedSchemes: ["http", "https", "mailto", "cid"],
    disallowedTagsMode: "discard",
  });
}

export function normalizeExpectedMx(
  rawValue: string,
  priority: number | null,
): { priority: number | null; exchange: string } {
  const cleaned = rawValue.trim().replace(/\.$/, "").toLowerCase();
  const match = cleaned.match(/^(\d+)\s+(.+)$/);
  if (match) {
    const parsedPriority = Number(match[1]);
    const exchange = (match[2] ?? "").trim().replace(/\.$/, "").toLowerCase();
    return { priority: Number.isFinite(parsedPriority) ? parsedPriority : priority, exchange };
  }
  return { priority, exchange: cleaned };
}

export function compareMxRecord(
  observed: Array<{ priority: number; exchange: string }>,
  rawExpectedValue: string,
  expectedPriority: number | null,
): boolean {
  const target = normalizeExpectedMx(rawExpectedValue, expectedPriority);
  if (!target.exchange) return false;
  return observed.some((entry) => {
    const obsExchange = entry.exchange.trim().replace(/\.$/, "").toLowerCase();
    if (obsExchange !== target.exchange) return false;
    return target.priority === null || entry.priority === target.priority;
  });
}

export function parseMailboxList(raw?: string): string[] | null {
  if (!raw || !raw.trim()) return null;
  const items = Array.from(
    new Set(
      raw
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
  );
  if (items.length === 0) return null;
  if (items.length > 100) {
    throw Object.assign(new Error("maximum 100 mailboxes allowed in filter"), { statusCode: 400 });
  }
  for (const addr of items) {
    if (!emailSchema.safeParse(addr).success) {
      throw Object.assign(new Error(`invalid mailbox email in filter: ${addr}`), { statusCode: 400 });
    }
  }
  return items;
}

type Actor = { id: string; role: string };
function actorFor(req: FastifyRequest, allowed: string[] = ["admin", "super_admin"]): Actor {
  const id = String(req.headers["x-crm-actor"] ?? "");
  const role = String(req.headers["x-crm-role"] ?? "");
  const timestamp = String(req.headers["x-crm-timestamp"] ?? "");
  const signature = String(req.headers["x-crm-signature"] ?? "");
  if (!config.CRM_IDENTITY_SECRET || !id || !role || !timestamp || !signature) {
    throw Object.assign(new Error("signed CRM actor context is required; configure CRM_IDENTITY_SECRET"), { statusCode: 403 });
  }
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 5 * 60_000) {
    throw Object.assign(new Error("expired CRM actor context"), { statusCode: 403 });
  }
  const payload = `${timestamp}\n${req.method}\n${req.url}\n${id}\n${role}`;
  const expected = createHmac("sha256", config.CRM_IDENTITY_SECRET).update(payload).digest("hex");
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw Object.assign(new Error("invalid CRM actor signature"), { statusCode: 403 });
  }
  if (!allowed.includes(role)) throw Object.assign(new Error("insufficient role"), { statusCode: 403 });
  return { id, role };
}

async function audit(req: FastifyRequest, action: string, resourceType: string, resourceId?: string | null, details?: Record<string, unknown>) {
  const actorId = String(req.headers["x-crm-actor"] ?? "system");
  const actorRole = String(req.headers["x-crm-role"] ?? "service");
  await writeAudit({ actorId, actorRole, action, resourceType,
    ...(resourceId !== undefined ? { resourceId } : {}),
    ...(details !== undefined ? { details } : {}),
    ...(req.ip && req.ip !== "127.0.0.1" ? { ipAddress: req.ip } : {}) });
}

function tcpCheck(host: string, port: number, timeoutMs = 1800): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = netConnect({ host, port });
    const done = (ok: boolean) => { socket.destroy(); resolve(ok); };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

function flattenTxt(records: string[][]) { return records.map((parts) => parts.join("")); }
async function inspectDnsRecord(
  record: { record_type: string; host: string; value: string; priority: number | null },
  domain: string,
) {
  const type = record.record_type.toUpperCase();
  const rawHost = record.host.trim().replace(/\.$/, "");
  const host =
    rawHost === "@"
      ? domain
      : rawHost.includes(".")
        ? rawHost
        : `${rawHost}.${domain}`;
  try {
    let observed: string[] = [];
    let observedMx: Array<{ priority: number; exchange: string }> = [];
    if (type === "A") observed = (await resolve4(host)).map((v) => v.trim());
    else if (type === "MX") {
      observedMx = (await resolveMx(host)).map((x) => ({
        priority: Number(x.priority),
        exchange: x.exchange.trim().replace(/\.$/, "").toLowerCase(),
      }));
      observed = observedMx.map((x) => `${x.priority} ${x.exchange}`);
    } else if (type === "TXT") observed = flattenTxt(await resolveTxt(host));
    else if (type === "CNAME") observed = (await resolveCname(host)).map((x) => x.trim().replace(/\.$/, "").toLowerCase());
    const expected = record.value.trim().replace(/\.$/, "");
    let found = false;
    if (type === "MX") {
      found = compareMxRecord(observedMx, record.value, record.priority);
    } else if (type === "TXT" && expected.toLowerCase().startsWith("v=spf1")) {
      const spfRecords = observed.filter((v) => v.toLowerCase().startsWith("v=spf1"));
      const include = expected.match(/include:([^\s]+)/i)?.[1];
      const spfValue = spfRecords[0] ?? "";
      found = spfRecords.length === 1 && Boolean(include) && spfValue.toLowerCase().includes(`include:${include}`.toLowerCase());
    } else if (type === "TXT" && expected.toLowerCase().startsWith("v=dmarc1")) {
      found = observed.some((v) => /^v=dmarc1\s*;/i.test(v) && /;\s*p=(none|quarantine|reject)(;|$)/i.test(v));
    } else {
      found = observed.some((v) => v.trim().replace(/\.$/, "").toLowerCase() === expected.toLowerCase());
    }
    return { status: found ? "found" : observed.length ? "mismatch" : "pending", observed: observed.join(" | ") || null };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { status: code === "ENODATA" || code === "ENOTFOUND" ? "pending" : "error", observed: null };
  }
}

export function buildApiApp(opts?: { logger?: boolean }) {
  const app = Fastify({ logger: opts?.logger ?? true, bodyLimit: 40 * 1024 * 1024, trustProxy: true });
  // Amazon SNS sends JSON payloads with Content-Type: text/plain; charset=UTF-8.
  app.addContentTypeParser("text/plain", { parseAs: "string" }, (_req, body, done) => {
    try {
      const text = typeof body === "string" ? body : body.toString("utf8");
      done(null, JSON.parse(text));
    } catch {
      done(null, body);
    }
  });
  app.get("/healthz", async () => ({ ok: true, service: "mail-api", timestamp: new Date().toISOString() }));

  app.addHook("onRequest", async (req, reply) => {
    if (!req.url.startsWith("/v1")) return;
    // These public ingress endpoints authenticate the sender with SNS signatures / event HMAC instead.
    if (req.url.startsWith("/v1/webhooks/ses-sns") || req.url.startsWith("/v1/events/delivery")) return;
    const given = Buffer.from((req.headers.authorization ?? "").replace(/^Bearer\s+/i, ""));
    const expected = Buffer.from(config.API_TOKEN);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    // Enforce signed CRM actor HMAC on EVERY protected /v1/* route (read-only and mutating).
    // Individual admin/super_admin routes apply stricter role checks via actorFor().
    actorFor(req, ["member", "admin", "super_admin"]);
  });

  app.setErrorHandler((err: any, _req, reply) => {
    const status = err.statusCode ?? (err.name === "ZodError" ? 400 : 500);
    if (status >= 500) app.log.error(err);
    reply.code(status).send({ error: status >= 500 ? "internal error" : err.message });
  });

  // Service readiness: only checks dependencies reachable from this process. It does not replace external E2E tests.
  app.get("/v1/health/ready", async () => {
    const checks: Record<string, { status: string; detail?: string }> = {};
    try { await pool.query("SELECT 1"); checks.postgres = { status: "healthy" }; }
    catch { checks.postgres = { status: "failed" }; }
    try { await checkS3(); checks.s3 = { status: "healthy" }; }
    catch { checks.s3 = { status: "failed" }; }
    checks.postfix_smtp = { status: await tcpCheck(config.SMTP_RELAY_HOST, config.SMTP_RELAY_PORT) ? "healthy" : "failed" };
    checks.lmtp = { status: await tcpCheck(config.LMTP_HOST, config.LMTP_PORT) ? "healthy" : "failed" };
    checks.rspamd_milter = { status: await tcpCheck(config.RSPAMD_MILTER_HOST, config.RSPAMD_MILTER_PORT) ? "healthy" : "failed" };
    checks.ses_relay = {
      status: "not_directly_checked",
      detail: "Outbound routes per domain (POSTFIX default or optional SES); verify with an external delivery test.",
    };
    checks.ses_encryption_key = {
      status: isSesEncryptionKeyConfigured() ? "configured" : "not_configured",
      detail: isSesEncryptionKeyConfigured()
        ? "MAIL_SES_ENCRYPTION_KEY is set for AES-256-GCM SES SMTP credentials."
        : "Optional until enabling centralized Amazon SES credentials; Postfix routing works without it.",
    };
    const dkimProvisionerConfigured = Boolean(
      config.DOMAIN_PROVISIONER_URL &&
      config.DOMAIN_PROVISIONER_TOKEN &&
      config.DOMAIN_PROVISIONER_TOKEN.length >= 64
    );
    checks.dkim_provisioner = {
      status: dkimProvisionerConfigured ? "configured" : "not_configured",
      detail: dkimProvisionerConfigured
        ? "Authenticated internal DKIM worker configured."
        : "DKIM worker URL or token is missing.",
    };
    checks.ses_sns_webhook = { status: config.SES_SNS_TOPIC_ARN ? "configured" : "not_configured", detail: config.SES_SNS_TOPIC_ARN ? "SES_SNS_TOPIC_ARN configured." : "SES_SNS_TOPIC_ARN not set; delivery/bounce events will not update messages." };
    const failed = Object.values(checks).some((c) => c.status === "failed");
    return {
      status: failed ? "failed" : "local_dependencies_healthy",
      externalMailDelivery: "not_verified",
      mailHostname: config.MAIL_HOSTNAME ?? null,
      mailPublicIpv4Configured: Boolean(config.MAIL_PUBLIC_IPV4),
      crmIdentitySecretConfigured: Boolean(config.CRM_IDENTITY_SECRET),
      checks,
      checkedAt: new Date().toISOString(),
      note: "This checks local dependencies only. DNS, public TCP/25, SES account status, recipient delivery and inbox placement require separate end-to-end tests.",
    };
  });

  // Domain onboarding and DNS
  app.get("/v1/domains", async () => {
    const { rows } = await pool.query(
      `SELECT d.*, count(DISTINCT b.id)::int AS mailbox_count,
        count(DISTINCT m.id)::int AS message_count
       FROM domains d LEFT JOIN mailboxes b ON b.domain_id=d.id
       LEFT JOIN messages m ON m.mailbox_id=b.id AND m.deleted_at IS NULL
       GROUP BY d.id ORDER BY d.domain`
    );
    return { domains: rows };
  });

  app.post("/v1/domains", async (req, reply) => {
    actorFor(req);
    const body = z.object({ domain: domainSchema, selector: z.string().regex(/^[a-zA-Z0-9_-]{1,63}$/).default("mail") }).parse(req.body);
    if (!config.MAIL_PUBLIC_IPV4) return reply.code(503).send({ error: "MAIL_PUBLIC_IPV4 must be configured before domain onboarding" });
    const hostname = config.MAIL_HOSTNAME ?? `mail.${body.domain}`;
    const { rows } = await pool.query(
      `INSERT INTO domains (domain, dkim_selector, active, status, provisioning_status, mail_hostname)
       VALUES ($1,$2,false,'pending_dns','queued',$3)
       ON CONFLICT (domain) DO NOTHING RETURNING *`, [body.domain, body.selector, hostname]
    );
    if (!rows[0]) return reply.code(409).send({ error: "domain already exists" });
    const provisioned = await provisionDomain(body.domain, body.selector);
    await pool.query(
      `UPDATE domains SET provisioning_status=$2, provisioning_error=$3, public_dkim_value=$4, updated_at=now()
       WHERE id=$1`, [rows[0].id, provisioned.status, provisioned.error, provisioned.dkimValue]
    );
    const dnsRecords: Array<{ type: string; host: string; value: string; priority?: number; purpose: string; required: boolean; source: string }> = [];
    dnsRecords.push({ type: "A", host: hostname, value: config.MAIL_PUBLIC_IPV4, purpose: "Mail host address", required: true, source: "server" });
    dnsRecords.push({ type: "MX", host: body.domain, value: `10 ${hostname}`, priority: 10, purpose: "Inbound mail routing", required: true, source: "server" });
    dnsRecords.push({ type: "TXT", host: body.domain, value: `v=spf1 include:${config.SES_SPF_INCLUDE} ~all`, purpose: "SPF (merge with existing SPF; do not publish multiple SPF records)", required: true, source: "server" });
    if (provisioned.dkimValue) dnsRecords.push({ type: "TXT", host: `${body.selector}._domainkey.${body.domain}`, value: provisioned.dkimValue, purpose: "Rspamd DKIM signing", required: true, source: "rspamd" });
    dnsRecords.push({ type: "TXT", host: `_dmarc.${body.domain}`, value: `v=DMARC1; p=none; rua=mailto:dmarc@${body.domain}; fo=1`, purpose: "DMARC monitoring; ensure reporting address exists", required: true, source: "suggested" });
    for (const record of dnsRecords) {
      await pool.query(
        `INSERT INTO domain_dns_records (domain_id,record_type,host,value,priority,purpose,required,source,last_status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
        [rows[0].id, record.type, record.host, record.value, record.priority ?? null, record.purpose, record.required, record.source, record.source === "suggested" ? "pending" : "pending"]
      );
    }
    await audit(req, "domain.created", "domain", rows[0].id, { domain: body.domain, provisioningStatus: provisioned.status });
    return reply.code(201).send({ domainId: rows[0].id, domain: body.domain, status: "pending_dns", provisioning: provisioned.status, provisioningError: provisioned.error, dnsRecords });
  });

  app.post("/v1/domains/:id/provision", async (req, reply) => {
    const actor = actorFor(req);
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const { rows } = await pool.query("SELECT domain,dkim_selector FROM domains WHERE id=$1", [id]);
    if (!rows[0]) return reply.code(404).send({ error: "domain not found" });
    await pool.query("UPDATE domains SET provisioning_status='queued',provisioning_error=NULL WHERE id=$1", [id]);
    const result = await provisionDomain(rows[0].domain, rows[0].dkim_selector);
    await pool.query("UPDATE domains SET provisioning_status=$2,provisioning_error=$3,public_dkim_value=$4,updated_at=now() WHERE id=$1", [id,result.status,result.error,result.dkimValue]);
    if (result.dkimValue) {
      const host = `${rows[0].dkim_selector}._domainkey.${rows[0].domain}`;
      await pool.query(`INSERT INTO domain_dns_records(domain_id,record_type,host,value,purpose,required,source)
        VALUES($1,'TXT',$2,$3,'Rspamd DKIM signing',true,'rspamd') ON CONFLICT DO NOTHING`, [id,host,result.dkimValue]);
    }
    await writeAudit({ actorId: actor.id, actorRole: actor.role, action: "domain.provisioned", resourceType: "domain", resourceId: id, details: { status: result.status, error: result.error } });
    return { provisioning: result.status, error: result.error, dkimRecord: result.dkimValue ? { type: "TXT", host: `${rows[0].dkim_selector}._domainkey.${rows[0].domain}`, value: result.dkimValue } : null };
  });

  app.get("/v1/domains/:id/readiness", async (req, reply) => {
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const { rows: domains } = await pool.query("SELECT id,domain,status,active,provisioning_status,provisioning_error,dns_verified_at,outbound_mode,ses_identity_status,ses_dkim_status FROM domains WHERE id=$1", [id]);
    if (!domains[0]) return reply.code(404).send({ error: "domain not found" });
    const { rows: dns } = await pool.query("SELECT count(*)::int AS required_count,count(*) FILTER (WHERE last_status='found')::int AS found_count FROM domain_dns_records WHERE domain_id=$1 AND required=true", [id]);
    const { rows: boxes } = await pool.query("SELECT count(*)::int AS mailbox_count FROM mailboxes WHERE domain_id=$1 AND active=true", [id]);
    const { rows: tests } = await pool.query(
      `SELECT DISTINCT ON (t.test_type) t.test_type,t.status,t.created_at,t.completed_at,t.recipient,t.message_id
       FROM mail_test_runs t JOIN mailboxes b ON b.id=t.mailbox_id WHERE b.domain_id=$1 AND b.active=true
       ORDER BY t.test_type,t.created_at DESC`, [id]
    );
    const testMap: Record<string, { test_type: string; status: string; created_at: string; completed_at: string | null; recipient: string; message_id: string | null }> =
      Object.fromEntries(
        tests.map((t: { test_type: string; status: string; created_at: string; completed_at: string | null; recipient: string; message_id: string | null }) => [t.test_type, t]),
      );
    const inboundPassed = testMap.inbound?.status === "passed";
    const outboundPassed = testMap.outbound?.status === "passed";
    const replyPassed = testMap.reply?.status === "passed";
    const dnsPassed = dns[0].required_count > 0 && dns[0].required_count === dns[0].found_count;
    const productionReady = domains[0].active && domains[0].status === "active" && domains[0].provisioning_status === "ready" && dnsPassed && boxes[0].mailbox_count > 0 && inboundPassed && outboundPassed && replyPassed;
    return { domain: domains[0], dns: dns[0], activeMailboxes: boxes[0].mailbox_count, tests: { inbound: testMap.inbound ?? null, outbound: testMap.outbound ?? null, reply: testMap.reply ?? null }, productionReady, readinessStatus: productionReady ? "production_ready" : "setup_incomplete" };
  });

  app.get("/v1/domains/:id/dns-records", async (req, reply) => {
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const { rows } = await pool.query("SELECT * FROM domain_dns_records WHERE domain_id=$1 ORDER BY record_type,host", [id]);
    if (!rows.length) {
      const exists = await pool.query("SELECT 1 FROM domains WHERE id=$1", [id]);
      if (!exists.rowCount) return reply.code(404).send({ error: "domain not found" });
    }
    return { records: rows };
  });

  app.post("/v1/domains/:id/dns-records", async (req, reply) => {
    actorFor(req);
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const body = z.object({ recordType: z.enum(["TXT", "CNAME", "MX", "A"]), host: z.string().min(1).max(253), value: z.string().min(1).max(2048), priority: z.number().int().min(0).max(65535).optional(), purpose: z.string().min(1).max(120), required: z.boolean().default(true) }).parse(req.body);
    const exists = await pool.query("SELECT id FROM domains WHERE id=$1", [id]);
    if (!exists.rows[0]) return reply.code(404).send({ error: "domain not found" });
    const { rows } = await pool.query(
      `INSERT INTO domain_dns_records (domain_id,record_type,host,value,priority,purpose,required,source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'manual')
       ON CONFLICT (domain_id,record_type,host,value) DO NOTHING
       RETURNING *`,
      [id, body.recordType, body.host, body.value, body.priority ?? null, body.purpose, body.required]
    );
    if (!rows[0]) return reply.code(409).send({ error: "DNS record already exists" });
    await audit(req, "domain.dns_record_added", "domain", id, { recordType: body.recordType, host: body.host, purpose: body.purpose });
    return reply.code(201).send(rows[0]);
  });

  app.delete("/v1/domains/:id/dns-records/:recordId", async (req, reply) => {
    const actor = actorFor(req);
    const { id, recordId } = z.object({ id: uuidSchema, recordId: uuidSchema }).parse(req.params);
    const { rows } = await pool.query(
      `DELETE FROM domain_dns_records
       WHERE id=$2 AND domain_id=$1
       RETURNING id,record_type,host,value,purpose`,
      [id, recordId],
    );
    if (!rows[0]) return reply.code(404).send({ error: "DNS record not found for this domain" });
    await writeAudit({
      actorId: actor.id,
      actorRole: actor.role,
      action: "domain.dns_record_deleted",
      resourceType: "domain",
      resourceId: id,
      details: {
        recordId: rows[0].id,
        recordType: rows[0].record_type,
        host: rows[0].host,
        purpose: rows[0].purpose,
      },
    });
    return { ok: true, deleted: rows[0] };
  });

  app.post("/v1/domains/:id/verify", async (req, reply) => {
    const actor = actorFor(req);
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const { rows: domainRows } = await pool.query("SELECT domain FROM domains WHERE id=$1", [id]);
    if (!domainRows[0]) return reply.code(404).send({ error: "domain not found" });
    const domainName = String(domainRows[0].domain);
    const { rows: records } = await pool.query("SELECT * FROM domain_dns_records WHERE domain_id=$1 AND required=true", [id]);
    if (!records.length) return reply.code(409).send({ error: "no DNS records configured" });
    const results = [];
    for (const record of records) {
      const result = await inspectDnsRecord(record, domainName);
      await pool.query("UPDATE domain_dns_records SET last_status=$2,observed_value=$3,checked_at=now() WHERE id=$1", [record.id, result.status, result.observed]);
      results.push({ id: record.id, type: record.record_type, host: record.host, expected: record.value, ...result });
    }
    const { rows: pending } = await pool.query("SELECT count(*)::int AS count FROM domain_dns_records WHERE domain_id=$1 AND required=true AND last_status <> 'found'", [id]);
    const verified = pending[0].count === 0;
    await pool.query("UPDATE domains SET status=$2, active=CASE WHEN $2='pending_dns' THEN false ELSE active END, dns_verified_at=CASE WHEN $2='dns_verified' THEN now() ELSE dns_verified_at END, updated_at=now() WHERE id=$1", [id, verified ? "dns_verified" : "pending_dns"]);
    await writeAudit({ actorId: actor.id, actorRole: actor.role, action: "domain.dns_verified", resourceType: "domain", resourceId: id, details: { verified, results } });
    return { verified, status: verified ? "dns_verified" : "pending_dns", records: results };
  });

  app.post("/v1/domains/:id/activate", async (req, reply) => {
    const actor = actorFor(req);
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const { rows } = await pool.query("SELECT status,provisioning_status FROM domains WHERE id=$1", [id]);
    if (!rows[0]) return reply.code(404).send({ error: "domain not found" });
    const { rows: unresolved } = await pool.query("SELECT count(*)::int AS count FROM domain_dns_records WHERE domain_id=$1 AND required=true AND last_status <> 'found'", [id]);
    if (rows[0].status !== "dns_verified" || unresolved[0].count > 0 || rows[0].provisioning_status !== "ready") {
      return reply.code(409).send({ error: "domain cannot be activated: provisioning and all required DNS records must be verified", status: rows[0].status, provisioning: rows[0].provisioning_status, unresolvedRecords: unresolved[0].count });
    }
    await pool.query("UPDATE domains SET active=true,status='active',updated_at=now() WHERE id=$1", [id]);
    await audit(req, "domain.activated", "domain", id, { actor: actor.id });
    return { ok: true, status: "active" };
  });

  app.patch("/v1/domains/:id", async (req, reply) => {
    actorFor(req);
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const body = z.object({ active: z.literal(false) }).parse(req.body);
    const { rowCount } = await pool.query("UPDATE domains SET active=false,status='disabled',updated_at=now() WHERE id=$1", [id]);
    if (!rowCount) return reply.code(404).send({ error: "domain not found" });
    await audit(req, "domain.disabled", "domain", id, body);
    return { ok: true, status: "disabled" };
  });

  // ── Centralized Amazon SES Settings & Optional Domain-Wise Outbound Routing ──
  // Credential configuration & connection tests are strictly SUPER_ADMIN only.
  app.get("/v1/ses/settings", async (req) => {
    actorFor(req, ["super_admin"]);
    return getGlobalSesStatus();
  });

  app.put("/v1/ses/settings", async (req) => {
    const actor = actorFor(req, ["super_admin"]);
    const body = z.object({
      awsRegion: z.string().trim().min(4).max(32),
      smtpUsername: z.string().trim().max(512).optional(),
      smtpPassword: z.string().max(1024).optional(),
    }).parse(req.body);
    const status = await saveGlobalSesConfig({
      awsRegion: body.awsRegion,
      ...(body.smtpUsername !== undefined ? { smtpUsername: body.smtpUsername } : {}),
      ...(body.smtpPassword !== undefined ? { smtpPassword: body.smtpPassword } : {}),
      actorId: actor.id,
    });
    invalidateSesTransportCache();
    // Never log SMTP username or password in audit details.
    await audit(req, "ses.settings_updated", "ses_settings", "1", {
      awsRegion: status.awsRegion,
      credentialsUpdated: Boolean(body.smtpUsername && body.smtpPassword),
      credentialsConfigured: status.credentialsConfigured,
      configVersion: status.configVersion,
    });
    return status;
  });

  app.post("/v1/ses/test-connection", async (req, reply) => {
    const actor = actorFor(req, ["super_admin"]);
    const limit = checkCredentialTestRateLimit(actor.id, "smtp");
    if (!limit.allowed) {
      reply.header("Retry-After", String(limit.retryAfterSec));
      return reply.code(429).send({
        ok: false,
        error: "Too many SMTP connection test attempts. Please try again later.",
      });
    }
    const result = await testSesSmtpConnection();
    await audit(req, "ses.connection_tested", "ses_settings", "1", {
      ok: result.ok,
      smtpHost: result.smtpHost,
      error: result.error ?? null,
    });
    if (!result.ok) {
      return reply.code(502).send(result);
    }
    return result;
  });

  app.put("/v1/ses/aws-credentials", async (req) => {
    const actor = actorFor(req, ["super_admin"]);
    const body = z.object({
      awsRegion: z.string().trim().min(4).max(32).optional(),
      awsAccessKeyId: z.string().trim().max(256).optional(),
      awsSecretAccessKey: z.string().max(512).optional(),
    }).parse(req.body);
    const before = await getGlobalSesStatus();
    const status = await saveGlobalAwsApiConfig({
      ...(body.awsRegion !== undefined ? { awsRegion: body.awsRegion } : {}),
      ...(body.awsAccessKeyId !== undefined ? { awsAccessKeyId: body.awsAccessKeyId } : {}),
      ...(body.awsSecretAccessKey !== undefined ? { awsSecretAccessKey: body.awsSecretAccessKey } : {}),
      actorId: actor.id,
    });
    if (before.awsRegion !== status.awsRegion) {
      invalidateSesTransportCache();
    }
    // Never log AWS Access Key ID or Secret Access Key in audit details.
    await audit(
      req,
      before.awsCredentialsConfigured ? "ses.aws_credentials_rotated" : "ses.aws_credentials_saved",
      "ses_settings",
      "1",
      {
        awsRegion: status.awsRegion,
        credentialsUpdated: Boolean(body.awsAccessKeyId && body.awsSecretAccessKey),
        awsCredentialsConfigured: status.awsCredentialsConfigured,
        awsConfigVersion: status.awsConfigVersion,
      },
    );
    return status;
  });

  app.post("/v1/ses/aws-credentials/test", async (req, reply) => {
    const actor = actorFor(req, ["super_admin"]);
    const limit = checkCredentialTestRateLimit(actor.id, "aws-api");
    if (!limit.allowed) {
      reply.header("Retry-After", String(limit.retryAfterSec));
      return reply.code(429).send({
        ok: false,
        error: "Too many AWS API connection test attempts. Please try again later.",
      });
    }
    const result = await testAwsSesApiConnection();
    await audit(req, "ses.aws_api_connection_tested", "ses_settings", "1", {
      ok: result.ok,
      awsRegion: result.awsRegion,
      credentialSource: result.credentialSource,
      error: result.error ?? null,
    });
    if (!result.ok) {
      return reply.code(502).send(result);
    }
    return result;
  });

  app.delete("/v1/ses/aws-credentials", async (req) => {
    const actor = actorFor(req, ["super_admin"]);
    const status = await deleteGlobalAwsApiConfig(actor.id);
    await audit(req, "ses.aws_credentials_deleted", "ses_settings", "1", {
      awsCredentialsConfigured: status.awsCredentialsConfigured,
      awsCredentialSource: status.awsCredentialSource,
    });
    return status;
  });

  app.get("/v1/domains/:id/ses", async (req, reply) => {
    actorFor(req);
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const status = await getDomainSesStatus(id);
    if (!status) return reply.code(404).send({ error: "domain not found" });
    return status;
  });

  app.get("/v1/domains/:id/routing", async (req, reply) => {
    actorFor(req);
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const status = await getDomainSesStatus(id);
    if (!status) return reply.code(404).send({ error: "domain not found" });
    return {
      domainId: status.domainId,
      domain: status.domain,
      outboundMode: status.outboundMode,
      identityStatus: status.identityStatus,
      dkimStatus: status.dkimStatus,
      canEnableSes: status.canEnableSes,
      enableBlockers: status.enableBlockers,
      globalSesConfigured: status.globalSesConfigured,
    };
  });

  app.post("/v1/domains/:id/ses/setup", async (req, reply) => {
    actorFor(req);
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const { rows } = await pool.query<{ domain: string }>("SELECT domain FROM domains WHERE id=$1", [id]);
    if (!rows[0]) return reply.code(404).send({ error: "domain not found" });
    const result = await setupDomainSesIdentity(id, rows[0].domain);
    await audit(req, "ses.domain_identity_setup", "domain", id, {
      domain: rows[0].domain,
      identityStatus: result.identityStatus,
      dkimStatus: result.dkimStatus,
      dkimTokenCount: result.dkimTokens.length,
    });
    const full = await getDomainSesStatus(id);
    return full ?? result;
  });

  app.post("/v1/domains/:id/ses/verify", async (req, reply) => {
    actorFor(req);
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const { rows } = await pool.query<{ domain: string }>("SELECT domain FROM domains WHERE id=$1", [id]);
    if (!rows[0]) return reply.code(404).send({ error: "domain not found" });
    const result = await verifyDomainSesIdentity(id, rows[0].domain);
    await audit(req, "ses.domain_identity_verified", "domain", id, {
      domain: rows[0].domain,
      identityExists: result.identityExists,
      identityStatus: result.identityStatus,
      dkimStatus: result.dkimStatus,
    });
    const full = await getDomainSesStatus(id);
    return full ?? result;
  });

  app.post("/v1/domains/:id/ses/enable", async (req, reply) => {
    actorFor(req);
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const { rows } = await pool.query<{ domain: string }>("SELECT domain FROM domains WHERE id=$1", [id]);
    if (!rows[0]) return reply.code(404).send({ error: "domain not found" });
    const result = await validateAndEnableDomainSes(id, rows[0].domain);
    await audit(req, result.enabled ? "ses.domain_enabled" : "ses.domain_enable_blocked", "domain", id, {
      domain: rows[0].domain,
      enabled: result.enabled,
      blockers: result.blockers,
    });
    if (!result.enabled) {
      return reply.code(409).send({
        error: result.blockers[0] ?? "Cannot enable Amazon SES for this domain yet.",
        blockers: result.blockers,
        outboundMode: "POSTFIX",
      });
    }
    const full = await getDomainSesStatus(id);
    return { ok: true, outboundMode: "SES", status: full };
  });

  app.post("/v1/domains/:id/ses/disable", async (req, reply) => {
    actorFor(req);
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const ok = await disableDomainSes(id);
    if (!ok) return reply.code(404).send({ error: "domain not found" });
    await audit(req, "ses.domain_disabled", "domain", id, { outboundMode: "POSTFIX" });
    const full = await getDomainSesStatus(id);
    return { ok: true, outboundMode: "POSTFIX", status: full };
  });

  // Mailboxes
  app.get("/v1/mailboxes", async (req) => {
    const q = z.object({
      domainId: uuidSchema.optional(),
      domain: domainSchema.optional(),
      mailboxes: z.string().max(5000).optional(),
    }).parse(req.query);
    const allowedMailboxes = parseMailboxList(q.mailboxes);
    const { rows } = await pool.query(
      `SELECT b.id,b.address,b.display_name,b.active,b.created_at,d.id AS domain_id,d.domain,
        count(m.id) FILTER (WHERE m.deleted_at IS NULL)::int AS total_messages,
        count(m.id) FILTER (WHERE m.deleted_at IS NULL AND m.folder='inbox')::int AS inbox_count,
        count(m.id) FILTER (WHERE m.deleted_at IS NULL AND m.folder='sent')::int AS sent_count,
        count(m.id) FILTER (WHERE m.deleted_at IS NULL AND m.is_read=false)::int AS unread_messages,
        count(m.id) FILTER (WHERE m.deleted_at IS NULL AND m.folder='spam')::int AS spam_messages,
        max(m.received_at) FILTER (WHERE m.direction='inbound' AND m.deleted_at IS NULL) AS last_received_at,
        max(m.sent_at) FILTER (WHERE m.direction='outbound' AND m.deleted_at IS NULL) AS last_sent_at,
        coalesce(sum(m.size_bytes) FILTER (WHERE m.deleted_at IS NULL),0)::bigint AS storage_bytes
       FROM mailboxes b JOIN domains d ON d.id=b.domain_id
       LEFT JOIN messages m ON m.mailbox_id=b.id
       WHERE ($1::uuid IS NULL OR d.id=$1)
         AND ($2::citext IS NULL OR d.domain=$2)
         AND ($3::citext[] IS NULL OR b.address = ANY($3::citext[]))
       GROUP BY b.id,d.id ORDER BY d.domain,b.address`,
      [q.domainId ?? null, q.domain ?? null, allowedMailboxes],
    );
    return { mailboxes: rows };
  });

  app.get("/v1/domains/:id/mailboxes", async (req, reply) => {
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const { rows } = await pool.query(`SELECT b.id,b.address,b.display_name,b.active,b.created_at,
      count(m.id) FILTER (WHERE m.deleted_at IS NULL)::int AS total_messages,
      count(m.id) FILTER (WHERE m.deleted_at IS NULL AND m.folder='inbox')::int AS inbox_count,
      count(m.id) FILTER (WHERE m.deleted_at IS NULL AND m.folder='sent')::int AS sent_count,
      count(m.id) FILTER (WHERE m.deleted_at IS NULL AND m.is_read=false)::int AS unread_messages,
      count(m.id) FILTER (WHERE m.deleted_at IS NULL AND m.folder='spam')::int AS spam_messages,
      max(m.received_at) FILTER (WHERE m.direction='inbound' AND m.deleted_at IS NULL) AS last_received_at,
      max(m.sent_at) FILTER (WHERE m.direction='outbound' AND m.deleted_at IS NULL) AS last_sent_at,
      coalesce(sum(m.size_bytes) FILTER (WHERE m.deleted_at IS NULL),0)::bigint AS storage_bytes
      FROM mailboxes b LEFT JOIN messages m ON m.mailbox_id=b.id WHERE b.domain_id=$1 GROUP BY b.id ORDER BY b.address`, [id]);
    const exists = await pool.query("SELECT 1 FROM domains WHERE id=$1", [id]);
    if (!exists.rowCount) return reply.code(404).send({ error: "domain not found" });
    return { mailboxes: rows };
  });

  app.post("/v1/mailboxes", async (req, reply) => {
    actorFor(req);
    const body = z.object({ address: emailSchema, displayName: z.string().max(200).optional() }).parse(req.body);
    const address = body.address;
    const domainPart = address.split("@")[1]?.toLowerCase() ?? "";

    const domRes = await pool.query(
      "SELECT id, domain, active, status FROM domains WHERE domain = $1::citext LIMIT 1",
      [domainPart],
    );
    const domainRow = domRes.rows[0];
    if (!domainRow) {
      return reply.code(404).send({ error: `Domain "${domainPart}" not found. Add it under Domains & DNS first.` });
    }
    if (!domainRow.active || domainRow.status !== "active") {
      return reply.code(409).send({
        error: `Domain "${domainPart}" is "${domainRow.status}" (not active). Verify DNS and activate the domain before creating mailboxes.`,
      });
    }

    const { rows } = await pool.query(
      `INSERT INTO mailboxes (domain_id, address, display_name)
       VALUES ($1::uuid, $2::citext, $3::text)
       ON CONFLICT (address) DO NOTHING
       RETURNING id, domain_id, address, display_name, active`,
      [domainRow.id, address, body.displayName ?? null],
    );
    if (!rows[0]) {
      return reply.code(409).send({ error: `Mailbox "${address}" already exists.` });
    }
    await audit(req, "mailbox.created", "mailbox", rows[0].id, { address });
    return reply.code(201).send(rows[0]);
  });

  app.patch("/v1/mailboxes/:id", async (req, reply) => {
    actorFor(req);
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const body = z.object({ displayName: z.string().max(200).nullable().optional(), active: z.boolean().optional() }).refine((v) => v.displayName !== undefined || v.active !== undefined).parse(req.body);
    const { rows } = await pool.query(
      `UPDATE mailboxes SET display_name=COALESCE($2,display_name),
       active=CASE WHEN $3 IS NULL THEN active WHEN $3=false THEN false ELSE EXISTS(SELECT 1 FROM domains d WHERE d.id=mailboxes.domain_id AND d.active AND d.status='active') END
       WHERE id=$1 RETURNING id,address,display_name,active`, [id, body.displayName ?? null, body.active ?? null]
    );
    if (!rows[0]) return reply.code(404).send({ error: "mailbox not found" });
    if (body.active === true && !rows[0].active) return reply.code(409).send({ error: "cannot activate mailbox while its domain is inactive" });
    await audit(req, "mailbox.updated", "mailbox", id, body);
    return rows[0];
  });

  // Unified mailbox/domain inbox. Always paginated; deleted messages are excluded.
  app.get("/v1/messages", async (req) => {
    const q = z.object({
      domainId: uuidSchema.optional(),
      mailboxId: uuidSchema.optional(),
      mailbox: emailSchema.optional(),
      mailboxes: z.string().max(5000).optional(),
      folder: folderSchema.default("inbox"),
      limit: z.coerce.number().min(1).max(100).default(50),
      before: z.string().datetime().optional(),
      search: z.string().max(200).optional(),
    }).parse(req.query);
    const allowedMailboxes = parseMailboxList(q.mailboxes);
    const { rows } = await pool.query(
      `SELECT m.id,m.mailbox_id,b.address AS mailbox_address,d.domain,m.folder,m.direction,m.status,m.delivery_status,
        m.from_addr,m.from_name,m.to_addrs,m.subject,m.snippet,m.is_read,m.spam,m.received_at,m.sent_at,
        EXISTS(SELECT 1 FROM attachments a WHERE a.message_id=m.id) AS has_attachments
       FROM messages m JOIN mailboxes b ON b.id=m.mailbox_id JOIN domains d ON d.id=b.domain_id
       WHERE m.deleted_at IS NULL AND m.folder=$1
         AND ($2::uuid IS NULL OR d.id=$2) AND ($3::uuid IS NULL OR b.id=$3)
         AND ($4::citext IS NULL OR b.address=$4)
         AND ($5::timestamptz IS NULL OR m.received_at<$5)
         AND ($6::text IS NULL OR m.search @@ plainto_tsquery('simple',$6))
         AND ($8::citext[] IS NULL OR b.address = ANY($8::citext[]))
       ORDER BY m.received_at DESC LIMIT $7`,
      [q.folder, q.domainId ?? null, q.mailboxId ?? null, q.mailbox ?? null, q.before ?? null, q.search ?? null, q.limit, allowedMailboxes],
    );
    return { messages: rows, nextBefore: rows.length ? rows[rows.length - 1].received_at : null };
  });

  app.get("/v1/mailboxes/:address/messages", async (req) => {
    const { address } = z.object({ address: emailSchema }).parse(req.params);
    const q = z.object({ folder: folderSchema.default("inbox"), limit: z.coerce.number().min(1).max(100).default(50), before: z.string().datetime().optional(), search: z.string().optional() }).parse(req.query);
    const { rows } = await pool.query(
      `SELECT m.id,m.folder,m.from_addr,m.from_name,m.to_addrs,m.subject,m.snippet,m.is_read,m.spam,m.received_at,m.status,m.delivery_status,
       EXISTS(SELECT 1 FROM attachments a WHERE a.message_id=m.id) AS has_attachments
       FROM messages m JOIN mailboxes b ON b.id=m.mailbox_id
       WHERE b.address=$1 AND m.folder=$2 AND m.deleted_at IS NULL
       AND ($3::timestamptz IS NULL OR m.received_at<$3)
       AND ($4::text IS NULL OR m.search @@ plainto_tsquery('simple',$4))
       ORDER BY m.received_at DESC LIMIT $5`, [address,q.folder,q.before ?? null,q.search ?? null,q.limit]
    );
    return { messages: rows, nextBefore: rows.length ? rows[rows.length-1].received_at : null };
  });

  app.get("/v1/messages/:id", async (req, reply) => {
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const { rows } = await pool.query(
      `SELECT m.*,b.address AS mailbox_address,d.domain FROM messages m JOIN mailboxes b ON b.id=m.mailbox_id JOIN domains d ON d.id=b.domain_id WHERE m.id=$1`, [id]
    );
    if (!rows[0]) return reply.code(404).send({ error: "not found" });
    const msg = rows[0];
    const rawS3Key = typeof msg.raw_s3_key === "string" && msg.raw_s3_key.length > 0 ? msg.raw_s3_key : null;
    const { rows: atts } = await pool.query("SELECT id,filename,content_type,size_bytes,content_id,s3_key FROM attachments WHERE message_id=$1", [id]);
    const attachments = await Promise.all(
      atts.map(async ({ s3_key, ...a }) => ({
        ...a,
        downloadUrl: typeof s3_key === "string" && s3_key.length > 0 ? await presign(s3_key, a.filename) : null,
      })),
    );
    delete msg.search;
    delete msg.raw_s3_key;
    const rawUrl = rawS3Key ? await presign(rawS3Key, `${id}.eml`) : null;
    return { ...msg, rawUrl, attachments };
  });

  app.patch("/v1/messages/:id", async (req, reply) => {
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const body = z.object({ isRead: z.boolean().optional(), folder: folderSchema.optional() }).refine((v) => v.isRead !== undefined || v.folder !== undefined).parse(req.body);
    try {
      const { rowCount } = await pool.query(
        `UPDATE messages SET is_read=COALESCE($2,is_read),folder=COALESCE($3,folder) WHERE id=$1 AND deleted_at IS NULL`,
        [id, body.isRead ?? null, body.folder ?? null],
      );
      if (!rowCount) return reply.code(404).send({ error: "message not found" });
      await audit(req, "message.updated", "message", id, body);
      return { ok: true };
    } catch (err) {
      if ((err as { code?: string }).code === "23505") {
        return reply.code(409).send({ error: "a message with the same Message-ID already exists in that folder" });
      }
      throw err;
    }
  });

  app.post("/v1/messages/:id/reply", async (req, reply) => {
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const body = z.object({ mode: z.enum(["reply","reply_all"]).default("reply"), text: z.string().optional(), html: z.string().optional(), attachments: z.array(z.object({ filename:z.string(),contentBase64:z.string(),contentType:z.string().optional() })).max(10).optional() }).refine((v) => v.text || v.html).parse(req.body);
    const { rows } = await pool.query(
      `SELECT m.id,m.direction,m.message_id,m.in_reply_to,m.refs,m.from_addr,m.to_addrs,m.cc_addrs,m.subject,b.address AS mailbox_address
       FROM messages m JOIN mailboxes b ON b.id=m.mailbox_id WHERE m.id=$1 AND m.deleted_at IS NULL`, [id]
    );
    const original = rows[0];
    if (!original) return reply.code(404).send({ error: "message not found" });
    const originalSender = original.direction === "inbound" ? original.from_addr : (original.to_addrs ?? [])[0]?.address;
    if (!originalSender) return reply.code(400).send({ error: "original correspondent is unavailable" });
    const recipients = new Set<string>([String(originalSender).toLowerCase()]);
    if (body.mode === "reply_all") {
      const others = [...(original.to_addrs ?? []), ...(original.cc_addrs ?? [])];
      for (const item of others as Array<{address?:string}>) {
        const addr = item.address?.toLowerCase();
        if (addr && addr !== String(original.mailbox_address).toLowerCase()) recipients.add(addr);
      }
    }
    recipients.delete(String(original.mailbox_address).toLowerCase());
    const refs = [...(original.refs ?? []), ...(original.message_id ? [original.message_id] : [])].filter(Boolean);
    const sent = await sendMail({ from: original.mailbox_address, to: [...recipients], subject: /^re:/i.test(original.subject ?? "") ? original.subject : `Re: ${original.subject ?? ""}`,
      ...(body.text !== undefined ? { text: body.text } : {}), ...(body.html !== undefined ? { html: body.html } : {}),
      ...(original.message_id ? { inReplyTo: original.message_id } : {}), references: refs,
      ...(body.attachments ? { attachments: body.attachments } : {}) });
    await audit(req, "message.replied", "message", id, { sentMessageId: sent.id, mode: body.mode, from: original.mailbox_address });
    return sent;
  });

  app.post("/v1/messages/:id/forward", async (req, reply) => {
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const body = z.object({ from: emailSchema, to: z.array(emailSchema).min(1).max(50), cc: z.array(emailSchema).max(50).optional(), text: z.string().optional(), html: z.string().optional() }).parse(req.body);
    const { rows } = await pool.query("SELECT m.subject,m.text_body,m.html_body,m.message_id FROM messages m WHERE m.id=$1 AND m.deleted_at IS NULL", [id]);
    if (!rows[0]) return reply.code(404).send({ error: "message not found" });
    const original = rows[0];
    const { rows: attachmentRows } = await pool.query("SELECT filename,content_type,s3_key FROM attachments WHERE message_id=$1", [id]);
    const forwardedAttachments = await Promise.all(attachmentRows.map(async (a: {filename:string;content_type:string|null;s3_key:string}) => ({
      filename: a.filename, ...(a.content_type ? { contentType: a.content_type } : {}), contentBase64: (await getObjectBuffer(a.s3_key)).toString("base64")
    })));
    const safeNoteHtml = escapeHtml(body.text ?? "").replace(/\r?\n/g, "<br>");
    const forwardedHtml =
      body.html !== undefined
        ? sanitizeEmailHtml(body.html)
        : original.html_body
          ? `<div>${safeNoteHtml}</div><hr>${sanitizeEmailHtml(String(original.html_body))}`
          : undefined;
    const sent = await sendMail({
      from: body.from,
      to: body.to,
      ...(body.cc ? { cc: body.cc } : {}),
      subject: `Fwd: ${original.subject ?? ""}`,
      text: `${body.text ?? ""}\n\n---------- Forwarded message ----------\n${original.text_body ?? ""}`,
      ...(forwardedHtml !== undefined ? { html: forwardedHtml } : {}),
      ...(original.message_id ? { references: [original.message_id] } : {}),
      ...(forwardedAttachments.length ? { attachments: forwardedAttachments } : {}),
    });
    await audit(req, "message.forwarded", "message", id, { sentMessageId: sent.id });
    return sent;
  });

  app.post("/v1/send", async (req) => {
    const body = z.object({ from: emailSchema, to: z.array(emailSchema).min(1).max(50), cc: z.array(emailSchema).max(50).optional(), bcc: z.array(emailSchema).max(50).optional(), subject: z.string().max(998), text: z.string().optional(), html: z.string().optional(), inReplyTo: z.string().optional(), references: z.array(z.string()).optional(), attachments: z.array(z.object({ filename:z.string(),contentBase64:z.string(),contentType:z.string().optional() })).max(10).optional() }).refine((b) => b.text || b.html, "text or html required").parse(req.body);
    return sendMail(body);
  });

  // Retention and protected sender allowlist
  app.get("/v1/retention", async () => {
    const { rows } = await pool.query("SELECT enabled,retention_days,updated_at,updated_by FROM retention_settings WHERE id=1");
    return rows[0];
  });
  app.patch("/v1/retention", async (req) => {
    const actor = actorFor(req);
    const body = z.object({ enabled: z.boolean(), retentionDays: z.number().int().min(1).max(3650) }).parse(req.body);
    const { rows } = await pool.query("UPDATE retention_settings SET enabled=$1,retention_days=$2,updated_at=now(),updated_by=$3 WHERE id=1 RETURNING *", [body.enabled,body.retentionDays,actor.id]);
    await audit(req, "retention.updated", "retention_settings", "1", body);
    return rows[0];
  });

  app.get("/v1/protected-senders", async () => {
    const { rows } = await pool.query("SELECT id,sender,note,created_by,created_at FROM protected_senders ORDER BY sender");
    return { senders: rows };
  });
  app.post("/v1/protected-senders", async (req, reply) => {
    const actor = actorFor(req);
    const body = z.object({ sender: z.string().min(1).max(254), note: z.string().max(500).optional() }).parse(req.body);
    const sender = body.sender.toLowerCase();
    if ((!sender.startsWith("@") && !z.string().email().safeParse(sender).success) || (sender.startsWith("@") && !/^@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/.test(sender))) return reply.code(400).send({ error: "sender must be an email address or a suffix such as @example.com" });
    const { rows } = await pool.query("INSERT INTO protected_senders(sender,note,created_by) VALUES($1,$2,$3) ON CONFLICT(sender) DO NOTHING RETURNING *", [sender,body.note ?? null,actor.id]);
    if (!rows[0]) return reply.code(409).send({ error: "sender already protected" });
    await audit(req, "protected_sender.created", "protected_sender", rows[0].id, { sender });
    return reply.code(201).send(rows[0]);
  });
  app.delete("/v1/protected-senders/:id", async (req, reply) => {
    actorFor(req);
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const { rowCount } = await pool.query("DELETE FROM protected_senders WHERE id=$1", [id]);
    if (!rowCount) return reply.code(404).send({ error: "protected sender not found" });
    await audit(req, "protected_sender.deleted", "protected_sender", id);
    return { ok: true };
  });

  app.get("/v1/deleted-messages", async (req) => {
    actorFor(req);
    const q = z.object({ limit: z.coerce.number().min(1).max(100).default(50), before: z.string().datetime().optional(), search: z.string().optional() }).parse(req.query);
    const { rows } = await pool.query(
      `SELECT m.id,m.mailbox_id,b.address AS mailbox_address,d.domain,m.from_addr,m.subject,m.folder,m.original_folder,m.deleted_at,m.deleted_by,m.received_at
       FROM messages m JOIN mailboxes b ON b.id=m.mailbox_id JOIN domains d ON d.id=b.domain_id
       WHERE m.deleted_at IS NOT NULL AND ($1::timestamptz IS NULL OR m.deleted_at<$1)
       AND ($2::text IS NULL OR m.search @@ plainto_tsquery('simple',$2)) ORDER BY m.deleted_at DESC LIMIT $3`, [q.before ?? null,q.search ?? null,q.limit]
    );
    return { messages: rows, nextBefore: rows.length ? rows[rows.length-1].deleted_at : null };
  });
  app.post("/v1/deleted-messages/:id/restore", async (req, reply) => {
    actorFor(req);
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    const { rows } = await pool.query("UPDATE messages SET folder=COALESCE(original_folder,'inbox'),original_folder=NULL,deleted_at=NULL,deleted_by=NULL WHERE id=$1 AND deleted_at IS NOT NULL RETURNING id", [id]);
    if (!rows[0]) return reply.code(404).send({ error: "deleted message not found" });
    await audit(req, "message.restored", "message", id);
    return { ok: true };
  });

  app.post("/v1/cleanup/preview", async (req) => {
    actorFor(req);
    const body = z.object({ olderThanDays: z.number().int().min(1).max(3650), domainId: uuidSchema.optional(), mailboxId: uuidSchema.optional(), includeSpam: z.boolean().default(true) }).parse(req.body);
    const { rows } = await pool.query(
      `SELECT count(*)::int AS count,min(m.received_at) AS oldest FROM messages m JOIN mailboxes b ON b.id=m.mailbox_id
       WHERE m.deleted_at IS NULL AND m.received_at<now()-($1::int*interval '1 day')
       AND ($2::uuid IS NULL OR b.domain_id=$2) AND ($3::uuid IS NULL OR b.id=$3)
       AND ($4::boolean OR m.folder<>'spam')
       AND NOT EXISTS(SELECT 1 FROM protected_senders p WHERE lower(p.sender::text)=lower(coalesce(m.from_addr,'')) OR (p.sender::text LIKE '@%' AND lower(m.from_addr) LIKE '%'||lower(p.sender::text)))`,
      [body.olderThanDays,body.domainId ?? null,body.mailboxId ?? null,body.includeSpam]
    );
    return { preview: rows[0], criteria: body, action: "soft_delete", protectedSendersExcluded: true };
  });
  app.post("/v1/cleanup/execute", async (req) => {
    const actor = actorFor(req);
    const body = z.object({ olderThanDays: z.number().int().min(1).max(3650), domainId: uuidSchema.optional(), mailboxId: uuidSchema.optional(), includeSpam: z.boolean().default(true), confirm: z.literal("SOFT_DELETE") }).parse(req.body);
    const { rows } = await pool.query(
      `WITH candidates AS (SELECT m.id FROM messages m JOIN mailboxes b ON b.id=m.mailbox_id
       WHERE m.deleted_at IS NULL AND m.received_at<now()-($1::int*interval '1 day')
       AND ($2::uuid IS NULL OR b.domain_id=$2) AND ($3::uuid IS NULL OR b.id=$3)
       AND ($4::boolean OR m.folder<>'spam')
       AND NOT EXISTS(SELECT 1 FROM protected_senders p WHERE lower(p.sender::text)=lower(coalesce(m.from_addr,'')) OR (p.sender::text LIKE '@%' AND lower(m.from_addr) LIKE '%'||lower(p.sender::text))) LIMIT 10000)
       UPDATE messages m SET deleted_at=now(),deleted_by=$5,original_folder=m.folder FROM candidates c WHERE m.id=c.id RETURNING m.id`,
      [body.olderThanDays,body.domainId ?? null,body.mailboxId ?? null,body.includeSpam,actor.id]
    );
    await audit(req, "cleanup.soft_delete", "message_batch", null, { count: rows.length, criteria: body });
    return { softDeleted: rows.length };
  });

  app.post("/v1/purge/preview", async (req) => {
    actorFor(req, ["super_admin"]);
    const body = z.object({ olderThanDays: z.number().int().min(1).max(3650) }).parse(req.body);
    const { rows } = await pool.query(`SELECT count(*)::int AS count,min(m.deleted_at) AS oldest FROM messages m
      WHERE m.deleted_at IS NOT NULL AND m.deleted_at<now()-($1::int*interval '1 day')
      AND NOT EXISTS(SELECT 1 FROM protected_senders p WHERE lower(p.sender::text)=lower(coalesce(m.from_addr,'')) OR (p.sender::text LIKE '@%' AND lower(m.from_addr) LIKE '%'||lower(p.sender::text)))`, [body.olderThanDays]);
    return { preview: rows[0], criteria: body, warning: "Permanent purge deletes database records and S3 objects. This cannot be undone." };
  });
  app.post("/v1/purge/execute", async (req) => {
    const actor = actorFor(req, ["super_admin"]);
    const body = z.object({ olderThanDays: z.number().int().min(1).max(3650), confirm: z.literal("PERMANENTLY_PURGE") }).parse(req.body);
    const { rows } = await pool.query(`SELECT m.id,m.raw_s3_key FROM messages m
      WHERE m.deleted_at IS NOT NULL AND m.deleted_at<now()-($1::int*interval '1 day')
      AND NOT EXISTS(SELECT 1 FROM protected_senders p WHERE lower(p.sender::text)=lower(coalesce(m.from_addr,'')) OR (p.sender::text LIKE '@%' AND lower(m.from_addr) LIKE '%'||lower(p.sender::text)))
      ORDER BY m.deleted_at LIMIT 1000`, [body.olderThanDays]);
    let purged = 0;
    for (const message of rows) {
      const { rows: atts } = await pool.query("SELECT s3_key FROM attachments WHERE message_id=$1", [message.id]);
      for (const item of atts) await deleteObject(item.s3_key);
      await deleteObject(message.raw_s3_key);
      await pool.query("DELETE FROM messages WHERE id=$1", [message.id]);
      purged++;
    }
    await writeAudit({ actorId: actor.id, actorRole: actor.role, action: "messages.permanent_purge", resourceType: "message_batch", details: { purged, olderThanDays: body.olderThanDays } });
    return { purged, limit: 1000, moreMayRemain: rows.length === 1000 };
  });

  app.get("/v1/audit-logs", async (req) => {
    actorFor(req);
    const q = z.object({ limit: z.coerce.number().min(1).max(200).default(50), beforeId: z.coerce.number().int().positive().optional() }).parse(req.query);
    const { rows } = await pool.query("SELECT * FROM audit_logs WHERE ($1::bigint IS NULL OR id<$1) ORDER BY id DESC LIMIT $2", [q.beforeId ?? null,q.limit]);
    return { logs: rows, nextBeforeId: rows.length ? rows[rows.length-1].id : null };
  });

  // Real inbound/outbound test workflow. Inbound requires an external sender to send the generated subject.
  app.post("/v1/test/inbound", async (req, reply) => {
    const actor = actorFor(req);
    const body = z.object({ mailbox: emailSchema }).parse(req.body);
    const { rows: boxes } = await pool.query("SELECT id,address FROM mailboxes WHERE address=$1 AND active", [body.mailbox]);
    if (!boxes[0]) return reply.code(404).send({ error: "active mailbox not found" });
    const subject = `CRM-INBOUND-TEST-${cryptoRandomToken()}`;
    const { rows } = await pool.query("INSERT INTO mail_test_runs(direction,test_type,mailbox_id,recipient,expected_subject,status) VALUES('inbound','inbound',$1,$2,$3,'pending') RETURNING id,expected_subject,created_at", [boxes[0].id,boxes[0].address,subject]);
    await writeAudit({ actorId: actor.id, actorRole: actor.role, action: "mail_test.inbound_started", resourceType: "mailbox", resourceId: boxes[0].id, details: { testRunId: rows[0].id } });
    return { testRunId: rows[0].id, status: "pending", sendTo: boxes[0].address, subject, instructions: "From an external mailbox (not this mail server), send a message with this exact subject. The test passes only when Postfix/LMTP stores it in this mailbox." };
  });

  app.post("/v1/test/outbound", async (req, reply) => {
    const actor = actorFor(req);
    const body = z.object({ from: emailSchema, recipient: emailSchema }).parse(req.body);
    const { rows: boxes } = await pool.query("SELECT id FROM mailboxes WHERE address=$1 AND active", [body.from]);
    if (!boxes[0]) return reply.code(404).send({ error: "active sender mailbox not found" });
    const subject = `CRM-OUTBOUND-TEST-${cryptoRandomToken()}`;
    const sent = await sendMail({ from: body.from, to: [body.recipient], subject, text: "This is an automated mail-server outbound delivery test." });
    const { rows } = await pool.query("INSERT INTO mail_test_runs(direction,test_type,mailbox_id,recipient,expected_subject,message_id,status) VALUES('outbound','outbound',$1,$2,$3,$4,'queued') RETURNING id,status,created_at", [boxes[0].id,body.recipient,subject,sent.messageId]);
    await writeAudit({ actorId: actor.id, actorRole: actor.role, action: "mail_test.outbound_started", resourceType: "mailbox", resourceId: boxes[0].id, details: { testRunId: rows[0].id, messageId: sent.messageId } });
    return { testRunId: rows[0].id, status: "queued", subject, messageId: sent.messageId, note: "Queued is not delivered. A verified SES delivery/bounce event is required to pass this test." };
  });

  app.post("/v1/test/reply", async (req, reply) => {
    const actor = actorFor(req);
    const body = z.object({ messageId: uuidSchema }).parse(req.body);
    const { rows: originals } = await pool.query(
      `SELECT m.id,m.mailbox_id,m.message_id,m.from_addr,m.subject,m.refs,b.address AS mailbox_address
       FROM messages m JOIN mailboxes b ON b.id=m.mailbox_id
       WHERE m.id=$1 AND m.direction='inbound' AND m.deleted_at IS NULL`, [body.messageId]
    );
    const original = originals[0];
    if (!original || !original.from_addr) return reply.code(404).send({ error: "inbound original message with sender not found" });
    const subject = /^re:/i.test(original.subject ?? "") ? original.subject : `Re: ${original.subject ?? ""}`;
    const sent = await sendMail({ from: original.mailbox_address, to: [original.from_addr], subject, text: "This is an automated reply-path test from the receiving mailbox." ,
      ...(original.message_id ? { inReplyTo: original.message_id, references: [...(original.refs ?? []), original.message_id] } : {}) });
    const { rows } = await pool.query(
      "INSERT INTO mail_test_runs(direction,test_type,mailbox_id,recipient,expected_subject,message_id,status) VALUES('outbound','reply',$1,$2,$3,$4,'queued') RETURNING id,status,created_at",
      [original.mailbox_id,original.from_addr,subject,sent.messageId]
    );
    await writeAudit({ actorId: actor.id, actorRole: actor.role, action: "mail_test.reply_started", resourceType: "message", resourceId: body.messageId, details: { testRunId: rows[0].id, from: original.mailbox_address, recipient: original.from_addr } });
    return { testRunId: rows[0].id, status: "queued", from: original.mailbox_address, recipient: original.from_addr, messageId: sent.messageId, note: "Passes only after a verified SES Delivery event." };
  });

  app.get("/v1/test/runs/:id", async (req, reply) => {
    actorFor(req);
    const { id } = z.object({ id: uuidSchema }).parse(req.params);
    await pool.query("UPDATE mail_test_runs SET status='expired',completed_at=now() WHERE id=$1 AND status IN ('pending','queued') AND created_at < now()-interval '1 hour'", [id]);
    const { rows } = await pool.query("SELECT t.*,b.address AS mailbox FROM mail_test_runs t JOIN mailboxes b ON b.id=t.mailbox_id WHERE t.id=$1", [id]);
    if (!rows[0]) return reply.code(404).send({ error: "test run not found" });
    return rows[0];
  });

  // Direct Amazon SNS webhook for SES events. SNS signature and configured TopicArn are verified before processing.
  const snsCertCache = new Map<string, string>();
  app.post("/v1/webhooks/ses-sns", async (req, reply) => {
    if (!config.SES_SNS_TOPIC_ARN) return reply.code(503).send({ error: "SES_SNS_TOPIC_ARN is not configured" });
    const sns = z.object({ Type: z.string(), Message: z.string().optional(), MessageId: z.string(), TopicArn: z.string(), Timestamp: z.string(), SignatureVersion: z.string(), Signature: z.string(), SigningCertURL: z.string(), Subject: z.string().optional(), SubscribeURL: z.string().optional(), Token: z.string().optional() }).passthrough().parse(req.body);
    if (sns.TopicArn !== config.SES_SNS_TOPIC_ARN) return reply.code(403).send({ error: "unexpected SNS topic" });
    const certUrl = new URL(sns.SigningCertURL);
    if (certUrl.protocol !== "https:" || !/^sns\.[a-z0-9-]+\.amazonaws\.com$/.test(certUrl.hostname) || !/^\/SimpleNotificationService-[A-Za-z0-9_-]+\.pem$/.test(certUrl.pathname)) {
      return reply.code(400).send({ error: "invalid SNS signing certificate URL" });
    }
    let certificate = snsCertCache.get(sns.SigningCertURL);
    if (!certificate) {
      const response = await fetch(sns.SigningCertURL, { redirect: "error", signal: AbortSignal.timeout(5000) });
      if (!response.ok) return reply.code(502).send({ error: "unable to retrieve SNS signing certificate" });
      certificate = await response.text();
      if (!certificate.includes("BEGIN CERTIFICATE")) return reply.code(400).send({ error: "invalid SNS certificate" });
      snsCertCache.set(sns.SigningCertURL, certificate);
    }
    const fields = sns.Type === "Notification"
      ? ["Message", "MessageId", ...(sns.Subject ? ["Subject"] : []), "Timestamp", "TopicArn", "Type"]
      : ["Message", "MessageId", "SubscribeURL", "Timestamp", "Token", "TopicArn", "Type"];
    const bodyRecord: Record<string,string | undefined> = { Message: sns.Message, MessageId: sns.MessageId, Subject: sns.Subject,
      Timestamp: sns.Timestamp, TopicArn: sns.TopicArn, Type: sns.Type, SubscribeURL: sns.SubscribeURL, Token: sns.Token };
    const canonical = fields.map((field) => `${field}\n${bodyRecord[field] ?? ""}\n`).join("");
    const verifier = createVerify(sns.SignatureVersion === "1" ? "RSA-SHA1" : "RSA-SHA256");
    verifier.update(canonical);
    verifier.end();
    if (!verifier.verify(certificate, Buffer.from(sns.Signature, "base64"))) return reply.code(401).send({ error: "SNS signature verification failed" });
    if (sns.Type === "SubscriptionConfirmation") return { ok: true, subscriptionConfirmationRequired: true, subscribeUrl: sns.SubscribeURL };
    if (sns.Type !== "Notification" || !sns.Message) return { ok: true, ignored: true };
    const event = JSON.parse(sns.Message) as Record<string, any>;
    const mail = event.mail ?? {};
    const headers = Array.isArray(mail.headers) ? mail.headers as Array<{name?:string;value?:string}> : [];
    const rfcMessageId = headers.find((h) => h.name?.toLowerCase() === "x-crm-message-id")?.value?.trim();
    const eventType = String(event.eventType ?? event.notificationType ?? (event.delivery ? "Delivery" : event.bounce ? "Bounce" : event.complaint ? "Complaint" : event.deliveryDelay ? "DeliveryDelay" : event.reject ? "Reject" : "Send"));
    const allowedTypes = new Set(["Delivery","Bounce","Complaint","Send","Reject","DeliveryDelay"]);
    if (!allowedTypes.has(eventType)) return { ok: true, ignored: true, eventType };
    const recipient = event.delivery?.recipients?.[0] ?? event.bounce?.bouncedRecipients?.[0]?.emailAddress ?? event.complaint?.complainedRecipients?.[0]?.emailAddress;
    let correlatedMessageUuid: string | null = null;
    if (rfcMessageId) {
      const status = eventType === "Delivery" ? "delivered" : eventType === "Bounce" ? "bounced" : eventType === "Complaint" ? "complaint" : eventType === "DeliveryDelay" ? "delayed" : eventType.toLowerCase();
      const updated = await pool.query(
        "UPDATE messages SET delivery_status=$2,delivered_at=CASE WHEN $2='delivered' THEN now() ELSE delivered_at END,bounced_at=CASE WHEN $2='bounced' THEN now() ELSE bounced_at END,last_delivery_error=$3 WHERE message_id=$1 RETURNING id",
        [rfcMessageId, status, eventType === "Bounce" ? JSON.stringify(event) : null],
      );
      correlatedMessageUuid = updated.rows[0]?.id ?? null;
      await pool.query("UPDATE mail_test_runs SET status=CASE WHEN $2='delivered' THEN 'passed' WHEN $2='bounced' THEN 'bounced' ELSE status END,completed_at=CASE WHEN $2 IN ('delivered','bounced') THEN now() ELSE completed_at END,details=$3 WHERE message_id=$1", [rfcMessageId, status, JSON.stringify(event)]);
    }
    await pool.query(
      "INSERT INTO delivery_events(event_id,message_id,provider_message_id,event_type,recipient,payload,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(event_id) DO NOTHING",
      [sns.MessageId, correlatedMessageUuid, mail.messageId ?? null, eventType, recipient ?? null, JSON.stringify(event), mail.timestamp ?? sns.Timestamp],
    );
    return { ok: true, eventType, correlated: Boolean(rfcMessageId) };
  });

  // Signed normalized SES event adapter. Configure a trusted SNS signature-verifying bridge to call this endpoint.
  app.post("/v1/events/delivery", async (req, reply) => {
    if (!config.SES_EVENT_SECRET) return reply.code(503).send({ error: "SES_EVENT_SECRET is not configured" });
    const signature = String(req.headers["x-event-signature"] ?? "");
    const rawBody = JSON.stringify(req.body);
    const expected = createHmac("sha256", config.SES_EVENT_SECRET).update(rawBody).digest("hex");
    const a = Buffer.from(signature); const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a,b)) return reply.code(401).send({ error: "invalid event signature" });
    const body = z.object({ eventId: z.string().min(1), eventType: z.enum(["Delivery","Bounce","Complaint","Send","Reject","DeliveryDelay"]), messageId: z.string().optional(), providerMessageId: z.string().optional(), recipient: emailSchema.optional(), timestamp: z.string().datetime().optional(), payload: z.record(z.string(),z.unknown()).optional() }).parse(req.body);
    let correlatedMessageUuid: string | null = null;
    if (body.messageId) {
      const status = body.eventType === "Delivery" ? "delivered" : body.eventType === "Bounce" ? "bounced" : body.eventType === "Complaint" ? "complaint" : body.eventType === "DeliveryDelay" ? "delayed" : body.eventType.toLowerCase();
      const updated = await pool.query(
        "UPDATE messages SET delivery_status=$2,delivered_at=CASE WHEN $2='delivered' THEN now() ELSE delivered_at END,bounced_at=CASE WHEN $2='bounced' THEN now() ELSE bounced_at END,last_delivery_error=$3 WHERE message_id=$1 RETURNING id",
        [body.messageId, status, body.eventType === "Bounce" ? JSON.stringify(body.payload ?? {}) : null],
      );
      correlatedMessageUuid = updated.rows[0]?.id ?? null;
      await pool.query("UPDATE mail_test_runs SET status=CASE WHEN $2='delivered' THEN 'passed' WHEN $2='bounced' THEN 'bounced' ELSE status END,completed_at=CASE WHEN $2 IN ('delivered','bounced') THEN now() ELSE completed_at END,details=$3 WHERE message_id=$1", [body.messageId, status, JSON.stringify(body.payload ?? {})]);
    }
    await pool.query(
      "INSERT INTO delivery_events(event_id,message_id,provider_message_id,event_type,recipient,payload,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(event_id) DO NOTHING",
      [body.eventId, correlatedMessageUuid, body.providerMessageId ?? null, body.eventType, body.recipient ?? null, JSON.stringify(body.payload ?? {}), body.timestamp ?? new Date().toISOString()],
    );
    return { ok: true };
  });

  return app;
}

export async function startApi() {
  const app = buildApiApp({ logger: true });
  await app.listen({ port: config.API_PORT, host: config.API_HOST });
}
