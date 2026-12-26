import crypto from "node:crypto";
import bcrypt from "bcryptjs";

const BCRYPT_ROUNDS = 10;
const BCRYPT_PREFIX_RE = /^\$2[aby]\$\d{2}\$/;

export function isBcryptHash(storedHash: string): boolean {
  return BCRYPT_PREFIX_RE.test(storedHash);
}

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, BCRYPT_ROUNDS);
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash) return false;
  if (isBcryptHash(storedHash)) {
    return bcrypt.compareSync(password, storedHash);
  }
  const legacySha256 = crypto.createHash("sha256").update(password).digest("hex");
  return legacySha256 === storedHash;
}
