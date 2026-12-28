export const STATUSES = [
  "Open",
  "In progress",
  "Waiting",
  "Resolved",
  "Closed",
] as const;
export const PRIORITIES = ["Low", "Medium", "High", "Critical"] as const;
export type Status = (typeof STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type Person = { name: string; email: string };
export type Attachment = {
  id: string;
  name: string;
  size: number;
  content?: string;
};
export type Event = {
  id: string;
  kind: "Email" | "Request" | "Note" | "Reply" | "Activity";
  actor: Person;
  body: string;
  createdAt: string;
  attachments: Attachment[];
  sendState?: "Pending" | "Sending" | "Sent" | "Unconfirmed";
  deliveryAt?: string;
  claimedAt?: string;
  deliveryNote?: string;
};
export type Ticket = {
  id: number;
  subject: string;
  requester: Person;
  priority: Priority;
  status: Status;
  assignee: string;
  source: "Manual" | "Email";
  createdAt: string;
  updatedAt: string;
  version: string;
};
export type Detail = Ticket & { events: Event[] };
export type Session = {
  user: Person;
  agents: Person[];
  mailbox: string;
  canSend: boolean;
  localPreview?: boolean;
};
export type CreateForm = {
  name: string;
  email: string;
  subject: string;
  body: string;
  priority: Priority;
  assignee: string;
  operationId: string;
};
export type Patch = Partial<
  Pick<Ticket, "status" | "priority" | "assignee">
> & { version: string };
export type Message = {
  kind: "Note" | "Reply";
  body: string;
  operationId: string;
};
export type Incoming = {
  from: string;
  subject: string;
  body: string;
  internetMessageId: string;
  conversationId?: string;
};
declare global {
  const __DEMO__: boolean;
}
export function randomId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const n = (Math.random() * 16) | 0;
    return (c === "x" ? n : (n & 3) | 8).toString(16);
  });
}
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const ticketNumber = (id: number) => "GWCC-" + id;
