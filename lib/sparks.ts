"use client";
import { useEffect, useState } from "react";
import { chat, sparksOwner } from "./chat";
import { session, type Row } from "./client";

const streaming = new Set<string>();
function pendingKey(owner: string, id: string) { return owner + ".pending." + id; }
export function trackSparks(owner: string, id: string) {
  localStorage.setItem(pendingKey(owner, id), "stream");
  streaming.add(pendingKey(owner,id));
}
export function refreshSparks(owner: string) {
  window.dispatchEvent(new CustomEvent("sparks-check", { detail: { owner, state: "refresh" } }));
}
export function checkSparks(owner: string, id: string, state: "done" | "interrupted" | "rejected" | "settled") {
  const key = pendingKey(owner, id);
  streaming.delete(key);
  if (state === "rejected" || state === "settled") localStorage.removeItem(key);
  else localStorage.setItem(key, state);
  window.dispatchEvent(new CustomEvent("sparks-check", { detail: { owner, id, state } }));
}
export function settled(result: Row, id: string) {
  return (result?.clientRequestId ?? result?.requestId) === id && result.billingPending === false &&
    (result.billingStatus == null || ["SETTLED","CANCELED","NOT_REQUIRED"].includes(result.billingStatus));
}

export function useSparksBalance(scope: string | null) {
  const [snapshot, setSnapshot] = useState<{scope: string; value?: number; unavailable?: boolean}>();
  useEffect(() => {
    if (!scope) return;
    const currentScope = scope;
    const account = session();
    const life = new AbortController();
    const timers = new Map<string,number>();
    const polling = new Set<string>();
    let owner = "", value: number | undefined, balanceRequest: AbortController | undefined;
    const current = () => !life.signal.aborted && account === session();
    function publish(unavailable = false) {
      if (current()) setSnapshot({scope: currentScope, value, unavailable: unavailable && value === undefined});
    }
    async function balance() {
      balanceRequest?.abort();
      const request = new AbortController();
      balanceRequest = request;
      try {
        const result = await chat("coins/balance", AbortSignal.any([request.signal, life.signal]));
        if (!Number.isSafeInteger(result?.remainingCoins) || result.remainingCoins < 0) throw Error("Invalid balance");
        if (!current() || request.signal.aborted) return;
        value = result.remainingCoins;
        sessionStorage.setItem(owner + ".balance", String(value));
        publish();
      } catch { if (!request.signal.aborted) publish(true); }
    }
    async function poll(id: string, delay = 1000) {
      if (!current() || polling.has(id)) return;
      const key = pendingKey(owner, id), state = localStorage.getItem(key);
      if (state === null || document.hidden || streaming.has(key)) return;
      clearTimeout(timers.get(id)); timers.delete(id);
      const pollingOwner = owner;
      polling.add(id);
      const query = {clientRequestId:id};
      try {
        let result: Row;
        if (state === "done") {
          try { result = await chat("generations/coins", life.signal, query); }
          catch { result = await chat("generations/status", life.signal, query); }
        } else {
          const status = await chat("generations/status", life.signal, query).catch(() => null);
          if (!current() || pollingOwner !== owner) return;
          if ((status?.clientRequestId ?? status?.requestId) === id && status.accepted === false) {
            localStorage.removeItem(key);
            return;
          }
          result = status && settled(status,id) ? status : await chat("generations/coins", life.signal, query);
        }
        if (current() && pollingOwner === owner && settled(result,id)) {
          localStorage.removeItem(key);
          void balance();
          return;
        }
      } catch { /* Keep the original request ID until settlement can be confirmed. */ }
      finally { polling.delete(id); }
      if (!current() || pollingOwner !== owner || !localStorage.getItem(key)) return;
      const timer = window.setTimeout(() => { timers.delete(id); void poll(id, Math.min(delay * 2, 60000)); }, delay);
      timers.set(id,timer);
    }
    async function refresh() {
      if (!current() || document.hidden) return;
      try {
        const resolved = await sparksOwner();
        if (!current()) return;
        if (owner !== resolved) {
          owner = resolved;
          const cached = sessionStorage.getItem(owner + ".balance");
          value = cached !== null && /^\d+$/.test(cached) && Number.isSafeInteger(Number(cached)) ? Number(cached) : undefined;
          publish();
        }
        void balance();
        const prefix = pendingKey(owner, "");
        for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) void poll(key.slice(prefix.length));
      } catch { publish(true); }
    }
    function check(event: Event) {
      const detail = (event as CustomEvent).detail;
      if (!owner || detail.owner !== owner) return;
      if (detail.state === "settled" || detail.state === "refresh") void balance();
      else void poll(detail.id);
    }
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("sparks-check", check);
    return () => {
      life.abort(); balanceRequest?.abort(); timers.forEach(clearTimeout);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("sparks-check", check);
    };
  }, [scope]);
  return snapshot?.scope === scope ? snapshot : undefined;
}
