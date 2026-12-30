const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { timingSafeEqual } = require("node:crypto");

const run = promisify(execFile);
const PORT = Number(process.env.PORT || 3001);
const TOKEN = process.env.DOMAIN_PROVISIONER_TOKEN || "";
const DKIM_DIR = "/var/lib/rspamd/dkim";

function authorized(req) {
  const supplied = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(supplied);
  const b = Buffer.from(TOKEN);
  return TOKEN.length >= 64 && a.length === b.length && timingSafeEqual(a, b);
}

function send(res, status, data) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(data));
}

function parseDkim(output) {
  const raw = String(output || "").trim();

  // Accept plain DNS records and quoted rspamadm output.
  const quoted = [...raw.matchAll(/"([^"]*)"/g)]
    .map(match => match[1])
    .join("");

  const value = (raw.startsWith("v=DKIM1;") ? raw : quoted)
    .replace(/\s+/g, " ")
    .trim();

  const publicKey = value.match(/(?:^|;\s*)p=([A-Za-z0-9+/]+={0,2})/);

  if (!/^v=DKIM1;/.test(value) || !publicKey || !publicKey[1]) {
    throw new Error("DKIM generator returned an invalid DNS record");
  }

  return value;
}
async function provision(domain, selector) {
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) {
    throw new Error("Invalid domain");
  }
  if (selector !== "mail") throw new Error("Only selector 'mail' is enabled");

  fs.mkdirSync(DKIM_DIR, { recursive: true, mode: 0o750 });
  const key = path.join(DKIM_DIR, `${domain}.${selector}.key`);
  const dnsFile = path.join(DKIM_DIR, `${domain}.${selector}.dns.txt`);

  if (fs.existsSync(key)) {
    if (!fs.existsSync(dnsFile)) {
      throw new Error("Private key exists but DNS record file is missing; manual recovery required");
    }
    return { dkimValue: parseDkim(fs.readFileSync(dnsFile, "utf8")) };
  }

  const lock = `${key}.lock`;
  let fd;
  try {
    fd = fs.openSync(lock, "wx", 0o600);
    const { stdout } = await run(
      "rspamadm",
      ["dkim_keygen", "-d", domain, "-s", selector, "-b", "2048", "-k", key],
      { timeout: 30000, maxBuffer: 65536 }
    );
    const dkimValue = parseDkim(stdout);
    fs.chmodSync(key, 0o640);
    fs.writeFileSync(dnsFile, dkimValue + "\n", { mode: 0o640 });
    return { dkimValue };
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    try { fs.unlinkSync(lock); } catch {}
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/healthz") {
    return send(res, 200, { ok: true });
  }
  if (req.method !== "POST" || req.url !== "/v1/provision") {
    return send(res, 404, { error: "not_found" });
  }
  if (!authorized(req)) return send(res, 401, { error: "unauthorized" });

  let body = "";
  req.on("data", chunk => {
    body += chunk;
    if (body.length > 4096) {
      send(res, 413, { error: "request_too_large" });
      req.destroy();
    }
  });
  req.on("end", async () => {
    try {
      const input = JSON.parse(body || "{}");
      const result = await provision(
        String(input.domain || "").trim().toLowerCase(),
        String(input.selector || "mail")
      );
      send(res, 200, { status: "ready", dkimValue: result.dkimValue });
    } catch (err) {
      send(res, 400, { status: "failed", error: String(err.message || "provisioning_failed").slice(0, 300) });
    }
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`DKIM provisioner listening on ${PORT}`);
});
