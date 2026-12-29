import { createHmac } from "node:crypto";
import { env } from "../config/env.ts";
import type { Role } from "../models/user.model.ts";

export interface MailServerActor {
  id: string;
  role: "super_admin" | "admin" | "member";
}

export class MailServerError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(message: string, status = 502, code = "MAIL_SERVER_ERROR", details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function mapCrmRoleToMailRole(role: Role): MailServerActor["role"] {
  if (role === "SUPER_ADMIN") return "super_admin";
  if (role === "ADMIN") return "admin";
  return "member";
}

export function getMailServerConnectionSummary() {
  const baseUrl = env.mailApiBaseUrl;
  let parsedUrl: URL | null = null;
  let urlValid = false;
  let isHttps = false;
  if (baseUrl) {
    try {
      parsedUrl = new URL(baseUrl);
      urlValid = parsedUrl.protocol === "https:" || parsedUrl.protocol === "http:";
      isHttps = parsedUrl.protocol === "https:";
    } catch {
      urlValid = false;
    }
  }

  const isLocalHost =
    parsedUrl?.hostname === "localhost" || parsedUrl?.hostname === "127.0.0.1";
  const httpsPolicyOk = !baseUrl || isHttps || (!env.isProd && (isLocalHost || env.mailAllowInsecureHttp));

  const configured =
    Boolean(baseUrl) &&
    urlValid &&
    httpsPolicyOk &&
    env.mailApiToken.length >= 32 &&
    env.mailCrmIdentitySecret.length >= 16;

  return {
    configured,
    baseUrlHost: parsedUrl ? parsedUrl.origin : null,
    isHttps,
    httpsPolicyOk,
    hasToken: env.mailApiToken.length > 0,
    tokenLengthValid: env.mailApiToken.length >= 32,
    hasIdentitySecret: env.mailCrmIdentitySecret.length > 0,
    identitySecretValid: env.mailCrmIdentitySecret.length >= 16,
    source: "env" as const,
  };
}

function assertMailServerConfig() {
  const summary = getMailServerConnectionSummary();
  if (!summary.baseUrlHost) {
    throw new MailServerError(
      "Mail Server is not configured. Set MAIL_API_BASE_URL, MAIL_API_TOKEN, and MAIL_CRM_IDENTITY_SECRET on the CRM backend.",
      503,
      "MAIL_SERVER_NOT_CONFIGURED",
    );
  }
  if (!summary.httpsPolicyOk) {
    throw new MailServerError(
      "MAIL_API_BASE_URL must use HTTPS for server-to-server communication in production.",
      503,
      "MAIL_SERVER_HTTPS_REQUIRED",
    );
  }
  if (!summary.hasToken || !summary.tokenLengthValid) {
    throw new MailServerError(
      "MAIL_API_TOKEN is missing or shorter than 32 characters on the CRM backend.",
      503,
      "MAIL_SERVER_TOKEN_MISSING",
    );
  }
  if (!summary.hasIdentitySecret) {
    throw new MailServerError(
      "MAIL_CRM_IDENTITY_SECRET is missing on the CRM backend.",
      503,
      "MAIL_SERVER_SECRET_MISSING",
    );
  }
  return summary.baseUrlHost;
}

export async function mailServerHealthz(): Promise<{
  reachable: boolean;
  statusCode?: number;
  data?: unknown;
  error?: string;
}> {
  const summary = getMailServerConnectionSummary();
  if (!summary.baseUrlHost || !summary.httpsPolicyOk) {
    return {
      reachable: false,
      error: !summary.baseUrlHost
        ? "MAIL_API_BASE_URL not configured on CRM backend"
        : "MAIL_API_BASE_URL must use HTTPS in production",
    };
  }
  try {
    const res = await fetch(new URL("/healthz", summary.baseUrlHost), {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    const data = await res.json().catch(() => null);
    return { reachable: res.ok, statusCode: res.status, data };
  } catch (err) {
    return {
      reachable: false,
      error: err instanceof Error ? err.message : "Failed to reach Mail Server /healthz",
    };
  }
}

export async function mailApiFetch<T = unknown>(
  pathWithQuery: string,
  options: {
    method?: string;
    body?: unknown;
    timeoutMs?: number;
  },
  actor: MailServerActor,
): Promise<T> {
  const baseUrl = assertMailServerConfig();
  const method = (options.method ?? "GET").toUpperCase();
  const timestamp = Date.now().toString();
  const payload = `${timestamp}\n${method}\n${pathWithQuery}\n${actor.id}\n${actor.role}`;
  const signature = createHmac("sha256", env.mailCrmIdentitySecret)
    .update(payload)
    .digest("hex");

  const headers: Record<string, string> = {
    Authorization: `Bearer ${env.mailApiToken}`,
    "x-crm-actor": actor.id,
    "x-crm-role": actor.role,
    "x-crm-timestamp": timestamp,
    "x-crm-signature": signature,
  };

  let serializedBody: string | undefined;
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    serializedBody = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(new URL(pathWithQuery, baseUrl), {
      method,
      headers,
      body: serializedBody,
      cache: "no-store",
      signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
    });
  } catch (err) {
    throw new MailServerError(
      `Unable to reach Mail Server: ${err instanceof Error ? err.message : "network error"}`,
      502,
      "MAIL_SERVER_UNREACHABLE",
    );
  }

  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const msg =
      typeof data.error === "string"
        ? data.error
        : `Mail Server request failed (${response.status})`;
    throw new MailServerError(
      msg,
      response.status,
      "MAIL_SERVER_REQUEST_FAILED",
      data,
    );
  }

  return data as T;
}
