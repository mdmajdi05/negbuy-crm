import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { config } from "./config";

const execFileAsync = promisify(execFile);

export async function provisionDomain(domain: string, selector = "mail") {
  if (!config.DOMAIN_PROVISIONER) {
    return { status: "not_configured" as const, dkimValue: null as string | null,
      error: "DOMAIN_PROVISIONER is not configured. Install the restricted root-owned provisioning helper." };
  }
  // execFile passes validated arguments directly; no shell interpolation is used.
  // Only the public DNS record is returned on stdout; the API process never reads the private DKIM key.
  try {
    const { stdout } = await execFileAsync(config.DOMAIN_PROVISIONER, [domain, selector], { timeout: 30_000, maxBuffer: 256 * 1024 });
    const rawRecord = stdout.trim();
    const quotedParts = [...rawRecord.matchAll(/"([^"]*)"/g)].map((match) => match[1] ?? "");
    const dkimValue = (quotedParts.length ? quotedParts.join("") : rawRecord)
      .replace(/^.*?\bTXT\s*/i, "").replace(/[()]/g, "").trim();
    if (!dkimValue.startsWith("v=DKIM1")) throw new Error("provisioner did not return a valid DKIM TXT value");
    return { status: "ready" as const, dkimValue, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Domain provisioning failed";
    return { status: "failed" as const, dkimValue: null, error: message.slice(0, 1000) };
  }
}
