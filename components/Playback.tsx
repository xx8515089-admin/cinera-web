"use client";
import TransientNotice from "./TransientNotice";
import { translate } from "../lib/messages";
import StoreCoinArt from "./StoreCoinArt";
import FlutterIcon from "./FlutterIcon";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import {
  access,
  autoUnlockEpisodesEnabled,
  back,
  unlockCost,
  episodeNumber,
  episodeOwned,
  unpublishedHls,
  api,
  ApiError,
  go,
  isMember,
  link,
  mediaUrl,
  records,
  Row,
  session,
  truth,
  useData,
} from "../lib/client";
import { shortDramaCount, type EpisodeEngagement } from "../lib/shortDramaCounts";
import { compactEngagementCount, replaceAfterSheetClose, PlaybackAccessMarker, Cover, Empty, EpisodeSheet, Head, Notice, PlaybackButton, Sheet, Spinner } from "./UI";
import { CharacterEntry } from "./Characters";
import { API_BASE } from "../lib/transport";
import { attachHls, hlsBufferedToEnd } from "../lib/hlsPlayback";
import { watchEpisodeEnd } from "../lib/episodeEnd";
import { useContentCollection } from "../lib/contentCollection";
import { SoundChoice, usePlaybackSound } from "./PlaybackSound";
import { useFastForward } from "./useFastForward";
import Story from "./Story";
import StoryRating from "./StoryRating";
import EpisodeProgress from "./EpisodeProgress";
import VideoPager from "./VideoPager";
import RadioDetail from "./RadioDetail";
import CompletionSheet from "./CompletionSheet";
import ShortDetail from "./ShortDetail";
import VideoControls, { useSubtitles } from "./VideoControls";
import { readHistory, writeHistory } from "../lib/history";
function episodeHlsAddress(value: unknown, format: unknown) {
  const href = mediaUrl(value);
  if (!href) return;
  const url = new URL(href);
  if (url.protocol !== "https:" || url.username || url.password ||
      /\/skit\/(?:media\/play|play)\/?$/.test(url.pathname) ||
      (url.pathname.includes("/playback-private/v1/") && !url.search)) return;
  if (format !== "hls" && (format || !/\.m3u8$/i.test(url.pathname))) return;
  const signed = url.pathname.match(/\/short-drama-hls\/v2\/[^/]+\.\d{10}\.(\d{10})\.[^/]+\/master\.m3u8$/);
  const expiry = url.searchParams.get("exp") ?? signed?.[1];
  if (expiry && Number(expiry) <= Date.now() / 1000) return;
  return {url: href, format: "hls"};
}

async function authorizedEpisodeSource(skitId: string, id: string, signal?: AbortSignal) {
  const r = await api("skit/media/play", {skitId, dramaId:id, inlineMaster:"1"}, undefined, signal);
  if (r?.format !== "hls") throw unpublishedHls(skitId,id,r?.requestId);
  const playlist = typeof r.playlist === "string" && r.playlist.trimStart().startsWith("#EXTM3U")
    ? r.playlist.trimStart() : undefined;
  const direct = episodeHlsAddress(r.url, r.format);
  if (direct) return {...direct, playlist};
  // A gateway can serve the playlist itself, with relative or absolute child URLs.
  if (playlist && mediaUrl(r.url).startsWith(API_BASE)) return {url:r.url, format:"hls", playlist};
  throw Error("Missing playback authorization.");
}

function purchaseId(id: string) {
  const number = Number(id);
  return Number.isSafeInteger(number) && String(number) === id ? number : id;
}

function remember(scope: string, d: Row, n: number, progress = 0) {
  const { itemKey, itemType, title, cover } = d;
  writeHistory(scope, {
    itemKey, itemType, title, cover, episode: n, progress,
    genre: (d.genres || []).join(" / "),
    episodeName: (d.dramas || d.episodes || [])[n]?.title || "Episode " + (n + 1),
  });
}
function Video({
  url,
  format,
  playlist,
  next,
  played,
  subtitles,
  episodeFooter,
  shortDrama = false,
  unlockedEpisode = false,
  initialProgress = 0,
  active = true,
  onRetry,
  onSourceFailure,
  poster,
  rate,
  onRateChange,
}: {
  url: string;
  format: string;
  playlist?: string;
  next: () => void;
  played: (progress: number) => void;
  subtitles: unknown;
  episodeFooter?: React.ReactNode;
  shortDrama?: boolean;
  unlockedEpisode?: boolean;
  initialProgress?: number;
  poster?: string;
  rate?: number;
  onRateChange?: (value: number) => void;
  active?: boolean;
  onRetry?: () => void;
  onSourceFailure?: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null),
    [err, setErr] = useState(false),
    [paused, setPaused] = useState(false),
    [buffering, setBuffering] = useState(true),
    [controlsVisible, showControls] = useState(true);
  useEffect(() => {
    if (active && err) onSourceFailure?.();
  }, [active, err, onSourceFailure]);
  const gestureSurface = useRef<HTMLCanvasElement>(null);
  useFastForward(ref, active, url);
  const {muted, audiblePlayback} = usePlaybackSound();
  const [needsPlayTap, setNeedsPlayTap] = useState(false);
  const [railVisible, showRail] = useState(true);
  const finishEpisode = useEffectEvent(() => {
    if (active && !err) next();
  });
  useEffect(() => {
    const video = ref.current;
    if (!video || !active || !shortDrama) return;
    return watchEpisodeEnd(video, () => hlsBufferedToEnd(video), finishEpisode);
  }, [active, shortDrama, url, format, playlist]);
  useEffect(() => {
    const video = ref.current;
    const stage = video?.parentElement;
    if (!shortDrama || !active || !video || !stage) return;
    let timer: ReturnType<typeof setTimeout>;
    let singleTap: ReturnType<typeof setTimeout>;
    let previous: {x:number; y:number; time:number} | undefined;
    function scheduleHide() {
      clearTimeout(timer);
      if (!video!.paused) timer = setTimeout(() => {
        showRail(false);
        stage!.dispatchEvent(new Event("hide-episode-controls"));
      }, 5000);
    }
    function reveal() { showRail(true); scheduleHide(); }
    function tap(e: MouseEvent) {
      if (e.target !== gestureSurface.current || !video) return;
      const now = performance.now();
      const double = previous && now - previous.time < 300 && Math.hypot(e.clientX - previous.x, e.clientY - previous.y) <= 48;
      clearTimeout(singleTap);
      if (double) {
        previous = undefined;
        stage!.dispatchEvent(new CustomEvent("episode-double-tap", {detail:{x:e.clientX,y:e.clientY}}));
        scheduleHide();
      } else {
        previous = {x:e.clientX, y:e.clientY, time:now};
        singleTap = setTimeout(() => {
          showRail(visible => !visible);
          showControls(visible => !visible);
          scheduleHide();
        }, 300);
      }
    }
    stage.addEventListener("pointerdown", scheduleHide);
    stage.addEventListener("click", tap);
    video.addEventListener("playing", reveal);
    video.addEventListener("pause", reveal);
    reveal();
    return () => {
      clearTimeout(timer);
      clearTimeout(singleTap);
      stage.removeEventListener("pointerdown", scheduleHide);
      stage.removeEventListener("click", tap);
      video.removeEventListener("playing", reveal);
      video.removeEventListener("pause", reveal);
    };
  }, [active, shortDrama, url]);
  const startFraction = useRef(initialProgress);
  function restorePosition(video: HTMLVideoElement) {
    const fraction = startFraction.current;
    if (!(fraction > 0 && fraction < 1) || !Number.isFinite(video.duration) || video.duration <= 0) return;
    video.currentTime = video.duration * fraction;
    startFraction.current = 0;
  }
  const lastWrite = useRef(0);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState<[number, number][]>([]);
  const [controlTap, recordControlTap] = useState(0);
  const centerButtonVisible = active && !err && (needsPlayTap || paused || (controlsVisible && !buffering));
  const caption = useSubtitles(ref, subtitles);
  useEffect(() => {
    if (!centerButtonVisible || needsPlayTap || paused) return;
    const timer = setTimeout(() => showControls(false), 1000);
    return () => clearTimeout(timer);
  }, [centerButtonVisible, paused, controlTap, needsPlayTap]);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let detach: (() => void) | undefined;
    if (format === "hls" || /\.m3u8($|\?)/i.test(url))
      detach = attachHls(video,{url,playlist},()=>setErr(true));
    else video.src = url;
    return () => {
      detach?.();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [url, format, playlist]);
  useEffect(() => {
    const video = ref.current;
    if (!video || !active || rate === undefined) return;
    const holding = () => video.parentElement?.hasAttribute("data-fast-forward");
    const applyRate = () => {
      if (video.defaultPlaybackRate !== rate) video.defaultPlaybackRate = rate;
      if (!holding() && video.playbackRate !== rate) video.playbackRate = rate;
    };
    const syncFromPlayer = () => {
      if (video.readyState > 0 && !holding() && video.playbackRate !== rate) {
        onRateChange?.(video.playbackRate);
      }
    };
    applyRate();
    video.addEventListener("loadedmetadata", applyRate);
    video.addEventListener("ratechange", syncFromPlayer);
    return () => {
      video.removeEventListener("loadedmetadata", applyRate);
      video.removeEventListener("ratechange", syncFromPlayer);
    };
  }, [active, rate, onRateChange, url, format, playlist]);
  useEffect(() => {
    const video = ref.current;
    if (!video || !active) return;
    let cancelled = false;
    let progress: number | undefined;
    const sample = () => {
      if (Number.isFinite(video.duration) && video.duration > 0 && video.currentTime > 0)
        progress = video.currentTime / video.duration;
    };
    const save = () => {
      sample();
      if (progress !== undefined) played(progress);
    };
    video.addEventListener("timeupdate", sample);
    window.addEventListener("pagehide", save);
    let resumeWhenVisible = true;
    let retriedAbort = false;
    let retryTimer: ReturnType<typeof setTimeout>;
    let mutedForAutoplay = false;
    const restoreSound = (event: Event) => {
      if (!event.isTrusted || !mutedForAutoplay || !video.parentElement?.contains(event.target as Node)) return;
      mutedForAutoplay = false;
      video.muted = false;
    };
    const start = () => {
      if (cancelled || document.hidden || !resumeWhenVisible) return;
      resumeWhenVisible = false;
      video.play().catch(e => {
        if (cancelled) return;
        if (e.name === "AbortError") {
          resumeWhenVisible = true;
          if (!retriedAbort && video.readyState >= 2 && !document.hidden) {
            retriedAbort = true;
            retryTimer = setTimeout(start, 0);
          }
          return;
        }
        if (e.name === "NotAllowedError") {
          if (unlockedEpisode && !audiblePlayback.current && !video.muted && !document.hidden) {
            video.muted = true;
            mutedForAutoplay = true;
            resumeWhenVisible = true;
            start();
            return;
          }
          setNeedsPlayTap(true);
          setPaused(true);
          showControls(true);
        }
        else setErr(true);
      });
    };
    const visibility = () => {
      if (document.hidden) {
        resumeWhenVisible = resumeWhenVisible || !video.paused;
        video.pause();
      } else if (video.readyState >= 1) start();
    };
    document.addEventListener("click", restoreSound, true);
    if (video.readyState >= 1) start();
    video.addEventListener("loadedmetadata", start);
    video.addEventListener("canplay", start);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
      document.removeEventListener("click", restoreSound, true);
      save();
      video.removeEventListener("timeupdate", sample);
      window.removeEventListener("pagehide", save);
      video.removeEventListener("loadedmetadata", start);
      video.removeEventListener("canplay", start);
      document.removeEventListener("visibilitychange", visibility);
      video.pause();
    };
  }, [active, url, format, playlist, unlockedEpisode, audiblePlayback]);
  return (
    <>
      <video
        ref={ref}
        playsInline
        muted={!active || muted}
        data-chrome={paused || (shortDrama ? railVisible : controlsVisible) ? "visible" : "hidden"}
        poster={poster || undefined}
        onLoadedMetadata={e => restorePosition(e.currentTarget)}
        onProgress={e => {
          if (!episodeFooter) return;
          const ranges = e.currentTarget.buffered;
          setBuffered(Array.from({ length: ranges.length }, (_, i) => [ranges.start(i), ranges.end(i)]));
        }}
        onDurationChange={e => {
          restorePosition(e.currentTarget);
          setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0);
        }}
        preload="auto"
        onCanPlay={e => { restorePosition(e.currentTarget); setBuffering(false); }}
        onVolumeChange={e => {
          if (active && !e.currentTarget.paused && !e.currentTarget.muted) audiblePlayback.current = true;
        }}
        onPlaying={e => {
          if (active && !e.currentTarget.muted) audiblePlayback.current = true;
          setNeedsPlayTap(false);
          setBuffering(false);
          setPaused(false);
        }}
        onWaiting={() => setBuffering(true)}
        onPause={e => {
          setPaused(true);
          if (active && !document.hidden) showControls(true);
          const v = e.currentTarget;
          if (active && v.duration && v.currentTime > 0) played(v.currentTime / v.duration);
        }}
        onError={e => { if (e.currentTarget.error && e.currentTarget.error.code !== 1) setErr(true); }}
        onPlay={(e) => {
          lastWrite.current = Date.now();
          const v = e.currentTarget;
          if (active && Number.isFinite(v.duration) && v.duration > 0 && v.currentTime > 0) played(v.currentTime / v.duration);
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          setPosition(v.currentTime);
          if (active && Number.isFinite(v.duration) && v.duration > 0 && v.currentTime > 0 && Date.now() - lastWrite.current > 5000) {
            lastWrite.current = Date.now();
            played(v.currentTime / v.duration);
          }
        }}
        onEnded={() => { if (!shortDrama && active && !document.hidden) next(); }}
      />
      {active && !err && caption && <div className="episodeCaption" dir="auto" translate="no">{caption}</div>}
      {active && !err && <canvas ref={gestureSurface} width={1} height={1} className="videoGestureSurface" aria-hidden="true"
        onClick={shortDrama ? undefined : () => showControls(visible => !visible)} />}
      {active && !err && <SoundChoice onChange={mute => {
        if (ref.current) ref.current.muted = mute;
      }} />}
      {active && <div className="fastForwardHint" role="status">{translate("Speed: 2.0x")}
        <span aria-hidden="true"><FlutterIcon name="play_arrow_rounded" size={20}/><FlutterIcon name="play_arrow_rounded" size={20}/></span>
      </div>}
      {!err && buffering && !paused && <Spinner />}
      {centerButtonVisible && <PlaybackButton paused={paused} onClick={() => {
        const video = ref.current;
        if (!video) return;
        recordControlTap(tap => tap + 1);
        video.muted = muted;
        if (video.paused) void video.play().catch(() => setPaused(true));
        else video.pause();
      }} />}
      {episodeFooter && <div className="episodeFooter">{episodeFooter}
        <EpisodeProgress duration={duration} position={position} buffered={buffered} loading={!err && buffering && !paused}
          seek={value => { if (ref.current) ref.current.currentTime = value; setPosition(value); }} />
      </div>}
      {err && <p className="videoError" role="alert">{translate("Unable to play this episode.")} {onRetry && <button onClick={onRetry}>{translate("Retry")}</button>}</p>}
    </>
  );
}
export type CoinStoreRenderer = (beforeCheckout: () => void, close: () => void) => React.ReactNode;

// A swipe away and back can mount a second player before the purchase settles.
const episodePurchases = new Map<string, ReturnType<typeof api>>();
function buyEpisode(owner: string, skitId: string, id: string) {
  const key = JSON.stringify([owner, skitId, id]);
  const pending = episodePurchases.get(key);
  if (pending) return pending;
  const request = api("skit/buyDrama", {}, {skitId: purchaseId(skitId), dramaId: purchaseId(id)})
    .finally(() => episodePurchases.delete(key));
  episodePurchases.set(key, request);
  return request;
}

function shortEpisodeId(episode: Row) {
  return String(episode.dramaId ?? episode.drama_id ?? episode.episodeId ?? episode.episode_id ?? episode.id);
}

export function EpisodePlayer({
  episode,
  detail,
  info,
  login,
  next,
  previous,
  scope,
  index,
  openEpisodes, feedFooter, coinStore, engagement, onUnlocked,
  preview = false,
  active = true,
  onEnded,
  rate,
  onRateChange,
}: {
  episode: Row;
  detail: Row;
  info: Row;
  login: (action?: () => Promise<void>, cancel?: () => void) => void;
  next: () => void;
  previous?: () => void;
  scope: string;
  index: number;
  openEpisodes?: () => void;
  coinStore: CoinStoreRenderer;
  feedFooter?: React.ReactNode;
  engagement?: EpisodeEngagement;
  onUnlocked?: (id: string) => void;
  preview?: boolean;
  active?: boolean;
  onEnded?: () => void;
  rate?: number;
  onRateChange?: (value: number) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [localRate, setLocalRate] = useState(1);
  const selectedRate = rate ?? localRate;
  const changeRate = onRateChange ?? setLocalRate;
  const [initialProgress] = useState(() => {
    if (!openEpisodes) return 0;
    const saved = readHistory(scope).find(row => String(row.itemKey) === String(detail.itemKey) &&
      String(row.itemType) === String(detail.itemType) && Number(row.episode) === index);
    return Number(saved?.progress) || 0;
  });
  const fromFeed = !!feedFooter;
  const fullEpisode = !fromFeed && !preview;
  const logged = !!session(),
    member = isMember(info);
  const gate = access(episode, logged, member);
  const [quote, setQuote] = useState<Row>();
  const [confirmEpisode, setConfirmEpisode] = useState(false);
  const [topUp, setTopUp] = useState(false);
  const closeStore = () => {
    setTopUp(false);
    window.dispatchEvent(new Event("walletchange"));
  };
  useEffect(() => {
    if (!topUp) return;
    const returned = (event: PageTransitionEvent) => { if (event.persisted) closeStore(); };
    window.addEventListener("pageshow", returned);
    return () => window.removeEventListener("pageshow", returned);
  }, [topUp]);
  const cost = unlockCost(quote ?? episode);
  const id = shortEpisodeId(episode),
    skitId = String(detail.itemKey);
  const [block, setBlock] = useState(gate),
    [error, fail] = useState(""),
    [grant, setGrant] = useState<Row>(),
    [attempt, retry] = useState(0),
    [busy, lock] = useState(false);
  const canQuoteUnlock = block === "unlock" && cost !== undefined;
  const purchase = useRef<{owner:string; work:string; episode:string; source?:Row} | null>(null);
  const pendingCheck = useRef<{owner:string; work:string; episode:string; message?:string} | null>(null);
  const unlocking = useRef(false);
  const autoRetried = useRef(false);
  const [networkFailure, setNetworkFailure] = useState(false);
  const recoverSource = useCallback(() => {
    if (autoRetried.current) return;
    autoRetried.current = true;
    if (purchase.current) purchase.current.source = undefined;
    retry(value => value + 1);
  }, []);
  useEffect(() => {
    if (!active) autoRetried.current = false;
    else if (block === "play" && networkFailure) recoverSource();
  }, [active, block, networkFailure, recoverSource]);
  useEffect(() => {
    setBlock(gate);
  }, [gate]);
  useEffect(() => {
    if (block !== "play") {
      setGrant(undefined);
      return;
    }
    const ctl = new AbortController();
    fail("");
    setGrant(undefined);
    setNetworkFailure(false);
    async function fetchGrant() {
      const bought = purchase.current;
      const owner = session();
      if (bought && bought.owner === owner && bought.work === skitId && bought.episode === id) {
        return bought.source ?? authorizedEpisodeSource(skitId, id, ctl.signal);
      }
      const check = pendingCheck.current;
      if (check && check.owner === owner && check.work === skitId && check.episode === id) {
        try {
          const source = await authorizedEpisodeSource(skitId, id, ctl.signal);
          if (ctl.signal.aborted || owner !== session()) return;
          purchase.current = {owner, work:skitId, episode:id, source};
          onUnlocked?.(id);
          pendingCheck.current = null;
          window.dispatchEvent(new Event("walletchange"));
          return source;
        } catch (e) {
          if (ctl.signal.aborted) return;
          if (e instanceof ApiError && Math.abs(e.code) === 403) {
            pendingCheck.current = null;
            setBlock("unlock");
            fail(check.message || e.message);
            return;
          }
          throw e;
        }
      }
      let catalogEpisode = episode;
      if (attempt || fromFeed) {
        const fresh = await api("skit/v2/detail", {itemType:"2", itemKey:skitId}, undefined, ctl.signal);
        const match = String(fresh?.itemType) === "2" && String(fresh.itemKey) === skitId && records(fresh.dramas).find(row =>
          String(row.dramaId ?? row.episodeId ?? row.id) === id);
        if (!match) throw Error("Episode unavailable");
        catalogEpisode = match;
        const refreshedGate = access(match, logged, member);
        if (refreshedGate !== "play") {
          if (!ctl.signal.aborted) {
            setQuote(match);
            setBlock(refreshedGate);
          }
          return;
        }
      }
      if (access(catalogEpisode, logged, member) === "play") {
        const direct = episodeHlsAddress(catalogEpisode.dramaSerie, catalogEpisode.playbackFormat);
        if (direct) return direct;
      }
      return authorizedEpisodeSource(skitId, id, ctl.signal);
    }
    const source = fetchGrant();
    source
      .then((r) => {
        if (!ctl.signal.aborted && r) {
          if (!mediaUrl(r?.url)) throw Error("Missing playback authorization.");
          setGrant(r);
        }
      })
      .catch(async (e) => {
        if (ctl.signal.aborted) return;
        if (e instanceof ApiError && Math.abs(e.code) === 403 &&
            !(purchase.current?.owner === session() && purchase.current.work === skitId && purchase.current.episode === id)) {
          let rights = episode;
          if (access(episode, logged, member, 403) === "retry") {
            try {
              const detail = await api("skit/v2/detail", {itemType:"2", itemKey:skitId}, undefined, ctl.signal);
              const found = String(detail.itemKey) === skitId && records(detail.dramas).find(row =>
                String(row.dramaId ?? row.episodeId ?? row.id) === id);
              if (found) rights = found;
            } catch { /* A new playback attempt can retry the directory too. */ }
          }
          if (ctl.signal.aborted) return;
          setQuote(rights);
          const denied = access(rights, logged, member, 403);
          setBlock(denied === "retry" && !logged ? "login" : denied);
        }
        else if (e instanceof ApiError && Math.abs(e.code) === 401)
          setBlock("login");
        else if (e instanceof ApiError && Math.abs(e.code) === 404) fail("Episode unavailable");
        else {
          fail(e.message);
          setNetworkFailure(e instanceof TypeError || e.name === "TimeoutError");
        }
      });
    return () => ctl.abort();
  }, [
    id,
    skitId,
    block,
    attempt,
    gate,
    episode.dramaSerie,
    episode.playbackFormat,
    fromFeed,
    logged,
    member,
    episode,
  ]);
  const [checkingPrice, setCheckingPrice] = useState(false);
  const quoteRequest = useRef<AbortController | null>(null);
  useEffect(() => () => {
    quoteRequest.current?.abort();
    quoteRequest.current = null;
    setCheckingPrice(false);
  }, [active, scope, skitId, id]);
  async function openQuote() {
    if (cost !== undefined) { setConfirmEpisode(true); return; }
    if (quoteRequest.current) return;
    const ctl = new AbortController();
    quoteRequest.current = ctl;
    setCheckingPrice(true);
    fail("");
    try {
      const fresh = await api("skit/v2/detail", {itemType:"2", itemKey:skitId}, undefined, ctl.signal);
      if (ctl.signal.aborted) return;
      const row = String(fresh?.itemType) === "2" && String(fresh.itemKey) === skitId &&
        records(fresh.dramas).find(row => String(row.dramaId ?? row.drama_id ?? row.episodeId ?? row.episode_id ?? row.id) === id);
      if (!row) throw Error("Episode unavailable");
      setQuote(row);
      if (episodeOwned(row)) onUnlocked?.(id);
      const rights = access(row, !!session(), member);
      if (rights !== "unlock") { setBlock(rights); return; }
      if (unlockCost(row) === undefined) return;
      setConfirmEpisode(true);
    } catch (e) {
      if (!ctl.signal.aborted) fail((e as Error).message);
    } finally {
      if (quoteRequest.current === ctl) quoteRequest.current = null;
      if (!ctl.signal.aborted) setCheckingPrice(false);
    }
  }
  async function unlock() {
    if (unlocking.current || !active || block !== "unlock" || cost === undefined) return;
    unlocking.current = true;
    lock(true);
    fail("");
    try {
      const owner = session();
      if (!owner) {
        login();
        return;
      }
      const insufficientBalance = (error: unknown) => error instanceof ApiError &&
        (Math.abs(error.code) === 402 || /余额不足|金币不足|insufficient (?:coin|balance|fund)|not enough coins/i.test(error.message));
      try {
        const receipt = await buyEpisode(owner, skitId, id);
        if (owner !== session()) return;
        const matches = String(receipt?.skitId) === skitId && String(receipt?.dramaId) === id;
        if (matches || receipt == null || typeof receipt === "string") {
          purchase.current = {owner, work:skitId, episode:id};
          onUnlocked?.(id);
        } else {
          pendingCheck.current = {owner, work:skitId, episode:id};
        }
      } catch (e) {
        if (owner !== session()) return;
        if (insufficientBalance(e)) {
          setTopUp(true);
          return;
        }
        if (e instanceof ApiError) {
          const status = Math.abs(e.code);
          if (e.code !== -1 && status !== 408 && status !== 429 && !(status >= 500 && status < 600)) throw e;
        }
        // An ambiguous POST can already have charged the wallet. Retry only the media GET.
        pendingCheck.current = {owner, work:skitId, episode:id, message:e instanceof ApiError ? e.message : undefined};
      }
      retry((v) => v + 1);
      setBlock("play");
      if (!pendingCheck.current) window.dispatchEvent(new Event("walletchange"));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setConfirmEpisode(false);
      unlocking.current = false;
      lock(false);
    }
  }
  const automaticAttempt = useRef("");
  useEffect(() => {
    const owner = session();
    if (!active || !fullEpisode || !owner || member || block !== "unlock" ||
        cost === undefined || confirmEpisode || topUp || busy || !autoUnlockEpisodesEnabled()) return;
    const key = JSON.stringify([owner, skitId, id]);
    if (automaticAttempt.current === key) return;
    const ctl = new AbortController();
    // The directory can still describe the episode as locked after an earlier purchase.
    async function checkOwnership() {
      const fresh = await api("skit/v2/detail", {itemType:"2", itemKey:skitId}, undefined, ctl.signal);
      if (ctl.signal.aborted || owner !== session() || !autoUnlockEpisodesEnabled()) return;
      const row = String(fresh?.itemType) === "2" && String(fresh.itemKey) === skitId &&
        records(fresh.dramas).find(e => String(e.dramaId ?? e.episodeId ?? e.id) === id);
      if (!row) return;
      automaticAttempt.current = key;
      setQuote(row);
      if (episodeOwned(row)) onUnlocked?.(id);
      const rights = access(row, true, member);
      if (rights !== "unlock") { setBlock(rights); return; }
      if (unlockCost(row) !== undefined) await unlock();
    }
    void checkOwnership().catch(e => { if (!ctl.signal.aborted) fail((e as Error).message); });
    return () => ctl.abort();
  }, [active, fullEpisode, logged, member, block, cost, scope, skitId, id, confirmEpisode, topUp, busy]);
  const number = episodeNumber(episode);
  const views = shortDramaCount(episode, "view");
  const footer = feedFooter ?? (openEpisodes && <>
              <strong>{detail.title}</strong>
              {Array.isArray(detail.genres) && <small>{detail.genres.join(" · ")}</small>}
              <div className="episodeMeta">
                <button onClick={openEpisodes}>{translate("Episodes")} {number === undefined ? episode.episodeTitle : String(number).padStart(2, "0")}</button>
                {views !== undefined && <span><FlutterIcon name="visibility_rounded" size={16}/>{compactEngagementCount(views)}</span>}
              </div>
            </>);
  return (
    <div className="videoStage" ref={stage} data-active={active}>
      {grant && block === "play" ? (
        <>
          <Video
            active={active}
            rate={fullEpisode ? selectedRate : undefined}
            onRateChange={changeRate}
            shortDrama={fullEpisode}
            unlockedEpisode={fullEpisode && !!purchase.current}
            onSourceFailure={recoverSource}
            onRetry={() => {
              if (purchase.current) purchase.current.source = undefined;
              retry(value => value + 1);
            }}
            key={grant.url}
            poster={mediaUrl(episode.cover || detail.cover)}
            initialProgress={initialProgress}
            episodeFooter={footer}
            subtitles={episode.subtitles}
            url={grant.url}
            format={grant.format || ""}
            playlist={grant.playlist}
            next={onEnded ?? next}
            played={(progress) => { if (!preview) remember(scope, detail, index, progress); }}
          />
          {active && fullEpisode && engagement && <VideoControls
            engagement={engagement}
            stage={stage}
            selectedRate={selectedRate}
            onRateChange={changeRate}
            episode={episode}
            work={skitId}
            login={login}
          />}
        </>
      ) : (
        <>
          <Cover src={episode.cover || detail.cover} />
          {footer && <div className="episodeFooter">{footer}
            <EpisodeProgress loading={block === "play" && !error} />
          </div>}
          <div className="gate" data-access={block !== "play"}>
            {block === "unlock" && cost === undefined && <p>{translate("The price for this episode is unavailable.")}</p>}
            {block === "login" || block === "unlock" || block === "retry" ? (
              <button className="episodeAccessButton" disabled={busy || checkingPrice || confirmEpisode} onClick={() => {
                if (block === "login") login();
                else if (block === "unlock") void openQuote();
                else { retry(value => value + 1); setBlock("play"); }
              }}>
                {busy || checkingPrice || confirmEpisode ? <span className="spinner" role="status" aria-label={translate("Loading")} /> : <>
                  {canQuoteUnlock ? <img src="/images/playback-lock.png" width="18" height="18" alt="" /> :
                    <FlutterIcon name={block === "login" ? "person_rounded" : "refresh_rounded"} size={18} />}
                  <span>{translate(block === "login" ? "Log in to watch" : canQuoteUnlock ? "Unlock now" : "Retry")}</span>
                </>}
              </button>
            ) : (
              !error && <Spinner />
            )}
            {error && (
              <>
                <TransientNotice message={error} />
                {block === "play" && <button onClick={() => retry((v) => v + 1)}>{translate("Retry")}</button>}
              </>
            )}
          </div>
        </>
      )}
      {active && block === "unlock" && cost !== undefined && confirmEpisode && !topUp && <Sheet variant="segment"
        title={translate("Unlock this episode")} close={() => { if (!unlocking.current) setConfirmEpisode(false); }}>
        <div className="segmentPrice episodeQuote">
          <span className="episodeQuoteCover">{mediaUrl(episode.cover || detail.cover)
            ? <Cover src={episode.cover || detail.cover} /> : <FlutterIcon name="movie_outlined" size={24} />}</span>
          <span className="episodeQuoteText"><b>{detail.title}</b>
            <small>{(feedFooter && episode.episodeTitle) || (number === undefined ? episode.episodeTitle : translate("Episode") + " " + number)}</small>
          </span>
          <strong><StoreCoinArt size={22}/>{cost} {translate(cost === 1 ? "coin" : "coins")}</strong>
        </div>
        <button className="segmentAction" data-primary="true" disabled={busy} aria-busy={busy} onClick={unlock}>
          {busy ? <span className="spinner" role="status" aria-label={translate("Loading")} /> : translate("Unlock")}
        </button>
      </Sheet>}
      {active && topUp && <Sheet variant="coinStore" title={translate("Top up coins")} close={closeStore}>
        {coinStore(() => {}, closeStore)}
        <BalanceNotice />
      </Sheet>}
    </div>
  );
}
function BalanceNotice() {
  const [visible, setVisible] = useState(true);
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    notice.current?.showPopover?.();
    const timer = window.setTimeout(() => setVisible(false), 2200);
    return () => window.clearTimeout(timer);
  }, []);
  return visible ? <div className="balanceNotice" ref={notice} role="status" popover="manual">
    <span className="balanceWarning"><FlutterIcon name="warning_rounded" size={17} /></span>
    <span>{translate("Not enough coins.")}</span>
  </div> : null;
}

function StoryMenuBackdrop({ detail }: { detail: Row }) {
  const source = detail.presentation?.menuBackdrop;
  const publicUrl = mediaUrl(typeof source === "string" ? source : source?.publicUrl ?? source?.url);
  const mediaId = source?.mediaId || (!publicUrl && typeof source === "string" && /^[^\s/?:#]+$/.test(source) ? source : "");
  const grant = useData(mediaId ? "interactive/v1/play/media" : null, {
    itemKey: detail.itemKey, publishedReleaseId: detail.publishedReleaseId,
    manifestHash: detail.manifestHash, mediaId, capabilities:"hls-fmp4",
  }).data;
  let url = publicUrl || mediaUrl(detail.banner) || mediaUrl(detail.cover);
  if (grant?.media?.url && grant.mediaId === mediaId && grant.itemKey === detail.itemKey &&
      grant.publishedReleaseId === detail.publishedReleaseId && grant.manifestHash === detail.manifestHash) {
    try { url = mediaUrl(new URL(grant.media.url, API_BASE).href) || url; } catch {}
  }
  const y = detail.presentation?.backdropAlignmentY;
  return <div className="storyMenuArt" style={{objectPosition: "50% " + (Number.isFinite(y) && Math.abs(y) <= 1 ? (y + 1) * 50 : 0) + "%"}}><Cover src={url} /></div>;
}

export function Detail({
  coinStore,
  type,
  id,
  info,
  login,
  scope,
  episode, radioMini,
}: {
  radioMini?: {open: () => void; close: () => void};
  coinStore: (beforeCheckout: () => void, close: () => void) => React.ReactNode;
  type: string;
  id: string;
  info: Row;
  login: (action?: () => Promise<void>, cancel?: () => void) => void;
  scope: string;
  episode?: string;
}) {
  const req = useData("skit/v2/detail", { itemType: type, itemKey: id }),
    d = req.data;
  const episodeEngagement = useRef<EpisodeEngagement>(new WeakMap());
  const collection = useContentCollection(type, id, login);
  const [myScore, setMyScore] = useState<number>();
  const [ratingTotals, setRatingTotals] = useState<{source: Row; totals: Row}>();
  const [sheet, show] = useState(false),
    [busy, lock] = useState(false),
    [collected, mark] = useState<boolean>(),
    [error, fail] = useState("");
  const [rate, setRate] = useState(1);
  const lastMediaConflict = useRef("");
  const [resume, setResume] = useState<"loading" | "start" | "continue" | "restart">("loading");
  const [completed, setCompleted] = useState(false);
  // Detail is keyed by account and work. Keep confirmed grants when switching episodes.
  const [unlockedEpisodes, setUnlockedEpisodes] = useState<ReadonlyMap<string, Row>>(new Map());
  const onUnlocked = useCallback((episodeId: string) => {
    const row = records(d?.dramas).find(e => shortEpisodeId(e) === episodeId);
    if (!row || episodeOwned(row)) return;
    setUnlockedEpisodes(previous => previous.has(episodeId) ? previous :
      new Map(previous).set(episodeId, {...row, isUnlocked:true}));
  }, [d]);
  if (!d && req.loading && type === "4" && episode !== undefined)
    return <div className="story">
      <div className="storyOpening" aria-hidden="true" />
      <div className="storyTop"><button aria-label={translate("Back")} onClick={back}><FlutterIcon name="caretLeft" size={20} /></button></div>
      <Spinner />
    </div>;
  if (!d)
    return (
      <>
        <Head title="" />
        <Notice state={req} />
      </>
    );
  if (String(d.itemType) !== type || String(d.itemKey) !== id)
    return (
      <>
        <Head title="" />
        <Empty>{translate("Content unavailable")}</Empty>
      </>
    );
  const eps = type === "2" ? records(d.dramas).map(ep => unlockedEpisodes.get(shortEpisodeId(ep)) ?? ep)
    : records(type === "3" ? d.episodes : d.chapters);
  let n = 0;
  if (episode !== undefined && type !== "4") {
    const index = Number(episode);
    if (type === "3" && /^0[0-9]+$/.test(episode)) {
      n = eps.findIndex((ep, i) => Number(ep.episodeNumber ?? i + 1) === index);
    } else if (/^(0|[1-9]\d*)$/.test(episode) && eps[index]) {
      n = index;
    } else if (type === "2") {
      const episodeId = episode.replace(/^id-/, "");
      n = eps.findIndex(ep => String(ep.dramaId ?? ep.episodeId ?? ep.id) === episodeId);
    } else {
      n = eps.findIndex(ep => String(ep.episodeKey) === episode);
    }
    if (n < 0) return <><Head title="" /><Empty>{translate("Episode unavailable")}</Empty></>;
  }
  const current = eps[n],
    saved = collected ?? truth(d.isCollected ?? d.collected);
  const play = (i: number) => {
    show(false);
    setCompleted(false);
    const path = link(d) + "/watch/" + i;
    if (type === "2" && episode !== undefined) replaceAfterSheetClose(path);
    else go(path);
  };
  async function collect() {
    if (!session()) {
      login();
      return;
    }
    if (busy) return;
    lock(true);
    fail("");
    mark(!saved);
    try {
      await api("skit/collect", {}, { skitId: Number(id), status: saved ? 0 : 1 });
    } catch (e) {
      mark(saved);
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const membershipExpiry = info.memberDate ?? info.memberExpireTime ?? info.memberExpireAt ?? info.vipExpireTime ??
    info.vipExpireAt ?? info.subscriptionExpireTime ?? info.subscriptionExpireAt ?? info.subscriptionEndTime ?? info.subscriptionEndAt;
  const chapter = episode?.startsWith("chapter-")
    ? episode.slice(8)
    : episode && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(episode) ? episode.toLowerCase() : undefined;
  if (type === "4")
    return (
      <>
      <Story key={JSON.stringify([scope,id,d.publishedReleaseId,isMember(info),membershipExpiry])}
        membershipExpiry={membershipExpiry} onResume={setResume} refreshDetail={mediaId => {
          if (mediaId) {
            const conflict = JSON.stringify([scope,id,d.publishedReleaseId,d.manifestHash,mediaId]);
            if (lastMediaConflict.current === conflict) return;
            lastMediaConflict.current = conflict;
          } else lastMediaConflict.current = "";
          req.retry();
        }} coinStore={coinStore} login={login} detail={d} scope={scope} chapter={chapter} playing={episode !== undefined} />
      {episode === undefined && <div className="storyMenu" data-style={d.style}>
        <StoryMenuBackdrop detail={d} />
        <header className="storyMenuNav">
          <button aria-label={translate("Back")} onClick={back}><FlutterIcon name={Number(d.style) === 1 ? "arrowLeft" : "caretLeft"} size={Number(d.style) === 1 ? 24 : 20} /></button>
          <CharacterEntry key={id} work={id} />
        </header>
        <div className="storyMenuScroll"><article>
          {collection.error && <TransientNotice message={collection.error} />}
          <h1 data-long={d.title?.length > 20}>{d.title}</h1>
          <small>{translate("INTERACTIVE STORY")}</small>
          <StoryRating detail={d} totals={ratingTotals && ratingTotals.source === d ? ratingTotals.totals : d}
            myScore={myScore ?? collection.myScore} login={login} onSaved={setMyScore}
            onTotals={totals => setRatingTotals({source:d, totals})} refreshDetail={req.retry} />
          {d.description && <p>{d.description}</p>}
          {Number(d.style) === 1 && <small className="branchLabel">BRANCH CUT</small>}
          <div className="storyMenuActions">
            <button disabled={resume === "loading"} onClick={() => {
              play(0);
              if (resume === "restart") history.replaceState({...history.state,
                restartStory:["story",scope,id,d.publishedReleaseId,d.manifestHash].join(":")},"");
            }}>
              {Number(d.style) !== 1 && <FlutterIcon name="play" size={18} />}
              {Number(d.style) === 1
                ? resume === "loading" ? <span className="spinner" role="status" aria-label={translate("Loading")} />
                  : translate(resume === "restart" ? "RESTART  ›" : resume === "continue" ? "CONTINUE  ›" : "BEGIN  ›")
                : translate(resume === "restart" ? "Restart story" : resume === "continue" ? "Continue" : "Start Game")}
            </button>

          </div>
        </article></div>
      </div>}
      </>
    );
  function episodeMarker(ep: Row) {
    const gate = access(ep, !!session(), isMember(info));
    if (gate === "login") return "login";
    return gate === "unlock" && unlockCost(ep) !== undefined ? "unlock" : null;
  }

  if (type === "2" && episode === undefined) {
    const last =
      Number(
        readHistory(scope).find(
          (row) => String(row.itemKey) === id && String(row.itemType) === type,
        )?.episode,
      ) || 0;
    const currentEpisode = Math.max(0, Math.min(last, eps.length - 1));
    const previewUrl = mediaUrl(d.previewVideo || d.trailerUrl);
    return (
      <ShortDetail
        detail={d}
        episodes={eps}
        currentEpisode={currentEpisode}
        saved={saved}
        busy={busy}
        collect={collect}
        error={error}
        watch={(i) => play(i ?? currentEpisode)}
        marker={episodeMarker}
        preview={
          previewUrl ? (
            <div className="videoStage">
              <Video url={previewUrl} format="" subtitles={[]} next={() => {}} played={() => {}} />
            </div>
          ) : eps[0] && (
            <EpisodePlayer coinStore={coinStore} onUnlocked={onUnlocked}
              detail={d}
              preview
              episode={eps[0]}
              info={info}
              login={login}
              scope={scope}
              index={0}
              previous={() => {}}
              next={() => {
                if (eps.length > 1) play(1);
              }}
            />
          )
        }
      />
    );
  }
  if (type === "3") {
    const last = readHistory(scope).find(row => String(row.itemType) === type && String(row.itemKey) === id);
    const initial = episode === undefined ? Number(last?.episode || 0) : n;
    return <RadioDetail mini={radioMini} key={scope + ":" + id + ":" + episode} detail={d} episodes={eps}
      login={login} coinStore={coinStore} refreshDirectory={req.retry}
      initial={eps[initial] ? initial : 0}
      saved={collection.collected} busy={collection.busy} collect={collection.toggle} error={collection.error || ""} remember={i => remember(scope, d, i)} />;
  }
  const buttons = (
    <div className="episodeGrid">
      {eps.map((e, i) => (
        <button
          className={episode !== undefined && i === n ? "on" : ""}
          key={i}
          onClick={() => play(i)}
        >
          {type === "2" && <PlaybackAccessMarker kind={episodeMarker(e)} />}
          {episodeNumber(e) ?? e.episodeTitle ?? translate("Episode")}
        </button>
      ))}
    </div>
  );
  return (
    <>
      {!(episode !== undefined && current) && <Head title="" />}
      {episode !== undefined && current ? (
        <>
          <div className="playback">
              <div className="episodeNav">
                <button aria-label={translate("Back")} onClick={back}><img src="/images/CaretLeft.png" alt="" /></button>
                <button aria-label={translate("Episodes")} onClick={() => show(true)}><img src="/images/filter.png" alt="" /></button>
              </div>
              <VideoPager index={n} count={eps.length} select={play} page={i => {
                const ep = eps[i], active = i === n;
                if (!active && access(ep, !!session(), isMember(info)) !== "play") return <Cover src={ep.cover || d.cover} />;
                return <EpisodePlayer coinStore={coinStore} onUnlocked={onUnlocked} engagement={episodeEngagement.current}
                  key={String(ep.dramaId ?? ep.episodeId ?? ep.id ?? i)}
                  active={active}
                  rate={rate} onRateChange={setRate}
                  openEpisodes={() => show(true)}
                  detail={d} episode={ep} info={info} login={login} scope={scope} index={i}
                  next={() => { if (i + 1 < eps.length) play(i + 1); }}
                  onEnded={() => {
                    if (i + 1 < eps.length) play(i + 1);
                    else setCompleted(true);
                  }}
                />;
              }} />
              {completed && <CompletionSheet skitId={id}
                dramaId={current.dramaId ?? current.episodeId ?? current.id ?? current.episodeNumber ?? n + 1}
                close={() => setCompleted(false)} onRated={() => replaceAfterSheetClose(link(d))} />}
          </div>

        </>
      ) : (
        <>
          <div className="detailCover">
            <Cover src={d.cover || d.banner} />
          </div>
          <article>
            <h1>{d.title}</h1>
            <small>{(d.tags || []).join(" · ")}</small>
            <p>{d.description}</p>
            <div className="actions">
              <button
                className="primary"
                disabled={!eps.length && type !== "4"}
                onClick={() => play(0)}
              >
                <FlutterIcon name="play_arrow_rounded" size={20} /> {type === "3" ? translate("Start playback") : translate("Watch Now")}
              </button>
              <button disabled={busy} onClick={collect}>
                <FlutterIcon name={saved ? "check_rounded" : "add_rounded"} /> {translate(saved ? "Saved" : "Save")}
              </button>
            </div>
            <h2>
              {type === "4" ? translate("Chapters") : translate("Episodes")}　{eps.length}
            </h2>
            {type === "4"
              ? eps.map((c, i) => <p key={i}>{c.title || c.chapterTitle}</p>)
              : buttons}
          </article>
        </>
      )}
      {error && <TransientNotice message={error} />}
      {sheet && (
        <EpisodeSheet episodes={eps} current={n} marker={episodeMarker} play={play} close={() => show(false)} />
      )}
    </>
  );
}
