import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, "../../../..");

test("CRM mailServer.routes.ts restricts SES credentials to superAdminOnly with rate limits and protects domain routes with adminOnly", () => {
  const src = fs.readFileSync(
    path.join(backendRoot, "src/routes/crm/mailServer.routes.ts"),
    "utf8",
  );
  assert.ok(src.includes('mailServerRouter.use(requireAuth, requireModule("CRM"))'));
  assert.ok(src.includes('const adminOnly = requireRole("SUPER_ADMIN", "ADMIN")'));
  assert.ok(src.includes('const superAdminOnly = requireRole("SUPER_ADMIN")'));

  const expectedRoutes = [
    'mailServerRouter.get("/ses/settings", superAdminOnly, requireFeature("mail:domains"), getMailSesSettings)',
    'mailServerRouter.put("/ses/settings", superAdminOnly, requireFeature("mail:domains"), saveMailSesSettings)',
    'mailServerRouter.post("/ses/test-connection", superAdminOnly, requireFeature("mail:domains"), credentialTestLimiter, credentialTestUserLimiter, credentialTestGlobalLimiter, testMailSesConnection)',
    'mailServerRouter.put("/ses/aws-credentials", superAdminOnly, requireFeature("mail:domains"), saveMailSesAwsCredentials)',
    'mailServerRouter.post("/ses/aws-credentials/test", superAdminOnly, requireFeature("mail:domains"), credentialTestLimiter, credentialTestUserLimiter, credentialTestGlobalLimiter, testMailSesAwsCredentials)',
    'mailServerRouter.delete("/ses/aws-credentials", superAdminOnly, requireFeature("mail:domains"), deleteMailSesAwsCredentials)',
    'mailServerRouter.get("/domains/:id/ses", adminOnly, requireFeature("mail:domains"), getMailDomainSes)',
    'mailServerRouter.get("/domains/:id/routing", adminOnly, requireFeature("mail:domains"), getMailDomainRouting)',
    'mailServerRouter.post("/domains/:id/ses/setup", adminOnly, requireFeature("mail:domains"), setupMailDomainSes)',
    'mailServerRouter.post("/domains/:id/ses/verify", adminOnly, requireFeature("mail:domains"), verifyMailDomainSes)',
    'mailServerRouter.post("/domains/:id/ses/enable", adminOnly, requireFeature("mail:domains"), enableMailDomainSes)',
    'mailServerRouter.post("/domains/:id/ses/disable", adminOnly, requireFeature("mail:domains"), disableMailDomainSes)',
  ];
  for (const line of expectedRoutes) {
    assert.ok(src.includes(line), `Missing or weakly guarded route: ${line}`);
  }
});

test("CRM mailServer.controller.ts never logs or exposes SES SMTP or AWS IAM API credentials and trims input", () => {
  const src = fs.readFileSync(
    path.join(backendRoot, "src/controller/crm/mailServer.controller.ts"),
    "utf8",
  );
  const start = src.indexOf("export async function saveMailSesSettings");
  const end = src.indexOf("export async function testMailSesConnection");
  assert.ok(start > 0 && end > start);
  const fnBody = src.slice(start, end);
  assert.ok(fnBody.includes(".trim()"));
  assert.ok(fnBody.includes("credentialsUpdated: Boolean(smtpUsername && smtpPassword)"));
  assert.ok(!fnBody.includes("console.log"));

  const awsStart = src.indexOf("export async function saveMailSesAwsCredentials");
  const awsEnd = src.indexOf("export async function testMailSesAwsCredentials");
  assert.ok(awsStart > 0 && awsEnd > awsStart);
  const awsBody = src.slice(awsStart, awsEnd);
  assert.ok(awsBody.includes(".trim()"));
  assert.ok(awsBody.includes("credentialsUpdated: Boolean(awsAccessKeyId && awsSecretAccessKey)"));
  assert.ok(!awsBody.includes("awsSecretAccessKey,"));
  assert.ok(!awsBody.includes("console.log"));
});

test("Legacy CRM Gmail mailer.ts stays isolated from Mail Server SES client", () => {
  const mailerSrc = fs.readFileSync(path.join(backendRoot, "src/services/mailer.ts"), "utf8");
  assert.ok(!mailerSrc.includes("mailServerClient"));
  assert.ok(!mailerSrc.includes("ses"));
});

test("Unified Email-Leads integration routes and MailMeta overlay are wired without duplicating email bodies", () => {
  const routesSrc = fs.readFileSync(
    path.join(backendRoot, "src/routes/crm/mailServer.routes.ts"),
    "utf8",
  );
  assert.ok(routesSrc.includes('mailServerRouter.get("/messages/meta"'));
  assert.ok(routesSrc.includes('mailServerRouter.patch("/messages/:id/crm-meta"'));
  assert.ok(routesSrc.includes('mailServerRouter.post("/messages/:id/convert-to-lead"'));

  const metaModel = fs.readFileSync(
    path.join(backendRoot, "src/models/crm/mailMeta.model.ts"),
    "utf8",
  );
  assert.ok(metaModel.includes("mailMessageId"));
  assert.ok(metaModel.includes("convertedLeadId"));
  assert.ok(!metaModel.includes("htmlBody"));
  assert.ok(!metaModel.includes("textBody"));

  const leadModel = fs.readFileSync(
    path.join(backendRoot, "src/models/crm/lead.model.ts"),
    "utf8",
  );
  assert.ok(leadModel.includes('"EMAIL_ENQUIRY"'));
});
