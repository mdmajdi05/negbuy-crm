import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../config/env.ts";

export interface MailAttachmentInput {
  filename: string;
  content: string;
  contentType?: string;
}

export interface SendMailOptions {
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  text: string;
  replyTo?: string;
  attachments?: MailAttachmentInput[];
}

export function isSmtpConfigured(): boolean {
  return Boolean(
    env.smtpHost &&
      env.smtpUser &&
      env.appPassword &&
      env.smtpUser !== "your-email@gmail.com" &&
      env.appPassword !== "abcdefghijklmnop" &&
      env.appPassword !== "your-smtp-app-password-here",
  );
}

let cachedTransporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (cachedTransporter) return cachedTransporter;
  cachedTransporter = nodemailer.createTransport({
    host: env.smtpHost,
    port: env.smtpPort,
    secure: env.smtpPort === 465,
    auth: {
      user: env.smtpUser,
      pass: env.appPassword,
    },
  });
  return cachedTransporter;
}

export async function sendSmtpMail(options: SendMailOptions): Promise<{ messageId: string }> {
  if (!isSmtpConfigured()) {
    throw new Error("SMTP is not configured in backend/.env (check SMTP_USER and APP_PASSWORD)");
  }

  const transporter = getTransporter();
  const info = await transporter.sendMail({
    from: env.smtpFrom || env.smtpUser,
    to: options.to,
    cc: options.cc || undefined,
    bcc: options.bcc || undefined,
    subject: options.subject,
    text: options.text,
    replyTo: options.replyTo,
    attachments: options.attachments?.map((a) => ({
      filename: a.filename,
      content: Buffer.from(a.content, "base64"),
      contentType: a.contentType || undefined,
    })),
  });

  return { messageId: info.messageId };
}
