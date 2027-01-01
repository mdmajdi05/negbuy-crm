import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

// Configure test Mail Server env vars BEFORE importing env-dependent modules.
process.env.NODE_ENV = "test";
process.env.MAIL_API_BASE_URL = "https://mail.test.local";
process.env.MAIL_API_TOKEN = "t".repeat(40);
process.env.MAIL_CRM_IDENTITY_SECRET = "s".repeat(40);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../../../..");

const { AuditLog } = await import("../../../models/auditLog.model.ts");
const { Mailbox } = await import("../../../models/cms/mailbox.model.ts");
const { Website } = await import("../../../models/cms/website.model.ts");
const { Email } = await import("../../../models/crm/email.model.ts");
const { Lead } = await import("../../../models/crm/lead.model.ts");
const { MailMeta } = await import("../../../models/crm/mailMeta.model.ts");
const { ModuleDatabaseMapping } = await import("../../../models/crm/databaseConfig.model.ts");
const { Task } = await import("../../../models/crm/task.model.ts");
const { Team } = await import("../../../models/crm/team.model.ts");
const { User } = await import("../../../models/user.model.ts");
const {
  convertMailMessageToLead,
  getMailMessageMetaMap,
  updateMailMessageCrmMeta,
} = await import("../mailServer.controller.ts");
const { getCrmDashboard } = await import("../dashboard.controller.ts");
const { isSmtpConfigured } = await import("../../../services/mailer.ts");

function makeLeanQuery<T>(value: T) {
  const obj = {
    select: () => obj,
    sort: () => obj,
    skip: () => obj,
    limit: () => obj,
    lean: async () => value,
  };
  return obj;
}

function makeReq(overrides: Record<string, unknown> = {}) {
  return {
    params: {},
    query: {},
    body: {},
    user: {
      _id: "user-admin",
      name: "Admin User",
      email: "admin@negbuy.tech",
      role: "SUPER_ADMIN",
      department: "SALES",
    },
    ip: "127.0.0.1",
    headers: {},
    ...overrides,
  };
}

function makeRes() {
  const state: { statusCode: number; body: unknown } = { statusCode: 200, body: undefined };
  return {
    state,
    status(code: number) {
      state.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      state.body = payload;
      return this;
    },
  };
}

const origFetch = globalThis.fetch;
const originals: Array<{ obj: Record<string, unknown>; key: string; val: unknown }> = [];

function stub(target: object, key: string, replacement: unknown) {
  const obj = target as Record<string, unknown>;
  originals.push({ obj, key, val: obj[key] });
  obj[key] = replacement;
}

function restoreAll() {
  globalThis.fetch = origFetch;
  while (originals.length > 0) {
    const entry = originals.pop()!;
    entry.obj[entry.key] = entry.val;
  }
}

interface MockMeta {
  mailMessageId: string;
  mailboxAddress: string;
  domain: string;
  department: string | null;
  assignedTeamId: string | null;
  assignedUserId: string | null;
  convertedLeadId: string | null;
  assignmentHistory: Array<Record<string, unknown>>;
  updatedBy: string | null;
}

let metaStore: Map<string, MockMeta>;
let leadStore: Map<string, Record<string, unknown>>;
let auditStore: Array<Record<string, unknown>>;
let simulateRaceDuplicate = false;

beforeEach(() => {
  metaStore = new Map();
  leadStore = new Map();
  auditStore = [];
  simulateRaceDuplicate = false;

  stub(AuditLog, "create", async (doc: Record<string, unknown>) => {
    auditStore.push(doc);
    return doc;
  });

  stub(ModuleDatabaseMapping, "findOne", () => makeLeanQuery({ activeDb: "mongodb" }));

  stub(Mailbox, "find", (filter: Record<string, unknown> = {}) => {
    const all = [
      { address: "sales@negbuy.tech", department: "SALES", isActive: true },
      { address: "purchase@negbuy.tech", department: "PURCHASE", isActive: true },
    ];
    const filtered = all.filter((m) => (!filter.department || m.department === filter.department));
    return makeLeanQuery(filtered);
  });

  stub(Website, "find", () =>
    makeLeanQuery([
      { _id: "site-negbuy", domain: "negbuy.tech", name: "Negbuy" },
      { _id: "site-turbine", domain: "turbinespare.com", name: "Turbine Spare" },
    ]),
  );

  stub(Website, "findOne", () =>
    makeLeanQuery({
      _id: "site-negbuy",
      domain: "negbuy.tech",
      name: "Negbuy",
      salesTeamId: "team-sales",
      salesLeaderId: "user-leader-sales",
      purchaseTeamId: "team-purchase",
      purchaseLeaderId: "user-leader-purchase",
    }),
  );

  stub(Team, "find", (filter: Record<string, unknown> = {}) => {
    const all = [
      { _id: "team-sales", name: "Sales Team A", department: "SALES", leaderId: "user-leader-sales", memberIds: ["user-member-sales"] },
      { _id: "team-purchase", name: "Purchase Team B", department: "PURCHASE", leaderId: "user-leader-purchase", memberIds: ["user-member-purchase"] },
    ];
    const res = all.filter((t) => {
      if (filter.leaderId && String(t.leaderId) !== String(filter.leaderId)) return false;
      if (filter.department && t.department !== filter.department) return false;
      return true;
    });
    return makeLeanQuery(res);
  });

  stub(User, "find", (filter: { _id?: { $in?: string[] } } = {}) => {
    const all = [
      { _id: "user-leader-sales", name: "Sales Leader" },
      { _id: "user-member-sales", name: "Sales Member" },
      { _id: "user-leader-purchase", name: "Purchase Leader" },
    ];
    const ids = filter._id?.$in;
    return makeLeanQuery(ids ? all.filter((u) => ids.includes(u._id)) : all);
  });

  stub(MailMeta, "find", (filter: Record<string, unknown> = {}) => {
    const ids = (filter.mailMessageId as { $in?: string[] } | undefined)?.$in;
    const boxes = (filter.mailboxAddress as { $in?: string[] } | undefined)?.$in;
    const rows = Array.from(metaStore.values()).filter((r) => {
      if (ids && !ids.includes(r.mailMessageId)) return false;
      if (boxes && !boxes.includes(r.mailboxAddress)) return false;
      return true;
    });
    return makeLeanQuery(rows);
  });

  stub(MailMeta, "findOne", (filter: { mailMessageId?: string }) =>
    makeLeanQuery(filter.mailMessageId ? (metaStore.get(filter.mailMessageId) ?? null) : null),
  );

  stub(MailMeta, "findOneAndUpdate", (filter: { mailMessageId: string }, update: { $set?: Partial<MockMeta>; $push?: { assignmentHistory?: Record<string, unknown> } }) => {
    const cur: MockMeta = metaStore.get(filter.mailMessageId) ?? {
      mailMessageId: filter.mailMessageId,
      mailboxAddress: "",
      domain: "",
      department: null,
      assignedTeamId: null,
      assignedUserId: null,
      convertedLeadId: null,
      assignmentHistory: [],
      updatedBy: null,
    };
    if (update.$set) Object.assign(cur, update.$set);
    if (update.$push?.assignmentHistory) cur.assignmentHistory.push(update.$push.assignmentHistory);
    metaStore.set(filter.mailMessageId, cur);
    return makeLeanQuery({ ...cur });
  });

  stub(Lead, "findOne", (filter: { submissionId?: string }) => {
    if (filter.submissionId) {
      const hit = Array.from(leadStore.values()).find((l) => l.submissionId === filter.submissionId) ?? null;
      return makeLeanQuery(hit);
    }
    return makeLeanQuery(null);
  });

  stub(Lead, "findById", (id: string) => makeLeanQuery(leadStore.get(id) ?? null));

  stub(Lead, "find", () => makeLeanQuery(Array.from(leadStore.values())));
  stub(Lead, "countDocuments", async () => leadStore.size);

  stub(Lead, "create", async (doc: Record<string, unknown>) => {
    if (simulateRaceDuplicate) {
      const sub = String(doc.submissionId);
      leadStore.set("lead-winner", { ...doc, _id: "lead-winner", id: "lead-winner", submissionId: sub });
      throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
    }
    const id = String(doc._id ?? `lead-${leadStore.size + 1}`);
    const saved = { ...doc, _id: id, id, createdAt: new Date(), updatedAt: new Date() };
    leadStore.set(id, saved);
    return {
      ...saved,
      toObject: () => saved,
    };
  });

  stub(Task, "countDocuments", async () => 3);
  stub(Email, "find", () => makeLeanQuery([]));
});

afterEach(() => {
  restoreAll();
});

test("MailMeta retrieval strictly scopes mailbox/domain metadata for non-admin users", async () => {
  metaStore.set("msg-sales", {
    mailMessageId: "msg-sales",
    mailboxAddress: "sales@negbuy.tech",
    domain: "negbuy.tech",
    department: "SALES",
    assignedTeamId: "team-sales",
    assignedUserId: "user-member-sales",
    convertedLeadId: "lead-1",
    assignmentHistory: [],
    updatedBy: "user-admin",
  });
  metaStore.set("msg-purchase", {
    mailMessageId: "msg-purchase",
    mailboxAddress: "purchase@negbuy.tech",
    domain: "negbuy.tech",
    department: "PURCHASE",
    assignedTeamId: "team-purchase",
    assignedUserId: "user-leader-purchase",
    convertedLeadId: null,
    assignmentHistory: [],
    updatedBy: "user-admin",
  });

  // Admin sees both
  const adminRes = makeRes();
  await getMailMessageMetaMap(makeReq({ query: { ids: "msg-sales,msg-purchase" } }) as never, adminRes as never, (e) => { throw e; });
  const adminMeta = (adminRes.state.body as { data: { meta: Record<string, { assignedUserName: string }> } }).data.meta;
  assert.ok(adminMeta["msg-sales"]);
  assert.ok(adminMeta["msg-purchase"]);
  assert.equal(adminMeta["msg-sales"]?.assignedUserName, "Sales Member");

  // SALES member sees ONLY sales@negbuy.tech, never purchase@negbuy.tech
  const salesRes = makeRes();
  await getMailMessageMetaMap(
    makeReq({
      query: { ids: "msg-sales,msg-purchase" },
      user: { _id: "user-member-sales", name: "Sales Member", role: "MEMBER", department: "SALES" },
    }) as never,
    salesRes as never,
    (e) => { throw e; },
  );
  const salesMeta = (salesRes.state.body as { data: { meta: Record<string, unknown> } }).data.meta;
  assert.ok(salesMeta["msg-sales"]);
  assert.equal(salesMeta["msg-purchase"], undefined);

  // Member with NO department sees nothing
  const noDeptRes = makeRes();
  await getMailMessageMetaMap(
    makeReq({
      query: { ids: "msg-sales,msg-purchase" },
      user: { _id: "user-nodept", name: "No Dept", role: "MEMBER", department: null },
    }) as never,
    noDeptRes as never,
    (e) => { throw e; },
  );
  assert.deepEqual((noDeptRes.state.body as { data: { meta: Record<string, unknown> } }).data.meta, {});
});

test("Email assignment/reassignment enforces RBAC for MEMBER, TEAM_LEADER, and ADMIN", async () => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ id: "msg-1", mailbox_address: "sales@negbuy.tech", domain: "negbuy.tech" }),
      { status: 200, headers: { "content-type": "application/json" } },
    );

  // 1. MEMBER cannot assign or reassign -> 403
  const memRes = makeRes();
  await updateMailMessageCrmMeta(
    makeReq({
      params: { id: "msg-1" },
      body: { assignedUserId: "user-member-sales" },
      user: { _id: "user-member-sales", name: "Sales Member", role: "MEMBER", department: "SALES" },
    }) as never,
    memRes as never,
    (e) => { throw e; },
  );
  assert.equal(memRes.state.statusCode, 403);

  // 2. TEAM_LEADER cannot assign to foreign team -> 403
  const tlBadRes = makeRes();
  await updateMailMessageCrmMeta(
    makeReq({
      params: { id: "msg-1" },
      body: { assignedTeamId: "team-purchase", assignedUserId: "user-leader-purchase" },
      user: { _id: "user-leader-sales", name: "Sales Leader", role: "TEAM_LEADER", department: "SALES" },
    }) as never,
    tlBadRes as never,
    (e) => { throw e; },
  );
  assert.equal(tlBadRes.state.statusCode, 403);

  // 3. TEAM_LEADER CAN assign to own team member -> 200 + history + audit
  const tlOkRes = makeRes();
  await updateMailMessageCrmMeta(
    makeReq({
      params: { id: "msg-1" },
      body: { assignedTeamId: "team-sales", assignedUserId: "user-member-sales", department: "SALES" },
      user: { _id: "user-leader-sales", name: "Sales Leader", role: "TEAM_LEADER", department: "SALES" },
    }) as never,
    tlOkRes as never,
    (e) => { throw e; },
  );
  assert.equal(tlOkRes.state.statusCode, 200);
  assert.equal(metaStore.get("msg-1")?.assignedUserId, "user-member-sales");
  assert.equal(metaStore.get("msg-1")?.assignmentHistory.length, 1);
  assert.equal(auditStore.length, 1);

  // 4. ADMIN can reassign across teams -> 200
  const adminRes = makeRes();
  await updateMailMessageCrmMeta(
    makeReq({
      params: { id: "msg-1" },
      body: { assignedTeamId: "team-purchase", assignedUserId: "user-leader-purchase", department: "PURCHASE" },
      user: { _id: "user-admin", name: "Admin", role: "ADMIN", department: null },
    }) as never,
    adminRes as never,
    (e) => { throw e; },
  );
  assert.equal(adminRes.state.statusCode, 200);
  assert.equal(metaStore.get("msg-1")?.assignedUserId, "user-leader-purchase");
  assert.equal(metaStore.get("msg-1")?.assignmentHistory.length, 2);
});

test("Email-to-lead conversion is idempotent, handles concurrent race, and blocks unauthorized access", async () => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        id: "msg-conv",
        mailbox_address: "sales@negbuy.tech",
        domain: "negbuy.tech",
        from_addr: "buyer@client.example",
        from_name: "Alice Buyer",
        subject: "RFQ for PLC",
        text_body: "Need 10 units urgently.",
        received_at: "2026-12-30T10:00:00.000Z",
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );

  // Unauthorized PURCHASE member blocked -> 403
  const forbiddenRes = makeRes();
  await convertMailMessageToLead(
    makeReq({
      params: { id: "msg-conv" },
      user: { _id: "user-p", name: "Purchase User", role: "MEMBER", department: "PURCHASE" },
    }) as never,
    forbiddenRes as never,
    (e) => { throw e; },
  );
  assert.equal(forbiddenRes.state.statusCode, 403);
  assert.equal(leadStore.size, 0);

  // First conversion creates lead (201, alreadyConverted: false)
  const firstRes = makeRes();
  await convertMailMessageToLead(
    makeReq({
      params: { id: "msg-conv" },
      body: { assignedUserId: "user-spoof" },
      user: { _id: "user-member-sales", name: "Sales Member", role: "MEMBER", department: "SALES" },
    }) as never,
    firstRes as never,
    (e) => { throw e; },
  );
  assert.equal(firstRes.state.statusCode, 201);
  const firstPayload = (firstRes.state.body as { data: { lead: { id: string; sourceType: string; assignedUserId: string; submissionId: string }; alreadyConverted: boolean } }).data;
  assert.equal(firstPayload.alreadyConverted, false);
  assert.equal(firstPayload.lead.sourceType, "EMAIL_ENQUIRY");
  assert.equal(firstPayload.lead.submissionId, "mail:msg-conv");
  assert.equal(firstPayload.lead.assignedUserId, "user-member-sales"); // spoof ignored for MEMBER!
  assert.equal(leadStore.size, 1);

  // Duplicate conversion returns same lead (200, alreadyConverted: true, still 1 lead!)
  const secondRes = makeRes();
  await convertMailMessageToLead(
    makeReq({ params: { id: "msg-conv" } }) as never,
    secondRes as never,
    (e) => { throw e; },
  );
  assert.equal(secondRes.state.statusCode, 200);
  const secondPayload = (secondRes.state.body as { data: { lead: { id: string }; alreadyConverted: boolean } }).data;
  assert.equal(secondPayload.alreadyConverted, true);
  assert.equal(secondPayload.lead.id, firstPayload.lead.id);
  assert.equal(leadStore.size, 1);

  // Concurrent unique-index race (code 11000) resolves cleanly to winner lead
  metaStore.clear();
  leadStore.clear();
  simulateRaceDuplicate = true;
  const raceRes = makeRes();
  await convertMailMessageToLead(
    makeReq({ params: { id: "msg-conv" } }) as never,
    raceRes as never,
    (e) => { throw e; },
  );
  assert.equal(raceRes.state.statusCode, 200);
  assert.equal((raceRes.state.body as { data: { alreadyConverted: boolean } }).data.alreadyConverted, true);
  assert.equal(metaStore.get("msg-conv")?.convertedLeadId, "lead-winner");
});

test("Dashboard aggregates real Mail Server responses without double-counting and returns null when Mail Server is unavailable", async () => {
  // Seed 2 CRM leads: 1 converted EMAIL_ENQUIRY + 1 WEBSITE_FORM lead
  leadStore.set("l1", {
    _id: "l1",
    id: "l1",
    name: "Converted",
    email: "a@x.com",
    status: "NEW",
    priority: "MEDIUM",
    department: "SALES",
    sourceType: "EMAIL_ENQUIRY",
    websiteId: "site-negbuy",
    websiteDomain: "negbuy.tech",
    submittedAt: new Date("2026-12-30T10:00:00Z"),
    createdAt: new Date("2026-12-30T10:00:00Z"),
    updatedAt: new Date("2026-12-30T10:00:00Z"),
    notes: [],
    assignmentHistory: [],
    statusHistory: [],
  });
  leadStore.set("l2", {
    _id: "l2",
    id: "l2",
    name: "Web Lead",
    email: "b@x.com",
    status: "WON",
    priority: "HIGH",
    department: "SALES",
    sourceType: "WEBSITE_FORM",
    websiteId: "site-negbuy",
    websiteDomain: "negbuy.tech",
    submittedAt: new Date("2026-12-30T11:00:00Z"),
    createdAt: new Date("2026-12-30T11:00:00Z"),
    updatedAt: new Date("2026-12-30T11:00:00Z"),
    notes: [],
    assignmentHistory: [],
    statusHistory: [],
  });
  metaStore.set("mail-1", {
    mailMessageId: "mail-1",
    mailboxAddress: "sales@negbuy.tech",
    domain: "negbuy.tech",
    department: "SALES",
    assignedTeamId: "team-sales",
    assignedUserId: "user-member-sales",
    convertedLeadId: "l1",
    assignmentHistory: [],
    updatedBy: "user-admin",
  });

  // 1. Live Mail Server responses (3 inbox messages, 1 spam, 2 unread, 1 assigned via MailMeta -> 2 unassigned)
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("/v1/mailboxes")) {
      return new Response(
        JSON.stringify({
          mailboxes: [
            { address: "sales@negbuy.tech", domain: "negbuy.tech", inbox_count: 3, unread_messages: 2, spam_messages: 1 },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({
        messages: [
          { id: "mail-1", mailbox_address: "sales@negbuy.tech", domain: "negbuy.tech", received_at: "2026-12-30T10:00:00Z", is_read: true },
          { id: "mail-2", mailbox_address: "sales@negbuy.tech", domain: "negbuy.tech", received_at: "2026-12-30T10:30:00Z", is_read: false },
          { id: "mail-3", mailbox_address: "sales@negbuy.tech", domain: "negbuy.tech", received_at: "2026-12-30T12:00:00Z", is_read: false },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  const okRes = makeRes();
  await getCrmDashboard(makeReq() as never, okRes as never);
  const okData = (okRes.state.body as { data: Record<string, unknown> }).data;
  assert.equal((okData.mailServerStatus as { available: boolean }).available, true);
  assert.equal(okData.totalLeads, 2);
  assert.equal(okData.totalEmailEnquiries, 1);
  assert.equal(okData.totalIncomingEmails, 3);
  assert.equal(okData.totalEnquiries, 3);
  assert.equal(okData.unassignedEmails, 2);
  assert.equal(okData.validEmails, 3);
  assert.equal(okData.spamEmails, 1);
  assert.equal(okData.pendingReplies, 2);
  assert.equal(okData.openTasks, 3);

  // Check NO double-counting in volumeByWebsite: 3 Mail Server msgs + 1 WEBSITE_FORM lead = 4 (NOT 5!)
  const negbuyVol = (okData.volumeByWebsite as Array<{ domain: string; count: number }>).find((v) => v.domain === "negbuy.tech");
  assert.equal(negbuyVol?.count, 4);

  // 2. Mail Server unavailable -> returns null (never fake zero)
  globalThis.fetch = async () => {
    throw new Error("connect ECONNREFUSED");
  };
  const downRes = makeRes();
  await getCrmDashboard(makeReq() as never, downRes as never);
  const downData = (downRes.state.body as { data: Record<string, unknown> }).data;
  assert.equal((downData.mailServerStatus as { available: boolean }).available, false);
  assert.equal(downData.totalIncomingEmails, null);
  assert.equal(downData.totalEnquiries, null);
  assert.equal(downData.unassignedEmails, null);
  assert.equal(downData.validEmails, null);
  assert.equal(downData.spamEmails, null);
  assert.equal(downData.pendingReplies, null);
  assert.equal(downData.totalLeads, 2); // CRM leads remain available even when Mail Server is down!

  // 3. Non-admin with NO department gets ZERO Mail Server data (no cross-department leak)
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("should not call Mail Server when allowedMailboxes is empty");
  };
  const noDeptRes = makeRes();
  await getCrmDashboard(
    makeReq({ user: { _id: "u-nodept", name: "No Dept", role: "MEMBER", department: null } }) as never,
    noDeptRes as never,
  );
  assert.equal(fetchCalled, false);
  assert.equal((noDeptRes.state.body as { data: { totalIncomingEmails: number } }).data.totalIncomingEmails, 0);
});

test("Single inbox architecture: /crm/mail redirects to /crm/emails and legacy mailer remains intact", () => {
  const mailPage = fs.readFileSync(
    path.join(repoRoot, "frontend/src/app/(protected)/crm/mail/page.tsx"),
    "utf8",
  );
  assert.ok(mailPage.includes('redirect("/crm/emails")'));

  const emailsPage = fs.readFileSync(
    path.join(repoRoot, "frontend/src/app/(protected)/crm/emails/page.tsx"),
    "utf8",
  );
  assert.ok(emailsPage.includes("UnifiedInboxWorkspace"));

  assert.equal(typeof isSmtpConfigured, "function");
});
