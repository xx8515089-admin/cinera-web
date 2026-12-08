"use client";
import TransientNotice from "./TransientNotice";
import { translate } from "../lib/messages";
import { currentLanguage } from "../lib/language";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, records, Row, session } from "../lib/client";
import { Sheet } from "./UI";
import StoreCoinArt from "./StoreCoinArt";

export function nodeAccess(node?: Row) {
  if (!node || (node.isLogin !== undefined && ![0, 1].includes(node.isLogin))) return "unknown";
  const free = node.needPay === 0 || (node.needPay === undefined && node.coin === undefined);
  if (free && node.isLogin !== 1) return "allowed";
  if (!free && (node.needPay !== 1 || !Number.isSafeInteger(node.coin) || node.coin <= 0)) return "unknown";
  if (typeof node.unlocked !== "boolean") return "unknown";
  return node.unlocked ? "allowed" : free ? "login" : "purchase";
}

export function branchLabel(label: string, node?: Row) {
  if (node?.earlyAccess === 1) label += " · " + translate("Early access");
  const access = nodeAccess(node);
  if (access === "purchase") return label + " · " + node!.coin + " " + translate(node!.coin === 1 ? "coin" : "coins");
  return label;
}

export default function StoryAccessSheet({ publication, id, title, close, grant, login, coinStore, changed, onPurchased }: {
  publication: Row; id: string; title: string; close: () => void; grant: (fresh: Row) => void;
  onPurchased: () => void; login: () => void; coinStore: (close: () => void) => React.ReactNode; changed: () => void;
}) {
  const [quote, setQuote] = useState(publication);
  const [short, setShort] = useState(false);
  const [balanceNotice, setBalanceNotice] = useState(false);
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!balanceNotice) return;
    notice.current?.showPopover?.();
    const timer = window.setTimeout(() => setBalanceNotice(false), 2200);
    return () => window.clearTimeout(timer);
  }, [balanceNotice]);
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const purchaseConfirmed = useRef(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const node = records(quote.manifest.document.nodes).find(n => n.id === id);
  const access = nodeAccess(node);
  const price = access === "purchase" ? node?.coin : undefined;
  const signIn = !session();
  async function confirm(refreshOnly = false) {
    if (inFlight.current) return;

    if (signIn && (access === "purchase" || access === "login")) return login();
    inFlight.current = true;
    setBusy(true);
    const ctl = new AbortController();
    controller.current = ctl;
    const refresh = async () => {
      const fresh = await api("interactive/v1/play/manifest", {itemKey:quote.itemKey,
        publishedReleaseId:quote.publishedReleaseId, capabilities:"hls-fmp4"}, undefined, ctl.signal);
      if (ctl.signal.aborted) return;
      if (fresh.itemKey !== quote.itemKey || fresh.publishedReleaseId !== quote.publishedReleaseId ||
          fresh.manifestHash !== quote.manifestHash || fresh.manifest?.releaseId !== quote.publishedReleaseId) return changed();
      const target = records(fresh.manifest.document.nodes).find(n => n.id === id);
      if (!target && !purchaseConfirmed.current) return changed();
      setQuote(fresh);
      if (nodeAccess(target) === "allowed") return grant(fresh);
      if (purchaseConfirmed.current) throw Error("Could not refresh branch access.");
      if (nodeAccess(target) === "unknown") throw Error("Unable to verify branch access. Please retry.");
      if (nodeAccess(target) === "login" && session()) throw Error("Sign-in access could not be confirmed. Please retry.");
      return target;
    };
    let purchasePending = false;
    try {
      if (refreshOnly || purchaseConfirmed.current || error || access !== "purchase") {
        fail("");
        await refresh();
        return;
      }
      const verified = await refresh();
      if (ctl.signal.aborted || !verified || nodeAccess(verified) !== "purchase" || verified.coin !== price) return;
      const language = currentLanguage();
      const channelId = localStorage.getItem("channelId");
      purchasePending = true;
      const result = await api("interactive/v1/play/nodes/unlock", {}, {
        itemKey:String(quote.itemKey), publishedReleaseId:quote.publishedReleaseId, manifestHash:quote.manifestHash,
        nodeId:id, language, channelId,
      }, ctl.signal);
      if (result?.unlocked !== true || String(result.itemKey) !== String(quote.itemKey) || result.nodeId !== id ||
          !Number.isInteger(result.balance) || result.balance < 0 || !Number.isInteger(result.chargedCoins) ||
          result.chargedCoins < 0 || (result.alreadyUnlocked === true && result.chargedCoins !== 0))
        throw Error("Could not confirm branch purchase.");
      purchasePending = false;
      purchaseConfirmed.current = true;
      onPurchased();
      window.dispatchEvent(new Event("walletchange"));
      await refresh();
    } catch (e) {
      if (ctl.signal.aborted) return;
      if (e instanceof ApiError && Math.abs(e.code) === 401) login();
      else if (e instanceof ApiError && Math.abs(e.code) === 403) {
        try { await refresh(); } catch { if (!ctl.signal.aborted) fail("Could not refresh branch access."); }
      } else if (e instanceof ApiError && Math.abs(e.code) === 402) {
        setBalanceNotice(true);
        setShort(true);
      }
      else if (e instanceof ApiError && [404,409].includes(Math.abs(e.code)) && !purchaseConfirmed.current) changed();
      else if (purchasePending && (!(e instanceof ApiError) || Math.abs(e.code) >= 500 || [408,429].includes(Math.abs(e.code)))) {
        // An interrupted payment may already have settled. Refresh access before offering another purchase.
        try {
          window.dispatchEvent(new Event("walletchange"));
          await refresh();
        } catch {
          if (!ctl.signal.aborted) fail("Could not confirm your purchase. Retry to check branch access.");
        }
      } else fail(e instanceof Error ? e.message : "Could not verify branch access.");
    } finally {
      inFlight.current = false;
      if (!ctl.signal.aborted) setBusy(false);
    }
  }
  function closeStore() {
    setBalanceNotice(false);
    setShort(false);
    window.dispatchEvent(new Event("walletchange"));
    void confirm(true);
  }
  useEffect(() => {
    if (!short) return;
    const onReturn = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    window.addEventListener("pageshow", onReturn);
    return () => window.removeEventListener("pageshow", onReturn);
  }, [short]);
  if (short) return <Sheet key="store" variant="coinStore" title={translate("Top up coins")} close={closeStore}>
    {coinStore(closeStore)}
    {balanceNotice && <div ref={notice} className="codeSentNotice" popover="manual" role="status">{translate("Not enough coins to unlock this branch.")}</div>}
  </Sheet>;
  return <Sheet key="branch" variant="segment" title={access === "login" ? translate("Sign in to watch for free") : translate("Unlock this branch")}
    close={() => {if (!inFlight.current) close();}}>
    {title && <p>{title}</p>}
    {price !== undefined && <div className="segmentPrice">{translate("Branch price")} <strong><StoreCoinArt size={22}/>{price} {price === 1 ? translate("coin") : translate("coins")}</strong></div>}
    {error && <TransientNotice message={error} />}
    <button className="segmentAction" data-primary={!signIn} disabled={busy} aria-busy={busy} onClick={() => void confirm()}>
      {busy ? <span className="spinner" role="status" aria-label={translate("Checking branch access")} />
        : error || access === "unknown" || (!signIn && access === "login") ? translate("Retry") : signIn ? translate("Sign in") : translate("Unlock")}
    </button>
  </Sheet>;
}
