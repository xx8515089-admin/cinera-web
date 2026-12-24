"use client";
import TransientNotice from "./TransientNotice";
import { translate } from "../lib/messages";
import { shortDramaCount } from "../lib/shortDramaCounts";
import FlutterIcon from "./FlutterIcon";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { back, episodeNumber, go, link, mediaUrl, Row } from "../lib/client";
export function Head({ title, action, onBack = back }: { title: string; action?: React.ReactNode; onBack?: () => void }) {
  return (
    <header className="bar">
      <button aria-label={translate("Back")} onClick={onBack}>
        <img src="/images/CaretLeft.png" width="24" height="24" alt="" />
      </button>
      <strong>{title}</strong>
      {action ?? <span />}
    </header>
  );
}
export function AccountListBar({ title, titleId, onBack = back }: { title: string; titleId?: string; onBack?: () => void }) {
  return (
    <header className="bar accountListBar">
      <button aria-label={translate("Back")} onClick={onBack}><FlutterIcon name="arrow_back_ios_new_rounded" size={20} /></button>
      <strong id={titleId}>{title}</strong>
    </header>
  );
}
export function Spinner() {
  return <div className="loadingCenter" role="status" aria-label={translate("Loading")}><span className="spinner" /></div>;
}

export function PlaybackButton({ paused, onClick }: { paused: boolean; onClick: () => void }) {
  return (
    <button type="button" className="centerPlayback" aria-label={paused ? translate("Resume") : translate("Pause")} onClick={onClick}>
      <FlutterIcon name={paused ? "play_arrow_rounded" : "pause_rounded"} />
    </button>
  );
}

export function Notice({
  state,
}: {
  state: { loading?: boolean; error?: string; retry: () => void };
}) {
  return state.loading ? (
    <Spinner />
  ) : state.error ? (
    <div className="empty">
      <TransientNotice message={state.error} />
      <button onClick={state.retry}>{translate("Retry")}</button>
    </div>
  ) : null;
}
export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="empty">
      <img width="80" src="/images/empty.png" alt="" />
      <p>{children}</p>
    </div>
  );
}
export function Cover({ src, alt = "" }: { src: unknown; alt?: string }) {
  const url = mediaUrl(src);
  return url ? (
    <img className="cover" loading="lazy" src={url} alt={alt} />
  ) : (
    <span className="cover" />
  );
}
export function compactEngagementCount(value: number) {
  if (value >= 1e9) return (value / 1e9).toFixed(1) + "b";
  if (value >= 1e6) return (value / 1e6).toFixed(1) + "m";
  if (value >= 1e3) return (value / 1e3).toFixed(1) + "k";
  return String(value);
}

function TrendingCard({ item, mixed }: { item: Row; mixed: boolean }) {
  return (
    <button className="trendingCard" onClick={() => go(link(item))}>
      <span className="trendingArt">
        <Cover src={item.cover || item.banner} />
        <span aria-hidden="true" className="trendingPlay"><FlutterIcon name="play_arrow_rounded" size={32} /></span>
      </span>
      <span className="trendingFoot">
        <span className="trendingText">
          <strong>{item.title}</strong>
          {mixed && <small>{["", "", "Short drama", "Audio drama", "Interactive story"][item.itemType]}</small>}
          {+item.itemType === 2 && (
            <span className="trendingCounts">
              {[
                { count: shortDramaCount(item, "collect"), icon: "star2", label: "Favorites" },
                { count: shortDramaCount(item, "like"), icon: "heart2", label: "Likes" },
              ].filter(({ count }) => count !== undefined).map(({ count, icon, label }) => (
                <span key={icon}><img src={"/images/" + icon + ".png"} alt={label} />{compactEngagementCount(Number(count))}</span>
              ))}
            </span>
          )}
        </span>
        <img width="62" height="62" src="/images/PlayCircle3.png" alt="" />
      </span>
    </button>
  );
}

function ShelfCover({src}: {src:unknown}) {
  const url = mediaUrl(src);
  const [loaded, setLoaded] = useState("");
  return <span className="shelfArt">
    {url ? <img className="cover" loading="lazy" src={url} alt="" onLoad={()=>setLoaded(url)}/> : <span className="cover"/>}
    {url && loaded === url && <img className="shelfPlay" width="36" height="36" src="/images/PlayCircle2.png" alt=""/>}
  </span>;
}

export function Cards({
  items,
  mode = "grid",
  mixed = false,
}: {
  items: Row[];
  mode?: string;
  mixed?: boolean;
}) {
  if (mode === "wide") {
    return <div className="cards wide">{items.map(item => (
      <TrendingCard key={link(item)} item={item} mixed={mixed} />
    ))}</div>;
  }
  return (
    <div className={"cards " + mode}>
      {items.map((i, n) => (
        <button className="card" key={link(i) + n} onClick={() => go(link(i))}>
          {mode === "homeRank" && <span className="rankNumber">{n + 1}</span>}
          {mode === "shelf" ? <ShelfCover src={i.cover || i.banner}/> : <Cover src={i.cover || i.banner} />}
          <div>
            {mode === "rank" && <small>#{n + 1} </small>}
            <b>{i.title}</b>
            {mixed && (
              <small>
                {
                  ["", "", "Short drama", "Audio drama", "Interactive story"][
                    i.itemType
                  ]
                }
              </small>
            )}
          </div>
          {mode === "homeRank" && <img src="/images/PlayCircle2.png" width="36" height="36" alt="" />}
        </button>
      ))}
    </div>
  );
}
export type AccessMarker = "login" | "unlock" | null;
export function PlaybackAccessMarker({kind, size = 14}: {kind: AccessMarker; size?: number}) {
  if (kind === "login") return <span>{translate("Login")}</span>;
  if (kind === "unlock") return <img src="/images/playback-lock.png" width={size} height={size} alt={translate("Locked")} />;
  return null;
}

export function EpisodeSheet({ episodes, current, marker, play, close }: {
  episodes: Row[]; current: number; marker: (episode: Row) => AccessMarker;
  play: (index: number) => void; close: () => void;
}) {
  const [group, selectGroup] = useState(() => Math.floor(current / 20));
  const groups = Math.ceil(episodes.length / 20);
  return <Sheet variant="episodes" title={translate("Episodes List")} close={close}>
    {!episodes.length && <p>{translate("No episodes available")}</p>}
    {groups > 1 && <div className="episodeGroups">{Array.from({length: groups}, (_, i) =>
      <button key={i} aria-pressed={i === group} onClick={() => selectGroup(i)}>{i * 20 + 1} - {Math.min((i + 1) * 20, episodes.length)}</button>
    )}</div>}
    <div className="episodeTiles">{episodes.map((ep, i) => {
      const number = episodeNumber(ep);
      if (Math.floor(i / 20) !== group) return null;
      const kind = marker(ep);
      return <button key={ep.dramaId ?? i} aria-pressed={i === current} onClick={() => play(i)}>
        {kind && <small><PlaybackAccessMarker kind={kind} /></small>}{number ?? ep.episodeTitle ?? translate("Episode")}
      </button>;
    })}</div>
  </Sheet>;
}

// Actions can unmount the owning page immediately. Keep only its last painted
// sheet for the exit animation; the native dialog releases focus as usual.
function closeSheet(dialog: HTMLDialogElement) {
  if (!dialog.open) return;
  const bounds = dialog.getBoundingClientRect();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!dialog.hasAttribute("data-entering") || reduced || !dialog.isConnected || bounds.top >= innerHeight) {
    dialog.close();
    return;
  }
  const layer = document.createElement("div");
  layer.className = "sheetExitLayer";
  layer.inert = true;
  layer.setAttribute("aria-hidden", "true");
  const backdrop = getComputedStyle(dialog, "::backdrop");
  layer.style.setProperty("--sheet-backdrop-opacity", backdrop.opacity);
  layer.style.backgroundColor = backdrop.backgroundColor;
  layer.style.backdropFilter = backdrop.backdropFilter;
  const copy = dialog.cloneNode(true) as HTMLDialogElement;
  copy.querySelectorAll("[id]").forEach(el => el.removeAttribute("id"));
  copy.removeAttribute("aria-labelledby");
  copy.removeAttribute("data-entering");
  copy.classList.add("sheetExiting");
  // The copy is outside the modal top layer. Anchor its first frame to
  // the painted rectangle, including an interrupted entrance or a resized sheet.
  Object.assign(copy.style, {
    inset:"auto", top:bounds.top + "px", left:bounds.left + "px",
    width:bounds.width + "px", height:bounds.height + "px", margin:"0",
  });
  copy.style.setProperty("--sheet-travel", Math.max(0, innerHeight - bounds.top) + "px");
  layer.append(copy);
  document.body.append(layer);
  const body = copy.querySelector(".sheetBody");
  if (body) body.scrollTop = dialog.querySelector(".sheetBody")?.scrollTop ?? 0;
  dialog.close();
  const remove = () => layer.remove();
  copy.addEventListener("animationend", event => { if (event.target === copy) remove(); });
  window.setTimeout(remove, 350);
}

// A modal occupies one browser-history entry, like a Flutter modal route.
// Nested sheets share the entry and re-arm it while a lower sheet stays open.
const sheetDismissals = new Map<HTMLDialogElement, () => void>();
let closingEntry: {url:string; state:Record<string, unknown>; afterClose?: () => void} | undefined;
// When changing episodes, replace the player entry underneath the sheet.
export function replaceAfterSheetClose(path: string) {
  if (!history.state?.cineraSheet) return go(path, true);
  if (closingEntry) return;
  const {cineraSheet, ...state} = history.state;
  closingEntry = {url:location.href, state, afterClose:() => go(path, true)};
  history.back();
}
function syncSheetHistory() {
  if (closingEntry) return;
  if (sheetDismissals.size && !history.state?.cineraSheet) {
    history.pushState({...history.state, cineraSheet:true}, "");
  } else if (!sheetDismissals.size && history.state?.cineraSheet) {
    const {cineraSheet, ...state} = history.state;
    closingEntry = {url:location.href, state};
    history.back();
  }
}
function sheetHistoryChanged() {
  const cleanup = closingEntry;
  closingEntry = undefined;
  // Keep changes made by the sheet (including story login handoff state).
  if (cleanup && cleanup.url === location.href) {
    history.replaceState(cleanup.state, "");
    cleanup.afterClose?.();
  }
  if (!cleanup && !history.state?.cineraSheet) {
    const top = Array.from(sheetDismissals.keys()).reverse().find(dialog => dialog.open);
    if (top) sheetDismissals.get(top)?.();
  }
  window.setTimeout(syncSheetHistory, 0);
}

export function Sheet({ title, close, backAction, children, routeBacked = false, variant = "actions" }: {
  title: string; close: () => void; routeBacked?: boolean; backAction?: () => void; children: React.ReactNode;
  variant?: "feedback" | "actions" | "episodes" | "radio" | "chapters" | "login" | "completion" | "confirmation" | "audioUnlock" | "more" | "report" | "subscription" | "subscriptionDetail" | "subscriptionPlans" | "payment" | "coinStore" | "segment";
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const dismiss = useRef(close);
  useLayoutEffect(() => { dismiss.current = close; });
  const ownsRoute = routeBacked || close === back;
  useLayoutEffect(() => {
    const el = dialog.current;
    if (!el || ownsRoute) return;
    window.addEventListener("popstate", sheetHistoryChanged);
    sheetDismissals.set(el, () => dismiss.current());
    syncSheetHistory();
    return () => {
      sheetDismissals.delete(el);
      // A closing sheet may immediately be replaced by another.
      window.setTimeout(syncSheetHistory, 0);
    };
  }, [ownsRoute]);
  const drag = useRef<{ y: number; height: number } | null>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const view = window.visualViewport;
    const el = dialog.current;
    if (!view || !el || !el.querySelector("input, textarea")) return;
    el.dataset.keyboardAware = "";
    const keyboard = () => {
      el.style.setProperty("--keyboard-inset", Math.max(0, innerHeight - view.height - view.offsetTop) + "px");
      el.style.setProperty("--sheet-viewport", view.height + "px");
    };
    keyboard();
    view.addEventListener("resize", keyboard);
    view.addEventListener("scroll", keyboard);
    return () => {
      view.removeEventListener("resize", keyboard);
      view.removeEventListener("scroll", keyboard);
    };
  }, [variant]);
  useLayoutEffect(() => {
    const d = dialog.current;
    if (!d) return;
    document.querySelectorAll(".sheetExitLayer").forEach(layer => layer.remove());
    // Let the native dialog place focus at its final layout before moving it.
    d.removeAttribute("data-entering");
    d.showModal();
    d.style.setProperty("--sheet-travel", (innerHeight - d.getBoundingClientRect().top) + "px");
    if (d.dataset.sheet !== "audioUnlock" && d.dataset.sheet !== "subscriptionDetail") d.setAttribute("data-entering", "");
    return () => closeSheet(d);
  }, []);
  const customHeader = variant === "coinStore" || variant === "subscriptionPlans";
  return (
    <dialog ref={dialog} data-sheet={variant} aria-label={customHeader ? title : undefined} aria-labelledby={customHeader ? undefined : titleId}
      onCancel={event => { event.preventDefault(); close(); }}
      onClick={event => { if (event.target === dialog.current) close(); }}>
      <div className="sheet">
        {variant === "subscriptionDetail" ? <AccountListBar title={title} titleId={titleId} onBack={close} /> : !customHeader && <div className="sheetHead"
          onPointerDown={event => {
            if ((variant !== "radio" && variant !== "completion") || (event.target as Element).closest("button")) return;
            drag.current = {y: event.clientY, height: dialog.current!.offsetHeight};
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event => {
            if (!drag.current) return;
            const dy = event.clientY - drag.current.y;
            if (variant === "completion") dialog.current?.style.setProperty("--completion-drag", Math.max(0, dy) + "px");
            else dialog.current?.style.setProperty("--radio-height", (drag.current.height - dy) + "px");
          }}
          onPointerUp={event => {
            if (variant === "completion" && drag.current && event.clientY - drag.current.y > drag.current.height / 3) close();
          }}
          onLostPointerCapture={() => { drag.current = null; dialog.current?.style.removeProperty("--completion-drag"); }}>
          {backAction && <button className="loginBack" aria-label={translate("Back")} onClick={backAction}><FlutterIcon name="arrowLeft" size={18} /></button>}
          <h2 id={titleId}>{title}</h2>
          {variant !== "confirmation" && variant !== "audioUnlock" && <button aria-label={translate("Close")} onClick={close}>{variant === "login" ? <img width="20" height="20" src="/images/arrow-down.png" alt="" /> : null}</button>}
        </div>}
        <div className="sheetBody">{children}</div>
      </div>
    </dialog>
  );
}
export function Nav({ active }: { active: string }) {
  const tabs = [
    ["discover", "Discover", "home"],
    ["for-you", "For You", "foryou"],
    ["my-list", "My List", "mylist"],
    ["me", "Me", "profile"],
  ];
  const capsule = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = capsule.current;
    if (!el) return;
    const selected = el.querySelector<HTMLButtonElement>("button.selected");
    const label = selected?.querySelector("b");
    function measure() {
      if (!el) return;
      const available = el.clientWidth - 12;
      const width = label ? label.scrollWidth + 50 : available / 4;
      const fits = !!label && width + 132 <= available;
      el.dataset.label = String(fits);
      el.style.setProperty(
        "--selectedWidth",
        (fits ? width : available / 4) + "px",
      );
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    let alive = true;
    document.fonts.ready.then(() => {
      if (alive) measure();
    });
    return () => {
      alive = false;
      ro.disconnect();
    };
  }, [active]);
  return (
    <nav className="bottomNav">
      <button
        className={"glass playTab " + (active === "play" ? "selected" : "")}
        onClick={() => go("/play")}
      >
        <FlutterIcon name="gameController" size={26} />
        {translate("Play")}
      </button>
      <div
        className="glass capsule"
        ref={capsule}
        style={
          {
            "--selectedIndex": Math.max(
              0,
              tabs.findIndex(([id]) => id === active),
            ),
          } as React.CSSProperties
        }
      >
        <span
          aria-hidden="true"
          className={"navMarker " + (active === "play" ? "hidden" : "")}
        />
        {tabs.map(([id, label, icon]) => (
          <button
            aria-label={translate(label)}
            aria-current={active === id ? "page" : undefined}
            key={id}
            className={active === id ? "selected" : ""}
            onClick={() => go("/" + id)}
          >
            <img
              width="24"
              height="24"
              src={
                "/images/" + (active === id ? "active-" : "") + icon + ".png"
              }
              alt=""
            />
            {active === id && <b>{translate(label)}</b>}
          </button>
        ))}
      </div>
    </nav>
  );
}
