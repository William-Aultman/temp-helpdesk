import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { convert } from "html-to-text";

export const STATUSES = [
  "Open",
  "In progress",
  "Waiting",
  "Resolved",
  "Closed",
];
export const PRIORITIES = ["Low", "Medium", "High", "Critical"];
export const PK = "helpdesk";
export const MAX_REQUEST = 13 * 1024 * 1024;
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const fail = (status, message) => {
  throw new HttpError(status, message);
};
export const sha = (value) => createHash("sha256").update(value).digest("hex");
export const now = () => new Date().toISOString();
export const clean = (value) =>
  String(value ?? "")
    .replace(/\u0000/g, "")
    .trim();
export function required(value, max, label) {
  if (typeof value !== "string" || !clean(value) || clean(value).length > max)
    fail(
      400,
      label + " is required and must be at most " + max + " characters.",
    );
  return clean(value);
}
export function email(value) {
  const e = required(value, 254, "Email").toLowerCase();
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(e))
    fail(400, "Enter a single valid email address.");
  return e;
}
export const oneOf = (value, list, label) =>
  list.includes(value) ? value : fail(400, "Invalid " + label + ".");
export function safeName(value) {
  return (
    clean(value)
      .replace(/[\x00-\x1f\x7f/\\]/g, "_")
      .slice(0, 150) || "attachment"
  );
}
export function integerId(value) {
  if (!/^\d{1,9}$/.test(String(value)) || Number(value) < 1)
    fail(400, "Invalid ticket number.");
  return Number(value);
}
export function uuid(value) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      String(value),
    )
  )
    fail(400, "Invalid event or attachment ID.");
  return String(value);
}
export const ticketKey = (id) => "t-" + String(id).padStart(9, "0");
export const eventKey = (id, eventId) =>
  "e-" + String(id).padStart(9, "0") + "-" + eventId;
export function entity(rowKey, kind, value, extra = {}) {
  const data = JSON.stringify(value);
  if (data.length > 31000) fail(413, "Record exceeds storage limits.");
  return { partitionKey: PK, rowKey, kind, data, ...extra };
}
export const unpack = (row) => JSON.parse(row.data);
export const ticketEntity = (t) =>
  entity(ticketKey(t.id), "ticket", t, { ticketId: t.id });
export const eventEntity = (id, e) =>
  entity(eventKey(id, e.id), "event", e, {
    ticketId: id,
    sendState: e.sendState || "",
  });
export function makeEvent(kind, actor, body, extra = {}) {
  return {
    id: randomUUID(),
    kind,
    actor,
    body,
    createdAt: now(),
    attachments: [],
    ...extra,
  };
}
export function textToHtml(s) {
  return (
    '<div style="font-family:Arial,sans-serif;white-space:normal">' +
    s
      .replace(
        /[&<>"']/g,
        (c) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          })[c],
      )
      .replace(/\r?\n/g, "<br>") +
    "</div>"
  );
}
export function headerMatches(actual, expected) {
  if (
    typeof actual !== "string" ||
    typeof expected !== "string" ||
    expected.length < 32 ||
    actual.length > 1000
  )
    return false;
  return timingSafeEqual(
    createHash("sha256").update(actual).digest(),
    createHash("sha256").update(expected).digest(),
  );
}
export function config(env) {
  let agents;
  try {
    agents = JSON.parse(env.HELPDESK_AGENTS_JSON || "[]");
  } catch {
    fail(503, "Helpdesk access configuration is invalid.");
  }
  if (!Array.isArray(agents) || agents.length < 1 || agents.length > 100)
    fail(503, "Helpdesk access has not been configured.");
  agents = agents.map((a) => ({
    email: email(a?.email),
    name: required(a?.name, 100, "Agent name"),
  }));
  if (new Set(agents.map((a) => a.email)).size !== agents.length)
    fail(503, "Duplicate agent configuration.");
  const mailbox = email(env.HELPDESK_MAILBOX || "servicedesk@gwcc.com");
  const domains = (env.ALLOWED_SENDER_DOMAINS || "gwcc.com")
    .toLowerCase()
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    agents,
    mailbox,
    domains,
    origin: env.APP_ORIGIN || "",
    mailKey: env.MAIL_INGEST_KEY,
    allowIngest: env.ALLOW_MAIL_INGEST === "true",
    allowSend: env.ALLOW_MAIL_SEND === "true",
    autoAck: env.AUTO_ACK === "true",
  };
}
export function allowedRecipient(e, cfg) {
  return (
    e !== cfg.mailbox &&
    (cfg.domains.includes(e.split("@").at(-1)) || cfg.domains.includes("*"))
  );
}
export function parsePrincipal(value, cfg) {
  let p;
  try {
    p = JSON.parse(Buffer.from(value || "", "base64").toString("utf8"));
  } catch {
    fail(401, "Sign in required.");
  }
  if (
    !p?.userId ||
    p.identityProvider !== "aad" ||
    !Array.isArray(p.userRoles) ||
    !p.userRoles.includes("helpdesk")
  )
    fail(403, "Helpdesk role required.");
  const agent = cfg.agents.find(
    (a) => a.email === String(p.userDetails || "").toLowerCase(),
  );
  if (!agent) fail(403, "You are not on the helpdesk access list.");
  return { ...agent, userId: p.userId };
}
export function parseActor(value) {
  // Office 365 Outlook V2 returns a sender email string. Accept plain Graph shape too.
  const raw =
    typeof value === "object"
      ? (value?.emailAddress?.address ?? value?.address)
      : value;
  const match =
    typeof raw === "string" ? raw.match(/^\s*(.*?)\s*<([^<>]+)>\s*$/) : null;
  const address = email(match ? match[2] : raw);
  return {
    email: address,
    name: clean(
      (typeof value === "object" &&
        (value?.emailAddress?.name || value?.name)) ||
        match?.[1] ||
        address,
    )
      .replace(/^"|"$/g, "")
      .slice(0, 100),
  };
}
export function normalizeMail(input, cfg) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    fail(400, "Expected one mail message.");
  // Accept the documented shared-mailbox V2 response shapes.
  const sender = parseActor(input.from);
  const subject =
    clean(input.subject)
      .replace(/[\r\n]+/g, " ")
      .slice(0, 250) || "(No subject)";
  const headers = Array.isArray(input.internetMessageHeaders)
    ? input.internetMessageHeaders
    : [];
  const automated =
    headers.some(
      (h) =>
        String(h.name).toLowerCase() === "auto-submitted" &&
        String(h.value).toLowerCase().trim() !== "no",
    ) ||
    /^(automatic reply|auto(matic)?[ -]?response|out of office|undeliverable|delivery status notification|mail delivery failed)[:\s]/i.test(
      subject,
    ) ||
    /^(mailer-daemon|postmaster|no-?reply|do-?not-?reply)@/i.test(sender.email);
  if (!allowedRecipient(sender.email, cfg) || automated)
    return {
      ignored: true,
      reason: automated ? "automated message" : "sender excluded",
    };
  const messageId = required(
    input.internetMessageId || input.id,
    2048,
    "Stable message ID",
  );
  const dedupe = sha(
    cfg.mailbox +
      "\n" +
      (input.internetMessageId ? "internet:" : "connector:") +
      messageId,
  );
  const raw = typeof input.body === "object" ? input.body?.content : input.body;
  if (raw != null && typeof raw !== "string") fail(400, "Invalid email body.");
  if ((raw || "").length > 2_000_000)
    fail(413, "Email body exceeds the supported size.");
  const html = input.isHtml === true || input.body?.contentType === "html";
  const plain = clean(
    html
      ? convert(raw || "", {
          wordwrap: false,
          selectors: [
            { selector: "img", format: "skip" },
            { selector: "a", options: { ignoreHref: true } },
          ],
        })
      : raw,
  );
  const list = input.attachments ?? [];
  if (!Array.isArray(list) || list.length > 10)
    fail(413, "At most 10 attachments per email are supported.");
  if (input.hasAttachments === true && !list.length)
    fail(
      422,
      "Attachment content is missing. Enable Include Attachments on the trigger.",
    );
  let size = 0;
  const files = list.map((a, i) => {
    if (
      typeof a?.contentBytes !== "string" ||
      (!a.contentBytes.length && a.size !== 0) ||
      a.contentBytes.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(a.contentBytes)
    )
      fail(422, "Attachment bytes are missing or invalid.");
    const bytes = Buffer.from(a.contentBytes, "base64");
    if (bytes.toString("base64") !== a.contentBytes)
      fail(422, "Attachment encoding is invalid.");
    size += bytes.length;
    if (bytes.length > 5 * 1024 * 1024 || size > 8 * 1024 * 1024)
      fail(413, "Attachments exceed 5 MiB each or 8 MiB combined.");
    return { name: safeName(a.name), bytes, index: i };
  });
  if (plain.length > 12000)
    files.push({
      name: "Full email text.txt",
      bytes: Buffer.from(plain),
      index: 10,
    });
  const received = Date.parse(input.receivedDateTime);
  return {
    sender,
    subject,
    dedupe,
    conversation:
      typeof input.conversationId === "string" &&
      input.conversationId.length <= 2048 &&
      input.conversationId
        ? sha(cfg.mailbox + "\n" + sender.email + "\n" + input.conversationId)
        : null,
    body:
      plain.length > 12000
        ? plain.slice(0, 12000) + "\n\n[Full text attached.]"
        : plain || "(No message text)",
    receivedAt: Number.isFinite(received)
      ? new Date(received).toISOString()
      : now(),
    priority: input.importance === "high" ? "High" : "Medium",
    files,
  };
}
export function newTicket(
  id,
  { subject, requester, priority = "Medium", assignee = "", source },
) {
  return {
    id,
    subject,
    requester,
    priority,
    assignee,
    source,
    status: "Open",
    createdAt: now(),
    updatedAt: now(),
  };
}
