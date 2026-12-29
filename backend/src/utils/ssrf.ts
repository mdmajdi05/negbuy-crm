import { isIP } from "node:net";

/**
 * Blocks SSRF targets (non-http/https, localhost, loopback, RFC1918 private ranges,
 * link-local / AWS IMDS 169.254.169.254, IPv6 loopback/ULA).
 */
export function isBlockedHostOrIp(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) {
    return true;
  }
  const ipVer = isIP(h);
  if (ipVer === 4) {
    const parts = h.split(".").map(Number);
    const [a, b] = [parts[0] ?? 0, parts[1] ?? 0];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // AWS/GCP/Azure metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
  } else if (ipVer === 6) {
    if (h === "::1" || h === "::" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd")) {
      return true;
    }
  }
  return false;
}

export function assertSafeWebhookUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw Object.assign(new Error("Invalid webhook URL"), { statusCode: 400, code: "INVALID_WEBHOOK_URL" });
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw Object.assign(new Error("Webhook URL must use https:// or http://"), { statusCode: 400, code: "SSRF_BLOCKED" });
  }
  if (isBlockedHostOrIp(parsed.hostname)) {
    throw Object.assign(
      new Error("Webhook URL host is blocked for security (private/loopback/metadata addresses are forbidden)."),
      { statusCode: 400, code: "SSRF_BLOCKED" },
    );
  }
  return parsed;
}
