import { ImapFlow } from "imapflow";
import { type ParsedMail, simpleParser } from "mailparser";
import sanitizeHtml from "sanitize-html";    // remove unsafe <script> tags from incoming email
import { env } from "../config/env.ts";
import { Mailbox, Website } from "../models/cms/cms.model.ts";
import { Email } from "../models/crm/email.model.ts";
import { SyncState } from "../models/crm/syncState.model.ts";

let isSyncing = false;
const BATCH_SIZE = 50;

export function isImapConfigured(): boolean {
  return Boolean(
    env.imapHost &&
      env.smtpUser &&
      env.appPassword &&
      env.smtpUser !== "your-email@gmail.com" &&
      env.appPassword !== "abcdefghijklmnop" &&
      env.appPassword !== "your-smtp-app-password-here",
  );  
}

function stripDangerousHtml(rawHtml: string): string {
  return sanitizeHtml(rawHtml, {
    allowedTags: [
      "p",
      "br",
      "b",
      "strong",
      "i",
      "em",
      "u",
      "a",
      "ul",
      "ol",
      "li",
      "blockquote",
      "pre",
      "code",
      "hr",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
      "div",
      "span",
      "img",
    ],
    allowedAttributes: {
      a: ["href", "target", "rel"],
      img: ["src", "alt", "width", "height"],
      "*": ["style", "class"],
    },
    allowedSchemes: ["http", "https", "mailto", "data"],
    disallowedTagsMode: "discard",
  });
}

function extractAddressesFromHeaderVal(val: unknown): string[] {
  if (!val) return [];
  if (typeof val === "string") {
    return val.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g)?.map((e) => e.toLowerCase()) ?? [];
  }
  if (Array.isArray(val)) {
    return val.flatMap((item) => extractAddressesFromHeaderVal(item));
  }
  if (typeof val === "object" && "value" in val && Array.isArray((val as { value: unknown }).value)) {
    return (val as { value: Array<{ address?: string }> }).value
      .map((v) => (v.address ?? "").toLowerCase())
      .filter(Boolean);
  }
  if (typeof val === "object" && "text" in val) {
    return extractAddressesFromHeaderVal((val as { text: unknown }).text);
  }
  return [];
}

function extractTargetAddresses(parsed: ParsedMail): string[] {
  const headerKeys = ["x-original-to", "delivered-to", "x-forwarded-to", "envelope-to"];
  const fromHeaders = headerKeys.flatMap((k) =>
    extractAddressesFromHeaderVal(parsed.headers.get(k)),
  );
  const fromTo = extractAddressesFromHeaderVal(parsed.to);
  const fromCc = extractAddressesFromHeaderVal(parsed.cc);
  return Array.from(new Set([...fromHeaders, ...fromTo, ...fromCc]));
}

export async function syncInboxOnce(): Promise<{ imported: number; skipped: number }> {
  if (!isImapConfigured() || isSyncing) {
    return { imported: 0, skipped: 0 };
  }

  const accountKey = `${env.imapHost}:${env.smtpUser.toLowerCase()}:INBOX`;
  const [activeMailboxes, websites, syncState] = await Promise.all([
    Mailbox.find({ isActive: true }).lean(),
    Website.find({ isActive: true })
      .select("defaultLeaderId defaultTeamId salesLeaderId salesTeamId purchaseLeaderId purchaseTeamId")
      .lean(),
    SyncState.findOne({ accountKey }).lean(),
  ]);
  if (activeMailboxes.length === 0) {
    return { imported: 0, skipped: 0 };
  }
  const websiteRoutingMap = new Map(
    websites.map((w) => [
      String(w._id),
      {
        salesLeaderId: w.salesLeaderId ?? w.defaultLeaderId ?? null,
        salesTeamId: w.salesTeamId ?? w.defaultTeamId ?? null,
        purchaseLeaderId: w.purchaseLeaderId ?? w.defaultLeaderId ?? null,
        purchaseTeamId: w.purchaseTeamId ?? w.defaultTeamId ?? null,
      },
    ]),
  );

  isSyncing = true;
  let imported = 0;
  let skipped = 0;

  const client = new ImapFlow({
    host: env.imapHost,
    port: env.imapPort,
    secure: env.imapPort === 993,
    auth: {
      user: env.smtpUser,
      pass: env.appPassword,
    },
    logger: false,
  });

  try {
    await client.connect();
    const lock = await client.getMailboxLock("INBOX");

    try {
      const mailboxInfo = client.mailbox;
      const currentUidValidity =
        mailboxInfo && typeof mailboxInfo === "object" && "uidValidity" in mailboxInfo
          ? Number(mailboxInfo.uidValidity)
          : null;

      const sameValidity =
        syncState &&
        syncState.uidValidity !== null &&
        currentUidValidity !== null &&
        Number(syncState.uidValidity) === currentUidValidity;
      const lastUid = sameValidity ? Number(syncState.lastSyncedUid ?? 0) : 0;

      const rawUids =
        lastUid > 0
          ? await client.search({ uid: `${lastUid + 1}:*` }, { uid: true })
          : await client.search({ seen: false }, { uid: true });

      const sortedUids = (Array.isArray(rawUids) ? rawUids : [])
        .filter((uid) => uid > lastUid)
        .sort((a, b) => a - b);
      const batchUids = lastUid > 0 ? sortedUids.slice(0, BATCH_SIZE) : sortedUids.slice(-BATCH_SIZE);
      let highestProcessedUid = lastUid;

      for (const uid of batchUids) {
        const msg = await client.fetchOne(uid, { source: true, uid: true }, { uid: true });
        highestProcessedUid = Math.max(highestProcessedUid, uid);
        if (!msg || !msg.source) continue;

        const parsed = await simpleParser(msg.source);
        const messageId = parsed.messageId ? String(parsed.messageId).trim() : null;

        if (messageId) {
          const exists = await Email.findOne({ messageId }).select("_id").lean();
          if (exists) {
            skipped += 1;
            continue;
          }
        }

        const targetAddresses = extractTargetAddresses(parsed);

        const matchedMailbox =
          activeMailboxes.find((mb) => targetAddresses.includes(String(mb.address).toLowerCase())) ??
          activeMailboxes.find(
            (mb) => String(mb.address).toLowerCase() === env.smtpUser.toLowerCase(),
          );

        if (!matchedMailbox) {
          skipped += 1;
          continue;
        }

        const fromEntry = parsed.from?.value?.[0];
        const fromEmail = (fromEntry?.address ?? "unknown@sender.invalid").toLowerCase();
        const fromName = fromEntry?.name || null;
        const bodyText = parsed.text ?? "";
        const subjectText = parsed.subject || "(No subject)";
        const htmlRaw = typeof parsed.html === "string" ? parsed.html : "";

        const isBounce =
          fromEmail.includes("mailer-daemon") ||
          fromEmail.includes("postmaster") ||
          /delivery status notification|undelivered mail|mail delivery failed/i.test(subjectText);

        if (isBounce) {
          const origMsgMatch = bodyText.match(/X-Original-Message-ID:\s*<?([^\s>]+)>?/i);
          const originalMessageId =
            (parsed.inReplyTo ? String(parsed.inReplyTo).trim() : null) ??
            (origMsgMatch?.[1] ? `<${origMsgMatch[1].replace(/[<>]/g, "")}>` : null);
          const mentionedEmails = Array.from(
            new Set(
              (bodyText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) ?? [])
                .map((e) => e.toLowerCase())
                .filter(
                  (e) =>
                    e !== env.smtpUser.toLowerCase() &&
                    !e.includes("mailer-daemon") &&
                    !e.includes("postmaster"),
                ),
            ),
          );

          const bounceQuery = originalMessageId
            ? { "replies.messageId": originalMessageId }
            : mentionedEmails.length > 0
              ? { fromEmail: { $in: mentionedEmails }, replyStatus: "SENT" }
              : null;

          if (bounceQuery) {
            await Email.updateMany(bounceQuery, {
              $set: {
                replyStatus: "REJECTED",
                replyError: subjectText,
              },
            });
          }

          await client.messageFlagsAdd(uid, ["\\Seen"], { uid: true });
          skipped += 1;
          continue;
        }

        const routing = websiteRoutingMap.get(String(matchedMailbox.websiteId));
        const routedLeaderId =
          matchedMailbox.department === "PURCHASE"
            ? (routing?.purchaseLeaderId ?? null)
            : (routing?.salesLeaderId ?? null);
        const routedTeamId =
          matchedMailbox.department === "PURCHASE"
            ? (routing?.purchaseTeamId ?? null)
            : (routing?.salesTeamId ?? null);

        await Email.create({
          messageId,
          websiteId: matchedMailbox.websiteId,
          fromName,
          fromEmail,
          toEmail: String(matchedMailbox.address).toLowerCase(),
          subject: subjectText,
          snippet: bodyText.slice(0, 120),
          sanitizedHtml: htmlRaw ? stripDangerousHtml(htmlRaw) : "",
          bodyText,
          category: "ENQUIRY",
          department: matchedMailbox.department,
          label: "UNREVIEWED",
          leadStatus: "NEW",
          replyStatus: "PENDING",
          assigneeId: routedLeaderId,
          teamId: routedTeamId,
          receivedAt: parsed.date ?? new Date(),
          source: "EMAIL",
        });

        await client.messageFlagsAdd(uid, ["\\Seen"], { uid: true });
        imported += 1;
      }

      if (highestProcessedUid > lastUid || (currentUidValidity !== null && !sameValidity)) {
        await SyncState.findOneAndUpdate(
          { accountKey },
          {
            $set: {
              lastSyncedUid: highestProcessedUid,
              uidValidity: currentUidValidity,
              lastSyncedAt: new Date(),
            },
          },
          { upsert: true },
        );
      }
    } finally {
      lock.release();
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[IMAP] Sync error: ${message}`);
  } finally {
    await client.logout().catch(() => {});
    isSyncing = false;
  }

  if (imported > 0) {
    console.log(`[IMAP] Imported ${imported} new email(s) into CRM`);
  }

  return { imported, skipped };
}

export function startImapPolling(intervalMs = 30000): void {
  if (!isImapConfigured()) {
    console.log("[IMAP] Polling skipped (SMTP_USER / APP_PASSWORD not configured)");
    return;
  }

  void syncInboxOnce();
  setInterval(() => {
    void syncInboxOnce();
  }, intervalMs);
  console.log(`[IMAP] Inbox sync active (every ${intervalMs / 1000}s)`);
}
