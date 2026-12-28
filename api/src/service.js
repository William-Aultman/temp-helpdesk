import { randomUUID } from "node:crypto";
import {
  STATUSES,
  PRIORITIES,
  PK,
  fail,
  sha,
  now,
  required,
  email,
  oneOf,
  entity,
  unpack,
  ticketKey,
  eventKey,
  ticketEntity,
  eventEntity,
  newTicket,
  makeEvent,
  allowedRecipient,
  normalizeMail,
  textToHtml,
} from "./model.js";
import { add, replace } from "./storage.js";

const retryable = (e) => [409, 412].includes(e?.statusCode);
const wait = (attempt) =>
  new Promise((r) => setTimeout(r, 10 + Math.random() * 35 * (attempt + 1)));
const ticketOf = (row) => ({ ...unpack(row), version: row.etag });
const counter = "counter";
export function createService(store, cfg) {
  async function get(id) {
    const row = await store.get(ticketKey(id));
    if (!row) fail(404, "Ticket was not found.");
    return row;
  }
  async function allocate(build) {
    // Ticket number, counter, message, and dedupe mapping commit together.
    for (let attempt = 0; attempt < 12; attempt++) {
      const c = await store.get(counter),
        id = c ? unpack(c).next : 1001;
      const newCounter = entity(counter, "counter", { next: id + 1 });
      const { actions, result } = await build(id);
      try {
        await store.tx([
          c ? replace(newCounter, c.etag) : add(newCounter),
          ...actions,
        ]);
        return result;
      } catch (e) {
        if (!retryable(e)) throw e;
        await wait(attempt);
        if (result.dedupe) return null;
      }
    }
    fail(409, "Ticket queue is busy. Please retry.");
  }
  function assignee(value) {
    if (value === "") return "";
    return oneOf(
      value,
      cfg.agents.map((a) => a.email),
      "assignee",
    );
  }
  async function noteOrReply(id, input, actor) {
    const kind = oneOf(input.kind, ["Note", "Reply"], "message type"),
      body = required(input.body, 10000, "Message");
    if (kind === "Reply" && !cfg.allowSend)
      fail(409, "Outgoing email is disabled.");
    // Browser-generated operation ID makes retries safe if the response is lost.
    const operationId = required(input.operationId, 36, "Operation ID");
    if (!/^[0-9a-f-]{36}$/i.test(operationId))
      fail(400, "Invalid operation ID.");
    const operationKey =
      "op-" + sha(actor.email + "|" + id + "|" + operationId);
    for (let attempt = 0; attempt < 10; attempt++) {
      const prior = await store.get(operationKey);
      if (prior) {
        if (unpack(prior).hash !== sha(kind + "\n" + body))
          fail(409, "Operation ID was already used with different content.");
        return detail(id);
      }
      const row = await get(id),
        t = unpack(row);
      if (kind === "Reply" && !allowedRecipient(t.requester.email, cfg))
        fail(403, "Requester is outside the allowed email domains.");
      const ev = makeEvent(
        kind,
        actor,
        body,
        kind === "Reply" ? { sendState: "Pending", to: t.requester.email } : {},
      );
      const next = { ...t, updatedAt: now() };
      try {
        await store.tx([
          replace(ticketEntity(next), row.etag),
          add(eventEntity(id, ev)),
          add(
            entity(operationKey, "operation", {
              hash: sha(kind + "\n" + body),
            }),
          ),
        ]);
        return detail(id);
      } catch (e) {
        if (!retryable(e)) throw e;
        await wait(attempt);
      }
    }
    fail(409, "Ticket changed. Please retry.");
  }
  async function detail(id) {
    const row = await get(id);
    const events = (await store.list("kind eq 'event' and ticketId eq " + id))
      .map(unpack)
      .sort(
        (a, b) =>
          a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
      );
    return {
      ...ticketOf(row),
      events: events.map(({ lease, ...e }) => ({
        ...e,
        attachments: e.attachments.map(({ blob, ...file }) => file),
      })),
    };
  }
  const service = {
    async list() {
      return (await store.list("kind eq 'ticket'"))
        .map(ticketOf)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    detail,
    async create(input, actor) {
      const request = {
        subject: required(input.subject, 250, "Subject").replace(
          /[\r\n]+/g,
          " ",
        ),
        requester: {
          name: required(input.name, 100, "Requester name"),
          email: email(input.email),
        },
        priority: oneOf(input.priority || "Medium", PRIORITIES, "priority"),
        assignee: assignee(input.assignee || ""),
        source: "Manual",
      };
      const body = required(input.body, 10000, "Description");
      const operationId = required(input.operationId, 36, "Operation ID");
      if (!/^[0-9a-f-]{36}$/i.test(operationId))
        fail(400, "Invalid operation ID.");
      const opKey = "op-" + sha(actor.email + "|create|" + operationId),
        hash = sha(JSON.stringify({ request, body }));
      for (let i = 0; i < 10; i++) {
        const old = await store.get(opKey);
        if (old) {
          const v = unpack(old);
          if (v.hash !== hash) fail(409, "Operation ID already used.");
          return detail(v.id);
        }
        try {
          const result = await allocate(async (id) => {
            const t = newTicket(id, request);
            const e = makeEvent("Request", actor, body);
            return {
              actions: [
                add(ticketEntity(t)),
                add(eventEntity(id, e)),
                add(entity(opKey, "operation", { id, hash })),
              ],
              result: { id, dedupe: true },
            };
          });
          if (result) return detail(result.id);
        } catch (e) {
          if (!retryable(e)) throw e;
        }
        await wait(i);
      }
      fail(409, "Ticket queue is busy. Please retry.");
    },
    async patch(id, input, actor) {
      const row = await get(id),
        t = unpack(row);
      if (typeof input.version !== "string" || input.version !== row.etag)
        fail(409, "Ticket changed. Refresh it before editing.");
      const changes = {};
      if (Object.hasOwn(input, "status"))
        changes.status = oneOf(input.status, STATUSES, "status");
      if (Object.hasOwn(input, "priority"))
        changes.priority = oneOf(input.priority, PRIORITIES, "priority");
      if (Object.hasOwn(input, "assignee"))
        changes.assignee = assignee(input.assignee);
      const diff = Object.keys(changes)
        .filter((k) => changes[k] !== t[k])
        .map((k) => {
          const display = (v) =>
            k === "assignee"
              ? cfg.agents.find((a) => a.email === v)?.name || v || "Unassigned"
              : v;
          return (
            k[0].toUpperCase() +
            k.slice(1) +
            ": " +
            display(t[k]) +
            " → " +
            display(changes[k])
          );
        });
      if (!diff.length) return detail(id);
      const next = { ...t, ...changes, updatedAt: now() };
      try {
        await store.tx([
          replace(ticketEntity(next), row.etag),
          add(eventEntity(id, makeEvent("Activity", actor, diff.join("\n")))),
        ]);
      } catch (e) {
        if (retryable(e))
          fail(409, "Ticket changed. Refresh it before editing.");
        throw e;
      }
      return detail(id);
    },
    noteOrReply,
    async ingest(input) {
      const m = normalizeMail(input, cfg);
      if (m.ignored) return { ignored: true, reason: m.reason };
      const dkey = "d-" + m.dedupe,
        ckey = m.conversation ? "c-" + m.conversation : null;
      const prior = await store.get(dkey);
      if (prior) return { duplicate: true, ticketId: unpack(prior).ticketId };
      // Blobs are written prior to the Table transaction and are never public.
      const attachments = [];
      for (const f of m.files) {
        const name = m.dedupe + "/" + f.index + "-" + sha(f.bytes);
        await store.putBlob(name, f.bytes);
        // Stable opaque ID for download URLs, independent of filename.
        const h = sha(name);
        const id = [
          h.slice(0, 8),
          h.slice(8, 12),
          h.slice(12, 16),
          h.slice(16, 20),
          h.slice(20, 32),
        ].join("-");
        attachments.push({
          id,
          name: f.name,
          blob: name,
          size: f.bytes.length,
        });
      }
      const ev = makeEvent("Email", m.sender, m.body, {
        createdAt: m.receivedAt,
        attachments,
      });
      for (let i = 0; i < 12; i++) {
        const seen = await store.get(dkey);
        if (seen) return { duplicate: true, ticketId: unpack(seen).ticketId };
        let ticketRow = null;
        const match = m.subject.match(/\[GWCC-(\d{1,9})\]/i);
        if (match) {
          const candidate = await store.get(ticketKey(Number(match[1])));
          if (candidate && unpack(candidate).requester.email === m.sender.email)
            ticketRow = candidate;
        }
        const conv = ckey ? await store.get(ckey) : null;
        if (!match && conv) {
          const candidate = await store.get(ticketKey(unpack(conv).ticketId));
          if (candidate && unpack(candidate).requester.email === m.sender.email)
            ticketRow = candidate;
        }
        const dedupeRow = (id) => add(entity(dkey, "dedupe", { ticketId: id }));
        // If a subject explicitly points at another ticket, sender mismatch makes a new ticket.
        const conversationRow = (id) =>
          ckey && !conv
            ? [add(entity(ckey, "conversation", { ticketId: id }))]
            : [];
        if (ticketRow) {
          const t = unpack(ticketRow);
          const reopen = ["Waiting", "Resolved", "Closed"].includes(t.status);
          const next = {
            ...t,
            status: reopen ? "Open" : t.status,
            updatedAt: now(),
          };
          const actions = [
            replace(ticketEntity(next), ticketRow.etag),
            add(eventEntity(t.id, ev)),
            dedupeRow(t.id),
            ...conversationRow(t.id),
          ];
          if (reopen)
            actions.push(
              add(
                eventEntity(
                  t.id,
                  makeEvent(
                    "Activity",
                    { name: "Email integration", email: cfg.mailbox },
                    "Status: " + t.status + " → Open (requester replied)",
                  ),
                ),
              ),
            );
          try {
            await store.tx(actions);
            return { duplicate: false, ticketId: t.id, created: false };
          } catch (e) {
            if (!retryable(e)) throw e;
          }
        } else {
          const out = await allocate(async (id) => {
            const t = newTicket(id, {
              subject:
                m.subject.replace(/\[GWCC-\d{1,9}\]/gi, "").trim() ||
                "(No subject)",
              requester: m.sender,
              priority: m.priority,
              source: "Email",
            });
            const actions = [
              add(ticketEntity(t)),
              add(eventEntity(id, ev)),
              dedupeRow(id),
              ...conversationRow(id),
            ];
            if (cfg.autoAck && cfg.allowSend)
              actions.push(
                add(
                  eventEntity(
                    id,
                    makeEvent(
                      "Reply",
                      { name: "IT Helpdesk", email: cfg.mailbox },
                      "Your IT support request has been received. Your ticket number is GWCC-" +
                        id +
                        ". Reply to this message to add information to your ticket.",
                      { sendState: "Pending", to: m.sender.email },
                    ),
                  ),
                ),
              );
            return {
              actions,
              result: {
                ticketId: id,
                created: true,
                duplicate: false,
                dedupe: true,
              },
            };
          });
          if (out) {
            delete out.dedupe;
            return out;
          }
        }
        await wait(i);
      }
      fail(
        409,
        "Message could not be committed. Retry with the same message ID.",
      );
    },
    async reconcile(id, eventId, input, actor) {
      const ticketRow = await get(id),
        t = unpack(ticketRow),
        row = await store.get(eventKey(id, eventId));
      if (!row) fail(404, "Delivery record not found.");
      const e = unpack(row),
        outcome = oneOf(
          input.outcome,
          ["Sent", "Unconfirmed"],
          "delivery outcome",
        );
      const reason = required(input.reason, 500, "Reconciliation reason");
      if (
        e.kind !== "Reply" ||
        !["Sending", "Unconfirmed"].includes(e.sendState)
      )
        fail(
          409,
          "Only an unconfirmed or stale sending record can be reconciled.",
        );
      if (
        e.sendState === "Sending" &&
        Date.now() - Date.parse(e.claimedAt) < 15 * 60 * 1000
      )
        fail(
          409,
          "Wait at least 15 minutes and confirm the workflow is no longer running.",
        );
      const revised = {
        ...e,
        sendState: outcome,
        deliveryAt: now(),
        deliveryNote: "Manually reviewed: " + reason,
        lease: undefined,
      };
      const audit = makeEvent(
        "Activity",
        actor,
        "Reviewed delivery for outgoing message " +
          eventId +
          ": " +
          outcome +
          ". " +
          reason,
      );
      try {
        await store.tx([
          replace(ticketEntity({ ...t, updatedAt: now() }), ticketRow.etag),
          replace(eventEntity(id, revised), row.etag),
          add(eventEntity(id, audit)),
        ]);
      } catch (err) {
        if (retryable(err))
          fail(409, "Delivery changed. Refresh before reconciling.");
        throw err;
      }
      return detail(id);
    },
    async download(id, eventId, attachmentId) {
      const r = await store.get(eventKey(id, eventId));
      if (!r) fail(404, "Attachment not found.");
      const a = unpack(r).attachments.find((f) => f.id === attachmentId);
      if (!a) fail(404, "Attachment not found.");
      return { name: a.name, bytes: await store.getBlob(a.blob) };
    },
    async claim() {
      const queue = (
        await store.list("kind eq 'event' and sendState eq 'Pending'")
      ).sort((a, b) => unpack(a).createdAt.localeCompare(unpack(b).createdAt));
      for (const row of queue) {
        const ev = unpack(row),
          t = unpack(await get(row.ticketId));
        // Recheck at delivery time in case settings have changed.
        if (ev.to !== t.requester.email || !allowedRecipient(ev.to, cfg)) {
          try {
            await store.tx([
              replace(
                eventEntity(t.id, {
                  ...ev,
                  sendState: "Unconfirmed",
                  deliveryAt: now(),
                  deliveryNote: "Recipient no longer allowed. No mail sent.",
                }),
                row.etag,
              ),
            ]);
          } catch (e) {
            if (!retryable(e)) throw e;
          }
          continue;
        }
        const lease = randomUUID(),
          sending = { ...ev, sendState: "Sending", lease, claimedAt: now() };
        try {
          await store.tx([replace(eventEntity(t.id, sending), row.etag)]);
          return {
            job: {
              ticketId: t.id,
              eventId: ev.id,
              lease,
              to: ev.to,
              subject: "[GWCC-" + t.id + "] " + t.subject,
              bodyHtml: textToHtml(ev.body),
              mailbox: cfg.mailbox,
            },
          };
        } catch (e) {
          if (!retryable(e)) throw e;
        }
      }
      return { job: null };
    },
    async complete(input) {
      const id = input.ticketId,
        row = await store.get(eventKey(id, input.eventId));
      if (!row) fail(404, "Delivery record not found.");
      const ev = unpack(row),
        outcome = oneOf(
          input.outcome,
          ["Sent", "Unconfirmed"],
          "delivery outcome",
        );
      if (!ev.lease || ev.lease !== input.lease)
        fail(409, "Delivery claim is no longer current.");
      if (ev.sendState === outcome) return { ok: true };
      if (ev.sendState !== "Sending") fail(409, "Delivery already finalized.");
      try {
        await store.tx([
          replace(
            eventEntity(id, { ...ev, sendState: outcome, deliveryAt: now() }),
            row.etag,
          ),
        ]);
      } catch (e) {
        if (retryable(e)) fail(409, "Delivery changed. Retry completion.");
        throw e;
      }
      return { ok: true };
    },
  };
  return service;
}
