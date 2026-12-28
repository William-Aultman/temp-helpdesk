import { app } from "@azure/functions";
import { makeHandler } from "./http.js";
const handle = makeHandler();
app.http("helpdesk", {
  methods: ["GET", "POST", "PATCH"],
  authLevel: "anonymous",
  route: "{*path}",
  handler: (request, context) =>
    handle(request, (...args) => context.warn(...args)),
});
