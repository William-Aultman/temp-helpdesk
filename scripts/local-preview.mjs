/* Local emulator ONLY. Never deploy this script as a web server. */
import http from "node:http";
import net from "node:net";
import { spawn } from "node:child_process";
import { readFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join, resolve, extname, relative, isAbsolute } from "node:path";
import { randomBytes } from "node:crypto";
import { makeStorage } from "../api/src/storage.js";
import { makeHandler } from "../api/src/http.js";
const root = fileURLToPath(new URL("../", import.meta.url)),
  dist = join(root, "dist"),
  data = join(root, ".azurite");
await readFile(join(dist, "index.html")).catch(() => {
  throw new Error("Run npm run build first.");
});
await mkdir(data, { recursive: true });
const port = 4280,
  origin = "http://127.0.0.1:" + port;
const agent = { email: "tech@example.org", name: "Local Technician" },
  agents = [agent, { email: "jordan@example.org", name: "Jordan Lee" }];
const principal = Buffer.from(
  JSON.stringify({
    identityProvider: "aad",
    userId: "local-preview",
    userDetails: agent.email,
    userRoles: ["authenticated", "helpdesk"],
  }),
).toString("base64");
const key = randomBytes(32).toString("base64");
const mailKey = randomBytes(32).toString("hex");
const freePort = () =>
  new Promise((r, j) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => r(p));
    });
    s.on("error", j);
  });
const blob = await freePort(),
  queue = await freePort(),
  table = await freePort();
const cfg = {
  HELPDESK_AGENTS_JSON: JSON.stringify(agents),
  HELPDESK_MAILBOX: "helpdesk@example.org",
  ALLOWED_SENDER_DOMAINS: "example.org",
  APP_ORIGIN: origin,
  MAIL_INGEST_KEY: mailKey,
  ALLOW_MAIL_INGEST: "true",
  ALLOW_MAIL_SEND: "true",
  AUTO_ACK: "true",
  HELPDESK_STORAGE_CONNECTION_STRING:
    "DefaultEndpointsProtocol=http;AccountName=helpdeskdev;AccountKey=" +
    key +
    ";BlobEndpoint=http://127.0.0.1:" +
    blob +
    "/helpdeskdev;QueueEndpoint=http://127.0.0.1:" +
    queue +
    "/helpdeskdev;TableEndpoint=http://127.0.0.1:" +
    table +
    "/helpdeskdev",
};
const az = spawn(
  process.execPath,
  [
    join(root, "api/node_modules/azurite/dist/src/azurite.js"),
    "--silent",
    "--skipApiVersionCheck",
    "--location",
    data,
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
let server;
const shutdown = () => {
  server?.close();
  az.kill();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
try {
  const check = (p) =>
    new Promise((r, j) => {
      const s = net.connect(p, "127.0.0.1");
      s.on("connect", () => {
        s.end();
        r();
      });
      s.on("error", j);
    });
  let ok = false;
  for (let i = 0; i < 100; i++) {
    try {
      await check(table);
      await check(blob);
      ok = true;
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 80));
    }
  }
  if (!ok) throw new Error("Azurite did not start. Check npm ci --prefix api.");
  const store = makeStorage(cfg);
  await store.setup();
  const h = makeHandler(cfg, () => store);
  const contentTypes = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".woff2": "font/woff2",
  };
  server = http.createServer(async (req, res) => {
    try {
      if (req.headers.host !== "127.0.0.1:" + port) {
        res.writeHead(403);
        return res.end("Use " + origin);
      }
      const url = new URL(req.url, origin);
      if (url.pathname.startsWith("/api/")) {
        const headers = new Headers(
          Object.entries(req.headers).filter(
            ([k, v]) => typeof v === "string" && k !== "x-ms-client-principal",
          ),
        );
        headers.set("x-ms-client-principal", principal);
        let size = 0;
        const chunks = [];
        for await (const c of req) {
          size += c.length;
          if (size > 13 * 1024 * 1024) {
            res.writeHead(413);
            return res.end("Request too large");
          }
          chunks.push(c);
        }
        const input = new Request(url, {
          method: req.method,
          headers,
          ...(!["GET", "HEAD"].includes(req.method)
            ? { body: Buffer.concat(chunks) }
            : {}),
        });
        const out = await h(input, (...msg) => console.error(...msg));
        if (url.pathname === "/api/session" && out.status === 200)
          out.jsonBody.localPreview = true;
        res.writeHead(out.status, {
          ...out.headers,
          ...(out.jsonBody
            ? { "Content-Type": "application/json; charset=utf-8" }
            : {}),
        });
        return res.end(out.jsonBody ? JSON.stringify(out.jsonBody) : out.body);
      }
      if (req.method !== "GET") {
        res.writeHead(405);
        return res.end();
      }
      const filename =
        url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      const full = resolve(dist, filename);
      if (
        relative(dist, full).startsWith("..") ||
        isAbsolute(relative(dist, full)) ||
        !contentTypes[extname(full)]
      ) {
        res.writeHead(404);
        return res.end();
      }
      const bytes = await readFile(full);
      res.writeHead(200, {
        "Content-Type": contentTypes[extname(full)],
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      });
      res.end(bytes);
    } catch {
      res.writeHead(404);
      res.end("Not found");
    }
  });
  server.on("error", (e) => {
    console.error(e.message);
    shutdown();
    process.exitCode = 1;
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(
      "\nLOCAL EMULATOR ONLY — no cloud or mail connection.\nOpen " +
        origin +
        "\nLocal sample mail key (temporary): " +
        mailKey +
        "\nUse X-Helpdesk-Mailbox: helpdesk@example.org.\nLocal data persists under .azurite/; press Ctrl+C to stop.\n",
    );
  });
} catch (e) {
  shutdown();
  throw e;
}
