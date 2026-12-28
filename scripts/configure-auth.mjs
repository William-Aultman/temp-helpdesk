import { readFileSync, writeFileSync } from "node:fs";
const tenant = process.env.ENTRA_TENANT_ID;
if (
  !tenant ||
  !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    tenant,
  )
)
  throw new Error("Set ENTRA_TENANT_ID to your directory tenant ID.");
const host = process.env.ENTRA_LOGIN_HOST || "login.microsoftonline.com";
if (!["login.microsoftonline.com", "login.microsoftonline.us"].includes(host))
  throw new Error("Unsupported authority host. Verify your cloud.");
const p = new URL("../public/staticwebapp.config.json", import.meta.url);
const d = JSON.parse(readFileSync(p, "utf8"));
d.auth.identityProviders.azureActiveDirectory.registration.openIdIssuer =
  "https://" + host + "/" + tenant + "/v2.0";
writeFileSync(p, JSON.stringify(d, null, 2) + "\n");
console.log("Configured the tenant-specific Entra issuer.");
