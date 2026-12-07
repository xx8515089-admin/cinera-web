"use client";
import { useEffect, useState } from "react";
import { api, session, useData } from "./client";
import { currentLanguage } from "./language";
import { requestAttribution } from "./attribution";

const changeEvent = "contentcollectionchange";

function actionState(data: any, itemType: string, itemKey: string) {
  const canonical = data?.itemKey;
  const legacyAlias = itemType === "4" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(itemKey);
  if (data?.itemType !== Number(itemType) || typeof canonical !== "string" ||
      (canonical !== itemKey && !(legacyAlias && /^[1-9]\d*$/.test(canonical))) ||
      ![0, 1].includes(data.isCollected)) throw Error("Invalid collection response.");
  return { itemKey: canonical, collected: data.isCollected === 1 };
}

export async function setContentCollected(itemType: string, itemKey: string, collected: boolean) {
  if (!session()) throw Error("Please sign in to save stories.");
  const { channelId } = requestAttribution();
  const body = { language: currentLanguage(), ...(channelId ? { channelId } : {}),
    itemType: Number(itemType), itemKey, status: collected ? 1 : 0 };
  const state = actionState(await api("skit/v2/collect", {}, body), itemType, itemKey);
  window.dispatchEvent(new CustomEvent(changeEvent, { detail: { itemType, ...state } }));
  return state;
}

export function useContentCollection(itemType: string, itemKey: string, login: (afterSignIn?: () => Promise<void>) => void) {
  const supported = itemType === "3" || itemType === "4";
  const account = supported && typeof window !== "undefined" ? session() : "";
  const status = useData(account ? "skit/v2/actionStatus" : null, {itemType, itemKey});
  const canonical = status.data?.itemKey;
  const identity = JSON.stringify([account, itemType, itemKey]);
  const [override, setOverride] = useState<{identity: string; collected: boolean}>();
  const collected = override?.identity === identity ? override.collected : status.data?.isCollected === 1;
  const [busy, lock] = useState(false), [error, fail] = useState("");
  useEffect(() => {
    if (!supported) return;
    const changed = (event: Event) => {
      const target = (event as CustomEvent).detail;
      if (target.itemType === itemType && (target.itemKey === itemKey || target.itemKey === canonical)) setOverride({identity, collected: target.collected});
    };
    window.addEventListener(changeEvent, changed);
    return () => window.removeEventListener(changeEvent, changed);
  }, [supported, itemType, itemKey, canonical, identity]);
  async function toggle() {
    if (!session()) {
      login(async () => {
        const state = actionState(await api("skit/v2/actionStatus", {itemType, itemKey}), itemType, itemKey);
        if (!state.collected) await setContentCollected(itemType, state.itemKey, true);
      });
      return;
    }
    if (busy || status.loading) return;
    lock(true);
    fail("");
    let previous = collected;
    try {
      const state = actionState(status.data ?? await api("skit/v2/actionStatus", {itemType, itemKey}), itemType, itemKey);
      previous = override?.identity === identity ? override.collected : state.collected;
      setOverride({identity, collected: !previous});
      const confirmed = await setContentCollected(itemType, state.itemKey, !previous);
      setOverride({identity, collected: confirmed.collected});
      if (!canonical) status.retry();
    } catch (e) {
      setOverride({identity, collected: previous});
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return { myScore: status.data?.myScore, collected, busy: busy || status.loading, error: error || status.error, toggle };
}
