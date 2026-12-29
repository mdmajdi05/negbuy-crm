interface FieldDef {
  label: string;
  name: string;
  type: string;
  required?: boolean;
  placeholder?: string;
  options?: string[];
}

export function generateIntegrationSnippets(input: {
  endpointUrl: string;
  publicFormKey: string;
  integrationMode: "browser" | "server";
  honeypotField: string;
  fields: FieldDef[];
}) {
  const activeFields = input.fields.length
    ? input.fields
    : [
        { label: "Full Name", name: "name", type: "text", required: true, placeholder: "John Smith" },
        { label: "Email", name: "email", type: "email", required: true, placeholder: "john@example.com" },
        { label: "Message", name: "message", type: "textarea", required: true, placeholder: "How can we help?" },
      ];

  const sampleObj: Record<string, unknown> = {};
  for (const f of activeFields) {
    if (f.type === "file") continue;
    if (f.type === "number") sampleObj[f.name] = 1;
    else if (f.type === "checkbox") sampleObj[f.name] = true;
    else if (f.type === "email") sampleObj[f.name] = "john@example.com";
    else if (f.type === "phone") sampleObj[f.name] = "+1234567890";
    else if (f.type === "url") sampleObj[f.name] = "https://example.com";
    else if ((f.type === "select" || f.type === "radio") && f.options?.length) sampleObj[f.name] = f.options[0];
    else sampleObj[f.name] = f.placeholder || `Sample ${f.label}`;
  }
  sampleObj[input.honeypotField] = "";
  const jsonExample = JSON.stringify(sampleObj, null, 2);

  const htmlInputs = activeFields
    .filter((f) => f.type !== "file")
    .map((f) => {
      const req = f.required ? " required" : "";
      const ph = f.placeholder ? ` placeholder="${f.placeholder}"` : "";
      if (f.type === "textarea") {
        return `  <label>${f.label}\n    <textarea name="${f.name}"${ph}${req}></textarea>\n  </label>`;
      }
      if (f.type === "select") {
        const opts = (f.options ?? []).map((o) => `      <option value="${o}">${o}</option>`).join("\n");
        return `  <label>${f.label}\n    <select name="${f.name}"${req}>\n${opts}\n    </select>\n  </label>`;
      }
      const inputType = f.type === "phone" ? "tel" : f.type;
      return `  <label>${f.label}\n    <input type="${inputType}" name="${f.name}"${ph}${req} />\n  </label>`;
    })
    .join("\n");

  const htmlForm = `<form id="crm-lead-form">
${htmlInputs}
  <!-- Honeypot spam trap (keep hidden) -->
  <input type="text" name="${input.honeypotField}" style="display:none" tabindex="-1" autocomplete="off" />
  <button type="submit">Submit</button>
</form>
<script>
document.getElementById("crm-lead-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target).entries());
  data.landingPageUrl = window.location.href;
  data.referrerUrl = document.referrer;
  const params = new URLSearchParams(window.location.search);
  data.utmSource = params.get("utm_source") || undefined;
  data.utmMedium = params.get("utm_medium") || undefined;
  data.utmCampaign = params.get("utm_campaign") || undefined;
  data.utmTerm = params.get("utm_term") || undefined;
  data.utmContent = params.get("utm_content") || undefined;
  const res = await fetch("${input.endpointUrl}", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const json = await res.json();
  alert(json.success ? "Thank you! Submitted: " + json.submissionId : json.message);
});
</script>`;

  // Note: NEVER put private API secrets in browser JS snippets!
  const jsFetch = `fetch("${input.endpointUrl}", {
  method: "POST",
  headers: {
    "Content-Type": "application/json"
  },
  body: JSON.stringify(${jsonExample.replace(/\n/g, "\n  ")})
})
  .then((res) => res.json())
  .then((data) => console.log(data));`;

  const serverHeader =
    input.integrationMode === "server"
      ? `\n  "X-Lead-Secret: " . getenv("CRM_LEAD_PRIVATE_KEY"),`
      : "";

  const phpExample = `<?php
$payload = ${JSON.stringify(sampleObj, null, 2)};
$ch = curl_init("${input.endpointUrl}");
curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch, CURLOPT_POST, true);
curl_setopt($ch, CURLOPT_HTTPHEADER, [
  "Content-Type: application/json",${serverHeader}
]);
curl_setopt($ch, CURLOPT_POSTFIELDS, $payload);
$response = curl_exec($ch);
$httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);
echo "HTTP $httpCode: $response";`;

  const nextjsExample = `// app/api/submit-lead/route.ts (server-side proxy)
import { NextResponse } from "next/server";

export async function POST(req: Request) {
  const body = await req.json();
  const res = await fetch("${input.endpointUrl}", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",${
        input.integrationMode === "server"
          ? `\n      "X-Lead-Secret": process.env.CRM_LEAD_PRIVATE_KEY ?? "",`
          : ""
      }
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  return NextResponse.json(data, { status: res.status });
}`;

  const wordpressGuidance = `WordPress Integration:
1. Install "WPForms" or "Contact Form 7" + a webhook plugin (or use custom HTML block).
2. Paste the HTML Form example into a Custom HTML block on your page, OR
3. Point your server-side hook (functions.php / wp_remote_post) to:
   POST ${input.endpointUrl}
   Header: Content-Type: application/json${
     input.integrationMode === "server"
       ? `\n   Header: X-Lead-Secret: <store in wp-config.php, NEVER in browser JS>`
       : ""
   }`;

  return {
    endpointUrl: input.endpointUrl,
    method: "POST",
    headers:
      input.integrationMode === "server"
        ? { "Content-Type": "application/json", "X-Lead-Secret": "<SERVER_ENV_ONLY>" }
        : { "Content-Type": "application/json" },
    jsonExample,
    htmlForm,
    jsFetch,
    phpExample,
    nextjsExample,
    wordpressGuidance,
  };
}
