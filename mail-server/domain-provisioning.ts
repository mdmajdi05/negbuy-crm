import { config } from "./config";

/**
 * Provisions local Rspamd DKIM keys for existing Postfix inbound/outbound signing.
 * Amazon SES Easy DKIM identities and CNAME records are managed separately in ses.ts
 * so enabling or disabling SES never modifies existing Postfix/Rspamd DKIM setup.
 */
export async function provisionDomain(domain: string, selector = "mail") {
  const url = config.DOMAIN_PROVISIONER_URL;
  const token = config.DOMAIN_PROVISIONER_TOKEN;

  if (!url || !token || token.length < 64) {
    return {
      status: "not_configured" as const,
      dkimValue: null as string | null,
      error: "Authenticated DKIM provisioner URL or token is not configured.",
    };
  }

  try {
    const baseUrl = url.endsWith("/") ? url.slice(0, -1) : url;

    const response = await fetch(`${baseUrl}/v1/provision`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ domain, selector }),
      signal: AbortSignal.timeout(35000),
    });

    const result = await response.json() as {
      status?: string;
      dkimValue?: string;
      error?: string;
    };

    if (!response.ok || result.status !== "ready") {
      throw new Error(result.error || `Provisioner returned HTTP ${response.status}`);
    }

    const dkimValue = result.dkimValue?.trim() || "";

    if (!dkimValue.startsWith("v=DKIM1;") || !dkimValue.includes("p=")) {
      throw new Error("Provisioner returned an invalid DKIM TXT value");
    }

    return {
      status: "ready" as const,
      dkimValue,
      error: null,
    };
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : "Domain provisioning failed";

    return {
      status: "failed" as const,
      dkimValue: null,
      error: message.slice(0, 500),
    };
  }
}
