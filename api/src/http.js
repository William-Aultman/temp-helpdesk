import {
  config,
  parsePrincipal,
  MAX_REQUEST,
  fail,
  HttpError,
  headerMatches,
  integerId,
  uuid,
  safeName,
} from "./model.js";
import { makeStorage } from "./storage.js";
import { createService } from "./service.js";

const baseHeaders = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};
const response = (status, value) => ({
  status,
  headers: baseHeaders,
  jsonBody: value,
});
async function body(request, limit = 128 * 1024) {
  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  )
    fail(415, "Use application/json.");
  if (Number(request.headers.get("content-length")) > limit)
    fail(413, "Request is too large.");
  const data = await request.arrayBuffer();
  if (data.byteLength > limit) fail(413, "Request is too large.");
  let v;
  try {
    v = JSON.parse(Buffer.from(data).toString("utf8"));
  } catch {
    fail(400, "Invalid JSON.");
  }
  if (!v || typeof v !== "object" || Array.isArray(v))
    fail(400, "Expected a JSON object.");
  return v;
}
export function makeHandler(
  env = process.env,
  storeFactory = () => makeStorage(env),
) {
  let store;
  return async (request, log = () => {}) => {
    try {
      const cfg = config(env);
      const path = new URL(request.url).pathname
        .replace(/^\/api(?=\/)/, "")
        .replace(/\/$/, "");
      const method = request.method.toUpperCase();
      if (path.startsWith("/mail/")) {
        if (
          method !== "POST" ||
          !headerMatches(
            request.headers.get("x-helpdesk-mail-key"),
            cfg.mailKey,
          )
        )
          fail(401, "Unauthorized mail request.");
        if (
          request.headers.get("x-helpdesk-mailbox")?.toLowerCase() !==
          cfg.mailbox
        )
          fail(403, "Wrong mailbox configuration.");
        if (path === "/mail/ingest" && !cfg.allowIngest)
          fail(503, "Mail ingestion is disabled.");
        if (path === "/mail/claim" && !cfg.allowSend)
          fail(503, "Outgoing email is disabled.");
        const service = createService((store ??= storeFactory()), cfg);
        if (path === "/mail/ingest")
          return response(
            200,
            await service.ingest(await body(request, MAX_REQUEST)),
          );
        if (path === "/mail/claim") return response(200, await service.claim());
        if (path === "/mail/complete") {
          const b = await body(request);
          return response(
            200,
            await service.complete({
              ticketId: integerId(b.ticketId),
              eventId: uuid(b.eventId),
              lease: uuid(b.lease),
              outcome: b.outcome,
            }),
          );
        }
        fail(404, "Not found.");
      }
      const actor = parsePrincipal(
        request.headers.get("x-ms-client-principal"),
        cfg,
      );
      if (!["GET", "HEAD"].includes(method)) {
        if (
          !cfg.origin ||
          request.headers.get("origin") !== cfg.origin ||
          request.headers.get("x-helpdesk-request") !== "1"
        )
          fail(403, "Request origin could not be verified.");
      }
      if (path === "/session" && method === "GET")
        return response(200, {
          user: { email: actor.email, name: actor.name },
          agents: cfg.agents,
          mailbox: cfg.mailbox,
          canSend: cfg.allowSend,
        });
      const service = createService((store ??= storeFactory()), cfg);
      if (path === "/tickets" && method === "GET")
        return response(200, { tickets: await service.list() });
      if (path === "/tickets" && method === "POST")
        return response(201, await service.create(await body(request), actor));
      let m = path.match(/^\/tickets\/(\d{1,9})(?:\/(events))?$/);
      if (m) {
        const id = integerId(m[1]);
        if (!m[2] && method === "GET")
          return response(200, await service.detail(id));
        if (!m[2] && method === "PATCH")
          return response(
            200,
            await service.patch(id, await body(request), actor),
          );
        if (m[2] && method === "POST")
          return response(
            200,
            await service.noteOrReply(id, await body(request), actor),
          );
      }
      m = path.match(
        /^\/tickets\/(\d{1,9})\/events\/([a-f0-9-]+)\/reconcile$/i,
      );
      if (m && method === "POST")
        return response(
          200,
          await service.reconcile(
            integerId(m[1]),
            uuid(m[2]),
            await body(request),
            actor,
          ),
        );
      m = path.match(
        /^\/tickets\/(\d{1,9})\/events\/([a-f0-9-]+)\/files\/([a-f0-9-]+)$/i,
      );
      if (m && method === "GET") {
        const f = await service.download(
          integerId(m[1]),
          uuid(m[2]),
          uuid(m[3]),
        );
        const filename = safeName(f.name);
        return {
          status: 200,
          headers: {
            ...baseHeaders,
            "Content-Type": "application/octet-stream",
            "Content-Disposition":
              "attachment; filename*=UTF-8''" +
              encodeURIComponent(filename).replace(
                /['()*]/g,
                (c) => "%" + c.charCodeAt(0).toString(16),
              ),
            "Content-Security-Policy": "default-src 'none'; sandbox",
          },
          body: f.bytes,
        };
      }
      fail(404, "Not found.");
    } catch (e) {
      if (e instanceof HttpError)
        return response(e.status, { error: e.message });
      // Never log request bodies, tokens, full URLs, raw storage exceptions or ticket content.
      log(
        "Helpdesk operation failed",
        String(e?.name || "Error"),
        Number(e?.statusCode) || 0,
      );
      return response(503, {
        error: "Helpdesk service temporarily unavailable. Retry shortly.",
      });
    }
  };
}
