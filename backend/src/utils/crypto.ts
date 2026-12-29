import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../config/env.ts";

const EPHEMERAL_DEV_KEY = randomBytes(32);
let warnedMissingKey = false;

function getEncryptionKey(): Buffer {
  const configured = process.env.CRM_CONFIG_ENCRYPTION_KEY?.trim() ?? "";
  if (configured.length >= 16) {
    return createHash("sha256").update(configured).digest();
  }
  if (env.isProd) {
    throw new Error(
      "CRM_CONFIG_ENCRYPTION_KEY (min 16 chars) must be set in production to encrypt stored credentials.",
    );
  }
  if (!warnedMissingKey) {
    warnedMissingKey = true;
    console.warn(
      "[Crypto] CRM_CONFIG_ENCRYPTION_KEY not set; using ephemeral dev key (encrypted DB values won't persist across restarts).",
    );
  }
  return EPHEMERAL_DEV_KEY;
}

/** AES-256-GCM authenticated encryption for database passwords and webhook secrets. */
export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSecret(ciphertext: string): string {
  const parts = ciphertext.split(":");
  if (parts.length !== 3) throw new Error("Invalid encrypted secret format");
  const [ivB64, tagB64, dataB64] = parts as [string, string, string];
  const key = getEncryptionKey();
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const data = Buffer.from(dataB64, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function verifySecretHash(plain: string, expectedHash: string): boolean {
  const a = Buffer.from(hashSecret(plain));
  const b = Buffer.from(expectedHash);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function generatePublicFormKey(): string {
  return `lf_${randomBytes(18).toString("base64url")}`;
}

export function generatePrivateKey(): string {
  return `lsk_${randomBytes(24).toString("base64url")}`;
}

/** Mask connection URI so passwords never leave the server or appear in logs. */
export function maskConnectionUri(uri: string): string {
  if (!uri) return "";
  try {
    const parsed = new URL(uri);
    if (parsed.password) parsed.password = "****";
    return parsed.toString();
  } catch {
    return uri.replace(/:\/\/([^:]+):([^@]+)@/, "://$1:****@");
  }
}
