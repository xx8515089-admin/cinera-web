"use client";
import { createPortal } from "react-dom";
import AudioMiniPlayer from "./AudioMiniPlayer";
import TransientNotice from "./TransientNotice";
import { translate } from "../lib/messages";
import { SoundChoice, usePlaybackSound } from "./PlaybackSound";
import { currentLanguage } from "../lib/language";
import FlutterIcon, { RadioEpisodesIcon } from "./FlutterIcon";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, back, session, records, Row, useData } from "../lib/client";
import RadioMedia, { audioUrl } from "./RadioMedia";
import EpisodeProgress from "./EpisodeProgress";
import { Cover, Sheet, Spinner } from "./UI";

function time(seconds: number) {
  const n = Math.floor(seconds || 0);
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}
function partsOf(grant?: Row): Row[] {
  const media = grant?.media;
  return media?.format === "segment_playlist" ? records(media.items) : media ? [{media}] : [];
}
function fresh(grant?: Row) {
  const deadlines = [grant?.expiresAt, grant?.media?.expiresAt, grant?.media?.backgroundMusic?.expiresAt,
    ...partsOf(grant).map(p => p.media?.expiresAt)].filter(Boolean);
  return deadlines.every(deadline => Date.parse(deadline) > Date.now());
}

function episodeGrant(data: Row | undefined, episode: Row | undefined, itemKey: string) {
  const grant = data?.playback;
  const row = records(data?.episodes).find(it => it.episodeKey === episode?.episodeKey);
  return episode && data?.itemType === 3 && data.itemKey === itemKey && row?.unlocked === true &&
    !data.playbackError && grant?.itemType === 3 && grant.itemKey === itemKey && grant.episodeKey === episode.episodeKey &&
    grant.publishedVersion === row.publishedVersion && /^[a-f0-9]{64}$/i.test(grant.snapshotHash) ? grant : undefined;
}

function useRadioEpisode(detail: Row, episode?: Row) {
  const [skipInitial, setSkipInitial] = useState(false);
  const initial = episodeGrant(detail, episode, detail.itemKey);
  const reusable = !skipInitial && initial && fresh(initial) && audioUrl(partsOf(initial)[0]?.media?.url);
  const request = useData(episode && !reusable ? "skit/v2/detail" : null,
    {itemType:"3", itemKey:detail.itemKey, episodeKey:episode?.episodeKey});
  if (!reusable) return request;
  return {...request, data:detail, loading:false, retry:() => setSkipInitial(true)};
}

export default function RadioDetail({ detail, episodes, initial, saved, busy, collect, error, remember, login, coinStore, refreshDirectory, mini }: {
  mini?: {open: () => void; close: () => void};
  detail: Row; episodes: Row[]; initial: number; saved: boolean; busy: boolean;
  login: () => void; refreshDirectory: () => void; coinStore: (beforeCheckout: () => void, close: () => void) => React.ReactNode;
  collect: () => void; error: string; remember: (index: number) => void;
}) {
  const sound = usePlaybackSound();
  const expandedMuted = useRef(sound.muted);
  useEffect(() => { if (!mini) expandedMuted.current = sound.muted; }, [!!mini, sound.muted]);
  const muted = mini ? expandedMuted.current : sound.muted;
  const [returnKey] = useState(() => "radio-checkout:" + location.pathname);
  const target = history.state?.radioEpisode ?? sessionStorage.getItem(returnKey);
  const restored = episodes.findIndex(e => e.episodeKey === target);
  const [index, select] = useState(restored >= 0 ? restored : initial), [part, setPart] = useState(0);
  const [sheet, showSheet] = useState(false), [autoplay, setAutoplay] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setTime] = useState(0), [duration, setDuration] = useState(0);
  const [confirmManual, setConfirmManual] = useState(false);
  const [previewPart, previewSegment] = useState<number | null>(null);
  const transcript = useRef<HTMLElement>(null);
  const browsingTranscript = useRef(false);
  const gesturePending = useRef(false);
  useEffect(() => {
    const article = transcript.current;
    const page = article?.closest(".radioDetail");
    if (!article || !page) return;
    const browse = (event: Event) => {
      gesturePending.current = event.target instanceof Element &&
        !event.target.closest("dialog,input,[role=slider],.radioParagraphActions");
    };
    const update = () => {
      if (!gesturePending.current) return;
      const paragraphs = article.querySelectorAll<HTMLElement>("[data-segment]");
      if (!paragraphs.length) return;
      const top = Math.max(article.getBoundingClientRect().top,
        page.querySelector(".radioProgress")?.getBoundingClientRect().bottom ?? 0) + 8;
      let selected = paragraphs[0];
      for (const paragraph of paragraphs) {
        if (paragraph.getBoundingClientRect().top > top) break;
        selected = paragraph;
      }
      const scroller = article.scrollHeight > article.clientHeight + 1 ? article : document.scrollingElement;
      if (scroller && scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) {
        selected = paragraphs[paragraphs.length - 1];
      }
      browsingTranscript.current = true;
      previewSegment(Number(selected.dataset.segment));
    };
    page.addEventListener("touchmove", browse, {passive:true});
    page.addEventListener("wheel", browse, {passive:true});
    const resetGesture = () => { gesturePending.current = false; };
    page.addEventListener("pointerdown", resetGesture, true);
    page.addEventListener("click", resetGesture, true);
    article.addEventListener("scroll", update);
    window.addEventListener("scroll", update);
    return () => {
      page.removeEventListener("touchmove", browse);
      page.removeEventListener("wheel", browse);
      page.removeEventListener("pointerdown", resetGesture, true);
      page.removeEventListener("click", resetGesture, true);
      article.removeEventListener("scroll", update);
      window.removeEventListener("scroll", update);
    };
  }, []);
  const [fault, setFault] = useState("");
  const audio = useRef<HTMLAudioElement>(null), music = useRef<HTMLAudioElement>(null);
  const delay = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingSeek = useRef(0);
  const resumeOnLoad = useRef(true);
  const hasPlayed = useRef(false);
  const [musicError, setMusicError] = useState(false);
  const sessionActions = useRef({play: () => {}, pause: () => {}});
  const episode = episodes[index];
  const generation = useRef(0), purchasing = useRef(new Set<string>());
  const [, updatePurchases] = useState(0);
  const purchaseKey = JSON.stringify([detail.itemKey,episode?.episodeKey]);
  const buying = purchasing.current.has(purchaseKey);
  const [store, setStore] = useState(false), [confirm, setConfirm] = useState(false);
  const [receipt, setReceipt] = useState("");
  const renewal = useRef<{hash:string; position:number; music:number} | null>(null);
  const recovered = useRef(false);
  const musicSeek = useRef(0);
  useEffect(() => {
    if (sessionStorage.getItem(returnKey)) {
      sessionStorage.removeItem(returnKey);
      window.dispatchEvent(new Event("walletchange"));
    }
    const invalidate = () => { generation.current++; audio.current?.pause(); music.current?.pause(); };
    const storageChanged = (e: StorageEvent) => {
      if (e.key === "auth_token" || e.key === null) invalidate();
    };
    window.addEventListener("storage", storageChanged);
    window.addEventListener("account", invalidate);
    return () => { invalidate(); window.removeEventListener("account", invalidate); window.removeEventListener("storage", storageChanged); };
  }, [returnKey]);
  const [foreground, setForeground] = useState(!document.hidden);
  const [slot, setSlot] = useState(0);
  const promptSelection = useRef(false);
  const next = episodes[index + 1];
  const [startedEpisode, setStartedEpisode] = useState<string>();
  const queued = startedEpisode === episode?.episodeKey && foreground && next?.unlocked === true && Number(next.publishedVersion) > 0 ? next : undefined;
  const slots = slot === 0 ? [episode, queued] : [queued, episode];
  const first = useRadioEpisode(detail, slots[0]);
  const second = useRadioEpisode(detail, slots[1]);
  const requests = [first, second];
  function playback(i: number) {
    return episodeGrant(requests[i].data, slots[i], detail.itemKey);
  }
  const req = requests[slot], grant = playback(slot);
  const selectedDetail = req.data?.itemKey === detail.itemKey && req.data.itemType === 3 ? req.data : undefined;
  const quote = records(selectedDetail?.episodes).find(e => e.episodeKey === episode?.episodeKey);
  const code = req.errorCode || Math.abs(Number((selectedDetail?.playbackError?.episodeKey === episode?.episodeKey && selectedDetail?.playbackError?.code) || 0));
  const gated = code === 401 || code === 403 || (!code && quote?.unlocked === false);
  const signIn = gated && (!session() || code === 401);
  const canBuy = code === 403 && !signIn && quote?.unlocked === false && quote.needPay === 1 && Number.isSafeInteger(quote.coin) && quote.coin > 0 &&
    Number.isSafeInteger(quote.publishedVersion) && quote.publishedVersion > 0;
  function retainTarget() {
    history.replaceState({...history.state, radioEpisode:episode?.episodeKey}, "", location.href);
  }
  useEffect(() => {
    if (mini || !promptSelection.current || req.loading || document.hidden) return;
    promptSelection.current = false;
    if (signIn) { retainTarget(); login(); }
    else if (canBuy) setConfirm(true);
  }, [index, req.loading, signIn, canBuy, login]);
  function refresh() { generation.current++; req.retry(); }
  function closeStore() {
    setStore(false); window.dispatchEvent(new Event("walletchange")); refresh();
  }
  useEffect(() => {
    const returned = (event: PageTransitionEvent) => { if (event.persisted && store) closeStore(); };
    window.addEventListener("pageshow", returned);
    return () => window.removeEventListener("pageshow", returned);
  }, [store, req.retry]);
  async function purchase() {
    if (purchasing.current.has(purchaseKey) || !canBuy || !quote) return;
    const owner = session(), revision = generation.current;
    const current = () => session() === owner && generation.current === revision;
    retainTarget();
    purchasing.current.add(purchaseKey); updatePurchases(n=>n+1); setFault("");
    const language = currentLanguage();
    const channelId = localStorage.getItem("channelId");
    try {
      const result = await api("audio/v1/play/episodes/unlock", {}, {
        itemKey: String(detail.itemKey), episodeKey:quote.episodeKey, publishedVersion:quote.publishedVersion, coin:quote.coin,
        language, ...(channelId ? {channelId} : {})
      });
      if (session() !== owner) return;
      window.dispatchEvent(new Event("walletchange"));
      if (!current()) return;
      if (result?.episodeKey !== quote.episodeKey || result.itemKey !== detail.itemKey ||
          result.publishedVersion !== quote.publishedVersion || result.unlocked !== true ||
          !Number.isSafeInteger(result.chargedCoins) || result.chargedCoins < 0 || (!Number.isSafeInteger(result.balance) || result.balance < 0))
        throw Error("Unable to verify purchase.");
      setReceipt(result.chargedCoins + " coins charged · Balance " + result.balance);
      setConfirm(false); refresh();
    } catch (err) {
      if (!current()) return;
      setConfirm(false);
      const status = err instanceof ApiError ? Math.abs(err.code) : 0;
      if (status === 402) { retainTarget(); setStore(true); }
      else if (status === 401) { retainTarget(); login(); }
      else if (status === 404) { retainTarget(); refreshDirectory(); }
      else if (status === 409 || !status || status === 408 || status >= 500) {
        if (status !== 409) window.dispatchEvent(new Event("walletchange"));
        refresh();
      } else setFault(err instanceof Error ? err.message : "Unable to unlock this episode.");
    } finally {
      purchasing.current.delete(purchaseKey); updatePurchases(n=>n+1);
    }
  }
  const media = grant?.media, parts = partsOf(grant);
  const standby = playback(1-slot);
  const [firstDecoder, setFirstDecoder] = useState(0);
  // Some browsers grant audible playback to only the element the user started.
  const [singleDecoder, setSingleDecoder] = useState<number | null>(null);
  const lastPlayingDecoder = useRef<number | null>(null);
  const activeDecoder = singleDecoder ?? ((firstDecoder + part) % 2);
  const upcoming = parts[part + 1] ?? (autoplay && standby && fresh(standby) ? partsOf(standby)[0] : undefined);
  const src = audioUrl(parts[part]?.media?.url);
  const lengths = parts.map((p,i) => Number(p.durationMs || p.media?.durationMs) / 1000 || (i === part ? duration : 0));
  const offset = lengths.slice(0,part).reduce((a,b) => a+b,0);
  const total = lengths.reduce((a,b) => a+b,0) || Number(episode?.durationMs || 0)/1000;
  useEffect(() => {
    const visible = () => setForeground(!document.hidden);
    const leave = () => sessionActions.current.pause();
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pagehide", leave);
    const system = navigator.mediaSession;
    if (system) {
      system.setActionHandler("play", () => sessionActions.current.play());
      system.setActionHandler("pause", leave);
    }
    return () => {
      clearTimeout(delay.current);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pagehide", leave);
      if (system) {
        system.setActionHandler("play", null);
        system.setActionHandler("pause", null);
        system.playbackState = "none";
      }
    };
  }, []);
  function choose(i: number, prompt = true) {
    if (document.hidden && prompt) return;
    clearTimeout(delay.current);
    generation.current++;
    promptSelection.current = prompt;
    if (!mini) history.replaceState({...history.state, radioEpisode:episodes[i]?.episodeKey}, "", location.href);
    renewal.current = null; recovered.current = false; musicSeek.current = 0;
    setConfirm(false); setReceipt("");
    if (i === index + 1 && queued && (requests[1-slot].loading || (standby && fresh(standby)))) { setSlot(1-slot); }
    else req.retry();
    gesturePending.current = false;
    browsingTranscript.current = false;
    previewSegment(null);
    pendingSeek.current = 0;
    resumeOnLoad.current = true;
    setFault(""); showSheet(false);
    audio.current?.pause(); music.current?.pause();
    if (i !== index || part !== 0) { setDuration(0); setPlaying(false); }
    if (i === index + 1 && !parts[part + 1] && upcoming) setFirstDecoder(1 - activeDecoder);
    setTime(0); setPart(0); select(i);
  }
  function renew() {
    if (!grant || renewal.current) return;
    clearTimeout(delay.current);
    renewal.current = {hash:grant.snapshotHash, position:audio.current?.currentTime ?? currentTime, music:music.current?.currentTime ?? 0};
    refresh();
  }
  useEffect(() => {
    if (!grant?.expiresAt) return;
    const ms = Date.parse(grant.expiresAt) - Date.now();
    if (!Number.isFinite(ms) || (ms <= 0 && recovered.current)) { setFault("Episode access has expired. Retry to refresh."); return; }
    const timer = setTimeout(() => { recovered.current = true; renew(); }, Math.max(0, Math.min(ms, 2147483647)));
    return () => clearTimeout(timer);
  }, [grant, part]);
  useEffect(() => {
    const element = audio.current;
    if (grant && renewal.current) {
      const point = renewal.current;
      renewal.current = null;
      const same = point.hash === grant.snapshotHash;
      pendingSeek.current = same ? point.position : 0;
      musicSeek.current = same ? point.music : 0;
      setTime(pendingSeek.current);
      if (!same) {
        gesturePending.current = false;
        browsingTranscript.current = false;
        previewSegment(null);
        if (part !== 0) { setPart(0); return; }
      }
    }
    if (!element || !src || !fresh(grant)) return;
    if (element.error) return;
    if (element.readyState >= 1) {
      setDuration(Number.isFinite(element.duration) ? element.duration : 0);
      if (pendingSeek.current) { element.currentTime = pendingSeek.current; pendingSeek.current = 0; }
    }
    if (element.readyState >= 1) startIfReady(element);
  }, [src, index, part, grant, activeDecoder]);
  function startIfReady(element: HTMLAudioElement, userRequested = false) {
    if (element !== audio.current || !resumeOnLoad.current || !element.paused ||
        !grant || !fresh(grant) || (document.hidden && !hasPlayed.current && !userRequested)) return;
    void element.play().catch(error => {
      if (audio.current !== element || !element.paused || !resumeOnLoad.current || error?.name === "AbortError") return;
      if (error?.name === "NotAllowedError" && lastPlayingDecoder.current !== null && lastPlayingDecoder.current !== activeDecoder) {
        setSingleDecoder(lastPlayingDecoder.current);
      } else setPlaying(false);
    });
  }
  function pauseNarration() {
    resumeOnLoad.current = false;
    clearTimeout(delay.current);
    audio.current?.pause();
    music.current?.pause();
    setPlaying(false);
    if (navigator.mediaSession) navigator.mediaSession.playbackState = "paused";
  }
  function playNarration() {
    if (gated || !grant || !fresh(grant) || !audio.current) return;
    resumeOnLoad.current = true;
    if (audio.current.ended && part + 1 < parts.length) {
      clearTimeout(delay.current);
      setTime(0);
      setPart(part + 1);
    } else startIfReady(audio.current, true);
  }
  useEffect(() => { sessionActions.current = {play: playNarration, pause: pauseNarration}; });
  useEffect(() => { setMusicError(false); }, [media?.backgroundMusic?.url]);

  function toggle() {
    clearTimeout(delay.current);
    if (signIn) { retainTarget(); login(); return; }
    if (canBuy) { resumeOnLoad.current = true; setConfirm(true); return; }
    if (req.error || fault || !src || !fresh(grant)) { setFault(""); recovered.current = false; refresh(); return; }
    const a = audio.current;
    if (!a) return;
    if (playing || !a.paused) pauseNarration();
    else playNarration();
  }
  function seek(value: number) {
    clearTimeout(delay.current);
    let target = value, i = 0;
    while (i < lengths.length - 1 && target >= lengths[i]) target -= lengths[i++];
    if (i !== part) { resumeOnLoad.current = playing; pendingSeek.current = target; setPart(i); }
    else if (audio.current) audio.current.currentTime = target;
    setTime(target);
  }
  useEffect(() => {
    if (!mini && playing && !browsingTranscript.current && previewPart === null) {
      gesturePending.current = false;
      transcript.current?.querySelector(".radioParagraph [aria-current=true]")?.scrollIntoView({block:"nearest"});
    }
  }, [part, playing, previewPart, !!mini]);
  function startSegment(i: number) {
    if (!parts[i]?.transcript?.text || !grant || gated) return;
    clearTimeout(delay.current);
    gesturePending.current = false;
    browsingTranscript.current = false;
    previewSegment(null);
    resumeOnLoad.current = true;
    pendingSeek.current = 0;
    setFault(""); setTime(0);
    if (part === i && audio.current && fresh(grant) && !req.error) {
      audio.current.currentTime = 0;
      void audio.current.play().catch(()=>setFault("Unable to play this episode."));
    }
    if (!fresh(grant) || req.error) req.retry();
    setPart(i);
  }
  function mediaFailed() {
    if (grant && !recovered.current) { recovered.current = true; renew(); }
    else { setPlaying(false); setFault("Unable to play this episode."); }
  }
  const problem = error || fault || (!gated && (req.error || req.data?.playbackError?.message)) || (!gated && req.data && !src ? "This published episode is unavailable." : "");
  return <div className="radioDetail">
    <div className="radioArt" aria-hidden="true"><Cover src={detail.cover || detail.banner} /><Cover src={detail.cover || detail.banner} /></div>
    <header><button onClick={back} aria-label={translate("Back")}><svg width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 1-8 7 8 7"/></svg></button>
      <button onClick={() => showSheet(true)} aria-label={translate("Episodes List")}><RadioEpisodesIcon outlined /></button></header>
    {!mini && !gated && src && <SoundChoice onChange={mute => {
      if (music.current) music.current.muted = mute;
      if (audio.current) {
        audio.current.muted = mute;
        if (audio.current.paused && resumeOnLoad.current) void audio.current.play().catch(() => setPlaying(false));
      }
    }} />}
    <div className="radioBody">
      <div className="radioTransport">
      <div className="radioControls">
        <button onClick={() => showSheet(true)} aria-label={translate("Episodes List")}><RadioEpisodesIcon /></button>
        <button onClick={toggle} disabled={!episode || req.loading} aria-label={signIn ? translate("Sign in") : canBuy ? translate("Unlock episode") : playing ? translate("Pause") : translate("Start playback")}>{req.loading ? <Spinner /> : <FlutterIcon size={36} name={signIn ? "login" : canBuy ? "lock_outline" : playing ? "pause_rounded" : "play_arrow_rounded"} />}</button>
        <button aria-label={saved ? translate("Remove saved program") : translate("Save program")} aria-pressed={saved} disabled={busy} onClick={collect}><FlutterIcon size={24} name={saved ? "star_rounded" : "star_border_rounded"} /></button>
      </div>
      <div className="radioProgress"><EpisodeProgress audio position={offset + currentTime} duration={total} seek={src ? seek : undefined} />
        <small>{time(offset + currentTime)}</small><small>{time(total)}</small></div>
      </div>
      <article ref={transcript}><h1>{detail.title}</h1>{problem && <TransientNotice message={problem} />}{receipt && <p role="status">{receipt}</p>}
        <small>{(detail.tags || []).join(" · ")}</small>
        {!parts.some(p=>p.transcript?.text) && <p>{detail.description}</p>}
        {episode && <h2>{episode.title}</h2>}
        {parts.some(p=>p.transcript?.text) ? parts.map((p,i)=>p.transcript?.text && <div className="radioParagraph" data-segment={i} key={i}>
          <button aria-current={i===part} aria-pressed={(previewPart ?? part)===i} onClick={()=>{ browsingTranscript.current = true; previewSegment(i); }}>{p.transcript.text}</button>

        </div>) : <p>{episode?.description}</p>}
      </article>
        {previewPart !== null && parts[previewPart]?.transcript?.text && <div className="radioParagraphActions"><button onClick={()=>{
          browsingTranscript.current = false;
          previewSegment(null);
          transcript.current?.querySelector("[aria-current=true]")?.scrollIntoView({block:"nearest"});
        }}><FlutterIcon name="arrowLeft" size={20} />{translate("Return")}</button><button onClick={()=>startSegment(previewPart)}><FlutterIcon name="headphones_rounded" size={20} />{translate("Start Here")}</button></div>}
    </div>
    {[0, 1].map(decoder => {
      const active = decoder === activeDecoder;
      const item = active ? parts[part] : upcoming;
      const mediaProps = {descriptor:item?.media, gain:item?.gain ?? 1, preload:"auto" as const};
      if (!active) return <RadioMedia key={decoder} {...mediaProps} muted />;
      return <RadioMedia key={decoder} {...mediaProps} elementRef={audio} muted={muted} failed={mediaFailed}
      onLoadedMetadata={e=>{const a=e.currentTarget;setDuration(Number.isFinite(a.duration)?a.duration:0);if(pendingSeek.current){a.currentTime=pendingSeek.current;pendingSeek.current=0;}startIfReady(a);}}
      onTimeUpdate={e=>{setTime(e.currentTarget.currentTime); if (!e.currentTarget.paused && e.currentTarget.currentTime > 0) recovered.current = false;}}
      onPlaying={e => {
        if (e.currentTarget.paused) return;
        lastPlayingDecoder.current = decoder;
        hasPlayed.current = true;
        setStartedEpisode(episode?.episodeKey);
        setPlaying(true);
        if (navigator.mediaSession) navigator.mediaSession.playbackState = "playing";
        remember(index);
        if (music.current?.paused) void music.current.play().catch(() => {});
      }}
      onPause={e => {
        const a = e.currentTarget;
        if (!a.paused || a.ended || a.readyState === 0) return;
        pauseNarration();
      }}
      onEnded={() => {
        if (!resumeOnLoad.current) return;
        if (part + 1 < parts.length) {
          const advance = () => { if (resumeOnLoad.current) { setTime(0); setPart(part + 1); } };
          const pause = Number(parts[part].pauseAfterMs) || 0;
          if (pause > 0) delay.current = setTimeout(advance, pause);
          else advance();
        } else if (autoplay && index + 1 < episodes.length) choose(index + 1, false);
        else pauseNarration();
      }} />;
    })}
    {media?.backgroundMusic && !musicError && <RadioMedia elementRef={music} muted={muted} loop gain={media.musicVolume ?? 1} descriptor={media.backgroundMusic} failed={() => setMusicError(true)}
      onLoadedMetadata={e=>{if(musicSeek.current){e.currentTarget.currentTime=musicSeek.current;musicSeek.current=0;} if(audio.current && !audio.current.paused) void e.currentTarget.play().catch(()=>{});}} />}
    {mini && createPortal(<AudioMiniPlayer cover={detail.cover || detail.banner} label={translate(playing ? "Pause" : "Start playback")}
      playing={playing} busy={req.loading} progress={total > 0 ? Math.min(1,(offset + currentTime)/total) : 0}
      toggle={gated ? mini.open : toggle} open={mini.open} close={mini.close} />, document.body)}
    <footer><button aria-pressed={autoplay} onClick={()=>autoplay ? setConfirmManual(true) : setAutoplay(true)}>{translate("Autoplay")}</button>
      <button disabled={index+1>=episodes.length} onClick={()=>choose(index+1)}>{translate("Next")}</button></footer>
    {confirm && canBuy && quote && <Sheet variant="audioUnlock"
      title={translate("Unlock episode {value}?").replace("{value}", String(quote.episodeNumber ?? episode.episodeNumber ?? index + 1))}
      close={() => { if (!buying) setConfirm(false); }}>
      <p>{quote.coin === 1 ? translate("Spend 1 coin to listen to this episode.") :
        translate("Spend {value} coins to listen to this episode.").replace("{value}", String(quote.coin))}</p>
      <div className="audioUnlockActions">
        <button disabled={buying} onClick={() => setConfirm(false)}>{translate("Cancel")}</button>
        <button disabled={buying} aria-busy={buying} onClick={purchase}>{buying ? <span className="spinner" role="status" aria-label={translate("Loading")} /> : translate("Unlock")}</button>
      </div>
    </Sheet>}
    {store && <Sheet variant="coinStore" title={translate("Top up coins")} close={closeStore}>{coinStore(()=>{
      retainTarget(); sessionStorage.setItem(returnKey, episode.episodeKey);
    }, closeStore)}</Sheet>}
    {confirmManual && <Sheet variant="confirmation" title={translate("Turn off Autoplay?")} close={() => setConfirmManual(false)}>
      <p>{translate("Playback will stop after the current episode. You can play the next episode manually.")}</p>
      <div className="actions"><button onClick={() => setConfirmManual(false)}>{translate("Cancel")}</button>
        <button onClick={() => { setAutoplay(false); setConfirmManual(false); }}>{translate("Turn off")}</button></div>
    </Sheet>}
    {sheet && <Sheet variant="radio" title={translate("Episodes List")} close={()=>showSheet(false)}><div className="episodeTiles">{episodes.map((e,i)=><button key={e.episodeKey} aria-pressed={i===index} onClick={()=>choose(i)}>{e.episodeNumber ?? i+1}{!e.unlocked && e.needPay === 1 && <span className="radioEpisodeCoin" role="img" aria-label={translate("Locked")}><FlutterIcon name="monetization_on_outlined" size={10} /></span>}</button>)}</div>{!episodes.length && <p>{translate("No published episodes.")}</p>}</Sheet>}
  </div>;
}
