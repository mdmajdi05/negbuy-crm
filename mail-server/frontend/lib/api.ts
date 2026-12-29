/** Server-only API helper example. Import this only from Next.js route handlers/server code. */
import 'server-only';
const base = process.env.MAIL_API_BASE_URL;
const token = process.env.MAIL_API_TOKEN;
export async function mailApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!base || !token) throw new Error('MAIL_API_BASE_URL and MAIL_API_TOKEN must be configured');
  const response = await fetch(`${base.replace(/\\/$/, '')}${path}`, {
    ...init, cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers },
  });
  if (!response.ok) throw new Error(`Mail API error: ${response.status}`);
  return response.json() as Promise<T>;
}
