import { Router } from "express";
import {
  activateMailDomain,
  addMailDomainDns,
  addMailProtectedSender,
  convertMailMessageToLead,
  createMailDomain,
  createMailMailbox,
  deleteMailDomainDns,
  deleteMailSesAwsCredentials,
  disableMailDomain,
  disableMailDomainSes,
  enableMailDomainSes,
  executeMailCleanup,
  executeMailPurge,
  forwardMailMessage,
  getMailConnectionStatus,
  getMailDomainDns,
  getMailDomainReadiness,
  getMailDomainRouting,
  getMailDomainSes,
  getMailMessage,
  getMailMessageMetaMap,
  getMailReadiness,
  getMailRetention,
  getMailSesSettings,
  getMailTestRun,
  listDomainMailMailboxes,
  listMailAuditLogs,
  listMailDeletedMessages,
  listMailDomains,
  listMailMailboxes,
  listMailMessages,
  listMailProtectedSenders,
  previewMailCleanup,
  previewMailPurge,
  provisionMailDomain,
  removeMailProtectedSender,
  replyMailMessage,
  restoreMailDeletedMessage,
  saveMailSesAwsCredentials,
  saveMailSesSettings,
  sendMailMessage,
  setupMailDomainSes,
  startMailInboundTest,
  startMailOutboundTest,
  startMailReplyTest,
  syncMailboxesWithCrm,
  testMailSesAwsCredentials,
  testMailSesConnection,
  updateMailMailbox,
  updateMailMessage,
  updateMailMessageCrmMeta,
  updateMailRetention,
  verifyMailDomainDns,
  verifyMailDomainSes,
} from "../../controller/crm/mailServer.controller.ts";
import { requireAuth, requireModule, requireRole } from "../../middleware/auth.ts";
import { requireFeature } from "../../middleware/featureAuth.ts";
import {
  credentialTestGlobalLimiter,
  credentialTestLimiter,
  credentialTestUserLimiter,
} from "../../middleware/rateLimit.ts";

export const mailServerRouter = Router();

mailServerRouter.use(requireAuth, requireModule("CRM"));

const adminOnly = requireRole("SUPER_ADMIN", "ADMIN");
const superAdminOnly = requireRole("SUPER_ADMIN");

// Connection & health (Admin / Super Admin)
mailServerRouter.get("/connection", adminOnly, getMailConnectionStatus);
mailServerRouter.get("/health/ready", adminOnly, getMailReadiness);

// Domains (list is role-scoped; mutations & DNS checks are Admin / Super Admin)
mailServerRouter.get("/domains", listMailDomains);
mailServerRouter.post("/domains", adminOnly, requireFeature("mail:domains"), createMailDomain);
mailServerRouter.post("/domains/:id/provision", adminOnly, requireFeature("mail:domains"), provisionMailDomain);
mailServerRouter.get("/domains/:id/dns-records", adminOnly, requireFeature("mail:domains"), getMailDomainDns);
mailServerRouter.post("/domains/:id/dns-records", adminOnly, requireFeature("mail:domains"), addMailDomainDns);
mailServerRouter.delete("/domains/:id/dns-records/:recordId", adminOnly, requireFeature("mail:domains"), deleteMailDomainDns);
mailServerRouter.post("/domains/:id/verify", adminOnly, requireFeature("mail:domains"), verifyMailDomainDns);
mailServerRouter.post("/domains/:id/activate", adminOnly, requireFeature("mail:domains"), activateMailDomain);
mailServerRouter.patch("/domains/:id", adminOnly, requireFeature("mail:domains"), disableMailDomain);
mailServerRouter.get("/domains/:id/readiness", adminOnly, requireFeature("mail:domains"), getMailDomainReadiness);
mailServerRouter.get("/domains/:id/mailboxes", adminOnly, requireFeature("mail:mailboxes"), listDomainMailMailboxes);

// Centralized Amazon SES credential settings (SUPER_ADMIN ONLY + rate-limited tests)
mailServerRouter.get("/ses/settings", superAdminOnly, requireFeature("mail:domains"), getMailSesSettings);
mailServerRouter.put("/ses/settings", superAdminOnly, requireFeature("mail:domains"), saveMailSesSettings);
mailServerRouter.post("/ses/test-connection", superAdminOnly, requireFeature("mail:domains"), credentialTestLimiter, credentialTestUserLimiter, credentialTestGlobalLimiter, testMailSesConnection);
mailServerRouter.put("/ses/aws-credentials", superAdminOnly, requireFeature("mail:domains"), saveMailSesAwsCredentials);
mailServerRouter.post("/ses/aws-credentials/test", superAdminOnly, requireFeature("mail:domains"), credentialTestLimiter, credentialTestUserLimiter, credentialTestGlobalLimiter, testMailSesAwsCredentials);
mailServerRouter.delete("/ses/aws-credentials", superAdminOnly, requireFeature("mail:domains"), deleteMailSesAwsCredentials);

// Domain-level SES identity & outbound routing (Admin / Super Admin; never exposes credentials)
mailServerRouter.get("/domains/:id/ses", adminOnly, requireFeature("mail:domains"), getMailDomainSes);
mailServerRouter.get("/domains/:id/routing", adminOnly, requireFeature("mail:domains"), getMailDomainRouting);
mailServerRouter.post("/domains/:id/ses/setup", adminOnly, requireFeature("mail:domains"), setupMailDomainSes);
mailServerRouter.post("/domains/:id/ses/verify", adminOnly, requireFeature("mail:domains"), verifyMailDomainSes);
mailServerRouter.post("/domains/:id/ses/enable", adminOnly, requireFeature("mail:domains"), enableMailDomainSes);
mailServerRouter.post("/domains/:id/ses/disable", adminOnly, requireFeature("mail:domains"), disableMailDomainSes);

// Mailboxes (list is role-scoped; mutations are Admin / Super Admin)
mailServerRouter.get("/mailboxes", listMailMailboxes);
mailServerRouter.post("/mailboxes", adminOnly, requireFeature("mail:mailboxes"), createMailMailbox);
mailServerRouter.post("/mailboxes/sync", adminOnly, requireFeature("mail:mailboxes"), syncMailboxesWithCrm);
mailServerRouter.patch("/mailboxes/:id", adminOnly, requireFeature("mail:mailboxes"), updateMailMailbox);

// Messages (role-scoped + feature-checked for all CRM users with mailbox access)
mailServerRouter.get("/messages", requireFeature("mail:inbox"), listMailMessages);
mailServerRouter.get("/messages/meta", requireFeature("mail:inbox"), getMailMessageMetaMap);
mailServerRouter.get("/messages/:id", requireFeature("mail:inbox"), getMailMessage);
mailServerRouter.patch("/messages/:id", requireFeature("mail:status"), updateMailMessage);
mailServerRouter.patch("/messages/:id/crm-meta", requireRole("SUPER_ADMIN", "ADMIN", "TEAM_LEADER"), requireFeature("mail:status"), updateMailMessageCrmMeta);
mailServerRouter.post("/messages/:id/convert-to-lead", requireFeature("mail:inbox"), convertMailMessageToLead);
mailServerRouter.post("/send", requireFeature("mail:compose"), sendMailMessage);
mailServerRouter.post("/messages/:id/reply", requireFeature("mail:reply"), replyMailMessage);
mailServerRouter.post("/messages/:id/forward", requireFeature("mail:forward"), forwardMailMessage);

// Retention, protected senders, deleted emails, cleanup, audit logs (Admin / Super Admin)
mailServerRouter.get("/retention", adminOnly, requireFeature("mail:retention"), getMailRetention);
mailServerRouter.patch("/retention", adminOnly, requireFeature("mail:retention"), updateMailRetention);
mailServerRouter.get("/protected-senders", adminOnly, requireFeature("mail:retention"), listMailProtectedSenders);
mailServerRouter.post("/protected-senders", adminOnly, requireFeature("mail:retention"), addMailProtectedSender);
mailServerRouter.delete("/protected-senders/:id", adminOnly, requireFeature("mail:retention"), removeMailProtectedSender);
mailServerRouter.get("/deleted-messages", adminOnly, requireFeature("mail:retention"), listMailDeletedMessages);
mailServerRouter.post("/deleted-messages/:id/restore", adminOnly, requireFeature("mail:retention"), restoreMailDeletedMessage);
mailServerRouter.post("/cleanup/preview", adminOnly, requireFeature("mail:retention"), previewMailCleanup);
mailServerRouter.post("/cleanup/execute", adminOnly, requireFeature("mail:retention"), executeMailCleanup);
mailServerRouter.get("/audit-logs", adminOnly, requireFeature("mail:retention"), listMailAuditLogs);

// Permanent purge (Super Admin ONLY + mail:retention)
mailServerRouter.post("/purge/preview", superAdminOnly, requireFeature("mail:retention"), previewMailPurge);
mailServerRouter.post("/purge/execute", superAdminOnly, requireFeature("mail:retention"), executeMailPurge);

// End-to-end delivery test workflows (Admin / Super Admin)
mailServerRouter.post("/test/inbound", adminOnly, requireFeature("mail:domains"), startMailInboundTest);
mailServerRouter.post("/test/outbound", adminOnly, requireFeature("mail:domains"), startMailOutboundTest);
mailServerRouter.post("/test/reply", adminOnly, requireFeature("mail:domains"), startMailReplyTest);
mailServerRouter.get("/test/runs/:id", adminOnly, requireFeature("mail:domains"), getMailTestRun);
