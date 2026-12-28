import React, { useEffect, useMemo, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Headset,
  LayoutDashboard,
  Inbox,
  UserRound,
  UserRoundMinus,
  CheckCircle2,
  Clock3,
  Loader,
  Plus,
  Search,
  SlidersHorizontal,
  ArrowDownUp,
  ChevronRight,
  ArrowLeft,
  Lock,
  Mail,
  Menu,
  X,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  Minus,
  ChevronsUp,
  Paperclip,
  RefreshCw,
  Send,
  MessageSquare,
  LogOut,
  AlertCircle,
  Check,
  FileText,
  PanelLeftClose,
} from "lucide-react";
import { api } from "./api";
import { demoApi } from "./demo";
import {
  STATUSES,
  PRIORITIES,
  randomId,
  ticketNumber,
  ApiError,
  type Ticket,
  type Detail,
  type Person,
  type Session,
  type Event,
  type Status,
  type Priority,
  type CreateForm,
  type Patch,
  type Incoming,
} from "./types";
import "./style.css";

const VIEWS = [
  "Overview",
  "All tickets",
  "My tickets",
  "Unassigned",
  "Resolved",
] as const;
const route = () => location.hash.slice(1) || "/";
const setRoute = (r: string) => {
  location.hash = r;
  window.scrollTo({ top: 0 });
};
const initials = (n: string) =>
  n
    .trim()
    .split(/\s+/)
    .map((s) => s[0]?.toUpperCase())
    .slice(0, 2)
    .join("") || "?";
const ago = (value: string) => {
  const m = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 60000));
  return m < 1
    ? "Just now"
    : m < 60
      ? m + "m ago"
      : m < 1440
        ? Math.floor(m / 60) + "h ago"
        : Math.floor(m / 1440) + "d ago";
};
const fullDate = (value: string) =>
  new Date(value).toLocaleString([], {
    dateStyle: "medium",
    timeStyle: "short",
  });
const priorityIcon = [ArrowDown, Minus, ArrowUp, ChevronsUp];
function Avatar({ name, small = false }: { name: string; small?: boolean }) {
  return (
    <span aria-hidden className={"avatar " + (small ? "avatar-small" : "")}>
      {initials(name)}
    </span>
  );
}
function StatusBadge({ status }: { status: Status }) {
  return (
    <span className={"status-badge state-" + STATUSES.indexOf(status)}>
      <i />
      {status}
    </span>
  );
}
function PriorityBadge({ priority }: { priority: Priority }) {
  let i = PRIORITIES.indexOf(priority),
    Icon = priorityIcon[i];
  return (
    <span className={"priority priority-" + i}>
      <Icon size={16} />
      {priority}
    </span>
  );
}
function Select({
  label,
  value,
  options,
  change,
  disabled = false,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  change: (s: string) => void;
  disabled?: boolean;
}) {
  return (
    <label className="control">
      {label}
      <select
        disabled={disabled}
        value={value}
        onChange={(e) => change(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
const opts = (xs: readonly string[]) => xs.map((x) => ({ label: x, value: x }));
const assignees = (agents: Person[]) => [
  { value: "", label: "Unassigned" },
  ...agents.map((a) => ({ value: a.email, label: a.name })),
];
function ErrorBox({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div role="alert" className="errorbox">
      <AlertCircle />
      <span>{message}</span>
      {retry && (
        <button className="outlineBtn" onClick={retry}>
          Retry
        </button>
      )}
    </div>
  );
}
function SignIn({ error, loading }: { error: string; loading: boolean }) {
  return (
    <div className="signin">
      <div className="panel sign-card">
        <span className="logo">
          <Headset />
        </span>
        <h1>GWCCA IT Helpdesk</h1>
        <p>
          Sign in with your GWCCA work account to access the technician
          workspace.
        </p>
        {loading ? (
          <p className="flex items-center gap-2">
            <Loader className="spin" /> Checking access…
          </p>
        ) : (
          <>
            {error && <ErrorBox message={error} />}
            <a
              className="primary"
              href="/.auth/login/aad?post_login_redirect_uri=/"
            >
              Sign in with Microsoft
            </a>
            <a
              className="muted text-sm"
              href="/.auth/logout?post_logout_redirect_uri=/"
            >
              Sign out or switch account
            </a>
          </>
        )}
      </div>
    </div>
  );
}

function NewTicket({
  agents,
  onCreate,
  onCancel,
  busy,
  error,
}: {
  agents: Person[];
  onCreate: (f: CreateForm) => void;
  onCancel: () => void;
  busy: boolean;
  error: string;
}) {
  const op = useRef(randomId());
  return (
    <section className="panel form-panel">
      <div className="section-head">
        <h2>New ticket</h2>
        <p>Record a phone, walk-up, or other support request.</p>
      </div>
      {error && <ErrorBox message={error} />}
      <form
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget),
            str = (k: string) => String(f.get(k) || "").trim();
          onCreate({
            name: str("name"),
            email: str("email"),
            subject: str("subject"),
            body: str("body"),
            priority: str("priority") as Priority,
            assignee: str("assignee"),
            operationId: op.current,
          });
        }}
      >
        <div className="grid md:grid-cols-2 gap-4">
          <label className="control">
            Requester name
            <input
              name="name"
              required
              maxLength={100}
              placeholder="Full name"
            />
          </label>
          <label className="control">
            Requester email
            <input
              name="email"
              type="email"
              required
              maxLength={254}
              placeholder="employee@gwcc.com"
            />
          </label>
        </div>
        <label className="control">
          Subject
          <input
            name="subject"
            required
            maxLength={250}
            placeholder="Brief summary of the issue"
          />
        </label>
        <label className="control">
          Description
          <textarea
            required
            rows={6}
            maxLength={10000}
            name="body"
            placeholder="Describe the issue and any troubleshooting already completed"
          />
        </label>
        <div className="grid md:grid-cols-2 gap-4">
          <label className="control">
            Priority
            <select name="priority" defaultValue="Medium">
              {PRIORITIES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="control">
            Assigned to
            <select name="assignee">
              {assignees(agents).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex gap-3 justify-end">
          <button
            type="button"
            disabled={busy}
            className="outlineBtn"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? <Loader className="spin" /> : <Plus />}Create ticket
          </button>
        </div>
      </form>
    </section>
  );
}
function IncomingDialog({
  close,
  refresh,
}: {
  close: () => void;
  refresh: (id: number) => void;
}) {
  const [from, F] = useState("employee@example.org"),
    [subject, S] = useState("Unable to access shared folder"),
    [body, B] = useState(
      "Could someone help me restore access to the shared events folder?",
    ),
    [msgId, I] = useState("<" + randomId() + "@demo.example.org>"),
    [result, R] = useState(""),
    [ticket, T] = useState(0),
    [busy, Busy] = useState(false);
  async function simulate() {
    Busy(true);
    try {
      const r = await demoApi.ingest({
        from,
        subject,
        body,
        internetMessageId: msgId,
      });
      T(r.ticketId);
      R(
        r.duplicate
          ? "Duplicate detected — no new message or ticket."
          : r.created
            ? "New ticket created."
            : "Reply added to the existing ticket.",
      );
    } catch (e) {
      R(String(e));
    } finally {
      Busy(false);
    }
  }
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Simulate incoming email"
        className="panel dialog"
      >
        <div className="flex justify-between items-start gap-4">
          <div>
            <h2>Simulate incoming email</h2>
            <p className="muted mt-1">
              To: servicedesk@gwcc.com · Local preview only
            </p>
          </div>
          <button className="iconbtn" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        <form
          className="grid gap-4 mt-5"
          onSubmit={(e) => {
            e.preventDefault();
            void simulate();
          }}
        >
          <label className="control">
            From
            <input
              required
              type="email"
              value={from}
              onChange={(e) => F(e.target.value)}
            />
          </label>
          <label className="control">
            Subject
            <input
              required
              value={subject}
              onChange={(e) => S(e.target.value)}
            />
          </label>
          <label className="control">
            Message
            <textarea
              required
              rows={4}
              value={body}
              onChange={(e) => B(e.target.value)}
            />
          </label>
          <label className="control">
            Internet message ID
            <input required value={msgId} onChange={(e) => I(e.target.value)} />
            <span className="muted font-normal text-xs">
              Send twice with the same ID to test deduplication. Use [GWCC-1048]
              in a subject with the original requester to test threading.
            </span>
          </label>
          <div className="flex flex-wrap gap-2 justify-end">
            <button
              type="button"
              className="outlineBtn"
              onClick={() => {
                I("<" + randomId() + "@demo.example.org>");
                R("");
                T(0);
              }}
            >
              New message ID
            </button>
            <button className="primary" disabled={busy}>
              <Mail />
              Receive email
            </button>
          </div>
        </form>
        {result && (
          <div className="result">
            <CheckCircle2 />
            <span>{result}</span>
            {ticket > 0 && (
              <button onClick={() => refresh(ticket)} className="text-link">
                {ticketNumber(ticket)}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
function EventCard({
  e,
  id,
  onReconcile,
}: {
  e: Event;
  id: number;
  onReconcile: (
    id: string,
    outcome: "Sent" | "Unconfirmed",
    reason: string,
  ) => void;
}) {
  const [err, E] = useState("");
  const isActivity = e.kind === "Activity";
  if (isActivity)
    return (
      <div className="activity">
        <span className="activity-dot">
          <Clock3 size={14} />
        </span>
        <div className="min-w-0">
          <div className="text-sm">
            <b>{e.actor.name}</b>{" "}
            <span className="muted">updated the ticket</span>
          </div>
          <p className="whitespace-pre-wrap text-sm muted">{e.body}</p>
        </div>
        <time>{fullDate(e.createdAt)}</time>
      </div>
    );
  return (
    <article className={"event-card " + (e.kind === "Note" ? "note-card" : "")}>
      <div className="flex gap-3 items-start">
        <Avatar name={e.actor.name} />
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <b>{e.actor.name}</b>
            <span
              className={"event-kind " + (e.kind === "Note" ? "note-kind" : "")}
            >
              {e.kind === "Note" ? (
                <Lock size={13} />
              ) : e.kind === "Reply" ? (
                <Send size={13} />
              ) : (
                <Mail size={13} />
              )}{" "}
              {e.kind === "Note"
                ? "Internal note"
                : e.kind === "Reply"
                  ? "Outgoing email"
                  : e.kind === "Request"
                    ? "Manual request"
                    : "Incoming email"}
            </span>
          </div>
          <p className="muted text-xs mt-1">{e.actor.email}</p>
        </div>
        <time>{fullDate(e.createdAt)}</time>
      </div>
      <p className="event-body">{e.body}</p>
      {e.sendState && (
        <div className={"delivery delivery-" + e.sendState.toLowerCase()}>
          {e.sendState === "Sent" ? (
            <Check size={13} />
          ) : e.sendState === "Unconfirmed" ? (
            <AlertCircle size={13} />
          ) : (
            <Clock3 size={13} />
          )}{" "}
          {__DEMO__ ? "Simulated · " : ""}
          {e.sendState === "Sent"
            ? "Sent"
            : e.sendState === "Unconfirmed"
              ? "Delivery unconfirmed"
              : e.sendState === "Sending"
                ? "Sending — check delivery if this persists"
                : "Queued to send"}
          {e.deliveryAt && " · " + fullDate(e.deliveryAt)}
          {e.deliveryNote && " · " + e.deliveryNote}
        </div>
      )}
      {!__DEMO__ &&
        e.kind === "Reply" &&
        (e.sendState === "Unconfirmed" ||
          (e.sendState === "Sending" &&
            e.claimedAt &&
            Date.now() - Date.parse(e.claimedAt) > 15 * 60 * 1000)) && (
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              className="text-link text-xs"
              onClick={() => {
                const reason = prompt(
                  "Confirm the Logic App run has finished and you reviewed Sent Items. Enter the evidence that this email was sent.",
                );
                if (reason?.trim())
                  onReconcile(e.id, "Sent", reason.trim().slice(0, 500));
              }}
            >
              Mark sent after review
            </button>
            {e.sendState === "Sending" && (
              <button
                className="text-link text-xs"
                onClick={() => {
                  const reason = prompt(
                    "Confirm the workflow has stopped. Enter the reason delivery remains unconfirmed.",
                  );
                  if (reason?.trim())
                    onReconcile(
                      e.id,
                      "Unconfirmed",
                      reason.trim().slice(0, 500),
                    );
                }}
              >
                Mark unconfirmed
              </button>
            )}
          </div>
        )}
      {e.attachments.length > 0 && (
        <div className="attachment-list">
          {e.attachments.map((f) => (
            <button
              key={f.id}
              className="file-chip"
              title="Download attachment. Inspect untrusted files safely."
              onClick={() => {
                E("");
                api.download(id, e.id, f.id).catch((x) => E(x.message));
              }}
            >
              <Paperclip size={16} />
              <span>
                {f.name}
                <small>{Math.max(1, Math.ceil(f.size / 1024))} KB</small>
              </span>
            </button>
          ))}
        </div>
      )}
      {err && <ErrorBox message={err} />}
    </article>
  );
}
function TicketDetail({
  ticket,
  session,
  busy,
  error,
  onPatch,
  onMessage,
  onReconcile,
  onRefresh,
  onBack,
}: {
  ticket: Detail;
  session: Session;
  busy: boolean;
  error: string;
  onPatch: (p: Patch) => void;
  onMessage: (
    kind: "Note" | "Reply",
    body: string,
    op: string,
  ) => Promise<boolean>;
  onReconcile: (
    id: string,
    outcome: "Sent" | "Unconfirmed",
    reason: string,
  ) => void;
  onRefresh: () => void;
  onBack: () => void;
}) {
  const [tab, T] = useState<"All" | "Email" | "Notes" | "Activity">("All"),
    [kind, K] = useState<"Note" | "Reply">("Note"),
    [body, B] = useState(""),
    op = useRef(randomId());
  const patch = (fields: Omit<Patch, "version">) =>
    onPatch({ ...fields, version: ticket.version });
  const events = ticket.events.filter(
    (e) =>
      tab === "All" ||
      (tab === "Email" && ["Email", "Reply", "Request"].includes(e.kind)) ||
      (tab === "Notes" && e.kind === "Note") ||
      (tab === "Activity" && e.kind === "Activity"),
  );
  const assigneeOptions = assignees(session.agents);
  if (
    ticket.assignee &&
    !assigneeOptions.some((a) => a.value === ticket.assignee)
  )
    assigneeOptions.push({
      value: ticket.assignee,
      label: ticket.assignee + " (former agent)",
    });
  return (
    <>
      <button className="text-link back" onClick={onBack}>
        <ArrowLeft />
        Back to tickets
      </button>
      <div className="detail-title">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <span className="ticket-id">{ticketNumber(ticket.id)}</span>
            <StatusBadge status={ticket.status} />
            <PriorityBadge priority={ticket.priority} />
          </div>
          <h1 className="mt-3">{ticket.subject}</h1>
          <div className="muted mt-2 text-sm">
            Created {fullDate(ticket.createdAt)} ·{" "}
            {ticket.source === "Email" ? "Email request" : "Manual request"}
          </div>
        </div>
        <button className="outlineBtn" disabled={busy} onClick={onRefresh}>
          <RefreshCw size={17} />
          Refresh
        </button>
      </div>
      {error && <ErrorBox message={error} retry={onRefresh} />}
      <div className="detail-grid">
        <section className="panel conversation">
          <div className="section-head flex items-center justify-between gap-2">
            <div>
              <h2>Conversation</h2>
              <p>Messages, internal notes and ticket activity</p>
            </div>
            <span className="muted text-sm">
              {ticket.events.length} activities
            </span>
          </div>
          <div className="tabs">
            {(["All", "Email", "Notes", "Activity"] as const).map((t) => (
              <button
                key={t}
                className={t === tab ? "selected" : ""}
                onClick={() => T(t)}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="events">
            {events.length ? (
              events.map((e) => (
                <EventCard
                  key={e.id}
                  e={e}
                  id={ticket.id}
                  onReconcile={onReconcile}
                />
              ))
            ) : (
              <div className="empty">No items in this view.</div>
            )}
          </div>
          <div className="composer">
            <div className="flex flex-wrap gap-2">
              <button
                className={
                  "compose-tab " + (kind === "Note" ? "chosen-note" : "")
                }
                onClick={() => {
                  K("Note");
                  op.current = randomId();
                }}
                disabled={busy || kind === "Note"}
              >
                <Lock size={16} />
                Internal note
              </button>
              <button
                className={
                  "compose-tab " + (kind === "Reply" ? "chosen-reply" : "")
                }
                onClick={() => {
                  K("Reply");
                  op.current = randomId();
                }}
                disabled={busy || kind === "Reply" || !session.canSend}
              >
                <Mail size={16} />
                Email reply
              </button>
            </div>
            <p className="text-sm muted my-3">
              {kind === "Note"
                ? "Only helpdesk technicians can see internal notes."
                : __DEMO__ || session.localPreview
                  ? "Local reply — no actual email is sent."
                  : "To " +
                    ticket.requester.email +
                    " · From " +
                    session.mailbox}
            </p>
            {!session.canSend && (
              <p className="text-sm muted mb-2">
                Email sending is disabled in configuration.
              </p>
            )}
            <textarea
              className={kind === "Note" ? "note-text" : ""}
              rows={5}
              maxLength={10000}
              placeholder={
                kind === "Note"
                  ? "Add troubleshooting notes…"
                  : "Write your reply…"
              }
              value={body}
              onChange={(e) => {
                B(e.target.value);
                op.current = randomId();
              }}
              disabled={busy}
            />
            <div className="flex items-center justify-between mt-3 gap-3">
              <span className="text-xs muted">{body.length}/10000</span>
              <button
                className="primary"
                disabled={busy || !body.trim()}
                onClick={async () => {
                  if (await onMessage(kind, body.trim(), op.current)) {
                    B("");
                    op.current = randomId();
                  }
                }}
              >
                {busy ? (
                  <Loader className="spin" />
                ) : kind === "Note" ? (
                  <Plus />
                ) : (
                  <Send />
                )}
                {kind === "Note"
                  ? "Add internal note"
                  : __DEMO__
                    ? "Simulate reply"
                    : "Queue email reply"}
              </button>
            </div>
          </div>
        </section>
        <div className="detail-side">
          <section className="panel info-panel">
            <h2>Ticket properties</h2>
            <Select
              label="Status"
              value={ticket.status}
              options={opts(STATUSES)}
              change={(v) => patch({ status: v as Status })}
              disabled={busy}
            />
            <Select
              label="Priority"
              value={ticket.priority}
              options={opts(PRIORITIES)}
              change={(v) => patch({ priority: v as Priority })}
              disabled={busy}
            />
            <Select
              label="Assigned to"
              value={ticket.assignee}
              options={assigneeOptions}
              change={(v) => patch({ assignee: v })}
              disabled={busy}
            />
            {!ticket.assignee && (
              <button
                className="outlineBtn w-full justify-center"
                disabled={busy}
                onClick={() => patch({ assignee: session.user.email })}
              >
                <UserRound />
                Assign to me
              </button>
            )}
            <div className="rule" />
            <div className="data-label">Last updated</div>
            <div className="text-sm">{fullDate(ticket.updatedAt)}</div>
          </section>
          <section className="panel info-panel">
            <h2>Requester</h2>
            <div className="flex items-center gap-3">
              <Avatar name={ticket.requester.name} />
              <div className="min-w-0">
                <b>{ticket.requester.name}</b>
                <p className="muted text-sm break-all">
                  {ticket.requester.email}
                </p>
              </div>
            </div>
            <div className="rule" />
            <div className="data-label">Channel</div>
            <div className="flex items-center gap-2">
              <Mail className="muted" size={16} />
              {ticket.source === "Email" ? "Email" : "Manual"}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
function Queue({
  tickets,
  session,
  view,
  refresh,
  loading,
  onNew,
}: {
  tickets: Ticket[];
  session: Session;
  view: number;
  refresh: () => void;
  loading: boolean;
  onNew: () => void;
}) {
  const [q, Q] = useState(""),
    [status, S] = useState("All statuses"),
    [priority, P] = useState("All priorities"),
    [assignee, A] = useState("All agents"),
    [filters, F] = useState(false),
    [ascending, Sort] = useState(false);
  const groups = [
    tickets,
    tickets,
    tickets.filter((t) => t.assignee === session.user.email),
    tickets.filter((t) => !t.assignee),
    tickets.filter((t) => t.status === "Resolved" || t.status === "Closed"),
  ];
  const list = useMemo(
    () =>
      groups[view]
        .filter(
          (t) =>
            (status === "All statuses" || t.status === status) &&
            (priority === "All priorities" || t.priority === priority) &&
            (assignee === "All agents" || t.assignee === assignee) &&
            [
              ticketNumber(t.id),
              "#" + t.id,
              t.subject,
              t.requester.name,
              t.requester.email,
            ]
              .join(" ")
              .toLowerCase()
              .includes(q.toLowerCase()),
        )
        .sort(
          (a, b) =>
            (ascending ? 1 : -1) * a.updatedAt.localeCompare(b.updatedAt),
        ),
    [tickets, view, q, status, priority, assignee, ascending],
  );
  const count = (s: Status) => tickets.filter((t) => t.status === s).length;
  const clear = () => {
    Q("");
    S("All statuses");
    P("All priorities");
    A("All agents");
  };
  const metrics = [
    { name: "Open", icon: Inbox, value: count("Open"), state: "Open" },
    {
      name: "In progress",
      icon: Clock3,
      value: count("In progress"),
      state: "In progress",
    },
    {
      name: "Waiting",
      icon: MessageSquare,
      value: count("Waiting"),
      state: "Waiting",
    },
    {
      name: "Resolved / closed",
      icon: CheckCircle2,
      value: count("Resolved") + count("Closed"),
      state: "done",
    },
  ];
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{view === 0 ? "Helpdesk overview" : VIEWS[view]}</h1>
          <p>
            {view === 0
              ? "Monitor requests and manage your IT support queue."
              : view === 2
                ? "Tickets assigned to you."
                : view === 3
                  ? "Requests waiting for an owner."
                  : view === 4
                    ? "Completed support requests."
                    : "Search and manage all support requests."}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            className="outlineBtn"
            onClick={refresh}
            disabled={loading}
            aria-label="Refresh tickets"
          >
            <RefreshCw className={loading ? "spin" : ""} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button className="primary" onClick={onNew}>
            <Plus />
            New ticket
          </button>
        </div>
      </div>
      {view === 0 && (
        <div className="metric-grid">
          {metrics.map((m, i) => (
            <button
              key={m.name}
              className={
                "panel metric " + (status === m.state ? "metric-selected" : "")
              }
              onClick={() => {
                clear();
                if (m.state === "done") setRoute("/resolved");
                else S(status === m.state ? "All statuses" : m.state);
              }}
            >
              <div className="flex items-center gap-3">
                <span className={"metric-icon state-" + i}>
                  <m.icon size={21} />
                </span>
                <span>{m.name}</span>
              </div>
              <div className="flex justify-between items-baseline">
                <strong>{m.value}</strong>
                <span className="metric-arrow">
                  <ChevronRight size={19} />
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
      <section className="panel queue">
        <div className="queue-top">
          <div>
            <h2>{view === 0 ? "Ticket queue" : VIEWS[view]}</h2>
            <span className="muted text-sm">
              {list.length} of {groups[view].length} tickets
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="search">
              <Search size={18} />
              <input
                aria-label="Search tickets"
                placeholder="Search tickets..."
                value={q}
                onChange={(e) => Q(e.target.value)}
              />
              {q && (
                <button aria-label="Clear search" onClick={() => Q("")}>
                  <X size={16} />
                </button>
              )}
            </div>
            <button
              className={"outlineBtn " + (filters ? "filter-active" : "")}
              onClick={() => F(!filters)}
            >
              <SlidersHorizontal size={18} />
              Filters
            </button>
          </div>
        </div>
        {filters && (
          <div className="filters">
            <Select
              label="Status"
              options={opts(["All statuses", ...STATUSES])}
              value={status}
              change={S}
            />
            <Select
              label="Priority"
              options={opts(["All priorities", ...PRIORITIES])}
              value={priority}
              change={P}
            />
            <Select
              label="Technician"
              options={[
                { value: "All agents", label: "All agents" },
                ...assignees(session.agents),
              ]}
              value={assignee}
              change={A}
            />
            <button onClick={clear} className="text-link">
              Clear filters
            </button>
          </div>
        )}
        {(q ||
          status !== "All statuses" ||
          priority !== "All priorities" ||
          assignee !== "All agents") && (
          <div className="active-filters">
            <span>Filtered results</span>
            <button onClick={clear} className="text-link">
              Clear all <X size={14} />
            </button>
          </div>
        )}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Ticket</th>
                <th>Subject / requester</th>
                <th>Status</th>
                <th>Priority</th>
                <th>Assigned to</th>
                <th>
                  <button
                    className="flex gap-1 items-center"
                    onClick={() => Sort(!ascending)}
                  >
                    Updated
                    <ArrowDownUp size={14} />
                  </button>
                </th>
                <th aria-label="View" />
              </tr>
            </thead>
            <tbody>
              {list.map((t) => {
                const person = session.agents.find(
                  (a) => a.email === t.assignee,
                );
                return (
                  <tr key={t.id} onClick={() => setRoute("/tickets/" + t.id)}>
                    <td>
                      <button
                        className="ticket-link"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRoute("/tickets/" + t.id);
                        }}
                      >
                        #{t.id}
                      </button>
                    </td>
                    <td className="subject-col">
                      <div>{t.subject}</div>
                      <span className="muted text-xs">{t.requester.name}</span>
                    </td>
                    <td>
                      <StatusBadge status={t.status} />
                    </td>
                    <td>
                      <PriorityBadge priority={t.priority} />
                    </td>
                    <td>
                      <div className="assignee">
                        {t.assignee ? (
                          <>
                            <Avatar name={person?.name || t.assignee} small />
                            {person?.name || t.assignee}
                          </>
                        ) : (
                          <>
                            <span className="unassigned">
                              <UserRoundMinus size={14} />
                            </span>
                            <span className="muted">Unassigned</span>
                          </>
                        )}
                      </div>
                    </td>
                    <td
                      title={fullDate(t.updatedAt)}
                      className="muted whitespace-nowrap"
                    >
                      {ago(t.updatedAt)}
                    </td>
                    <td>
                      <ChevronRight size={18} className="muted" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!list.length && (
            <div className="empty">
              <Inbox size={34} />
              <b>No tickets found</b>
              <p>
                {tickets.length
                  ? "Try changing your filters."
                  : "Tickets will appear here when requests are received."}
              </p>
              {tickets.length > 0 && (
                <button className="outlineBtn" onClick={clear}>
                  Clear filters
                </button>
              )}
            </div>
          )}
        </div>
        <div className="queue-foot">
          <span>
            Showing {list.length} ticket{list.length !== 1 ? "s" : ""}
          </span>
          <span>Sorted by {ascending ? "oldest" : "most recent"} update</span>
        </div>
      </section>
    </>
  );
}
const links = ["/", "/all", "/mine", "/unassigned", "/resolved"];
function App() {
  const [r, R] = useState(route),
    [session, S] = useState<Session | null>(null),
    [tickets, T] = useState<Ticket[]>([]),
    [detail, D] = useState<Detail | null>(null),
    [error, E] = useState(""),
    [authError, AE] = useState(""),
    [authLoading, AL] = useState(true),
    [loading, L] = useState(false),
    [busy, B] = useState(false),
    [mobile, M] = useState(false),
    [sim, Sim] = useState(false);
  const version = useRef(0),
    routeRef = useRef(r);
  routeRef.current = r;
  useEffect(() => {
    const h = () => {
      R(route());
      M(false);
      E("");
    };
    window.addEventListener("hashchange", h);
    return () => window.removeEventListener("hashchange", h);
  }, []);
  useEffect(() => {
    api
      .session()
      .then(S)
      .catch((e) => AE(e.message))
      .finally(() => AL(false));
  }, []);
  const ticketId = Number(r.match(/^\/tickets\/(\d+)$/)?.[1] || 0);
  async function loadQueue() {
    L(true);
    try {
      T(await api.list());
    } catch (e) {
      E((e as Error).message);
    } finally {
      L(false);
    }
  }
  async function loadDetail(id: number) {
    const v = ++version.current;
    L(true);
    E("");
    try {
      const d = await api.detail(id);
      if (v === version.current) D(d);
    } catch (e) {
      if (v === version.current) E((e as Error).message);
    } finally {
      if (v === version.current) L(false);
    }
  }
  useEffect(() => {
    if (session) {
      void loadQueue();
    }
  }, [session]);
  useEffect(() => {
    if (session && ticketId) void loadDetail(ticketId);
    else {
      version.current++;
      D(null);
    }
  }, [session, ticketId]);
  const curView = Math.max(0, links.indexOf(r));
  const groupCounts = [
    0,
    tickets.length,
    tickets.filter((t) => t.assignee === session?.user.email).length,
    tickets.filter((t) => !t.assignee).length,
    tickets.filter((t) => t.status === "Resolved" || t.status === "Closed")
      .length,
  ];
  async function mutate(fn: () => Promise<Detail>) {
    B(true);
    E("");
    const before = routeRef.current;
    try {
      const d = await fn();
      if (routeRef.current === before) {
        D(d);
        if (before === "/new") setRoute("/tickets/" + d.id);
      }
      await loadQueue();
      return true;
    } catch (e) {
      E((e as Error).message);
      return false;
    } finally {
      B(false);
    }
  }
  if (!session) return <SignIn loading={authLoading} error={authError} />;
  return (
    <div className="app">
      <aside className={mobile ? "show" : ""}>
        <div className="brand">
          <span className="logo">
            <Headset size={26} />
          </span>
          <div>
            <b>GWCCA</b>
            <span>IT Helpdesk</span>
          </div>
          <button
            className="mobile-close iconbtn"
            onClick={() => M(false)}
            aria-label="Close menu"
          >
            <PanelLeftClose />
          </button>
        </div>
        <nav aria-label="Ticket views">
          <div className="nav-caption">WORKSPACE</div>
          {VIEWS.map((v, i) => {
            const Icon = [
              LayoutDashboard,
              Inbox,
              UserRound,
              UserRoundMinus,
              CheckCircle2,
            ][i];
            return (
              <button
                key={v}
                onClick={() => setRoute(links[i])}
                className={"navitem " + (r === links[i] ? "active" : "")}
              >
                <Icon size={19} />
                <span>{v}</span>
                {i > 0 && <span className="nav-count">{groupCounts[i]}</span>}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          {__DEMO__ && (
            <div className="demo-nav">
              <button className="navitem" onClick={() => Sim(true)}>
                <Mail size={18} />
                Simulate email
              </button>
              <button
                className="navitem"
                onClick={() => {
                  if (
                    confirm(
                      "Restore all sample tickets and clear local changes?",
                    )
                  ) {
                    demoApi.reset();
                    setRoute("/");
                    void loadQueue();
                  }
                }}
              >
                <RotateCcw size={18} />
                Reset demo
              </button>
            </div>
          )}
          <div className="sidebar-user">
            <Avatar name={session.user.name} />
            <div className="min-w-0">
              <b>{session.user.name}</b>
              <span>Helpdesk technician</span>
            </div>
            {!__DEMO__ && !session.localPreview && (
              <a
                className="iconbtn"
                aria-label="Sign out"
                href="/.auth/logout?post_logout_redirect_uri=/"
              >
                <LogOut size={18} />
              </a>
            )}
          </div>
        </div>
      </aside>
      {mobile && <div className="mobile-scrim" onClick={() => M(false)} />}
      <div className="workspace">
        <header className="topbar">
          <div className="flex items-center gap-3">
            <button
              className="mobile-menu iconbtn"
              onClick={() => M(true)}
              aria-label="Open menu"
            >
              <Menu />
            </button>
            <span className="topbar-home">IT Support</span>
            <ChevronRight size={15} className="muted" />
            <b>
              {ticketId
                ? "Ticket details"
                : r === "/new"
                  ? "New request"
                  : VIEWS[curView]}
            </b>
          </div>
          <div className="flex items-center gap-2">
            <span className="topbar-badge">
              <i />
              {__DEMO__
                ? "Demo workspace"
                : session.localPreview
                  ? "Local emulator"
                  : "Secure workspace"}
            </span>
          </div>
        </header>
        <main>
          {r === "/new" ? (
            <>
              <button
                className="text-link back"
                onClick={() => setRoute("/all")}
              >
                <ArrowLeft />
                Back to tickets
              </button>
              <NewTicket
                agents={session.agents}
                onCreate={(f) => void mutate(() => api.create(f))}
                busy={busy}
                error={error}
                onCancel={() => setRoute("/all")}
              />
            </>
          ) : ticketId ? (
            detail && detail.id === ticketId ? (
              <TicketDetail
                key={ticketId}
                ticket={detail}
                session={session}
                busy={busy}
                error={error}
                onPatch={(p) => void mutate(() => api.patch(ticketId, p))}
                onMessage={(kind, body, operationId) =>
                  mutate(() =>
                    api.message(ticketId, { kind, body, operationId }),
                  )
                }
                onReconcile={(eventId, outcome, reason) =>
                  void mutate(() =>
                    api.reconcile(ticketId, eventId, outcome, reason),
                  )
                }
                onRefresh={() => void loadDetail(ticketId)}
                onBack={() => setRoute("/all")}
              />
            ) : (
              <div className="panel empty large">
                {loading ? (
                  <>
                    <Loader className="spin" />
                    Loading ticket…
                  </>
                ) : (
                  <ErrorBox
                    message={error || "Ticket is unavailable."}
                    retry={() => void loadDetail(ticketId)}
                  />
                )}
                <button className="text-link" onClick={() => setRoute("/all")}>
                  Back to tickets
                </button>
              </div>
            )
          ) : (
            <>
              {error && (
                <ErrorBox message={error} retry={() => void loadQueue()} />
              )}
              <Queue
                key={curView}
                view={curView}
                tickets={tickets}
                session={session}
                loading={loading}
                refresh={() => {
                  E("");
                  void loadQueue();
                }}
                onNew={() => setRoute("/new")}
              />
            </>
          )}
          <footer>
            <span>GWCCA IT Helpdesk</span>
            <span>
              {__DEMO__
                ? "Sample data · Changes stored in this browser"
                : session.localPreview
                  ? "Local Azure Storage emulator · No mail is sent"
                  : "Internal use only"}
            </span>
          </footer>
        </main>
      </div>
      {__DEMO__ && sim && (
        <IncomingDialog
          close={() => {
            Sim(false);
            void loadQueue();
            if (ticketId) void loadDetail(ticketId);
          }}
          refresh={(id) => {
            Sim(false);
            void loadQueue();
            if (routeRef.current === "/tickets/" + id) void loadDetail(id);
            else setRoute("/tickets/" + id);
          }}
        />
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
