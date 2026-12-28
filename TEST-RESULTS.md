# Validation results

Verified locally against the Azurite storage emulator with synthetic data.

- Production-mode TypeScript check and Vite build: passed.
- Offline, single-file demo TypeScript check and Vite build: passed.
- Azure Functions HTTP handler + Azure SDK integration tests: 6/6 test groups passed.
  1. Missing authentication, incorrect role, unauthorized technician, missing CSRF protection, wrong mail key and wrong mailbox binding.
  2. Five concurrent attempts for the same Internet message ID create one ticket and one inbound email, with one downloadable private blob. HTML converted to safe plain text.
  3. Concurrent manual creation with the same operation ID and competing ticket updates with the same ETag.
  4. Sender-checked ticket marker, sender-scoped conversation correlation, reopening, external sender and automatic-reply exclusion, missing attachment rejection.
  5. Internal notes remain private; pending replies claimed exclusively; escaped outbound HTML; idempotent completion; manual delivery reconciliation.
  6. Inbound and outbound disable flags.
- Mailbox configuration regression test: passed. Default is servicedesk@gwcc.com, staging override remains supported, and mail is disabled by default. All 7 tests passed on the updated mailbox version.
- Local loopback integration smoke test: frontend entry point served successfully; synthetic mail POST created GWCC-1001; API list returned the stored ticket.
- Azure SWA configuration and Logic App template JSON parsed; both Logic Apps start disabled and the mail secret is a SecureString parameter.

Limitations: the managed browser preview route was unavailable, so there was no browser-based visual/interaction verification. No live Azure deployment, Functions host invocation, Entra sign-in, connector authentication, HTTP trigger against Azure, or actual email delivery was attempted. The staging acceptance checklist in DEPLOYMENT.md is required before release. The offline demo adapter is distinct from the tested persistent Azure API.
