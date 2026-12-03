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
  window.dispatchEvent(new CustomEvent(changeEvent, { detail: { itemType, itemKey: state.itemKey } }));
  return state;
}

export function useContentCollection(itemType: string, itemKey: string, login: (afterSignIn?: () => Promise<void>) => void) {
  const supported = itemType === "3" || itemType === "4";
  const status = useData(supported && session() ? "skit/v2/actionStatus" : null, {itemType, itemKey});
  const canonical = status.data?.itemKey;
  const [busy, lock] = useState(false), [error, fail] = useState("");
  useEffect(() => {
    if (!supported) return;
    const changed = (event: Event) => {
      const target = (event as CustomEvent).detail;
      if (target.itemType === itemType && (target.itemKey === itemKey || target.itemKey === canonical)) status.retry();
    };
    window.addEventListener(changeEvent, changed);
    return () => window.removeEventListener(changeEvent, changed);
  }, [supported, itemType, itemKey, canonical, status.retry]);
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
    try {
      const state = actionState(status.data ?? await api("skit/v2/actionStatus", {itemType, itemKey}), itemType, itemKey);
      await setContentCollected(itemType, state.itemKey, !state.collected);
      if (!canonical) status.retry();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return { myScore: status.data?.myScore, collected: status.data?.isCollected === 1, busy: busy || status.loading, error: error || status.error, toggle };
}
