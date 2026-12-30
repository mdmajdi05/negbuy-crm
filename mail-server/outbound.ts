import nodemailer, { type Transporter } from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";
import { randomUUID } from "node:crypto";
import { config } from "./config";
import { pool } from "./db";
import { deleteObject, putObject } from "./s3";
import {
  getGlobalSesSmtpCredentials,
  type OutboundMode,
  recordSesConnectionTest,
  sanitizeSesError,
} from "./ses";

const postfixTransport: Transporter = nodemailer.createTransport({
  host: config.SMTP_RELAY_HOST,
  port: config.SMTP_RELAY_PORT,
  secure: false,
  ignoreTLS: true, // loopback to local Postfix; Postfix handles TLS to the internet
});

let cachedSesTransport: { configVersion: number; transport: Transporter } | null = null;
let transportFactoryOverride:
  | ((opts: { host: string; port: number; user: string; pass: string }) => Transporter)
  | null = null;
let postfixTransportOverride: Transporter | null = null;

export function invalidateSesTransportCache() {
  if (cachedSesTransport) {
    try {
      cachedSesTransport.transport.close();
    } catch {
      // Ignore close errors during cache invalidation.
    }
    cachedSesTransport = null;
  }
}

export function setTransportsForTests(opts?: {
  postfix?: Transporter;
  sesFactory?: (cfg: { host: string; port: number; user: string; pass: string }) => Transporter;
}) {
  invalidateSesTransportCache();
  postfixTransportOverride = opts?.postfix ?? null;
  transportFactoryOverride = opts?.sesFactory ?? null;
}

async function getSesTransport(): Promise<Transporter> {
  const creds = await getGlobalSesSmtpCredentials();
  if (cachedSesTransport && cachedSesTransport.configVersion === creds.configVersion) {
    return cachedSesTransport.transport;
  }
  invalidateSesTransportCache();
  const cfg = {
    host: creds.smtpHost,
    port: creds.smtpPort,
    user: creds.username,
    pass: creds.password,
  };
  const transport = transportFactoryOverride
    ? transportFactoryOverride(cfg)
    : nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: false,
        requireTLS: true,
        auth: { user: cfg.user, pass: cfg.pass },
        pool: true,
        maxConnections: 5,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
  cachedSesTransport = { configVersion: creds.configVersion, transport };
  return transport;
}

export async function testSesSmtpConnection(): Promise<{
  ok: boolean;
  smtpHost: string;
  smtpPort: number;
  error?: string;
}> {
  let creds: Awaited<ReturnType<typeof getGlobalSesSmtpCredentials>>;
  try {
    creds = await getGlobalSesSmtpCredentials();
  } catch (err) {
    const safeError = sanitizeSesError(err);
    await recordSesConnectionTest(false, safeError).catch(() => {});
    return { ok: false, smtpHost: "", smtpPort: 587, error: safeError };
  }
  const tempTransport = transportFactoryOverride
    ? transportFactoryOverride({
        host: creds.smtpHost,
        port: creds.smtpPort,
        user: creds.username,
        pass: creds.password,
      })
    : nodemailer.createTransport({
        host: creds.smtpHost,
        port: creds.smtpPort,
        secure: false,
        requireTLS: true,
        auth: { user: creds.username, pass: creds.password },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
      });
  try {
    await tempTransport.verify();
    await recordSesConnectionTest(true);
    return { ok: true, smtpHost: creds.smtpHost, smtpPort: creds.smtpPort };
  } catch (err) {
    const safeError = sanitizeSesError(err);
    await recordSesConnectionTest(false, safeError);
    return { ok: false, smtpHost: creds.smtpHost, smtpPort: creds.smtpPort, error: safeError };
  } finally {
    try {
      tempTransport.close();
    } catch {
      // Ignore close error.
    }
  }
}

export interface SendInput {
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text?: string;
  html?: string;
  inReplyTo?: string;
  references?: string[];
  attachments?: { filename: string; contentBase64: string; contentType?: string }[];
}

export async function sendMail(input: SendInput) {
  const from = input.from.toLowerCase();
  const { rows } = await pool.query<{
    id: string;
    display_name: string | null;
    domain: string;
    outbound_mode: OutboundMode | null;
  }>(
    `SELECT b.id, b.display_name, d.domain, d.outbound_mode
     FROM mailboxes b
     JOIN domains d ON d.id = b.domain_id
     WHERE b.address = $1 AND b.active AND d.active AND d.status = 'active'`,
    [from],
  );
  if (!rows[0]) throw Object.assign(new Error("Unknown sender mailbox"), { statusCode: 404 });
  const mailbox = rows[0];
  const outboundMode: OutboundMode = mailbox.outbound_mode === "SES" ? "SES" : "POSTFIX";

  const domain = from.split("@")[1];
  const messageId = `<${randomUUID()}@${domain}>`;

  const raw = await new MailComposer({
    from: mailbox.display_name ? { name: mailbox.display_name, address: from } : from,
    to: input.to,
    cc: input.cc,
    subject: input.subject,
    text: input.text,
    html: input.html,
    messageId,
    headers: [{ key: "X-CRM-Message-ID", value: messageId }],
    inReplyTo: input.inReplyTo,
    references: input.references,
    attachments: input.attachments?.map((a) => ({
      filename: a.filename,
      content: Buffer.from(a.contentBase64, "base64"),
      contentType: a.contentType,
    })),
  })
    .compile()
    .build(); // Bcc is intentionally not written into the headers

  const rawKey = `raw/sent/${new Date().toISOString().slice(0, 7).replace("-", "/")}/${randomUUID()}.eml`;
  await putObject(rawKey, raw, "message/rfc822");

  const recipients = [...input.to, ...(input.cc ?? []), ...(input.bcc ?? [])];
  try {
    if (outboundMode === "SES") {
      // Strictly route through Amazon SES. NEVER silently fall back to Postfix on failure.
      const sesTransport = await getSesTransport();
      await sesTransport.sendMail({ envelope: { from, to: recipients }, raw });
    } else {
      const relay = postfixTransportOverride ?? postfixTransport;
      await relay.sendMail({ envelope: { from, to: recipients }, raw });
    }
  } catch (e) {
    // Avoid leaving an orphaned .eml in S3 when transport rejects the message.
    await deleteObject(rawKey).catch(() => {});
    const safeError = sanitizeSesError(e);
    const label = outboundMode === "SES" ? "Amazon SES rejected the message" : "Mail relay rejected the message";
    throw Object.assign(new Error(`${label}: ${safeError}`), {
      statusCode: 502,
      outboundMode,
    });
  }

  const text = input.text ?? "";
  const { rows: saved } = await pool.query<{ id: string }>(
    `INSERT INTO messages
       (mailbox_id, direction, folder, status, message_id, in_reply_to, refs, from_addr,
        from_name, to_addrs, cc_addrs, subject, text_body, html_body, snippet,
        raw_s3_key, size_bytes, is_read, sent_at, delivery_status)
     VALUES ($1,'outbound','sent','queued',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,true,now(),'queued')
     RETURNING id`,
    [
      mailbox.id,
      messageId,
      input.inReplyTo ?? null,
      input.references ?? [],
      from,
      mailbox.display_name,
      JSON.stringify(input.to.map((address) => ({ name: "", address }))),
      JSON.stringify((input.cc ?? []).map((address) => ({ name: "", address }))),
      input.subject,
      text,
      input.html ?? null,
      text.replace(/\s+/g, " ").trim().slice(0, 200),
      rawKey,
      raw.length,
    ],
  );
  return { id: saved[0]?.id, messageId, status: "queued", outboundMode };
}
