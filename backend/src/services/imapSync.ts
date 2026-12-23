import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { env } from "../config/env.ts";
import { Mailbox } from "../models/cms/cms.model.ts";
import { Email } from "../models/crm/email.model.ts";

let isSyncing = false;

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
  return rawHtml
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/on\w+="[^"]*"/gi, "")
    .replace(/on\w+='[^']*'/gi, "");
}

export async function syncInboxOnce(): Promise<{ imported: number; skipped: number }> {
  if (!isImapConfigured() || isSyncing) {
    return { imported: 0, skipped: 0 };
  }

  const activeMailboxes = await Mailbox.find({ isActive: true }).lean();
  if (activeMailboxes.length === 0) {
    return { imported: 0, skipped: 0 };
  }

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
      const unseenUids = await client.search({ seen: false }, { uid: true });
      const recentUids = Array.isArray(unseenUids) ? unseenUids.slice(-20) : [];

      for (const uid of recentUids) {
        const msg = await client.fetchOne(uid, { source: true, uid: true }, { uid: true });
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

        const toList = Array.isArray(parsed.to)
          ? parsed.to.flatMap((t) => t.value.map((v) => (v.address ?? "").toLowerCase()))
          : (parsed.to?.value.map((v) => (v.address ?? "").toLowerCase()) ?? []);

        const matchedMailbox =
          activeMailboxes.find((mb) => toList.includes(String(mb.address).toLowerCase())) ??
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
        const htmlRaw = typeof parsed.html === "string" ? parsed.html : "";

        await Email.create({
          messageId,
          websiteId: matchedMailbox.websiteId,
          fromName,
          fromEmail,
          toEmail: String(matchedMailbox.address).toLowerCase(),
          subject: parsed.subject || "(No subject)",
          snippet: bodyText.slice(0, 120),
          sanitizedHtml: htmlRaw ? stripDangerousHtml(htmlRaw) : "",
          bodyText,
          category: "ENQUIRY",
          department: matchedMailbox.department,
          label: "UNREVIEWED",
          leadStatus: "NEW",
          receivedAt: parsed.date ?? new Date(),
          source: "EMAIL",
        });

        await client.messageFlagsAdd(uid, ["\\Seen"], { uid: true });
        imported += 1;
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
