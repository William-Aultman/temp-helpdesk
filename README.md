# GWCCA IT Helpdesk

A small, technician-only support ticket system for the Georgia World Congress Center Authority. The intended live mailbox is **servicedesk@gwcc.com**. Employees interact with email. The web dashboard is for the IT staff.

**No Azure resources have been deployed and the existing mailbox has not been accessed or modified.** The included workflows are disabled when deployed. The API also defaults to disabling inbound mail, outbound mail, and automatic acknowledgments.

## Try it now

### 1. Offline demo (fastest)
Open the separately provided **GWCCA-Helpdesk-Preview.html** in Edge or Chrome. The file is a complete React application with bundled styles, fonts, and fictional requests. No account, network, or server is necessary. Changes stay in this browser.

- Click a queue row to open a ticket. Edit status, priority, and assigned technician.
- Add an internal note or simulated reply. Download the sample attachment from ticket #1048.
- Select **Simulate email** in the sidebar. Send twice using the same Internet message ID. The second attempt creates no additional ticket.
- To test threading, use From `sarah.mitchell@example.org`, Subject `RE: [GWCC-1048] Unable to connect to VPN`, and a new message ID.
- **Reset demo** clears the local fictional records and restores the sample tickets.

### 2. Run the frontend from source
Install Node.js 22.12+ (Node 22 LTS recommended), then extract the source ZIP and open PowerShell in its root.

```powershell
npm ci
npm run dev
```

Open the Vite local URL. This is the offline-demo data adapter; it never sends mail. `npm run build:demo` creates the single-file preview under `preview-dist/index.html`.

### 3. Test the real API against local Azure Storage
This runs the **production-mode frontend and the same HTTP handler and Azure SDK storage operations** used by the Azure Functions app. A temporary local-only principal is injected by a loopback HTTP server. There is no Microsoft 365 connection and no real cloud credentials.

```powershell
npm ci
npm ci --prefix api
npm run build
npm run local
```

Open **http://127.0.0.1:4280** (use the exact host). The queue starts empty. Create a ticket manually or import a sample email. In another terminal in the project folder, substitute the temporary key printed by the local server:

```powershell
$mailKey = Read-Host 'Enter the local sample mail key'
$headers = @{
    'X-Helpdesk-Mail-Key' = $mailKey
    'X-Helpdesk-Mailbox'  = 'helpdesk@example.org'
}
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:4280/api/mail/ingest' `
    -Headers $headers -ContentType 'application/json' `
    -InFile '.\logic-app\sample-email.json'
```

Refresh the dashboard. You should see ticket GWCC-1001 (on a fresh emulator) with a text attachment. Repeat the exact request and the response reports `duplicate: true` with the same ticket ID. The real outbox will show the confirmation as **Queued to send**. Nothing sends it locally. See the API contract in [API.md](API.md) for optionally simulating claim/complete without sending mail.

Local data persists in `.azurite/`. Stop the emulator with Ctrl+C. For a clean local test, after stopping, delete or rename only this local project folder. Do not use the local server with real tickets or expose it on a network.

## Deploy to Azure

Read [DEPLOYMENT.md](DEPLOYMENT.md). The staged resource setup, Entra registration, access management, application settings, manual GitHub Actions deployment, Logic Apps, and release checklist are covered there. Use a separate staging Static Web App and test shared mailbox.

## What is included

| Path | Purpose |
|---|---|
| `src/` | React + TypeScript UI, Tailwind CSS, API client and offline demo adapter |
| `api/src/functions.js` | Azure Functions v4 HTTP trigger |
| `api/src/http.js` | HTTP routing, request validation, role and CSRF checks |
| `api/src/service.js` | Ticket workflow, atomic email dedupe, audit log and outgoing mail queue |
| `api/src/storage.js` | Azure Table Storage and private Blob Storage SDK integration |
| `api/src/model.js` | Input validation, sender policy, HTML-to-text conversion and domain model |
| `api/test/azure-storage.test.js` | Tests using an actual Azurite Table and Blob endpoint |
| `public/staticwebapp.config.json` | SWA route role restrictions, tenant-specific identity config, headers |
| `logic-app/mail-workflows.arm.json` | Deployable disabled inbound/outbound Consumption workflows |
| `logic-app/*.workflow.json` | Individual workflow definitions for inspection |
| `.github/workflows/deploy-staging.yml` | Manual GitHub Actions staging deployment |
| `scripts/local-preview.mjs` | Loopback-only emulator harness (never deploy) |
| `scripts/configure-auth.mjs` | Set tenant ID and authority host before cloud build |
| `API.md` | API contract, data layout, idempotency, mail delivery states |

## Checks

```powershell
npm ci
npm ci --prefix api
npm run build
npm run build:demo
npm test --prefix api
```

The integration tests start their own isolated Azurite instance and exercise the HTTP handler, actual Table transactions/ETags, and Blob uploads/downloads. No real account is used. Live Entra sign-in, Azure deployment, and the Office 365 Outlook connector require staging validation.

## Scope and operating limits

- One helpdesk, one mailbox, one technician role. Ticket owners are identified by configured email/UPN; the roles and allowlist are enforced server-side.
- Table Storage uses a single partition to guarantee atomic ticket numbering, dedupe, and activity writes. This is suitable for a small support group. The queue and history are loaded in full; add server-side paging and indexing if volume grows.
- No SLA rules, full-text search service, categorization, employee portal, outbound attachments, or automated deletion. Emailed attachments are stored privately, with authenticated download.
- Inbound mail accepts at most 10 attachments, each 5 MiB and 8 MiB total. The app rejects oversized or unsupported input so operators can investigate/replay it. The connector has additional message and protected-email limitations.
- Acknowledgments are optional and off by default. Outbound delivery is asynchronous. "Sent" means the connector accepted the message or a technician recorded verified evidence. A response lost after sending may be ambiguous; the app will not automatically repeat the send.
- Managed SWA Functions use resource-scoped SAS credentials. If your policies require managed identity-only data access or private endpoints, migrate the API to a separate linked Function App and use managed identities and private networking as appropriate.

Do not put a live helpdesk mailbox, employee data, API keys, storage tokens, or deployment credentials into a shared demo, the Git repository, or a screenshot.
