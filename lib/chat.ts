import { currentLanguage } from "./language";
import { requestSignal } from "./requestSignal";
import { appendAttribution, attributionHeaders, requestAttribution } from "./attribution";
import { API_BASE, accountScope } from "./transport";
import { Row, session, ApiError } from "./client";
const key = "digital.com.cinera.guest";
function guest(): Row {
  try {
    return JSON.parse(localStorage.getItem(key) || "{}");
  } catch {
    return {};
  }
}
async function request(
  path: string,
  token: string,
  body?: Row,
  signal?: AbortSignal,
  query?: Record<string, string>,
  guestToken?: string,
) {
  const aiService = path.startsWith("userProfile/") || ["coins/balance", "generations/coins", "generations/status", "conversations/messages", "generatedImages/unlock"].includes(path);
  const url = new URL(
    aiService ? "api/v1/" + path : "api/v2/digital-human/" + path,
    aiService ? new URL("/ai-chat/", API_BASE) : API_BASE,
  );
  if (query) url.search = new URLSearchParams(query).toString();
  const attribution = requestAttribution();
  const r = await fetch(appendAttribution(url, attribution), {
    signal: requestSignal(15000, signal),
    cache: "no-store",
    redirect: "error",
    credentials: "omit",
    method: body ? "POST" : "GET",
    headers: {
      "X-Package-Name": "com.cinera",
      ...attributionHeaders(attribution),
      language: currentLanguage(),
      ...(path === "coins/balance" ? { device: "web" } : {}),
      ...(token ? { Authorization: token } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
      ...(guestToken ? { "X-Guest-Token": guestToken } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const v = await r.json();
  if (path === "generatedImages/unlock" && (Number(v.code) === -102 || v.action === "RECHARGE")) throw new ChatBillingError("INSUFFICIENT_BALANCE");
  if (!r.ok || (v.code !== 0 && v.code !== "0"))
    throw new ApiError(
      Number(v.code ?? r.status),
      v.message || "Unable to load chat.",
    );
  return v.data;
}
let pending: Promise<Row> | undefined;
async function identity() {
  if (session()) return session();
  const g = guest();
  if (g.claimOwner) throw Error("Sign in to finish transferring your chat.");
  if (g.guestToken && Date.parse(g.expiresAt) > Date.now() + 60000)
    return String(g.guestToken);
  pending ??= (async () => {
    const secret =
      localStorage.getItem(key + ".bootstrap") ||
      btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "");
    localStorage.setItem(key + ".bootstrap", secret);
    const data = await request("guest/session", "", {
      bootstrapSecret: secret,
    });
    if (!String(data.guestToken).startsWith("gst_"))
      throw Error("Invalid guest session.");
    localStorage.setItem(key, JSON.stringify({ ...g, ...data }));
    return data;
  })().finally(() => {
    pending = undefined;
  });
  return String((await pending).guestToken);
}
export async function sparksOwner() {
  const owner = session();
  const token = await identity();
  if (session() !== owner) throw Error("Session changed.");
  return "sparks.com.cinera." + await accountScope(token);
}
export class ChatBillingError extends Error {
  constructor(readonly code: string) {
    super(code === "INSUFFICIENT_BALANCE"
      ? "Not enough Sparks. Recharge Sparks to continue."
      : "Billing is temporarily unavailable. Please try again later.");
  }
}
export async function prepareChatLogin() {
  const g = guest();
  if (!g.guestToken || g.claimOwner) return;
  const token = await identity(),
    r = await request("guest/prepare", "", {}, undefined, undefined, token);
  localStorage.setItem(
    key,
    JSON.stringify({ ...guest(), prepareId: r.prepareId }),
  );
  return r.prepareId as string;
}
export async function claimChat(scope: string, signal: AbortSignal) {
  const g = guest(),
    owner = session();
  if (!owner || !g.prepareId || (g.claimOwner && g.claimOwner !== scope))
    return;
  localStorage.setItem(key, JSON.stringify({ ...g, claimOwner: scope }));
  const r = g.claimId
    ? await request("guest/claim/status", owner, undefined, signal, {
        claimId: g.claimId,
      })
    : await request(
        "guest/claim",
        owner,
        { prepareId: g.prepareId },
        signal,
        undefined,
        g.guestToken,
      );
  if (owner !== session()) throw Error("Session changed.");
  if (r.status === "COMPLETED") {
    localStorage.removeItem(key);
    localStorage.removeItem(key + ".bootstrap");
  } else {
    localStorage.setItem(
      key,
      JSON.stringify({ ...g, claimOwner: scope, claimId: r.claimId }),
    );
    throw Error("Your chats are still transferring. Please refresh shortly.");
  }
}
export async function chat(
  path: string,
  signal: AbortSignal,
  query?: Record<string, string>,
  body?: Row,
) {
  const owner = session(),
    token = await identity();
  if (owner !== session()) throw Error("Session changed.");
  const data = await request(path, token, body, signal, query);
  if (owner !== session() || (!owner && guest().guestToken !== token)) throw Error("Session changed.");
  return data;
}
function streamError(value: Row) {
  if (Number(value.code) === -102 || value.action === "RECHARGE" || value.code === "INSUFFICIENT_BALANCE")
    return new ChatBillingError("INSUFFICIENT_BALANCE");
  if (value.code === "BILLING_RESERVE_FAILED") return new ChatBillingError(value.code);
  return Error(value.message || "Reply interrupted.");
}
export async function streamReply(
  body: Row,
  signal: AbortSignal,
  receive: (event: string, value: Row) => void,
) {
  const owner = session(),
    token = await identity();
  if (owner !== session()) throw Error("Session changed.");
  const attribution = requestAttribution();
  const r = await fetch(
    appendAttribution(new URL("/ai-chat/api/v1/conversations/messages/stream", API_BASE), attribution),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Package-Name": "com.cinera",
        ...attributionHeaders(attribution),
        language: currentLanguage(),
        Authorization: token,
        Accept: "text/event-stream, application/json",
      },
      body: JSON.stringify(body),
      redirect: "error",
      credentials: "omit",
      signal: requestSignal(180000, signal),
    },
  );
  if (!r.ok || !r.headers.get("content-type")?.includes("text/event-stream")) {
    const v = await r.json();
    throw streamError(v);
  }
  if (!r.body) throw Error("Reply interrupted. Refresh to check its status.");
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  const receivedIds = new Set<string>();
  let pending = "",
    done = false;
  try {
    while (!done) {
      const chunk = await reader.read();
      pending += decoder.decode(chunk.value, {stream: !chunk.done});
      for (let m; (m = /\r?\n\r?\n/.exec(pending));) {
        const packet = pending.slice(0, m.index);
        pending = pending.slice(m.index + m[0].length);
        const lines = packet.split(/\r?\n/),
          event =
            lines
              .find((l) => l.startsWith("event:"))
              ?.slice(6)
              .trim() || "message";
        const payload = lines
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trimStart())
          .join("\n");
        if (!payload) continue;
        const v = JSON.parse(payload);
        if (
          owner !== session() ||
          (v.clientRequestId ?? v.requestId) != null && (v.clientRequestId ?? v.requestId) !== body.clientRequestId
        )
          throw Error("Conversation changed.");
        if (event === "error") {
          throw streamError(v);
        }
        const eventId = lines.find(line => line.startsWith("id:"))?.slice(3).trim();
        if (eventId && receivedIds.has(eventId)) continue;
        if (eventId) receivedIds.add(eventId);
        receive(event, v);
        if (event === "done") done = true;
      }
      if (chunk.done) break;
      if (pending.length > 4194304) throw Error("Chat response is too large.");
    }
    if (!done) throw Error("Reply interrupted. Refresh to check its status.");
  } finally {
    await reader.cancel().catch(() => {});
  }
}
