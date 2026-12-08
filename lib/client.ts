"use client";
import { requestSignal } from "./requestSignal";
import { appendAttribution, attributionHeaders, requestAttribution, captureAttribution, fillMissingChannel } from "./attribution";
import { currentLanguage, supportedLanguage } from "./language";
import { useCallback, useEffect, useState } from "react";
import { API_BASE, decodeResponse } from "./transport";
export type Row = Record<string, any>;
export const records = (v: any): Row[] =>
  (Array.isArray(v)
    ? v
    : Array.isArray(v?.records)
      ? v.records
      : Array.isArray(v?.list)
        ? v.list
        : []
  ).filter((x: unknown) => x && typeof x === "object");
export const truth = (v: unknown) =>
  [true, 1, "1", "true"].includes(v as string);
export function session(token?: string, expired = false) {
  if (token !== undefined) {
    if (token) localStorage.setItem("auth_token", token);
    else localStorage.removeItem("auth_token");
    window.dispatchEvent(new CustomEvent("account", {detail:{expired}}));
  }
  return localStorage.getItem("auth_token") || "";
}
export class ApiError extends Error {
  constructor(
    public code: number,
    message: string,
  ) {
    super(message);
  }
}
export function unpublishedHls(work: string, episode: string, requestId?: string) {
  console.warn("Episode HLS unavailable", {skitId:work, dramaId:episode, requestId:requestId ?? "unavailable"});
  return Error("This episode has no published HLS stream.");
}
export function playlistNeedsBase(body: string) {
  return body.split(/\r?\n/).some(line => {
    line = line.trim();
    if (!line) return false;
    if (!line.startsWith("#")) return !/^https?:\/\//i.test(line);
    return Array.from(line.matchAll(/\bURI="([^"]+)"/g)).some(([, uri]) => !/^https?:\/\//i.test(uri));
  });
}
export async function api(
  path: string,
  query: Record<string, string> = {},
  body?: Row,
  signal?: AbortSignal,
) {
  const owner = session();
  const language = currentLanguage();
  const attribution = requestAttribution();
  const params = new URLSearchParams({
    ...query,
    language: query.language === undefined ? language : supportedLanguage(query.language),
  });
  const url = new URL(path, API_BASE);
  if (url.origin !== new URL(API_BASE).origin || !url.href.startsWith(API_BASE))
    throw Error("Invalid API path.");
  url.search = params.toString();
  const play = path === "skit/media/play";
  const r = await fetch(appendAttribution(url, attribution), {
    signal: requestSignal(15000, signal),
    credentials: "omit",
    redirect: play ? "error" : "follow",
    cache: "no-store",
    method: body ? "POST" : "GET",
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      "X-Package-Name": "com.cinera",
      ...attributionHeaders(attribution),
      device: "web",
      language,
      ...(owner ? { authorization: owner } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (owner !== session()) throw new Error("Session changed.");
  const requestId = r.headers.get("x-request-id") || undefined;
  if (play && r.ok && (/video\/mp4/i.test(r.headers.get("content-type") || "") || (r.redirected && /\.mp4$/i.test(new URL(r.url).pathname)))) {
    await r.body?.cancel();
    throw unpublishedHls(query.skitId, query.dramaId, requestId);
  }
  const raw = await r.text();
  if (owner !== session()) throw Error("Session changed.");
  if (play && r.ok && raw.trimStart().startsWith("#EXTM3U")) {
    const location = r.headers.get("content-location");
    if (!location && !r.redirected && playlistNeedsBase(raw))
      throw Error("Missing HLS playlist base.");
    const base = new URL(location || r.url, r.url);
    if (!["https:", "http:"].includes(base.protocol)) throw Error("Invalid HLS playlist base.");
    return {format:"hls", url:base.href, playlist:raw.trimStart(), requestId};
  }
  const v = await decodeResponse(raw);
  if (v && typeof v === "object" && "data" in v)
    v.data = await decodeResponse(v.data);
  if (owner !== session()) throw new Error("Session changed.");
  const code =
    r.status === 401 || r.status === 403 || (play && r.status === 404)
      ? r.status
      : Number(v?.code ?? r.status);
  if (owner && (Math.abs(code) === 401 || r.status === 401)) session("",true);
  const pointsApi = path.startsWith("api/v2/digital-human/points/") || path === "api/v2/digital-human/coins/balance";
  if (!r.ok || typeof v !== "object" || !v || (pointsApi ? v.code !== 0 : ![0, 200].includes(code)))
    throw new ApiError(
      code,
      (v?.message || v?.msg) === "当前内容不存在或不可用"
        ? "This content does not exist or is unavailable."
        : String(v?.message || v?.msg || "Request failed. Please retry."),
    );
  const result = v && "data" in v ? v.data : v;
  if (path === "user/info" && owner && !signal?.aborted)
    fillMissingChannel(result?.channelId ?? result?.info?.channelId);
  if ((play || path === "skit/buyDrama") && result && typeof result === "object") return {...result, requestId:result.requestId || requestId};
  return result;
}
export function useData(
  path: string | null,
  query: Record<string, string> = {},
  requestContext = "",
) {
  const key = JSON.stringify(query);
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{
    id: string;
    data?: any;
    error?: string;
    errorCode?: number;
  }>({ id: "" });
  const retry = useCallback(() => setRevision((i) => i + 1), []);
  const id = JSON.stringify([path, key, revision, requestContext]);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api(path, JSON.parse(key), undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ id, data });
      })
      .catch((e) => {
        if (!controller.signal.aborted) setState({ id, error: e.message, errorCode: e instanceof ApiError ? Math.abs(e.code) : undefined });
      });
    return () => controller.abort();
  }, [path, key, id]);
  return {
    requestKey: id,
    ...(state.id === id ? state : {}),
    loading: !!path && state.id !== id,
    retry,
  };
}
export function go(path: string, replace = false) {
  if (path === location.pathname + location.search && !location.hash) return;
  const target = new URL(path, location.href);
  if (target.origin === location.origin && target.search) captureAttribution(target.searchParams);
  if (replace || history.state?.cineraSheet) history.replaceState({ cinera: !replace || !!history.state?.cinera }, "", path);
  else history.pushState({ cinera: true }, "", path);
}
export function back() {
  if (history.state?.cinera) history.back();
  else go("/discover", true);
}
// Public route types 1/2/3 correspond to API item types 2/3/4.
const detailItemTypes = ["2", "3", "4"] as const;
export function itemTypeForDetailRoute(routeType: string) {
  return detailItemTypes.find((_, index) => String(index + 1) === routeType);
}
export function link(item: Row) {
  const index = detailItemTypes.findIndex(type => type === String(item.itemType));
  if (index < 0) return "/unavailable";
  return "/detail/" + (index + 1) + "/" + encodeURIComponent(item.itemKey);
}
function flag(value: unknown, nonzero = false): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return nonzero ? value !== 0 : value === 1;
  const v = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (["true", "1", "yes"].includes(v)) return true;
  if (["false", "0", "no"].includes(v)) return false;
}
function expiry(value: unknown) {
  if (typeof value !== "number" && typeof value !== "string") return NaN;
  const s = String(value).trim();
  if (!s) return NaN;
  if (/^[+-]?\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    return n > 1e12 ? n : n * 1000;
  }
  return Date.parse(s.replace(/^(\d{4}-\d{2}-\d{2}) /, "$1T"));
}
export function membershipExpiry(info: Row) {
  const dates = [
    "memberDate",
    "memberExpireTime",
    "memberExpireAt",
    "vipExpireTime",
    "vipExpireAt",
    "subscriptionExpireTime",
    "subscriptionExpireAt",
    "subscriptionEndTime",
    "subscriptionEndAt",
  ].map(key => expiry(info[key])).filter(Number.isFinite);
  return dates.length ? Math.max(...dates) : undefined;
}
export function isMember(info?: Row) {
  if (!info) return false;
  const expiresAt = membershipExpiry(info);
  if (expiresAt !== undefined) return expiresAt > Date.now();
  if (
    ["member", "isMember", "membership", "hasMembership", "vip", "isVip"].some(
      (k) => flag(info[k]),
    )
  )
    return true;
  if (
    ["subscriptionStatus", "memberStatus", "vipStatus"].some(
      (k) =>
        flag(info[k]) === true ||
        ["active", "valid", "subscribed"].includes(
          String(info[k]).trim().toLowerCase(),
        ) ||
        (/^[-+]?\d+$/.test(String(info[k]).trim()) && Number(info[k]) === 1),
    )
  )
    return true;
  return false;
}
export function episodeOwned(e: Row) {
  return flag(e.isUnlocked ?? e.unlocked ?? e.unlockStatus, true);
}
export function access(
  e: Row,
  logged: boolean,
  member: boolean,
  playbackStatus = 0,
): "login" | "unlock" | "play" | "retry" {
  const login = flag(e.isLogin ?? e.requiresLogin ?? e.needLogin, true);
  const owned = episodeOwned(e);
  const locked =
    owned == null
      ? flag(
          e.isLocked ?? e.locked ?? e.lock ?? e.needPay ?? e.requiresPayment,
          true,
        )
      : !owned;
  const paid = flag(e.needPay ?? e.requiresPayment ?? e.requiresPurchase, true);
  const purchaseNeeded = !owned && (paid ?? locked);
  if (playbackStatus === 401 || (!logged && login)) return "login";
  if (playbackStatus === 403) {
    if (purchaseNeeded && !(logged && member)) return logged ? "unlock" : "login";
    return "retry";
  }
  if (logged && member) return "play";
  return purchaseNeeded ? (logged ? "unlock" : "login") : "play";
}
function intField(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.trunc(value)
    : typeof value === "string" && /^[+-]?\d+$/.test(value.trim())
      ? Number(value)
      : 0;
}
export function episodeNumber(e: Row) {
  for (const value of [e.episodeNumber, e.episodeNo, e.number, e.sort]) {
    const n = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value;
    if (typeof n === "number" && Number.isSafeInteger(n) && n > 0) return n;
  }
}

export const autoUnlockEpisodesKey = "shortDrama.autoUnlockEpisodes";
export function autoUnlockEpisodesEnabled() {
  try { return localStorage.getItem(autoUnlockEpisodesKey) !== "false"; }
  catch { return false; }
}

export function unlockCost(e: Row) {
  const cost = typeof e.coin === "string" && /^\d+$/.test(e.coin.trim()) ? Number(e.coin) : e.coin;
  return typeof cost === "number" && Number.isSafeInteger(cost) && cost > 0 ? cost : undefined;
}
export function coinBalance(info: Row) {
  return intField(
    info.balance ??
      info.coin ??
      info.coins ??
      info.coinBalance ??
      info.coin_balance,
  );
}
export function mediaUrl(v: unknown) {
  try {
    const u = new URL(String(v));
    return ["https:", "http:"].includes(u.protocol) ? u.href : "";
  } catch {
    return "";
  }
}
