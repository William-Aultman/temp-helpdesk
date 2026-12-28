# GWCCA IT Helpdesk — Azure staging deployment

## 0. Approval and cloud boundary

**Do not connect the existing servicedesk@gwcc.com mailbox or deploy the application to production until GWCCA authorizes that change.** Use a new resource group, new Static Web App, dedicated storage account, and an approved test shared mailbox. There are no auto-deployment triggers in the included GitHub workflow.

The implementation targets **Azure Static Web Apps Standard** with managed Azure Functions v4 (Node.js 22), Azure Storage, and two Consumption Logic Apps using the Office 365 Outlook connector. Standard is required for tenant-specific custom authentication. Managed Functions are deliberately kept behind SWA's authentication gateway.

First confirm your Azure cloud, Entra authority, Exchange Online tenant type, region, and data-residency requirements. GWCCA may use government-cloud services. Check that the selected Azure subscription/region offers Static Web Apps, the specific authentication configuration, managed Functions, and the appropriate Office 365 Outlook connector. GCC High/DoD or another isolated cloud may require different endpoints or a different hosting architecture. Do not create a commercial deployment for restricted data without authorization. The default template and URLs below assume Azure commercial cloud. Government-cloud compatibility has not been tested.

## 1. Create dedicated staging resources

In the Azure portal, create a resource group such as `rg-gwcca-helpdesk-staging`. Confirm the subscription and region first. Create the following:

| Resource | Suggested staging configuration |
|---|---|
| Storage account | New globally unique StorageV2 name; Standard LRS; HTTPS only; TLS 1.2 or above; allow blob anonymous access = Disabled; blob soft delete = Enabled (14 days) |
| Storage Table | `Helpdesk` (Table service, not Cosmos DB) |
| Blob container | `helpdesk-files` with Private access |
| Static Web App | `gwcca-helpdesk-staging`; Standard; deployment source Other (manual token deployment) |
| Logic Apps | Two Consumption workflows using the included ARM template in step 6; initially Disabled |
| Log and alert resources | Existing approved monitoring or new staging log/alert resources if required |

Azure Storage encrypts persisted data at rest by default. Create the table and private container via Storage Account → Data storage. Do not create public blobs. Don't enable anonymous access. Restrict resource-level Azure RBAC and use privileged accounts for administrative operations.

For reference, a new SWA can also be created with Azure CLI after selecting the correct subscription. This would create resources and should be run only by an authorized operator:

```powershell
az cloud show --query name -o tsv
az account show --query "{name:name,id:id,tenant:tenantId}" -o table
az staticwebapp create --name gwcca-helpdesk-staging --resource-group rg-gwcca-helpdesk-staging --sku Standard --location eastus2
```

Record the actual default hostname from Overview, for example `https://<generated-name>.azurestaticapps.net`. Do not guess it. Use the exact HTTPS origin with no trailing slash throughout this setup.

## 2. Register a single-tenant Entra application

1. In Entra admin center → App registrations, create a registration named **GWCCA Helpdesk Staging**. Supported account type: accounts in this organizational directory only.
2. Add a **Web** redirect URI consisting of the staging hostname plus `/.auth/login/aad/callback`. Record Directory (tenant) ID and Application (client) ID.
3. Under Certificates & secrets, generate a short-lived client secret. Store its **value** securely for SWA configuration; don't commit it to source.
4. Under Enterprise applications, find the service principal for that registration. Set **Assignment required? = Yes** in Properties; assign only the IT Helpdesk security group or explicitly approved individual technicians. Group assignments may require the appropriate Entra licensing.
5. Use your existing Conditional Access policies, including MFA as appropriate. Verify intended technician access and exclusions with your security administrators. Do not weaken policies for this app.
6. In the Static Web App role management page after deployment, invite each approved technician using Microsoft Entra ID and assign the custom role exactly `helpdesk`. The invited user accepts with their work account. Built-in role invitations have a small-user limit (currently 25 custom-role users). The API checks the technician allowlist as an additional immediate authorization control.

Use a separate identity app and separate credentials for production when approved. Custom auth provider settings are in `public/staticwebapp.config.json`. The included workflow fills the issuer with the selected tenant ID. The app does not use the preconfigured multi-tenant sign-in provider.

## 3. Prepare resource-scoped Storage SAS credentials

For managed SWA Functions, this package uses **HTTPS-only, short-lived resource-scoped service SAS tokens** held in server-side app settings. It intentionally avoids embedding the storage account master key or sending storage credentials to the browser. The Table SAS provides read/add/update on the one table. The container SAS provides read/create/write. Azure managed SWA API identity support differs from a standalone Function App. For a managed-identity-only or private-network requirement, use a separate linked Function App and revise the gateway authentication and networking accordingly; do not expose this API directly.

From an authorized Azure CLI/PowerShell session, use the actual storage account name. Commands below capture tokens in variables and do not print them. Resource SAS signing may require account key permissions. Consider stored access policies if your security policies require granular revocation.

```powershell
$storage = '<your-dedicated-staging-storage-account>'
$expiry = (Get-Date).ToUniversalTime().AddDays(90).ToString('yyyy-MM-ddTHH:mmZ')
$tableSas = az storage table generate-sas --account-name $storage --name Helpdesk --permissions rau --https-only --expiry $expiry -o tsv
$blobSas  = az storage container generate-sas --account-name $storage --name helpdesk-files --permissions rcw --https-only --expiry $expiry -o tsv
```

Record both in your approved secret-management system and paste them into the SWA app settings in the next step. Generate a strong random mail key (at least 32 bytes of entropy):

```powershell
$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$mailKey = [Convert]::ToBase64String($bytes)
$rng.Dispose()
```

Treat the client secret, SAS tokens, and mail key as secrets. Rotate before expiry; plan 90-day or shorter rotation and test before replacing. If a SAS is compromised, revoke its signing key or stored access policy as appropriate, then reissue. Do not log or paste secret values into code, tickets, GitHub issues, or chat.

## 4. Configure SWA environment variables

In the staging Static Web App → Settings → Environment variables / Configuration (the portal label may vary), set the following **server-side** settings. Do not use the Vite `VITE_` prefix for any secrets.

| Setting | Example value / meaning |
|---|---|
| AZURE_CLIENT_ID | Entra application/client ID |
| AZURE_CLIENT_SECRET | Entra registration's secret value |
| APP_ORIGIN | Actual staging origin, e.g. `https://<generated-name>.azurestaticapps.net` with no trailing slash |
| HELPDESK_AGENTS_JSON | JSON array of approved agents' email/UPN and name (see below) |
| HELPDESK_TABLE | `Helpdesk` |
| HELPDESK_CONTAINER | `helpdesk-files` |
| TABLE_ENDPOINT | Account Table service origin e.g. `https://<account>.table.core.windows.net` |
| TABLE_SAS | Scoped HTTPS-only table SAS token, with or without initial ? |
| BLOB_CONTAINER_URL | Actual private Blob container URL e.g. `https://<account>.blob.core.windows.net/helpdesk-files` |
| BLOB_SAS | Scoped HTTPS-only container SAS token |
| HELPDESK_MAILBOX | An approved staging shared mailbox address; do not use the live mailbox yet |
| MAIL_INGEST_KEY | Generated random secret, shared only with the two workflows |
| ALLOWED_SENDER_DOMAINS | Comma-separated approved domains, e.g. `gwcc.com`; include actual allowed staging test sender domains |
| ALLOW_MAIL_INGEST | `false` |
| ALLOW_MAIL_SEND | `false` |
| AUTO_ACK | `false` |

Example allowlist (replace both fictional entries with the exact SWA `userDetails` identifiers for real approved agents, usually their UPN):

```json
[
  {"email":"technician1@example.org","name":"Technician One"},
  {"email":"technician2@example.org","name":"Technician Two"}
]
```

The API rejects users who lack the SWA role or are absent from this list. To immediately remove app access, remove their allowlist entry, remove the SWA role assignment and remove their Entra enterprise app assignment. An existing ticket may still display a previous owner's email until reassigned.

Use the actual storage endpoints shown by the storage account; do not assume the public Azure DNS suffix in sovereign clouds. Managed Functions need network access to those data endpoints. The supplied deployment assumes Storage's public network endpoint remains reachable, with SAS authorization and no anonymous data access. If your organization requires private endpoints, stop and adapt the design; do not bypass policy.

The API also supports `HELPDESK_STORAGE_CONNECTION_STRING` for a local emulator. Leave it unset in staging and production so the scoped tokens are used.

## 5. Deploy only the staging web app and API

1. Extract the source ZIP into a new private GitHub repository owned by the approved organization. Do not include `.azurite`, local settings, build outputs, dependencies, or secrets.
2. In GitHub create an Environment named `staging`. Configure any required reviewers. Add the environment variable `ENTRA_TENANT_ID` from step 2 (and `ENTRA_LOGIN_HOST` if the tested cloud uses a different supported Entra host, e.g. `login.microsoftonline.us`).
3. In Azure's staging SWA Overview → Manage deployment token, get the staging resource's deployment token. Save it in the GitHub staging environment secret `AZURE_STATIC_WEB_APPS_API_TOKEN`. Use only the token from the dedicated staging resource.
4. In GitHub → Actions → **Deploy helpdesk to Azure staging** → Run workflow, type `DEPLOY-STAGING` when prompted. The workflow is manual only. It installs pinned dependencies, runs Azurite integration tests, configures the tenant issuer, builds frontend assets, packages Functions with production dependencies, and uploads them to the selected staging SWA. It deploys the app/API only, no mail workflow.
5. Verify the staging hostname loads the sign-in screen. Before adding agents, verify an authenticated-but-unauthorized account sees no tickets. Invite the intended technicians with the role from step 2 and ensure identifiers match `HELPDESK_AGENTS_JSON`.
6. Sign in as an approved technician, confirm `/api/session` returns the expected identity and allowed agent list, then create and edit a test ticket. Verify the Storage Table stores it, refresh after sign-out/in, and confirm there is no browser-demo data.
7. Ensure both mail flags are still false. The UI should prevent email replies. An unauthenticated request to `/api/tickets` must fail.

**Alternative manual build:** Set `ENTRA_TENANT_ID` in your shell, run `node scripts/configure-auth.mjs`, then `npm run build`. The production assets are in `dist/` and the managed Function code is in `api/`. Prefer the included workflow for deployment. Never deploy `preview-dist` or the local preview server as a live app.

## 6. Set up the mail workflows, disabled at first

The ARM template `logic-app/mail-workflows.arm.json` includes two separate **Consumption** Logic App resources. It uses an existing authenticated Office 365 Outlook API connection and is set to Disabled for both workflows. For additional safeguards, the SWA mail flags are also false.

### Office 365 connection

In an approved test environment, create an Office 365 Outlook managed API connection authorized by a dedicated service user, with **Full Access** to the test shared mailbox and **Send As** only if testing outbound messages. Confirm connector and tenant policies support the account; do not exempt it from security controls without approval. Do not grant it live mailbox permission yet.

Find the connection resource ID and its managed API ID in Azure Portal → API Connections → JSON View (or existing authorized connection metadata). The resource ID resembles `/subscriptions/<id>/resourceGroups/<rg>/providers/Microsoft.Web/connections/<connection-name>`; the managed API ID resembles `/subscriptions/<id>/providers/Microsoft.Web/locations/<region>/managedApis/office365`. Copy the actual IDs.

### Deploy the disabled templates

In Azure Portal search **Deploy a custom template** → Build your own template in the editor → Load file → select `logic-app/mail-workflows.arm.json`. Set parameters:

- **location:** matching staging region and the connector region.
- **inboundName / outboundName:** unique staging workflow names.
- **officeConnectionId / officeManagedApiId:** the actual IDs from above.
- **mailbox:** the approved test mailbox, exactly matching the SWA setting.
- **baseUrl:** staging SWA HTTPS origin, no trailing slash.
- **mailKey:** the same secret as the SWA setting, supplied as a secure parameter, never a source-controlled parameter file.

Review and create only in the staging resource group. Verify both resources show Disabled. In Designer inspect the connections and actions. If the connector in your environment resolves an Inbox folder ID differently, select the test mailbox Inbox from the designer folder picker and save while disabled. Validate all designer warnings before enabling.

### Inbound workflow

```text
When a new email arrives in a shared mailbox (V2)
    Inbox, any importance, only with attachments = No
    Include attachments = Yes
    Poll every minute, split one message per run
        ↓
HTTP POST <staging origin>/api/mail/ingest
    Content-Type: application/json
    X-Helpdesk-Mail-Key: secure mailKey parameter
    X-Helpdesk-Mailbox: mailbox parameter
    Body: @triggerBody()
```

The function parses the documented lower-case V2 trigger fields, including from, subject, body, isHtml, internetMessageId/id, conversationId, receivedDateTime, importance, and attachments. Use the V2 connector, not the deprecated V1 connector. A failed HTTP action may retry automatically with the same stable ID. Do not configure any delete/move/read action in the workflow until your operations team approves mailbox behavior. The provided workflow performs no such action.

### Outbound workflow

Every minute, it posts to `/api/mail/claim`. If a job is available it sends one email from the same test mailbox using **Send an email from a shared mailbox (V2)**. It uses the returned recipient, subject and HTML-escaped body. This sends a new message with the subject marker `[GWCC-1001]`; it does not use Exchange's native Reply action. Requester replies still correlate to the ticket through the marker and sender check. The workflow calls `/api/mail/complete` with the lease and outcome. A successful connector action marks Sent (accepted by connector); failure, skipped or timed-out actions mark Unconfirmed. The send action has retry policy None. The completion call may safely retry. This prevents normal workflow retries from sending duplicate replies, but cannot guarantee exactly-once delivery when the connector/network fails.

The provided workflow sends at most one message per minute. Tune polling/throughput only after measuring workload and consumption costs. Secure inputs/outputs and SecureString settings conceal keys and mail data in run history. Restrict access to Logic App runs, parameter configuration, connection resources and deployment operations. Validate secure display in Designer and run history; use the test mailbox only.

### If the template needs designer adjustment

Some connector regions/clouds may use different operations or connection metadata. If needed, create these two **Consumption** apps from the Designer using the flow above, then compare Code view with `inbound.workflow.json` and `outbound.workflow.json`. Preserve secure parameters, headers, flags, and the send retry policy. The ARM files were prepared and structurally checked, but have not been deployed or validated by your Azure tenant.

## 7. Staging acceptance test

Only after a designated GWCCA operator approves testing with a separate test mailbox:

1. Set `ALLOW_MAIL_INGEST=true` in staging and enable the inbound test workflow. Keep outbound and acknowledgments disabled.
2. Send a harmless email from an approved test sender. Check the Logic App successful run, ticket subject/requester/body/priority, and attachment download. Confirm the original remains in the test mailbox.
3. Resubmit the same successful Logic App run or replay its same message ID from an authorized test harness. There must be one ticket and one incoming message.
4. Send a reply containing the same ticket marker from the original requester. It must append rather than create a ticket. Test a different sender with the marker; it must not append to the original ticket.
5. Change assignment, status and priority, add a note, and refresh. Verify audit entries and database persistence. Try editing from two browsers; stale changes should return a conflict.
6. Verify disabled/unauthorized access, blocked cross-origin mutations, bad mail key, wrong mailbox header, non-IT account, and forbidden sender domain. Verify no credentials in JavaScript assets. Check forced-download behavior and malware precautions.
7. To test outbound, confirm Send As permission to **only the test mailbox**, set `ALLOW_MAIL_SEND=true`, enable outbound test workflow, queue a reply and verify delivery to the intended test recipient. An internal note must never send email. Keep `AUTO_ACK=false` initially; enable only after validating loop controls. Test with acknowledgments if approved.
8. Inspect Exchange Sent Items or message trace, Logic App alerts, and outgoing event states. Simulate connector failure; review unconfirmed sending without automatic resend. Verify all artifacts are free of real employee data.
9. Confirm access control and log retention with your security team. Review the scope and operating limits in README.

## 8. Operations and production release gate

- Configure Azure Monitor alerts for failed or throttled Logic App runs, Functions 5xx/429, storage availability/errors, and expiring SAS/Entra secrets. The app exposes unconfirmed delivery in conversations; refresh and review stuck records. No mail retries should be blind.
- Use authorized mail routing/transport policy to accept only intended authenticated senders, preserve Exchange anti-spoof protection, and filter automated replies, bounce messages, and list traffic before ingestion. Domain allowlisting is an application filter and does not authenticate SMTP senders. The V2 trigger may omit Internet headers; app loop checks are best-effort. Preserve the original mailbox as the source of truth and have procedures for protected/oversized messages the connector skips, failed ingestion, and safe replay with original stable IDs.
- Keep the mailbox account and API connection restricted. Inspect inbound attachments as untrusted; downloads are forced attachments and no remote HTML/images are rendered. The application does not scan files for malware. Use your approved antivirus/attachment scanning and prevent sensitive data from entering support tickets unnecessarily.
- Define retention, restore/backup, incident response and legal-hold procedures with GWCCA. Restrict who can read Table and Blob data. Use storage backup/export appropriate to your policy. Dedupe markers and history are retained until an authorized retention procedure is built. Do not delete them casually.
- For storage SAS rotation, provision replacements, update SWA app settings, test access, then revoke older credentials. Rotate the mail key in API and workflow secure parameters together while mail processing is paused.
- Deployment and mailbox cutover require a specific release approval, monitoring owners, and documented rollback plan. Use separate production resources, production-only app registration, secrets, role assignments, and approved domains. Only after approval set HELPDESK_MAILBOX and workflow mailbox to `servicedesk@gwcc.com`.
- Rollback for mail handling: disable both Logic Apps, set both mail flags and AUTO_ACK to false, preserve original messages and existing ticket data, and review any Sending records. This stops processing without deleting mail. Roll back frontend/API with a known prior deployment and compatible storage schema; do not overwrite storage.

## Microsoft references

- [Static Web Apps custom authentication](https://learn.microsoft.com/en-us/azure/static-web-apps/authentication-custom)
- [Static Web Apps routes and authorization](https://learn.microsoft.com/en-us/azure/static-web-apps/configuration)
- [Static Web Apps user information](https://learn.microsoft.com/en-us/azure/static-web-apps/user-information)
- [Static Web Apps supported runtimes](https://learn.microsoft.com/en-us/azure/static-web-apps/languages-runtimes)
- [Static Web Apps build configuration](https://learn.microsoft.com/en-us/azure/static-web-apps/build-configuration)
- [Static Web Apps FAQ and managed API identities](https://learn.microsoft.com/en-us/azure/static-web-apps/faq)
- [Office 365 Outlook connector and V2 operations](https://learn.microsoft.com/en-us/connectors/office365/)
- [Logic Apps securing workflow data](https://learn.microsoft.com/en-us/azure/logic-apps/logic-apps-securing-a-logic-app)
- [Azure Table group transactions](https://learn.microsoft.com/en-us/rest/api/storageservices/performing-entity-group-transactions)
- [Azure CLI table SAS](https://learn.microsoft.com/en-us/cli/azure/storage/table#az-storage-table-generate-sas)
- [Azure CLI Blob container SAS](https://learn.microsoft.com/en-us/cli/azure/storage/container#az-storage-container-generate-sas)
- [Azure Government service availability](https://learn.microsoft.com/en-us/azure/security/fundamentals/feature-availability)
