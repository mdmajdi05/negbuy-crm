import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import mongoose from "mongoose";
import { env } from "../config/env.ts";
import { Email } from "../models/crm/email.model.ts";
import { EmailJob } from "../models/crm/emailJob.model.ts";
import { type MailAttachmentInput, sendSmtpMail } from "./mailer.ts";

export interface OutboundEmailJobPayload {
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  body: string;
  replyTo?: string;
  attachments?: MailAttachmentInput[];
  emailId?: string;
  leadStatus?: string;
  senderName: string;
  senderEmail: string;
}

const ALLOWED_LEAD_STATUSES = new Set(["NEW", "CONTACTED", "QUOTED", "WON", "LOST"]);
let bullQueue: Queue<OutboundEmailJobPayload> | null = null;
let mongoWorkerRunning = false;

async function markEmailResult(
  payload: OutboundEmailJobPayload,
  result: { ok: true; messageId: string } | { ok: false; error: string },
) {
  if (!payload.emailId) return;

  if (result.ok) {
    const setFields: Record<string, unknown> = {
      replyStatus: "SENT",
      replyError: null,
      lastRepliedAt: new Date(),
    };
    if (payload.leadStatus && ALLOWED_LEAD_STATUSES.has(payload.leadStatus)) {
      setFields.leadStatus = payload.leadStatus;
    }
    await Email.updateOne(
      { _id: payload.emailId },
      {
        $set: setFields,
        $push: {
          replies: {
            senderName: payload.senderName,
            senderEmail: payload.senderEmail,
            subject: payload.subject,
            bodyText: payload.body,
            status: "SENT",
            messageId: result.messageId,
            sentAt: new Date(),
          },
        },
      },
    );
  } else {
    await Email.updateOne(
      { _id: payload.emailId },
      {
        $set: {
          replyStatus: "REJECTED",
          replyError: result.error,
          lastRepliedAt: new Date(),
        },
        $push: {
          replies: {
            senderName: payload.senderName,
            senderEmail: payload.senderEmail,
            subject: payload.subject,
            bodyText: payload.body,
            status: "REJECTED",
            error: result.error,
            sentAt: new Date(),
          },
        },
      },
    );
  }
}

async function executeSend(payload: OutboundEmailJobPayload): Promise<string> {
  const res = await sendSmtpMail({
    to: payload.to,
    cc: payload.cc,
    bcc: payload.bcc,
    subject: payload.subject,
    text: payload.body,
    replyTo: payload.replyTo,
    attachments: payload.attachments,
  });
  await markEmailResult(payload, { ok: true, messageId: res.messageId });
  return res.messageId;
}

async function pollMongoQueueOnce(): Promise<void> {
  if (mongoWorkerRunning || mongoose.connection.readyState !== 1) return;
  mongoWorkerRunning = true;

  try {
    const job = await EmailJob.findOneAndUpdate(
      { status: "QUEUED", nextRunAt: { $lte: new Date() } },
      { $set: { status: "PROCESSING" }, $inc: { attempts: 1 } },
      { sort: { nextRunAt: 1 }, returnDocument: "after" },
    );

    if (!job) return;

    const payload: OutboundEmailJobPayload = {
      to: job.to,
      cc: job.cc ?? undefined,
      bcc: job.bcc ?? undefined,
      subject: job.subject,
      body: job.body,
      replyTo: job.replyTo ?? undefined,
      attachments: Array.isArray(job.attachments)
        ? (job.attachments as MailAttachmentInput[])
        : undefined,
      emailId: job.emailId ?? undefined,
      leadStatus: job.leadStatus ?? undefined,
      senderName: job.senderName,
      senderEmail: job.senderEmail,
    };

    try {
      const messageId = await executeSend(payload);
      job.status = "SENT";
      job.messageId = messageId;
      job.lastError = null;
      await job.save();
    } catch (err) {
      const message = err instanceof Error ? err.message : "SMTP send failed";
      job.lastError = message;
      if (job.attempts < job.maxAttempts) {
        job.status = "QUEUED";
        job.nextRunAt = new Date(Date.now() + job.attempts * 5000);
        await job.save();
      } else {
        job.status = "FAILED";
        await job.save();
        await markEmailResult(payload, { ok: false, error: message });
      }
    }
  } catch (err) {
    // Do not crash the API server on transient MongoDB network resets (e.g. Atlas ECONNRESET).
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[Queue] MongoDB poll skipped due to transient error: ${message}`);
  } finally {
    mongoWorkerRunning = false;
  }
}

export async function enqueueOutboundEmail(
  payload: OutboundEmailJobPayload,
): Promise<{ jobId: string; mode: "bullmq" | "mongo" }> {
  if (bullQueue) {
    const job = await bullQueue.add("send-email", payload, {
      attempts: 3,
      backoff: { type: "exponential", delay: 3000 },
      removeOnComplete: 200,
      removeOnFail: 200,
    });
    return { jobId: String(job.id ?? ""), mode: "bullmq" };
  }

  const created = await EmailJob.create({
    ...payload,
    status: "QUEUED",
    nextRunAt: new Date(),
  });
  void pollMongoQueueOnce();
  return { jobId: String(created._id), mode: "mongo" };
}

export function startEmailWorker(): void {
  if (env.redisUrl) {
    const connection = new Redis(env.redisUrl, { maxRetriesPerRequest: null });
    bullQueue = new Queue<OutboundEmailJobPayload>("outbound-emails", { connection });

    const worker = new Worker<OutboundEmailJobPayload>(
      "outbound-emails",
      async (job) => {
        await executeSend(job.data);
      },
      { connection, concurrency: 5 },
    );

    worker.on("failed", (job, err) => {
      if (!job) return;
      const maxAttempts = job.opts.attempts ?? 3;
      if (job.attemptsMade >= maxAttempts) {
        void markEmailResult(job.data, { ok: false, error: err.message });
      }
    });

    console.log("[Queue] BullMQ + Redis outbound email worker active");
    return;
  }

  setInterval(() => {
    void pollMongoQueueOnce();
  }, 5000);
  console.log("[Queue] MongoDB outbound email retry worker active (set REDIS_URL for BullMQ)");
}
