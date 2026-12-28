# API and data model

All normal API routes are same-origin at the Static Web App. The gateway adds the authenticated client principal. The backend checks the `aad` provider, `helpdesk` custom role, and configured technician allowlist. JSON mutations require the configured `Origin` and `X-Helpdesk-Request: 1`. The API is intended to run behind the managed SWA gateway; do not directly expose it from a standalone Function App that trusts caller-supplied principal headers.

## Technician endpoints

| Method | Path | Request / response |
|---|---|---|
| GET | /api/session | User, configured agents, mailbox, canSend |
| GET | /api/tickets | `{tickets: Ticket[]}` (summaries) |
| POST | /api/tickets | `{name,email,subject,body,priority,assignee,operationId}` → detail |
| GET | /api/tickets/{id} | Ticket plus events and version |
| PATCH | /api/tickets/{id} | `{version,status?,priority?,assignee?}` → detail; 409 on stale version |
| POST | /api/tickets/{id}/events | `{kind:"Note" or "Reply",body,operationId}` → detail |
| GET | /api/tickets/{id}/events/{eventId}/files/{attachmentId} | Private download with forced attachment disposition |
| POST | /api/tickets/{id}/events/{eventId}/reconcile | `{outcome:"Sent" or "Unconfirmed",reason}` → detail, review audit |

The UI keeps UUID operation identifiers for retries of the same creation/message request. The server rejects reusing an operation identifier with changed content. Assignments are blank for Unassigned, otherwise the agent's configured email. Subjects are limited to 250 characters. Manual request bodies, notes and replies are limited to 10,000 characters. Priority values: Low, Medium, High, Critical. Status values: Open, In progress, Waiting, Resolved, Closed.

## Mail endpoints

All three require HTTPS in Azure, the server-side secret `X-Helpdesk-Mail-Key`, and `X-Helpdesk-Mailbox` equal to the configured mailbox. Only the three exact POST routes are exempted from interactive SWA authentication; all have application-level checks. Never put the mail key in browser JavaScript. Incoming and outgoing processing are independently disabled unless explicitly enabled.

### POST /api/mail/ingest
Accepts a single Office 365 Outlook Shared Mailbox V2 trigger result. See `logic-app/sample-email.json`.

Response:
```json
{"ticketId":1001,"created":true,"duplicate":false}
```
A duplicate returns the original number and `duplicate: true`; excluded senders and automated messages return `ignored: true` with a reason. Unsupported input fails and is visible in the Logic App run history. Internet message ID and mailbox form the preferred deduplication key. The connector's message ID is a fallback. Preserve that ID on replay; connector IDs may change after messages are moved. The subject marker `[GWCC-1001]` and same requester email are the primary explicit correlation mechanism; a sender-scoped conversation ID is the fallback when the subject has no ticket marker. Replies reopen Waiting, Resolved, and Closed tickets. A mismatched sender does not append to another person's ticket.

Body is converted to text for safe rendering. The first 12,000 characters are shown in the conversation; if longer, the complete plain text is added as a private text file. Original HTML is not stored. The original email remains in Exchange.

### POST /api/mail/claim
Request `{}`. The handler atomically changes one Pending event to Sending via ETag and returns:
```json
{"job":{"ticketId":1001,"eventId":"uuid","lease":"uuid","to":"requester@example.org","subject":"[GWCC-1001] VPN issue","bodyHtml":"<div>Escaped text</div>","mailbox":"helpdesk@example.org"}}
```
When no message is pending, returns `{"job":null}`. The response contains sensitive information; protect run history. A lost response can leave a Sending job for review. There is deliberately no automatic re-claim or re-send.

### POST /api/mail/complete
Request `{ticketId,eventId,lease,outcome}` where outcome is Sent or Unconfirmed. Logic Apps calls this once the connector action finishes, and may safely retry the same completion. The lease is omitted from technician reads. In the emulator, you can call claim/complete with the temporary local mail key and exact mailbox header to simulate delivery. No actual delivery occurs.

When delivery is unconfirmed, investigate the Logic App run and Exchange Sent Items / message trace. After verification, use the ticket's review action to record the evidence. For a Sending record, wait at least 15 minutes and confirm the workflow has stopped before reconciling. If verified unsent, mark Unconfirmed and explicitly create a new reply. Never re-send an uncertain message blindly.

## Storage

Table: `Helpdesk`, partition key `helpdesk`. All ticket events, dedupe markers, conversation mappings, operation markers, and the ticket-number counter share a partition. Each transaction either commits all entities or no entities. The application checks ETags for updates so two agents cannot silently overwrite each other.

| Row prefix | Purpose |
|---|---|
| counter | Next sequential numerical ID (starts at 1001) |
| t- | Summary fields, requester, priority, status, owner, timestamps |
| e- | Immutable message or activity body; outbound delivery state can be updated and reconciled |
| d- | Mailbox + stable-ID hash → ticket number |
| c- | Mailbox + sender + conversation-ID hash → ticket number |
| op- | Manual operation idempotency marker |

Blob container: `helpdesk-files`. A deterministic blob key uses the message hash, attachment position and content hash. Store blobs first, then atomically commit Table rows and references. Partial failures may leave unreferenced blobs; do not delete based on age alone. In the staging environment validate a reference-aware cleanup process before enabling it. The application never grants public access or anonymous download URLs.

## Example HTTP errors
401 missing/bad credentials, 403 missing technician role, wrong origin or excluded access, 404 unavailable resource, 409 stale ETag/conflict, 413 limit exceeded, 415 unsupported content type, 422 unavailable/invalid attachments, 503 service or disabled mail processing. API logs omit request bodies, raw exceptions and keys.
