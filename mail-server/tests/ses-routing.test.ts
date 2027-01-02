import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import type { Transporter } from "nodemailer";

// Set minimal boot env synchronously before loading config-dependent modules via require().
process.env.DATABASE_URL = "postgres://test:test@127.0.0.1:5432/test";
process.env.S3_BUCKET = "test-bucket";
process.env.API_TOKEN = "t".repeat(40);
process.env.CRM_IDENTITY_SECRET = "s".repeat(40);
process.env.MAIL_SES_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.NODE_ENV = "test";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { pool } = require("../db") as typeof import("../db");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const s3Mod = require("../s3") as typeof import("../s3");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const sesMod = require("../ses") as typeof import("../ses");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const outboundMod = require("../outbound") as typeof import("../outbound");

type DomainState = {
  id: string;
  domain: string;
  active: boolean;
  status: string;
  outbound_mode: "POSTFIX" | "SES";
  ses_identity_status: string;
  ses_dkim_status: string;
  ses_dkim_tokens: string[];
  ses_identity_created_at: Date | null;
  ses_last_verified_at: Date | null;
  ses_setup_error: string | null;
};

type SesSettingsState = {
  aws_region: string | null;
  smtp_username_encrypted: string | null;
  smtp_password_encrypted: string | null;
  smtp_username_hint: string | null;
  credentials_configured: boolean;
  connection_status: "not_configured" | "configured" | "healthy" | "failed";
  connection_error: string | null;
  last_tested_at: Date | null;
  config_version: number;
  aws_access_key_id_encrypted: string | null;
  aws_secret_access_key_encrypted: string | null;
  aws_access_key_hint: string | null;
  aws_credentials_configured: boolean;
  aws_connection_status: "not_configured" | "configured" | "healthy" | "failed";
  aws_last_tested_at: Date | null;
  aws_last_error: string | null;
  aws_config_version: number;
  updated_at: Date;
  updated_by: string | null;
};

type DnsRecordState = {
  id: string;
  domain_id: string;
  record_type: string;
  host: string;
  value: string;
  purpose: string;
  source: string;
  required: boolean;
  last_status: string;
  observed_value: string | null;
  checked_at: Date | null;
};



function createInMemoryHarness() {
  const domains = new Map<string, DomainState>([
    [
      "dom-negbuy",
      {
        id: "dom-negbuy",
        domain: "negbuy.tech",
        active: true,
        status: "active",
        outbound_mode: "POSTFIX",
        ses_identity_status: "not_started",
        ses_dkim_status: "not_started",
        ses_dkim_tokens: [],
        ses_identity_created_at: null,
        ses_last_verified_at: null,
        ses_setup_error: null,
      },
    ],
    [
      "dom-evaflux",
      {
        id: "dom-evaflux",
        domain: "evaflux.com",
        active: true,
        status: "active",
        outbound_mode: "POSTFIX",
        ses_identity_status: "not_started",
        ses_dkim_status: "not_started",
        ses_dkim_tokens: [],
        ses_identity_created_at: null,
        ses_last_verified_at: null,
        ses_setup_error: null,
      },
    ],
  ]);

  const mailboxes = new Map<string, { id: string; domain_id: string; address: string; display_name: string | null; active: boolean }>([
    ["sales@negbuy.tech", { id: "mb-negbuy", domain_id: "dom-negbuy", address: "sales@negbuy.tech", display_name: "Negbuy Sales", active: true }],
    ["sales@evaflux.com", { id: "mb-evaflux", domain_id: "dom-evaflux", address: "sales@evaflux.com", display_name: "Evaflux Sales", active: true }],
  ]);

  const sesSettings: SesSettingsState = {
    aws_region: null,
    smtp_username_encrypted: null,
    smtp_password_encrypted: null,
    smtp_username_hint: null,
    credentials_configured: false,
    connection_status: "not_configured",
    connection_error: null,
    last_tested_at: null,
    config_version: 1,
    aws_access_key_id_encrypted: null,
    aws_secret_access_key_encrypted: null,
    aws_access_key_hint: null,
    aws_credentials_configured: false,
    aws_connection_status: "not_configured",
    aws_last_tested_at: null,
    aws_last_error: null,
    aws_config_version: 1,
    updated_at: new Date(),
    updated_by: null,
  };

  const dnsRecords: DnsRecordState[] = [
    {
      id: "mx-existing",
      domain_id: "dom-evaflux",
      record_type: "MX",
      host: "evaflux.com",
      value: "10 mail.evaflux.com",
      purpose: "Inbound mail routing",
      source: "server",
      required: true,
      last_status: "found",
      observed_value: "10 mail.evaflux.com",
      checked_at: new Date(),
    },
  ];

  const insertedMessages: Array<Record<string, unknown>> = [];
  const s3Objects = new Map<string, Buffer>();
  const s3Deleted: string[] = [];

  const origQuery = pool.query.bind(pool);
  const origConnect = pool.connect.bind(pool);
  let txEvents: string[] = [];
  const queryHandler = async (
    sql: string,
    params: unknown[] = [],
  ) => {
    const q = sql.replace(/\s+/g, " ").trim();
    if (q === "BEGIN" || q === "COMMIT" || q === "ROLLBACK") {
      txEvents.push(q);
      return { rows: [], rowCount: 0 };
    }

    if (q.startsWith("SELECT aws_region, smtp_username_hint")) {
      return { rows: [{ ...sesSettings }], rowCount: 1 };
    }
    if (q.startsWith("SELECT smtp_username_encrypted, smtp_password_encrypted, smtp_username_hint")) {
      return { rows: [{ ...sesSettings }], rowCount: 1 };
    }
    if (q.startsWith("SELECT aws_region, smtp_username_encrypted, smtp_password_encrypted, credentials_configured")) {
      return { rows: [{ ...sesSettings }], rowCount: 1 };
    }
    if (q.startsWith("SELECT aws_region, aws_access_key_id_encrypted")) {
      return { rows: [{ ...sesSettings }], rowCount: 1 };
    }
    if (q.startsWith("SELECT aws_credentials_configured, aws_access_key_id_encrypted")) {
      return { rows: [{ ...sesSettings }], rowCount: 1 };
    }
    if (q.startsWith("INSERT INTO ses_settings ( id, aws_region, aws_access_key_id_encrypted")) {
      const [region, keyEnc, secretEnc, keyHint, configured, connStatus, updatedBy, regionChanged] = params as [
        string, string | null, string | null, string | null, boolean, SesSettingsState["aws_connection_status"], string, boolean,
      ];
      sesSettings.aws_region = region;
      sesSettings.aws_access_key_id_encrypted = keyEnc;
      sesSettings.aws_secret_access_key_encrypted = secretEnc;
      sesSettings.aws_access_key_hint = keyHint;
      sesSettings.aws_credentials_configured = configured;
      sesSettings.aws_connection_status = connStatus;
      sesSettings.aws_last_tested_at = null;
      sesSettings.aws_last_error = null;
      sesSettings.aws_config_version += 1;
      if (regionChanged && sesSettings.credentials_configured) {
        sesSettings.connection_status = "configured";
        sesSettings.connection_error = null;
      }
      sesSettings.updated_at = new Date();
      sesSettings.updated_by = updatedBy;
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith("UPDATE ses_settings SET aws_access_key_id_encrypted = NULL")) {
      sesSettings.aws_access_key_id_encrypted = null;
      sesSettings.aws_secret_access_key_encrypted = null;
      sesSettings.aws_access_key_hint = null;
      sesSettings.aws_credentials_configured = false;
      sesSettings.aws_connection_status = "not_configured";
      sesSettings.aws_last_tested_at = null;
      sesSettings.aws_last_error = null;
      sesSettings.aws_config_version += 1;
      sesSettings.updated_at = new Date();
      sesSettings.updated_by = String(params[0] ?? "");
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith("UPDATE ses_settings SET aws_connection_status = $1")) {
      sesSettings.aws_connection_status = params[0] as SesSettingsState["aws_connection_status"];
      sesSettings.aws_last_error = (params[1] as string | null) ?? null;
      sesSettings.aws_last_tested_at = new Date();
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith("INSERT INTO ses_settings")) {
      const [region, userEnc, passEnc, userHint, configured, connStatus, updatedBy] = params as [
        string, string | null, string | null, string | null, boolean, SesSettingsState["connection_status"], string,
      ];
      sesSettings.aws_region = region;
      sesSettings.smtp_username_encrypted = userEnc;
      sesSettings.smtp_password_encrypted = passEnc;
      sesSettings.smtp_username_hint = userHint;
      sesSettings.credentials_configured = configured;
      sesSettings.connection_status = connStatus;
      sesSettings.connection_error = null;
      sesSettings.config_version += 1;
      sesSettings.updated_at = new Date();
      sesSettings.updated_by = updatedBy;
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith("UPDATE ses_settings SET connection_status")) {
      sesSettings.connection_status = params[0] as SesSettingsState["connection_status"];
      sesSettings.connection_error = (params[1] as string | null) ?? null;
      sesSettings.last_tested_at = new Date();
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith("SELECT b.id, b.display_name, d.domain, d.outbound_mode")) {
      const addr = String(params[0]).toLowerCase();
      const mb = mailboxes.get(addr);
      if (!mb || !mb.active) return { rows: [], rowCount: 0 };
      const d = domains.get(mb.domain_id);
      if (!d || !d.active || d.status !== "active") return { rows: [], rowCount: 0 };
      return {
        rows: [{ id: mb.id, display_name: mb.display_name, domain: d.domain, outbound_mode: d.outbound_mode }],
        rowCount: 1,
      };
    }
    if (q.startsWith("INSERT INTO messages")) {
      const id = `msg-${insertedMessages.length + 1}`;
      insertedMessages.push({ id, params });
      return { rows: [{ id }], rowCount: 1 };
    }
    if (q.startsWith("SELECT domain FROM domains WHERE id=$1")) {
      const d = domains.get(String(params[0]));
      return { rows: d ? [{ domain: d.domain }] : [], rowCount: d ? 1 : 0 };
    }
    if (q.startsWith("INSERT INTO audit_logs")) {
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith("SELECT active, status FROM domains WHERE id = $1")) {
      const d = domains.get(String(params[0]));
      return { rows: d ? [{ active: d.active, status: d.status }] : [], rowCount: d ? 1 : 0 };
    }
    if (q.startsWith("SELECT id, domain, active, status, outbound_mode")) {
      const d = domains.get(String(params[0]));
      return { rows: d ? [{ ...d }] : [], rowCount: d ? 1 : 0 };
    }
    if (q.includes("FROM domain_dns_records WHERE domain_id = $1 AND record_type = 'CNAME'")) {
      const id = String(params[0]);
      const rows = dnsRecords.filter((r) => r.domain_id === id && r.record_type === "CNAME");
      return { rows, rowCount: rows.length };
    }
    if (q.startsWith("INSERT INTO domain_dns_records")) {
      const [domain_id, host, value, purpose, last_status] = params as [string, string, string, string, string];
      const existing = dnsRecords.find(
        (r) => r.domain_id === domain_id && r.record_type === "CNAME" && r.host === host && r.value === value,
      );
      if (existing) {
        existing.purpose = purpose;
        existing.source = "ses";
        existing.last_status = last_status;
        existing.checked_at = new Date();
      } else {
        dnsRecords.push({
          id: `dns-${dnsRecords.length + 1}`,
          domain_id,
          record_type: "CNAME",
          host,
          value,
          purpose,
          source: "ses",
          required: false,
          last_status,
          observed_value: null,
          checked_at: new Date(),
        });
      }
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith("UPDATE domains SET ses_identity_status = $2, ses_dkim_status = $3, ses_dkim_tokens = $4, ses_identity_created_at = CASE")) {
      const d = domains.get(String(params[0]));
      if (!d) return { rows: [], rowCount: 0 };
      d.ses_identity_status = String(params[1]);
      d.ses_dkim_status = String(params[2]);
      d.ses_dkim_tokens = params[3] as string[];
      if (params[4] || !d.ses_identity_created_at) d.ses_identity_created_at = new Date();
      d.ses_last_verified_at = new Date();
      d.ses_setup_error = null;
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith("UPDATE domains SET ses_identity_status = $2, ses_dkim_status = $3, ses_dkim_tokens = $4, ses_identity_created_at = COALESCE")) {
      const d = domains.get(String(params[0]));
      if (!d) return { rows: [], rowCount: 0 };
      d.ses_identity_status = String(params[1]);
      d.ses_dkim_status = String(params[2]);
      d.ses_dkim_tokens = params[3] as string[];
      d.ses_identity_created_at = d.ses_identity_created_at ?? new Date();
      d.ses_last_verified_at = new Date();
      d.ses_setup_error = null;
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith("UPDATE domains SET outbound_mode = 'SES'")) {
      const d = domains.get(String(params[0]));
      if (!d || !d.active || d.status !== "active") return { rows: [], rowCount: 0 };
      d.outbound_mode = "SES";
      d.ses_setup_error = null;
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith("UPDATE domains SET outbound_mode = 'POSTFIX'")) {
      const d = domains.get(String(params[0]));
      if (!d) return { rows: [], rowCount: 0 };
      d.outbound_mode = "POSTFIX";
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith("UPDATE domains SET ses_setup_error")) {
      const d = domains.get(String(params[0]));
      if (d) d.ses_setup_error = String(params[1]);
      return { rows: [], rowCount: d ? 1 : 0 };
    }
    throw new Error(`Unexpected SQL in test harness: ${q}`);
  };
  (pool as unknown as { query: typeof queryHandler }).query = queryHandler;
  (pool as unknown as { connect: () => Promise<{ query: typeof queryHandler; release: () => void }> }).connect = async () => ({
    query: queryHandler,
    release() {},
  });

  // Stub S3 put/delete via S3Client.send so no network calls occur.
  const origSend = s3Mod.s3.send.bind(s3Mod.s3);
  (s3Mod.s3 as unknown as { send: (cmd: { constructor: { name: string }; input: { Key: string; Body?: Buffer } }) => Promise<object> }).send =
    async (cmd) => {
      if (cmd.constructor.name === "PutObjectCommand") {
        s3Objects.set(cmd.input.Key, cmd.input.Body ?? Buffer.alloc(0));
        return {};
      }
      if (cmd.constructor.name === "DeleteObjectCommand") {
        s3Deleted.push(cmd.input.Key);
        s3Objects.delete(cmd.input.Key);
        return {};
      }
      throw new Error(`Unexpected S3 command: ${cmd.constructor.name}`);
    };

  return {
    domains,
    sesSettings,
    dnsRecords,
    insertedMessages,
    s3Objects,
    s3Deleted,
    txEvents,
    restore() {
      (pool as unknown as { query: typeof pool.query }).query = origQuery;
      (pool as unknown as { connect: typeof pool.connect }).connect = origConnect;
      (s3Mod.s3 as unknown as { send: typeof s3Mod.s3.send }).send = origSend;
      sesMod.setSesClientFactoryForTests(undefined);
      outboundMod.setTransportsForTests(undefined);
    },
  };
}

test("AES-256-GCM encryption round-trip, tamper rejection, masking, and missing-key guard", () => {
  const secret = "SuperSecretSesSmtpPassword!@#2026";
  const enc = sesMod.encryptSesSecret(secret);
  assert.match(enc, /^v1:/);
  assert.ok(!enc.includes(secret));
  assert.equal(sesMod.decryptSesSecret(enc), secret);
  assert.throws(() => sesMod.decryptSesSecret(enc.slice(0, -4) + "AAAA"));
  assert.equal(sesMod.maskSmtpUsername("AKIAIOSFODNN7EXAMPLE"), "AKIA****MPLE");
  assert.equal(sesMod.isSesEncryptionKeyConfigured(""), false);
  assert.throws(() => sesMod.encryptSesSecret(secret, ""));
  const redacted = sesMod.sanitizeSesError(new Error("Invalid key AKIAIOSFODNN7EXAMPLE password=secret123"));
  assert.ok(!redacted.includes("AKIAIOSFODNN7EXAMPLE"));
  assert.ok(!redacted.includes("secret123"));
});

test("Full domain-wise SES lifecycle, routing isolation, no silent fallback, cache invalidation, and MIME fidelity", async () => {
  const h = createInMemoryHarness();
  const sentViaPostfix: Array<{ envelope: { from: string; to: string[] }; raw: Buffer }> = [];
  const sentViaSes: Array<{ envelope: { from: string; to: string[] }; raw: Buffer }> = [];
  let sesShouldFail = false;
  let sesFactoryCalls = 0;

  // Fake AWS SESv2 state
  const awsIdentities = new Map<string, { verified: boolean; dkim: string; tokens: string[] }>();
  let createCalls = 0;

  sesMod.setSesClientFactoryForTests(() => ({
    async getAccount() {
      return { sendingEnabled: true, productionAccessEnabled: true, max24HourSend: 50000 };
    },
    async getIdentity(domain: string) {
      const id = awsIdentities.get(domain);
      if (!id) return { exists: false, verifiedForSending: false, dkimTokens: [] };
      return {
        exists: true,
        verifiedForSending: id.verified,
        verificationStatus: id.verified ? "SUCCESS" : "PENDING",
        dkimStatus: id.dkim,
        dkimTokens: id.tokens,
      };
    },
    async createIdentity(domain: string) {
      createCalls += 1;
      awsIdentities.set(domain, {
        verified: false,
        dkim: "PENDING",
        tokens: ["tok1abc", "tok2def", "tok3ghi"],
      });
    },
  }));

  outboundMod.setTransportsForTests({
    postfix: {
      sendMail: async (msg: { envelope: { from: string; to: string[] }; raw: Buffer }) => {
        sentViaPostfix.push(msg);
        return { messageId: "postfix-ok" };
      },
      close() {},
    } as unknown as Transporter,
    sesFactory: () => {
      sesFactoryCalls += 1;
      return {
        sendMail: async (msg: { envelope: { from: string; to: string[] }; raw: Buffer }) => {
          if (sesShouldFail) throw new Error("SES 554 Message rejected: Sandbox");
          sentViaSes.push(msg);
          return { messageId: "ses-ok" };
        },
        verify: async () => true,
        close() {},
      } as unknown as Transporter;
    },
  });

  try {
    // 1. Existing negbuy.tech sends through Postfix without SES configured.
    const r1 = await outboundMod.sendMail({
      from: "sales@negbuy.tech",
      to: ["client@example.com"],
      subject: "Postfix baseline",
      text: "Hello from Postfix",
    });
    assert.equal(r1.outboundMode, "POSTFIX");
    assert.equal(sentViaPostfix.length, 1);
    assert.equal(sentViaSes.length, 0);

    // 2. Save global SES settings (encrypted); verify passwords never appear in status.
    const saved = await sesMod.saveGlobalSesConfig({
      awsRegion: "ap-south-1",
      smtpUsername: "AKIAIOSFODNN7EXAMPLE",
      smtpPassword: "MySecretPassword123",
      actorId: "admin-1",
    });
    outboundMod.invalidateSesTransportCache();
    assert.equal(saved.awsRegion, "ap-south-1");
    assert.equal(saved.credentialsConfigured, true);
    assert.equal(saved.smtpUsernameHint, "AKIA****MPLE");
    assert.ok(!JSON.stringify(saved).includes("MySecretPassword123"));
    assert.ok(!JSON.stringify(saved).includes("AKIAIOSFODNN7EXAMPLE"));
    assert.ok(h.sesSettings.smtp_password_encrypted?.startsWith("v1:"));

    // Global SES test connection marks healthy.
    const testRes = await outboundMod.testSesSmtpConnection();
    assert.equal(testRes.ok, true);
    assert.equal(h.sesSettings.connection_status, "healthy");

    // 3. Global SES configured but disabled: Postfix still works for negbuy.tech & evaflux.com.
    const r2 = await outboundMod.sendMail({
      from: "sales@negbuy.tech",
      to: ["client@example.com"],
      subject: "Still Postfix",
      text: "Hello",
    });
    assert.equal(r2.outboundMode, "POSTFIX");
    assert.equal(sentViaPostfix.length, 2);

    // 4 & 5. Setup SES domain identity on evaflux.com — creates once, retrieves 3 real DKIM CNAMEs, preserves MX.
    const setup1 = await sesMod.setupDomainSesIdentity("dom-evaflux", "evaflux.com");
    assert.equal(createCalls, 1);
    assert.ok(h.txEvents.includes("BEGIN") && h.txEvents.includes("COMMIT"), "setup must run inside a DB transaction");
    assert.equal(setup1.dkimRecords.length, 3);
    assert.equal(setup1.dkimRecords[0]?.host, "tok1abc._domainkey.evaflux.com");
    assert.equal(setup1.dkimRecords[0]?.value, "tok1abc.dkim.amazonses.com");
    assert.ok(h.dnsRecords.some((r) => r.record_type === "MX" && r.host === "evaflux.com"));

    // Calling setup again retrieves existing identity instead of creating another one.
    await sesMod.setupDomainSesIdentity("dom-evaflux", "evaflux.com");
    assert.equal(createCalls, 1);

    // 6. Unverified identity CANNOT enable SES.
    const blocked = await sesMod.validateAndEnableDomainSes("dom-evaflux", "evaflux.com");
    assert.equal(blocked.enabled, false);
    assert.equal(blocked.outboundMode, "POSTFIX");
    assert.ok(blocked.blockers.length >= 2);

    // 6b. Inactive/disabled domain CANNOT enable SES even if AWS identity is verified.
    h.domains.get("dom-evaflux")!.active = false;
    h.domains.get("dom-evaflux")!.status = "disabled";
    const blockedInactive = await sesMod.validateAndEnableDomainSes("dom-evaflux", "evaflux.com");
    assert.equal(blockedInactive.enabled, false);
    assert.ok(blockedInactive.blockers.some((b) => b.toLowerCase().includes("active")));
    h.domains.get("dom-evaflux")!.active = true;
    h.domains.get("dom-evaflux")!.status = "active";

    // 7. Mark identity & DKIM verified in AWS → now enabling SES succeeds.
    awsIdentities.set("evaflux.com", {
      verified: true,
      dkim: "SUCCESS",
      tokens: ["tok1abc", "tok2def", "tok3ghi"],
    });
    const enabled = await sesMod.validateAndEnableDomainSes("dom-evaflux", "evaflux.com");
    assert.equal(enabled.enabled, true);
    assert.equal(enabled.outboundMode, "SES");

    // 8 & 14. SES-enabled evaflux.com sends through SES with reply refs, CC, BCC (hidden from headers), and attachment.
    const r3 = await outboundMod.sendMail({
      from: "sales@evaflux.com",
      to: ["buyer@example.com"],
      cc: ["manager@example.com"],
      bcc: ["audit@hidden.example"],
      subject: "Re: Quote",
      text: "Please find quote attached.",
      html: "<p>Please find quote attached.</p>",
      inReplyTo: "<orig@example.com>",
      references: ["<orig@example.com>"],
      attachments: [
        {
          filename: "quote.txt",
          contentType: "text/plain",
          contentBase64: Buffer.from("quote-body").toString("base64"),
        },
      ],
    });
    assert.equal(r3.outboundMode, "SES");
    assert.equal(sentViaSes.length, 1);
    const lastSesMsg = sentViaSes[0]!;
    assert.deepEqual(lastSesMsg.envelope.to, ["buyer@example.com", "manager@example.com", "audit@hidden.example"]);
    const rawStr = lastSesMsg.raw.toString("utf8");
    assert.ok(!/^Bcc:/im.test(rawStr), "BCC must NOT appear in raw MIME headers");
    assert.ok(rawStr.includes("In-Reply-To: <orig@example.com>"));
    assert.ok(rawStr.includes("quote.txt"));

    // 9. negbuy.tech remains independently routed via Postfix.
    const r4 = await outboundMod.sendMail({
      from: "sales@negbuy.tech",
      to: ["other@example.com"],
      subject: "Negbuy still Postfix",
      text: "Independent route",
    });
    assert.equal(r4.outboundMode, "POSTFIX");
    assert.equal(sentViaPostfix.length, 3);

    // 11. SES failure returns error, cleans S3 object, and NEVER falls back to Postfix.
    sesShouldFail = true;
    const postfixCountBeforeFail = sentViaPostfix.length;
    await assert.rejects(
      () =>
        outboundMod.sendMail({
          from: "sales@evaflux.com",
          to: ["buyer@example.com"],
          subject: "Should fail strictly",
          text: "Do not fallback",
        }),
      /Amazon SES rejected the message/,
    );
    assert.equal(sentViaPostfix.length, postfixCountBeforeFail);
    assert.equal(h.s3Deleted.length, 1);
    sesShouldFail = false;

    // Transport cache invalidation on config save
    const callsBeforeUpdate = sesFactoryCalls;
    await outboundMod.sendMail({
      from: "sales@evaflux.com",
      to: ["buyer@example.com"],
      subject: "Cached transport check",
      text: "ok",
    });
    assert.equal(sesFactoryCalls, callsBeforeUpdate, "SES transport should be reused while config_version unchanged");

    await sesMod.saveGlobalSesConfig({ awsRegion: "us-east-1", actorId: "admin-1" });
    outboundMod.invalidateSesTransportCache();
    await outboundMod.sendMail({
      from: "sales@evaflux.com",
      to: ["buyer@example.com"],
      subject: "Invalidated transport check",
      text: "ok",
    });
    assert.equal(sesFactoryCalls, callsBeforeUpdate + 1, "SES transport must rebuild after config change");

    // 10. Disabling SES immediately returns evaflux.com to Postfix while preserving identity & global creds.
    const disabled = await sesMod.disableDomainSes("dom-evaflux");
    assert.equal(disabled, true);
    const r5 = await outboundMod.sendMail({
      from: "sales@evaflux.com",
      to: ["buyer@example.com"],
      subject: "Back on Postfix",
      text: "Reverted",
    });
    assert.equal(r5.outboundMode, "POSTFIX");
    assert.equal(sentViaPostfix.length, postfixCountBeforeFail + 1);
    assert.equal(h.domains.get("dom-evaflux")?.ses_identity_status, "verified");
    assert.equal(h.sesSettings.credentials_configured, true);

    // Forwarded message with references + attachment respects per-domain route (POSTFIX when disabled)
    const rFwd = await outboundMod.sendMail({
      from: "sales@evaflux.com",
      to: ["colleague@example.com"],
      subject: "Fwd: Quote",
      text: "FYI\n\n---------- Forwarded message ----------\nQuote body",
      html: "<div>FYI</div><hr><p>Quote body</p>",
      references: ["<orig@example.com>"],
      attachments: [
        {
          filename: "spec.pdf",
          contentType: "application/pdf",
          contentBase64: Buffer.from("%PDF-1.4-mock").toString("base64"),
        },
      ],
    });
    assert.equal(rFwd.outboundMode, "POSTFIX");
    const lastPostfixRaw = sentViaPostfix[sentViaPostfix.length - 1]!.raw.toString("utf8");
    assert.ok(lastPostfixRaw.includes("References: <orig@example.com>"));
    assert.ok(lastPostfixRaw.includes("spec.pdf"));

    // Gracefully handle decryption failure (e.g., rotated MAIL_SES_ENCRYPTION_KEY) in testSesSmtpConnection
    const origEncKey = process.env.MAIL_SES_ENCRYPTION_KEY;
    const savedCfgMod = require("../config") as typeof import("../config");
    const prevCfgKey = savedCfgMod.config.MAIL_SES_ENCRYPTION_KEY;
    savedCfgMod.config.MAIL_SES_ENCRYPTION_KEY = randomBytes(32).toString("hex");
    const rotatedTest = await outboundMod.testSesSmtpConnection();
    assert.equal(rotatedTest.ok, false);
    assert.equal(h.sesSettings.connection_status, "failed");
    savedCfgMod.config.MAIL_SES_ENCRYPTION_KEY = prevCfgKey;
    process.env.MAIL_SES_ENCRYPTION_KEY = origEncKey;
  } finally {
    h.restore();
  }
});

test("Migration ordering, idempotency, Dockerfile packaging, and admin auth guards", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require("node:fs") as typeof import("node:fs");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const path = require("node:path") as typeof import("node:path");
  const root = path.resolve(__dirname, "..");

  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as {
    scripts: { migrate: string };
  };
  const idx001 = pkg.scripts.migrate.indexOf("migrations/001_crm_mail_features.sql");
  const idx002 = pkg.scripts.migrate.indexOf("migrations/002_domain_ses_routing.sql");
  const idx003 = pkg.scripts.migrate.indexOf("migrations/003_ses_aws_api_credentials.sql");
  assert.ok(idx001 >= 0, "migrate must run 001_crm_mail_features.sql");
  assert.ok(idx002 > idx001, "migrate must run 002_domain_ses_routing.sql strictly AFTER 001");
  assert.ok(idx003 > idx002, "migrate must run 003_ses_aws_api_credentials.sql strictly AFTER 002");
  assert.ok(pkg.scripts.migrate.includes("ON_ERROR_STOP=1"));

  const m3 = fs.readFileSync(path.join(root, "migrations/003_ses_aws_api_credentials.sql"), "utf8");
  assert.ok(m3.includes("aws_access_key_id_encrypted"));
  assert.ok(m3.includes("aws_secret_access_key_encrypted"));
  assert.ok(m3.includes("aws_credentials_configured"));
  assert.ok(m3.includes("aws_connection_status"));
  assert.ok(m3.includes("aws_last_tested_at"));
  assert.ok(m3.includes("aws_last_error"));
  assert.ok(m3.includes("GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ses_settings TO mailapp"));

  const m1 = fs.readFileSync(path.join(root, "migrations/001_crm_mail_features.sql"), "utf8");
  assert.ok(!m1.includes("outbound_mode"), "migration 001 must remain untouched");

  const m2 = fs.readFileSync(path.join(root, "migrations/002_domain_ses_routing.sql"), "utf8");
  assert.ok(m2.includes("DEFAULT 'POSTFIX'"), "migration 002 must default domains to POSTFIX");
  assert.ok(m2.includes("ADD COLUMN IF NOT EXISTS outbound_mode"));
  assert.ok(m2.includes("CREATE TABLE IF NOT EXISTS ses_settings"));
  assert.ok(m2.includes("ON CONFLICT (id) DO NOTHING"));
  assert.ok(m2.includes("GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ses_settings TO mailapp"));

  const dockerfile = fs.readFileSync(path.join(root, "Dockerfile"), "utf8");
  assert.ok(dockerfile.includes("COPY --chown=node:node migrations ./migrations"));

  const apiSrc = fs.readFileSync(path.join(root, "api.ts"), "utf8");
  const superAdminRoutes = [
    'app.get("/v1/ses/settings"',
    'app.put("/v1/ses/settings"',
    'app.post("/v1/ses/test-connection"',
    'app.put("/v1/ses/aws-credentials"',
    'app.post("/v1/ses/aws-credentials/test"',
    'app.delete("/v1/ses/aws-credentials"',
  ];
  for (const route of superAdminRoutes) {
    const idx = apiSrc.indexOf(route);
    assert.ok(idx >= 0, `Missing route: ${route}`);
    assert.ok(
      apiSrc.slice(idx, idx + 220).includes('actorFor(req, ["super_admin"])'),
      `Missing super_admin guard: ${route}`,
    );
  }
  const sesDomainRoutes = [
    'app.get("/v1/domains/:id/ses"',
    'app.get("/v1/domains/:id/routing"',
    'app.post("/v1/domains/:id/ses/setup"',
    'app.post("/v1/domains/:id/ses/verify"',
    'app.post("/v1/domains/:id/ses/enable"',
    'app.post("/v1/domains/:id/ses/disable"',
  ];
  for (const route of sesDomainRoutes) {
    const idx = apiSrc.indexOf(route);
    assert.ok(idx >= 0, `Missing route: ${route}`);
    assert.ok(apiSrc.slice(idx, idx + 220).includes("actorFor(req)"), `Missing admin actorFor(req): ${route}`);
  }

  const crmRoutes = fs.readFileSync(path.resolve(root, "../backend/src/routes/crm/mailServer.routes.ts"), "utf8");
  assert.ok(crmRoutes.includes('requireRole("SUPER_ADMIN", "ADMIN")'));
  assert.ok(crmRoutes.includes('const superAdminOnly = requireRole("SUPER_ADMIN")'));
  assert.ok(crmRoutes.includes("credentialTestLimiter"));
  for (const p of [
    "/ses/settings",
    "/ses/test-connection",
    "/ses/aws-credentials",
    "/ses/aws-credentials/test",
    "/domains/:id/ses",
    "/domains/:id/routing",
    "/domains/:id/ses/setup",
    "/domains/:id/ses/verify",
    "/domains/:id/ses/enable",
    "/domains/:id/ses/disable",
  ]) {
    assert.ok(crmRoutes.includes(p), `Missing CRM proxy route: ${p}`);
  }
});

test("Real Fastify HTTP auth, RBAC, validation, blocker, and redaction checks via inject()", async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createHmac } = require("node:crypto") as typeof import("node:crypto");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { buildApiApp } = require("../api") as typeof import("../api");

  const h = createInMemoryHarness();
  const domainUuid = "11111111-1111-4111-8111-111111111111";
  const negbuy = h.domains.get("dom-negbuy")!;
  h.domains.set(domainUuid, { ...negbuy, id: domainUuid });

  const app = buildApiApp({ logger: false });
  const signHeaders = (method: string, url: string, role: string, actor = "user-1") => {
    const ts = Date.now().toString();
    const sig = createHmac("sha256", process.env.CRM_IDENTITY_SECRET!)
      .update(`${ts}\n${method}\n${url}\n${actor}\n${role}`)
      .digest("hex");
    return {
      authorization: `Bearer ${process.env.API_TOKEN}`,
      "x-crm-actor": actor,
      "x-crm-role": role,
      "x-crm-timestamp": ts,
      "x-crm-signature": sig,
    };
  };

  try {
    // 1. Missing Bearer token -> 401
    const noAuth = await app.inject({ method: "GET", url: "/v1/ses/settings" });
    assert.equal(noAuth.statusCode, 401);

    // 2. Valid Bearer, missing HMAC -> 403
    const noHmac = await app.inject({
      method: "GET",
      url: "/v1/ses/settings",
      headers: { authorization: `Bearer ${process.env.API_TOKEN}` },
    });
    assert.equal(noHmac.statusCode, 403);

    // 3. Valid Bearer + HMAC with role=member -> 403 on ALL 12 SES endpoints
    const protectedEndpoints: Array<{ method: "GET" | "PUT" | "POST" | "DELETE"; url: string; payload?: object }> = [
      { method: "GET", url: "/v1/ses/settings" },
      { method: "PUT", url: "/v1/ses/settings", payload: { awsRegion: "ap-south-1" } },
      { method: "POST", url: "/v1/ses/test-connection" },
      { method: "PUT", url: "/v1/ses/aws-credentials", payload: { awsRegion: "ap-south-1" } },
      { method: "POST", url: "/v1/ses/aws-credentials/test" },
      { method: "DELETE", url: "/v1/ses/aws-credentials" },
      { method: "GET", url: `/v1/domains/${domainUuid}/ses` },
      { method: "GET", url: `/v1/domains/${domainUuid}/routing` },
      { method: "POST", url: `/v1/domains/${domainUuid}/ses/setup` },
      { method: "POST", url: `/v1/domains/${domainUuid}/ses/verify` },
      { method: "POST", url: `/v1/domains/${domainUuid}/ses/enable` },
      { method: "POST", url: `/v1/domains/${domainUuid}/ses/disable` },
    ];
    for (const ep of protectedEndpoints) {
      const res = await app.inject({
        method: ep.method,
        url: ep.url,
        headers: signHeaders(ep.method, ep.url, "member"),
        ...(ep.payload ? { payload: ep.payload } : {}),
      });
      assert.equal(res.statusCode, 403, `Expected 403 for member on ${ep.method} ${ep.url}`);
    }

    // 3b. Valid Bearer + HMAC with role=admin -> 403 on ALL 6 credential endpoints (SUPER_ADMIN only!)
    for (const ep of protectedEndpoints.slice(0, 6)) {
      const res = await app.inject({
        method: ep.method,
        url: ep.url,
        headers: signHeaders(ep.method, ep.url, "admin"),
        ...(ep.payload ? { payload: ep.payload } : {}),
      });
      assert.equal(res.statusCode, 403, `Expected 403 for admin on credential endpoint ${ep.method} ${ep.url}`);
    }

    // 4. Super Admin can read global SES settings (no secrets exposed)
    const getSettings = await app.inject({
      method: "GET",
      url: "/v1/ses/settings",
      headers: signHeaders("GET", "/v1/ses/settings", "super_admin"),
    });
    assert.equal(getSettings.statusCode, 200);
    const body = getSettings.json() as Record<string, unknown>;
    assert.equal(body.encryptionKeyConfigured, true);
    assert.equal(body.credentialsConfigured, false);
    assert.equal(body.awsCredentialsConfigured, false);
    assert.ok(!("smtpPassword" in body));
    assert.ok(!("smtp_password_encrypted" in body));
    assert.ok(!("awsAccessKeyId" in body));
    assert.ok(!("awsSecretAccessKey" in body));
    assert.ok(!("aws_access_key_id_encrypted" in body));
    assert.ok(!("aws_secret_access_key_encrypted" in body));

    // 5. Validation errors: invalid AWS region & partial SMTP/AWS API credentials -> 400
    const badRegion = await app.inject({
      method: "PUT",
      url: "/v1/ses/settings",
      headers: signHeaders("PUT", "/v1/ses/settings", "super_admin"),
      payload: { awsRegion: "invalid-region!!" },
    });
    assert.equal(badRegion.statusCode, 400);

    const partialCreds = await app.inject({
      method: "PUT",
      url: "/v1/ses/settings",
      headers: signHeaders("PUT", "/v1/ses/settings", "super_admin"),
      payload: { awsRegion: "ap-south-1", smtpUsername: "AKIAIOSFODNN7EXAMPLE" },
    });
    assert.equal(partialCreds.statusCode, 400);

    const partialAwsCreds = await app.inject({
      method: "PUT",
      url: "/v1/ses/aws-credentials",
      headers: signHeaders("PUT", "/v1/ses/aws-credentials", "super_admin"),
      payload: { awsRegion: "ap-south-1", awsAccessKeyId: "AKIAIOSFODNN7EXAMPLE" },
    });
    assert.equal(partialAwsCreds.statusCode, 400);

    // 6. Enable SES on unverified negbuy.tech -> 409 with exact blockers[]
    const blockedEnable = await app.inject({
      method: "POST",
      url: `/v1/domains/${domainUuid}/ses/enable`,
      headers: signHeaders("POST", `/v1/domains/${domainUuid}/ses/enable`, "super_admin"),
    });
    assert.equal(blockedEnable.statusCode, 409);
    const blockedJson = blockedEnable.json() as { outboundMode: string; blockers: string[] };
    assert.equal(blockedJson.outboundMode, "POSTFIX");
    assert.ok(Array.isArray(blockedJson.blockers) && blockedJson.blockers.length >= 2);

    // 7. Disable SES returns immediately to POSTFIX (200)
    const disableRes = await app.inject({
      method: "POST",
      url: `/v1/domains/${domainUuid}/ses/disable`,
      headers: signHeaders("POST", `/v1/domains/${domainUuid}/ses/disable`, "admin"),
    });
    assert.equal(disableRes.statusCode, 200);
    assert.equal((disableRes.json() as { outboundMode: string }).outboundMode, "POSTFIX");

    // 8. GET /v1/domains/:id/routing defaults to POSTFIX
    const routingRes = await app.inject({
      method: "GET",
      url: `/v1/domains/${domainUuid}/routing`,
      headers: signHeaders("GET", `/v1/domains/${domainUuid}/routing`, "admin"),
    });
    assert.equal(routingRes.statusCode, 200);
    assert.equal((routingRes.json() as { outboundMode: string }).outboundMode, "POSTFIX");
  } finally {
    await app.close();
    h.restore();
  }
});

test("Centralized AWS IAM API credentials: encryption, DB preference, no env fallback on decrypt failure, rate limiting, and domain setup", async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createHmac } = require("node:crypto") as typeof import("node:crypto");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { buildApiApp, resetRateLimitsForTests } = require("../api") as typeof import("../api");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const cfgMod = require("../config") as typeof import("../config");

  const h = createInMemoryHarness();
  const prevEnvId = process.env.AWS_ACCESS_KEY_ID;
  const prevEnvSecret = process.env.AWS_SECRET_ACCESS_KEY;
  process.env.AWS_ACCESS_KEY_ID = "AKIAENVFALLBACK12345";
  process.env.AWS_SECRET_ACCESS_KEY = "envSecretKeyThatShouldNotBeUsedWhenDbConfigured";

  const seenCreds: Array<{ accessKeyId: string; secretAccessKey: string } | undefined> = [];
  let getAccountErr: Error | null = null;

  sesMod.setSesClientFactoryForTests((_region, creds) => {
    seenCreds.push(creds);
    return {
      async getAccount() {
        if (getAccountErr) throw getAccountErr;
        return { sendingEnabled: true, productionAccessEnabled: false, max24HourSend: 200 };
      },
      async getIdentity() {
        return {
          exists: true,
          verifiedForSending: false,
          verificationStatus: "PENDING",
          dkimStatus: "PENDING",
          dkimTokens: ["dbtok1", "dbtok2", "dbtok3"],
        };
      },
      async createIdentity() {},
    };
  });

  const app = buildApiApp({ logger: false });
  resetRateLimitsForTests();
  const signHeaders = (method: string, url: string, role: string, actor = "super-1") => {
    const ts = Date.now().toString();
    const sig = createHmac("sha256", process.env.CRM_IDENTITY_SECRET!)
      .update(`${ts}\n${method}\n${url}\n${actor}\n${role}`)
      .digest("hex");
    return {
      authorization: `Bearer ${process.env.API_TOKEN}`,
      "x-crm-actor": actor,
      "x-crm-role": role,
      "x-crm-timestamp": ts,
      "x-crm-signature": sig,
    };
  };

  try {
    // Sanitize AWS secret fragments cleanly (including Signature, SessionToken, Bearer, Authorization)
    const cleanErr = sesMod.sanitizeSesError(
      new Error("Failed with accessKeyId=AKIAIOSFODNN7EXAMPLE secretAccessKey=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY x-amz-security-token=AQoDYXdzEJr12345 signature=deadbeef1234 Authorization: AWS4-HMAC-SHA256 abc Bearer tok123"),
    );
    assert.ok(!cleanErr.includes("AKIAIOSFODNN7EXAMPLE"));
    assert.ok(!cleanErr.includes("wJalrXUtnFEMI"));
    assert.ok(!cleanErr.includes("AQoDYXdzEJr12345"));
    assert.ok(!cleanErr.includes("deadbeef1234"));
    assert.ok(!cleanErr.includes("AWS4-HMAC-SHA256"));
    assert.ok(!cleanErr.includes("tok123"));

    // AES-256-GCM decrypt rejects truncated auth tag and invalid IV length
    const validEnc = sesMod.encryptSesSecret("top-secret-value");
    const [ver, ivB64, tagB64, dataB64] = validEnc.split(":");
    const truncTag = Buffer.from(tagB64!, "base64").subarray(0, 8).toString("base64");
    assert.throws(() => sesMod.decryptSesSecret(`${ver}:${ivB64}:${truncTag}:${dataB64}`), /tag length/i);
    const shortIv = Buffer.from(ivB64!, "base64").subarray(0, 8).toString("base64");
    assert.throws(() => sesMod.decryptSesSecret(`${ver}:${shortIv}:${tagB64}:${dataB64}`), /iv length/i);

    // Invalid AWS region does NOT reflect arbitrary input back in error message
    const badRegionSecret = await app.inject({
      method: "PUT",
      url: "/v1/ses/aws-credentials",
      headers: signHeaders("PUT", "/v1/ses/aws-credentials", "super_admin"),
      payload: { awsRegion: "mySecretPastedInRegion123" },
    });
    assert.equal(badRegionSecret.statusCode, 400);
    assert.ok(!badRegionSecret.body.includes("mySecretPastedInRegion123"));

    // Whitespace-only secretAccessKey is rejected as partial/missing credentials
    const wsSecret = await app.inject({
      method: "PUT",
      url: "/v1/ses/aws-credentials",
      headers: signHeaders("PUT", "/v1/ses/aws-credentials", "super_admin"),
      payload: { awsRegion: "ap-south-1", awsAccessKeyId: "AKIADBCONFIG12345678", awsSecretAccessKey: "   " },
    });
    assert.equal(wsSecret.statusCode, 400);

    // Save SMTP first so we verify AWS API save/delete never touches SMTP settings.
    await sesMod.saveGlobalSesConfig({
      awsRegion: "ap-south-1",
      smtpUsername: "AKIASMTPUSER12345678",
      smtpPassword: "SmtpPasswordSecret123!",
      actorId: "super-1",
    });

    // Before DB AWS API keys exist, source reports environment_fallback.
    const before = await sesMod.getGlobalSesStatus();
    assert.equal(before.awsCredentialsConfigured, false);
    assert.equal(before.awsCredentialSource, "environment_fallback");

    // Save AWS IAM API credentials via HTTP PUT as super_admin.
    const saveRes = await app.inject({
      method: "PUT",
      url: "/v1/ses/aws-credentials",
      headers: signHeaders("PUT", "/v1/ses/aws-credentials", "super_admin"),
      payload: {
        awsRegion: "ap-south-1",
        awsAccessKeyId: "AKIADBCONFIG12345678",
        awsSecretAccessKey: "DbSecretAccessKeyValue1234567890ABCDEF",
      },
    });
    assert.equal(saveRes.statusCode, 200);
    const savedJson = saveRes.json() as Record<string, unknown>;
    assert.equal(savedJson.awsCredentialsConfigured, true);
    assert.equal(savedJson.awsCredentialSource, "database");
    assert.equal(savedJson.awsAccessKeyHint, "AKIA****5678");
    assert.equal(savedJson.credentialsConfigured, true, "SMTP config must remain untouched");
    assert.ok(!JSON.stringify(savedJson).includes("AKIADBCONFIG12345678"));
    assert.ok(!JSON.stringify(savedJson).includes("DbSecretAccessKeyValue1234567890ABCDEF"));
    assert.ok(h.sesSettings.aws_access_key_id_encrypted?.startsWith("v1:"));
    assert.ok(h.sesSettings.aws_secret_access_key_encrypted?.startsWith("v1:"));

    // AWS API test uses DB credentials (NOT env fallback!) and marks healthy.
    const testOk = await app.inject({
      method: "POST",
      url: "/v1/ses/aws-credentials/test",
      headers: signHeaders("POST", "/v1/ses/aws-credentials/test", "super_admin"),
    });
    assert.equal(testOk.statusCode, 200);
    assert.equal((testOk.json() as { credentialSource: string }).credentialSource, "database");
    assert.equal(seenCreds[seenCreds.length - 1]?.accessKeyId, "AKIADBCONFIG12345678");
    assert.equal(h.sesSettings.aws_connection_status, "healthy");

    // Domain SES setup uses DB credentials automatically.
    await sesMod.setupDomainSesIdentity("dom-evaflux", "evaflux.com");
    assert.equal(seenCreds[seenCreds.length - 1]?.accessKeyId, "AKIADBCONFIG12345678");

    // Invalid AWS credentials error -> 502 + sanitized error + status='failed'.
    getAccountErr = new Error("The security token included in the request is invalid.");
    const testFail = await app.inject({
      method: "POST",
      url: "/v1/ses/aws-credentials/test",
      headers: signHeaders("POST", "/v1/ses/aws-credentials/test", "super_admin"),
    });
    assert.equal(testFail.statusCode, 502);
    assert.equal(h.sesSettings.aws_connection_status, "failed");
    assert.ok(
      (testFail.json() as { error: string }).error.includes("security token included in the request is invalid"),
    );
    getAccountErr = null;

    // Decryption failure MUST NOT silently fall back to env vars!
    const prevKey = cfgMod.config.MAIL_SES_ENCRYPTION_KEY;
    cfgMod.config.MAIL_SES_ENCRYPTION_KEY = randomBytes(32).toString("hex");
    await assert.rejects(() => sesMod.resolveAwsApiCredentials(), /decrypt/i);
    const prevSeenLen = seenCreds.length;
    const decryptFailTest = await sesMod.testAwsSesApiConnection();
    assert.equal(decryptFailTest.ok, false);
    assert.equal(decryptFailTest.credentialSource, "database");
    assert.equal(seenCreds.length, prevSeenLen, "Must NOT invoke AWS SDK with env fallback on DB decrypt failure");
    cfgMod.config.MAIL_SES_ENCRYPTION_KEY = prevKey;

    // Rate limiting on POST /v1/ses/aws-credentials/test returns 429 after 10 attempts per actor.
    resetRateLimitsForTests();
    for (let i = 0; i < 10; i++) {
      const r = await app.inject({
        method: "POST",
        url: "/v1/ses/aws-credentials/test",
        headers: signHeaders("POST", "/v1/ses/aws-credentials/test", "super_admin", "rate-user"),
      });
      assert.equal(r.statusCode, 200);
    }
    const limited = await app.inject({
      method: "POST",
      url: "/v1/ses/aws-credentials/test",
      headers: signHeaders("POST", "/v1/ses/aws-credentials/test", "super_admin", "rate-user"),
    });
    assert.equal(limited.statusCode, 429);
    assert.ok(limited.headers["retry-after"]);

    // Global rate limit ceiling blocks rotating actor headers after 20 total attempts across actors.
    for (let i = 0; i < 10; i++) {
      const r = await app.inject({
        method: "POST",
        url: "/v1/ses/aws-credentials/test",
        headers: signHeaders("POST", "/v1/ses/aws-credentials/test", "super_admin", `actor-rot-${i}`),
      });
      assert.equal(r.statusCode, 200);
    }
    const globalLimited = await app.inject({
      method: "POST",
      url: "/v1/ses/aws-credentials/test",
      headers: signHeaders("POST", "/v1/ses/aws-credentials/test", "super_admin", "actor-rot-final"),
    });
    assert.equal(globalLimited.statusCode, 429);

    // Key rotation in same region clears stale aws_last_tested_at and leaves SMTP connection_status='healthy' untouched.
    h.sesSettings.connection_status = "healthy";
    h.sesSettings.aws_last_tested_at = new Date();
    const rotRes = await app.inject({
      method: "PUT",
      url: "/v1/ses/aws-credentials",
      headers: signHeaders("PUT", "/v1/ses/aws-credentials", "super_admin"),
      payload: {
        awsRegion: "ap-south-1",
        awsAccessKeyId: "AKIAROTATED123456789",
        awsSecretAccessKey: "RotatedSecretAccessKeyValue1234567890",
      },
    });
    assert.equal(rotRes.statusCode, 200);
    assert.equal(h.sesSettings.aws_last_tested_at, null, "Rotation must clear stale AWS test timestamp");
    assert.equal(h.sesSettings.connection_status, "healthy", "Same-region key rotation must NOT alter SMTP status");

    // Delete AWS API creds preserves SMTP config and reverts source to environment_fallback.
    const delRes = await app.inject({
      method: "DELETE",
      url: "/v1/ses/aws-credentials",
      headers: signHeaders("DELETE", "/v1/ses/aws-credentials", "super_admin"),
    });
    assert.equal(delRes.statusCode, 200);
    const afterDel = delRes.json() as Record<string, unknown>;
    assert.equal(afterDel.awsCredentialsConfigured, false);
    assert.equal(afterDel.awsCredentialSource, "environment_fallback");
    assert.equal(afterDel.credentialsConfigured, true, "SMTP credentials must survive AWS API delete");
  } finally {
    if (prevEnvId === undefined) delete process.env.AWS_ACCESS_KEY_ID;
    else process.env.AWS_ACCESS_KEY_ID = prevEnvId;
    if (prevEnvSecret === undefined) delete process.env.AWS_SECRET_ACCESS_KEY;
    else process.env.AWS_SECRET_ACCESS_KEY = prevEnvSecret;
    resetRateLimitsForTests();
    await app.close();
    h.restore();
  }
});
