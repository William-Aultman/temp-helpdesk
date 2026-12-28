import { test } from "node:test";
import assert from "node:assert/strict";
import { config, allowedRecipient } from "../src/model.js";

const env = {
  HELPDESK_AGENTS_JSON: JSON.stringify([
    { email: "tech@example.org", name: "Test Technician" },
  ]),
};

test("Service desk mailbox is the default; staging can override it", () => {
  const live = config(env);
  assert.equal(live.mailbox, "servicedesk@gwcc.com");
  assert.equal(allowedRecipient("servicedesk@gwcc.com", live), false);
  assert.equal(live.allowIngest, false);
  assert.equal(live.allowSend, false);
  const staging = config({ ...env, HELPDESK_MAILBOX: "helpdesk@example.org" });
  assert.equal(staging.mailbox, "helpdesk@example.org");
});
