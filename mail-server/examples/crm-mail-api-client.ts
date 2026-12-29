/** Server-only example. Put this in your CRM backend, never in a client component. */
import { createHmac } from "node:crypto";

type CrmActor = { id: string; role: "admin" | "super_admin" | string };

export async function mailApiFetch<T>(pathWithQuery: string, init: RequestInit, actor: CrmActor): Promise<T> {
  const base = process.env.MAIL_API_BASE_URL;
  const token = process.env.MAIL_API_TOKEN;
  const identitySecret = process.env.MAIL_CRM_IDENTITY_SECRET;
  if (!base || !token || !identitySecret) throw new Error("Mail API server environment is not configured");

  const method = (init.method ?? "GET").toUpperCase();
  const timestamp = Date.now().toString();
  const payload = `${timestamp}\n${method}\n${pathWithQuery}\n${actor.id}\n${actor.role}`;
  const signature = createHmac("sha256", identitySecret).update(payload).digest("hex");
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  headers.set("Content-Type", "application/json");
  headers.set("x-crm-actor", actor.id);
  headers.set("x-crm-role", actor.role);
  headers.set("x-crm-timestamp", timestamp);
  headers.set("x-crm-signature", signature);
  const response = await fetch(new URL(pathWithQuery, base), {
    ...init,
    method,
    cache: "no-store",
    headers,
    signal: init.signal ?? AbortSignal.timeout(15_000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as { error?: string }).error ?? `Mail API failed (${response.status})`);
  return data as T;
}
