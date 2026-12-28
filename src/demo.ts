import {
  type Session,
  type Detail,
  type Ticket,
  type Event,
  type CreateForm,
  type Patch,
  type Message,
  type Incoming,
  ApiError,
  randomId,
  ticketNumber,
} from "./types";
export const demoSession: Session = {
  user: { name: "Demo Technician", email: "technician@example.org" },
  agents: [
    { name: "Demo Technician", email: "technician@example.org" },
    { name: "Jordan Lee", email: "jordan@example.org" },
    { name: "Maya Patel", email: "maya@example.org" },
    { name: "Chris Evans", email: "chris@example.org" },
  ],
  mailbox: "servicedesk@gwcc.com",
  canSend: true,
};
const sample = [
  [
    "Unable to connect to VPN",
    "Sarah Mitchell",
    "FortiClient times out after I approve the MFA prompt. I’m working from home today. Can you help?",
    "High",
    "Open",
    "",
    3,
  ],
  [
    "Conference room display not working",
    "David Chen",
    "Room A201 shows no signal over HDMI. Our meeting begins at 2 PM.",
    "High",
    "In progress",
    "jordan@example.org",
    12,
  ],
  [
    "New employee account setup",
    "Emily Carter",
    "Please set up an account and laptop for the incoming events coordinator.",
    "Medium",
    "Waiting",
    "technician@example.org",
    26,
  ],
  [
    "Outlook repeatedly asking for sign-in",
    "Marcus Reed",
    "Outlook prompts me to sign in every few minutes, even after restarting.",
    "Medium",
    "Open",
    "maya@example.org",
    42,
  ],
  [
    "Printer offline in Building B",
    "Jessica Hall",
    "The copier by reception appears offline for everyone.",
    "Low",
    "In progress",
    "technician@example.org",
    65,
  ],
  [
    "Access to shared finance drive",
    "Daniel Kim",
    "Could you check my access to the monthly reports folder?",
    "Medium",
    "Resolved",
    "chris@example.org",
    105,
  ],
  [
    "Laptop docking station replacement",
    "Olivia Brooks",
    "The USB ports on my docking station have stopped responding.",
    "Low",
    "Open",
    "",
    180,
  ],
  [
    "Teams audio cutting out",
    "Evan Ross",
    "My headset cuts out during Teams calls.",
    "Medium",
    "Waiting",
    "jordan@example.org",
    245,
  ],
  [
    "Guest Wi-Fi access for exhibitors",
    "Nina Bell",
    "How can exhibitors connect to the guest network in Hall C?",
    "Low",
    "Resolved",
    "maya@example.org",
    320,
  ],
  [
    "Update email distribution list",
    "Alex Diaz",
    "Please add our new coordinator to the events distribution list.",
    "Medium",
    "In progress",
    "technician@example.org",
    490,
  ],
  [
    "Badge reader at staff entrance",
    "Liam Park",
    "The reader flashes red for all staff badges.",
    "Critical",
    "Open",
    "",
    1500,
  ],
  [
    "Register new Authenticator phone",
    "Mia Young",
    "I have a new phone and need to register it for MFA.",
    "Medium",
    "Closed",
    "chris@example.org",
    2800,
  ],
] as const;
const seed = (): Detail[] =>
  sample.map(([subject, name, body, priority, status, assignee, mins], i) => {
    const requester = {
        name,
        email: name.toLowerCase().replace(" ", ".") + "@example.org",
      },
      createdAt = new Date(Date.now() - (mins + 30) * 60000).toISOString(),
      updatedAt = new Date(Date.now() - mins * 60000).toISOString();
    const events: Event[] = [
      {
        id: randomId(),
        kind: "Email",
        actor: requester,
        body,
        createdAt,
        attachments:
          i === 0
            ? [
                {
                  id: randomId(),
                  name: "vpn-error.txt",
                  size: 73,
                  content:
                    "Sample diagnostic: VPN connection timeout. No real endpoint data.",
                },
              ]
            : [],
      },
    ];
    if (i === 0)
      events.push({
        id: randomId(),
        kind: "Note",
        actor: demoSession.user,
        body: "Check the VPN connection logs and confirm the MFA response before troubleshooting the device.",
        createdAt: updatedAt,
        attachments: [],
      });
    if (status === "Waiting" || status === "Resolved" || status === "Closed")
      events.push({
        id: randomId(),
        kind: "Reply",
        actor: demoSession.user,
        body:
          status === "Waiting"
            ? "Could you send the device or account details so we can follow up?"
            : "This request is complete. Please reply if you need anything else.",
        createdAt: updatedAt,
        sendState: "Sent",
        attachments: [],
      });
    return {
      id: 1048 - i,
      subject,
      requester,
      priority,
      status,
      assignee,
      source: "Email",
      createdAt,
      updatedAt,
      version: randomId(),
      events,
    };
  });
type State = {
  tickets: Detail[];
  seen: Record<string, number>;
  ops: Record<string, number>;
};
const KEY = "gwcca-helpdesk-demo-v2";
function newState(): State {
  return { tickets: seed(), seen: {}, ops: {} };
}
let mem: State;
if (__DEMO__)
  try {
    mem = JSON.parse(localStorage.getItem(KEY) || "null") || newState();
    if (!Array.isArray(mem.tickets) || !mem.seen || !mem.ops) mem = newState();
  } catch {
    mem = newState();
  }
function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(mem));
  } catch {
    /* in-memory demo remains functional */
  }
}
function lookup(id: number) {
  const t = mem.tickets.find((t) => t.id === id);
  if (!t) throw new ApiError(404, "Ticket not found.");
  return t;
}
function summary(t: Detail): Ticket {
  const { events, ...row } = t;
  return row;
}
function event(
  t: Detail,
  kind: Event["kind"],
  body: string,
  actor = demoSession.user,
  extra: Partial<Event> = {},
) {
  t.events.push({
    id: randomId(),
    kind,
    body,
    actor,
    createdAt: new Date().toISOString(),
    attachments: [],
    ...extra,
  });
  t.updatedAt = new Date().toISOString();
  t.version = randomId();
  persist();
}
function create(form: CreateForm, source: Ticket["source"] = "Manual") {
  const createdAt = new Date().toISOString(),
    id = Math.max(1000, ...mem.tickets.map((t) => t.id)) + 1;
  const requester = { name: form.name, email: form.email.toLowerCase() },
    t: Detail = {
      id,
      subject: form.subject,
      requester,
      priority: form.priority,
      assignee: form.assignee,
      status: "Open",
      source,
      version: randomId(),
      createdAt,
      updatedAt: createdAt,
      events: [],
    };
  mem.tickets.unshift(t);
  event(
    t,
    source === "Manual" ? "Request" : "Email",
    form.body,
    source === "Manual" ? demoSession.user : requester,
  );
  return t;
}
export const demoApi = {
  async session() {
    return demoSession;
  },
  async list() {
    return mem.tickets.map(summary);
  },
  async detail(id: number) {
    return structuredClone(lookup(id));
  },
  async create(form: CreateForm) {
    if (mem.ops[form.operationId])
      return structuredClone(lookup(mem.ops[form.operationId]));
    const t = create(form);
    mem.ops[form.operationId] = t.id;
    persist();
    return structuredClone(t);
  },
  async patch(id: number, patch: Patch) {
    const t = lookup(id);
    if (t.version !== patch.version)
      throw new ApiError(409, "Ticket changed. Refresh to continue.");
    const { version, ...fields } = patch;
    const changes = Object.entries(fields)
      .filter(([key, v]) => t[key as keyof Ticket] !== v)
      .map(([k, v]) => {
        const before = t[k as keyof Ticket];
        const display = (s: unknown) =>
          k === "assignee"
            ? demoSession.agents.find((a) => a.email === s)?.name ||
              "Unassigned"
            : s;
        return (
          k.charAt(0).toUpperCase() +
          k.slice(1) +
          ": " +
          display(before) +
          " → " +
          display(v)
        );
      });
    Object.assign(t, fields);
    if (changes.length) event(t, "Activity", changes.join("\n"));
    return structuredClone(t);
  },
  async message(id: number, m: Message) {
    const t = lookup(id);
    if (!mem.ops[m.operationId]) {
      event(
        t,
        m.kind,
        m.body,
        demoSession.user,
        m.kind === "Reply"
          ? { sendState: "Sent", deliveryAt: new Date().toISOString() }
          : {},
      );
      mem.ops[m.operationId] = id;
      persist();
    }
    return structuredClone(t);
  },
  async reconcile(
    id: number,
    _eventId: string,
    _outcome: "Sent" | "Unconfirmed",
    _reason: string,
  ) {
    return structuredClone(lookup(id));
  },
  async download(id: number, eventId: string, fileId: string) {
    const f = lookup(id)
      .events.find((e) => e.id === eventId)
      ?.attachments.find((a) => a.id === fileId);
    if (!f) throw new Error("File is unavailable.");
    const url = URL.createObjectURL(new Blob([f.content || "Sample file"]));
    const a = document.createElement("a");
    a.href = url;
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  async ingest(m: Incoming) {
    const sender = m.from.toLowerCase();
    if (Object.hasOwn(mem.seen, m.internetMessageId))
      return {
        duplicate: true,
        ticketId: mem.seen[m.internetMessageId],
        created: false,
      };
    const marker = m.subject.match(/\[GWCC-(\d+)\]/i),
      found = marker
        ? mem.tickets.find(
            (t) => t.id === Number(marker[1]) && t.requester.email === sender,
          )
        : undefined;
    const t =
      found ||
      create(
        {
          name: sender.split("@")[0],
          email: sender,
          subject:
            m.subject.replace(/\[GWCC-\d+\]/gi, "").trim() || "(No subject)",
          body: m.body,
          priority: "Medium",
          assignee: "",
          operationId: randomId(),
        },
        "Email",
      );
    if (found) {
      event(found, "Email", m.body, found.requester);
      if (["Waiting", "Resolved", "Closed"].includes(found.status)) {
        const before = found.status;
        found.status = "Open";
        event(
          found,
          "Activity",
          "Status: " + before + " → Open (requester replied)",
        );
      }
    } else
      event(
        t,
        "Reply",
        "Your request has been received. Your ticket number is " +
          ticketNumber(t.id) +
          ".",
        demoSession.user,
        { sendState: "Sent" },
      );
    mem.seen[m.internetMessageId] = t.id;
    persist();
    return { duplicate: false, ticketId: t.id, created: !found };
  },
  reset() {
    mem = newState();
    persist();
  },
};
