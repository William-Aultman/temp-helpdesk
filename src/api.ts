import {
  type Session,
  type Ticket,
  type Detail,
  type CreateForm,
  type Patch,
  type Message,
  ApiError,
} from "./types";
import { demoApi } from "./demo";

async function request<T>(
  path: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const response = await fetch("/api" + path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      ...(data !== undefined
        ? { "Content-Type": "application/json", "X-Helpdesk-Request": "1" }
        : {}),
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });
  if (!response.ok) {
    let msg = "Request failed (" + response.status + ").";
    try {
      msg = (await response.json()).error || msg;
    } catch {}
    throw new ApiError(response.status, msg);
  }
  return response.json();
}
const realApi = {
  session: () => request<Session>("/session"),
  list: async () => (await request<{ tickets: Ticket[] }>("/tickets")).tickets,
  detail: (id: number) => request<Detail>("/tickets/" + id),
  create: (form: CreateForm) => request<Detail>("/tickets", "POST", form),
  patch: (id: number, patch: Patch) =>
    request<Detail>("/tickets/" + id, "PATCH", patch),
  message: (id: number, m: Message) =>
    request<Detail>("/tickets/" + id + "/events", "POST", m),
  reconcile: (
    id: number,
    eventId: string,
    outcome: "Sent" | "Unconfirmed",
    reason: string,
  ) =>
    request<Detail>(
      "/tickets/" + id + "/events/" + eventId + "/reconcile",
      "POST",
      { outcome, reason },
    ),
  async download(id: number, eventId: string, fileId: string) {
    window.location.assign(
      "/api/tickets/" + id + "/events/" + eventId + "/files/" + fileId,
    );
  },
};
export const api = __DEMO__ ? demoApi : realApi;
