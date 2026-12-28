import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import net from "node:net";
import { makeStorage } from "../src/storage.js";
import { makeHandler } from "../src/http.js";
import { PK } from "../src/model.js";

let handle,
  store,
  proc,
  folder,
  origin = "http://localhost:4280";
const agent = { email: "tech@example.org", name: "Test Technician" };
const principal = {
  userId: "test-001",
  identityProvider: "aad",
  userDetails: agent.email,
  userRoles: ["authenticated", "helpdesk"],
};
const mailKey = randomBytes(36).toString("hex");
const custom = {
  HELPDESK_AGENTS_JSON: JSON.stringify([agent]),
  HELPDESK_MAILBOX: "helpdesk@example.org",
  ALLOWED_SENDER_DOMAINS: "example.org",
  APP_ORIGIN: origin,
  MAIL_INGEST_KEY: mailKey,
  ALLOW_MAIL_INGEST: "true",
  ALLOW_MAIL_SEND: "true",
  AUTO_ACK: "true",
};
const freePort = () =>
  new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
const connect = (port) =>
  new Promise((resolve, reject) => {
    const s = net.connect(port, "127.0.0.1");
    s.on("connect", () => {
      s.end();
      resolve();
    });
    s.on("error", reject);
  });
before(async () => {
  folder = await mkdtemp(join(tmpdir(), "gwcca-azurite-"));
  const blob = await freePort(),
    queue = await freePort(),
    table = await freePort(),
    key = randomBytes(32).toString("base64");
  proc = spawn(
    process.execPath,
    [
      "node_modules/azurite/dist/src/azurite.js",
      "--silent",
      "--skipApiVersionCheck",
      "--location",
      folder,
      "--blobHost",
      "127.0.0.1",
      "--blobPort",
      String(blob),
      "--queueHost",
      "127.0.0.1",
      "--queuePort",
      String(queue),
      "--tableHost",
      "127.0.0.1",
      "--tablePort",
      String(table),
    ],
    {
      env: { ...process.env, AZURITE_ACCOUNTS: "helpdeskdev:" + key },
      stdio: "ignore",
    },
  );
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      await connect(table);
      await connect(blob);
      ready = true;
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 80));
    }
  }
  assert.ok(ready, "Azurite started");
  custom.HELPDESK_STORAGE_CONNECTION_STRING =
    "DefaultEndpointsProtocol=http;AccountName=helpdeskdev;AccountKey=" +
    key +
    ";BlobEndpoint=http://127.0.0.1:" +
    blob +
    "/helpdeskdev;QueueEndpoint=http://127.0.0.1:" +
    queue +
    "/helpdeskdev;TableEndpoint=http://127.0.0.1:" +
    table +
    "/helpdeskdev";
  store = makeStorage(custom);
  await store.setup();
  handle = makeHandler(custom, () => store);
});
after(async () => {
  if (proc) {
    proc.kill();
    await new Promise((r) => {
      if (proc.exitCode !== null) r();
      else proc.once("exit", r);
    });
  }
  if (folder) await rm(folder, { recursive: true, force: true });
});
async function req(
  path,
  {
    method = "GET",
    json,
    mail = false,
    auth = true,
    actor = principal,
    csrf = true,
    key = mailKey,
  } = {},
) {
  const headers = new Headers();
  if (mail) {
    headers.set("x-helpdesk-mail-key", key);
    headers.set("x-helpdesk-mailbox", custom.HELPDESK_MAILBOX);
  } else if (auth)
    headers.set(
      "x-ms-client-principal",
      Buffer.from(JSON.stringify(actor)).toString("base64"),
    );
  if (csrf) {
    headers.set("origin", origin);
    headers.set("x-helpdesk-request", "1");
  }
  if (json !== undefined) headers.set("content-type", "application/json");
  return handle(
    new Request(origin + "/api" + path, {
      method,
      headers,
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
    }),
    (...args) => console.error(...args),
  );
}
const message = (id, extra = {}) => ({
  from: "requester@example.org",
  subject: "VPN connection issue",
  body: "<p>Cannot <b>connect</b>.</p><script>alert(1)</script>",
  isHtml: true,
  internetMessageId: "<" + id + "@example.org>",
  receivedDateTime: "2026-12-01T12:00:00Z",
  ...extra,
});
let first, detail;
test("rejects unauthenticated, unauthorized, CSRF and invalid mail key", async () => {
  assert.equal((await req("/tickets", { auth: false })).status, 401);
  assert.equal(
    (
      await req("/tickets", {
        actor: { ...principal, userRoles: ["authenticated"] },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await req("/tickets", {
        actor: { ...principal, userDetails: "outsider@example.org" },
      })
    ).status,
    403,
  );
  assert.equal(
    (await req("/tickets", { method: "POST", json: {}, csrf: false })).status,
    403,
  );
  assert.equal(
    (
      await req("/mail/ingest", {
        method: "POST",
        json: message("unauth"),
        mail: true,
        key: "wrong",
      })
    ).status,
    401,
  );
  assert.equal((await req("/session")).jsonBody.user.email, agent.email);
  const wrong = await handle(
    new Request(origin + "/api/mail/ingest", {
      method: "POST",
      headers: {
        "x-helpdesk-mail-key": mailKey,
        "x-helpdesk-mailbox": "other@example.org",
        "content-type": "application/json",
      },
      body: JSON.stringify(message("wrong-mailbox")),
    }),
  );
  assert.equal(wrong.status, 403);
});
test("ingestion deduplicates concurrent retries atomically and stores attachment", async () => {
  const payload = message("mail-one", {
    conversationId: "conv-1",
    hasAttachments: true,
    attachments: [
      {
        name: "diagnostic.txt",
        contentBytes: Buffer.from("hello world").toString("base64"),
        size: 11,
      },
    ],
  });
  const results = await Promise.all(
    Array.from({ length: 5 }, () =>
      req("/mail/ingest", { method: "POST", mail: true, json: payload }),
    ),
  );
  for (const r of results)
    assert.equal(r.status, 200, JSON.stringify(r.jsonBody));
  assert.equal(results.filter((r) => r.jsonBody.created).length, 1);
  first = results[0].jsonBody.ticketId;
  assert.ok(results.every((r) => r.jsonBody.ticketId === first));
  const list = await req("/tickets");
  assert.equal(list.jsonBody.tickets.length, 1);
  detail = (await req("/tickets/" + first)).jsonBody;
  assert.equal(detail.events.filter((e) => e.kind === "Email").length, 1);
  assert.equal(detail.events.filter((e) => e.kind === "Reply").length, 1);
  const received = detail.events.find((e) => e.kind === "Email");
  assert.match(received.body, /Cannot connect/);
  assert.doesNotMatch(received.body, /alert\(1\)/);
  assert.equal(received.attachments.length, 1);
  assert.equal(received.attachments[0].blob, undefined);
  const f = received.attachments[0],
    download = await req(
      "/tickets/" + first + "/events/" + received.id + "/files/" + f.id,
    );
  assert.equal(download.status, 200);
  assert.equal(download.body.toString(), "hello world");
  assert.equal(download.headers["Content-Type"], "application/octet-stream");
  assert.equal(
    (
      await req(
        "/tickets/" + first + "/events/" + received.id + "/files/" + f.id,
        { auth: false },
      )
    ).status,
    401,
  );
});
test("manual ticket creation and idempotency under concurrency; optimistic updates", async () => {
  const json = {
    name: "Jane User",
    email: "jane@example.org",
    subject: "New printer",
    body: "Printer request",
    priority: "Low",
    assignee: "",
    operationId: randomUUID(),
  };
  const attempts = await Promise.all(
    Array.from({ length: 4 }, () => req("/tickets", { method: "POST", json })),
  );
  assert.ok(
    attempts.every((r) => r.status === 201),
    JSON.stringify(attempts.map((r) => r.jsonBody)),
  );
  assert.equal(new Set(attempts.map((r) => r.jsonBody.id)).size, 1);
  detail = (await req("/tickets/" + first)).jsonBody;
  const patch = {
    status: "Waiting",
    assignee: agent.email,
    priority: "High",
    version: detail.version,
  };
  const results = await Promise.all([
    req("/tickets/" + first, { method: "PATCH", json: patch }),
    req("/tickets/" + first, {
      method: "PATCH",
      json: { status: "Resolved", version: detail.version },
    }),
  ]);
  assert.ok(
    results.some((r) => r.status === 409),
    JSON.stringify(results.map((r) => r.jsonBody)),
  );
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  detail = (await req("/tickets/" + first)).jsonBody;
  assert.equal(detail.events.filter((e) => e.kind === "Activity").length, 1);
});
test("sender-checked replies, reopen, conversation correlation, and foreign sender isolation", async () => {
  const reply = await req("/mail/ingest", {
    method: "POST",
    mail: true,
    json: message("mail-two", {
      subject: "RE: [GWCC-" + first + "] VPN connection issue",
    }),
  });
  assert.equal(reply.jsonBody.ticketId, first);
  assert.equal(reply.jsonBody.created, false);
  let t = (await req("/tickets/" + first)).jsonBody;
  assert.equal(t.status, "Open");
  const conv = await req("/mail/ingest", {
    method: "POST",
    mail: true,
    json: message("mail-three", { conversationId: "conv-1" }),
  });
  assert.equal(conv.jsonBody.ticketId, first);
  const wrong = await req("/mail/ingest", {
    method: "POST",
    mail: true,
    json: message("mail-four", {
      from: "someoneelse@example.org",
      subject: "[GWCC-" + first + "] VPN connection issue",
      conversationId: "conv-1",
    }),
  });
  assert.equal(wrong.jsonBody.created, true);
  assert.notEqual(wrong.jsonBody.ticketId, first);
  const ignored = await req("/mail/ingest", {
    method: "POST",
    mail: true,
    json: message("loop", { from: "helpdesk@example.org" }),
  });
  assert.equal(ignored.jsonBody.ignored, true);
  const auto = await req("/mail/ingest", {
    method: "POST",
    mail: true,
    json: message("auto", { subject: "Automatic reply: VPN connection issue" }),
  });
  assert.equal(auto.jsonBody.ignored, true);
  const ext = await req("/mail/ingest", {
    method: "POST",
    mail: true,
    json: message("external", { from: "user@outside.test" }),
  });
  assert.equal(ext.jsonBody.ignored, true);
  const bad = await req("/mail/ingest", {
    method: "POST",
    mail: true,
    json: message("bad", { hasAttachments: true, attachments: [] }),
  });
  assert.equal(bad.status, 422);
});
test("notes stay internal, outgoing email claims are exclusive and completion is idempotent", async () => {
  const note = {
    kind: "Note",
    body: "Internal restricted note",
    operationId: randomUUID(),
  };
  const notes = await Promise.all([
    req("/tickets/" + first + "/events", { method: "POST", json: note }),
    req("/tickets/" + first + "/events", { method: "POST", json: note }),
  ]);
  assert.ok(notes.every((r) => r.status === 200));
  assert.equal(
    (await req("/tickets/" + first)).jsonBody.events.filter(
      (e) => e.kind === "Note",
    ).length,
    1,
  );
  const out = await req("/tickets/" + first + "/events", {
    method: "POST",
    json: {
      kind: "Reply",
      body: "Here is a <script> test & reply.",
      operationId: randomUUID(),
    },
  });
  assert.equal(out.status, 200);
  const claims = await Promise.all(
    Array.from({ length: 6 }, () =>
      req("/mail/claim", { method: "POST", mail: true, json: {} }),
    ),
  );
  assert.ok(
    claims.every((r) => r.status === 200),
    JSON.stringify(claims.map((r) => r.jsonBody)),
  );
  const jobs = claims.map((r) => r.jsonBody.job).filter(Boolean);
  assert.equal(jobs.length, 3);
  assert.equal(new Set(jobs.map((j) => j.eventId)).size, jobs.length);
  assert.ok(
    jobs.every((j) => !j.bodyHtml.includes("Internal restricted note")),
  );
  const escaped = jobs.find((j) => j.bodyHtml.includes("&lt;script&gt;"));
  assert.ok(escaped);
  for (const j of jobs) {
    const json = { ...j, outcome: "Sent" };
    let done = await req("/mail/complete", {
      method: "POST",
      mail: true,
      json,
    });
    assert.equal(done.status, 200, JSON.stringify(done.jsonBody));
    done = await req("/mail/complete", { method: "POST", mail: true, json });
    assert.equal(done.status, 200);
  }
  assert.equal(
    (await req("/mail/claim", { method: "POST", mail: true, json: {} }))
      .jsonBody.job,
    null,
  );
  assert.equal(
    (await req("/tickets/" + first)).jsonBody.events.filter(
      (e) => e.kind === "Reply" && e.sendState === "Sent",
    ).length,
    2,
  );
  await req("/tickets/" + first + "/events", {
    method: "POST",
    json: {
      kind: "Reply",
      body: "Reconciliation test",
      operationId: randomUUID(),
    },
  });
  const j = (await req("/mail/claim", { method: "POST", mail: true, json: {} }))
    .jsonBody.job;
  assert.equal(
    (
      await req("/tickets/" + first + "/events/" + j.eventId + "/reconcile", {
        method: "POST",
        json: { outcome: "Sent", reason: "Too soon" },
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await req("/mail/complete", {
        method: "POST",
        mail: true,
        json: { ...j, outcome: "Unconfirmed" },
      })
    ).status,
    200,
  );
  const reviewed = await req(
    "/tickets/" + first + "/events/" + j.eventId + "/reconcile",
    {
      method: "POST",
      json: { outcome: "Sent", reason: "Verified in test mailbox history" },
    },
  );
  assert.equal(reviewed.status, 200);
  assert.equal(
    reviewed.jsonBody.events.find((e) => e.id === j.eventId).sendState,
    "Sent",
  );
  assert.ok(
    reviewed.jsonBody.events.some(
      (e) =>
        e.kind === "Activity" &&
        e.body.includes("Verified in test mailbox history"),
    ),
  );
});
test("mail disable flag blocks ingestion and outbound claims", async () => {
  const h = makeHandler(
    { ...custom, ALLOW_MAIL_INGEST: "false", ALLOW_MAIL_SEND: "false" },
    () => store,
  );
  for (const endpoint of ["ingest", "claim"]) {
    const r = await h(
      new Request(origin + "/api/mail/" + endpoint, {
        method: "POST",
        headers: {
          "x-helpdesk-mail-key": mailKey,
          "x-helpdesk-mailbox": custom.HELPDESK_MAILBOX,
          "content-type": "application/json",
        },
        body: "{}",
      }),
    );
    assert.equal(r.status, 503);
  }
});
