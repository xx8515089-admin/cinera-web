"use client";
import { useEffect, useRef, useState } from "react";
import {
  access,
  back,
  unlockCost,
  coinBalance,
  episodeOwned,
  api,
  ApiError,
  go,
  isMember,
  mediaUrl,
  records,
  Row,
  session,
  truth,
  useData,
} from "../lib/client";
import { Cover, Empty, EpisodeSheet, Head, Notice, PlaybackButton, Sheet, Spinner } from "./UI";
import { CharacterEntry } from "./Characters";
import { API_BASE } from "../lib/transport";
import Story from "./Story";
import EpisodeProgress from "./EpisodeProgress";
import VideoPager from "./VideoPager";
import RadioDetail from "./RadioDetail";
import ShortDetail from "./ShortDetail";
import VideoControls, { useSubtitles } from "./VideoControls";
import { readHistory, writeHistory } from "../lib/history";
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
  next,
  played,
  subtitles,
  episodeFooter,
  initialProgress = 0,
  active = true,
  onPlaying,
  onRetry,
  poster,
}: {
  url: string;
  format: string;
  next: () => void;
  played: (progress: number) => void;
  subtitles: unknown;
  episodeFooter?: React.ReactNode;
  initialProgress?: number;
  poster?: string;
  active?: boolean;
  onPlaying?: () => void;
  onRetry?: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null),
    [err, setErr] = useState(false),
    [paused, setPaused] = useState(false),
    [buffering, setBuffering] = useState(true),
    [controlsVisible, showControls] = useState(true);
  const startFraction = useRef(initialProgress);
  const lastWrite = useRef(0);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState<[number, number][]>([]);
  useSubtitles(ref, subtitles);
  useEffect(() => {
    if (!active || !controlsVisible || paused || buffering) return;
    const timer = setTimeout(() => showControls(false), 3000);
    return () => clearTimeout(timer);
  }, [active, controlsVisible, paused, buffering]);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let disposed = false;
    let hls: import("hls.js").default | undefined;
    async function attach() {
      if (!video) return;
      if (
        (/hls/i.test(format) || /\.m3u8($|\?)/i.test(url)) &&
        !video.canPlayType("application/vnd.apple.mpegurl")
      ) {
        const { default: Hls } = await import("hls.js");
        if (disposed) return;
        if (!Hls.isSupported()) {
          setErr(true);
          return;
        }
        hls = new Hls();
        hls.on(Hls.Events.ERROR, (_, e) => {
          if (e.fatal) setErr(true);
        });
        hls.loadSource(url);
        hls.attachMedia(video);
      } else video.src = url;

    }
    attach().catch(() => { if (!disposed) setErr(true); });
    return () => {
      disposed = true;
      hls?.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [url, format]);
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
    const start = () => {
      if (document.hidden || !resumeWhenVisible) return;
      resumeWhenVisible = false;
      video.play().catch(e => {
        if (cancelled || e.name === "AbortError") return;
        if (e.name === "NotAllowedError") setPaused(true);
        else setErr(true);
      });
    };
    const visibility = () => {
      if (document.hidden) {
        resumeWhenVisible = resumeWhenVisible || !video.paused;
        video.pause();
      } else if (video.readyState >= 3) start();
    };
    if (video.readyState >= 3) start();
    video.addEventListener("canplay", start);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      cancelled = true;
      save();
      video.removeEventListener("timeupdate", sample);
      window.removeEventListener("pagehide", save);
      video.removeEventListener("canplay", start);
      document.removeEventListener("visibilitychange", visibility);
      video.pause();
    };
  }, [active, url, format]);
  return (
    <>
      <video
        ref={ref}
        playsInline
        muted={!active}
        data-chrome={paused || controlsVisible ? "visible" : "hidden"}
        poster={poster || undefined}
        onLoadedMetadata={e => {
          const v = e.currentTarget;
          if (startFraction.current > 0 && startFraction.current < 1 && Number.isFinite(v.duration))
            v.currentTime = v.duration * startFraction.current;
          startFraction.current = 0;
        }}
        onProgress={e => {
          if (!episodeFooter) return;
          const ranges = e.currentTarget.buffered;
          setBuffered(Array.from({ length: ranges.length }, (_, i) => [ranges.start(i), ranges.end(i)]));
        }}
        onDurationChange={e => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        preload="auto"
        onClick={() => showControls(visible => !visible)}
        onCanPlay={() => setBuffering(false)}
        onPlaying={() => { setBuffering(false); setPaused(false); if (active) onPlaying?.(); }}
        onWaiting={() => setBuffering(true)}
        onPause={e => {
          setPaused(true);
          const v = e.currentTarget;
          if (active && v.duration && v.currentTime > 0) played(v.currentTime / v.duration);
        }}
        onError={() => setErr(true)}
        onPlay={(e) => {
          lastWrite.current = Date.now();
          const v = e.currentTarget;
          if (active) played(v.duration ? v.currentTime / v.duration : 0);
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          setPosition(v.currentTime);
          if (active && v.duration && Date.now() - lastWrite.current > 5000) {
            lastWrite.current = Date.now();
            played(v.currentTime / v.duration);
          }
        }}
        onEnded={() => { if (active && !document.hidden) next(); }}
      />
      {!err && buffering && !paused && <Spinner />}
      {!err && (paused || (controlsVisible && !buffering)) && <PlaybackButton paused={paused} onClick={() => {
        const video = ref.current;
        if (!video) return;
        showControls(false);
        if (video.paused) void video.play().catch(() => setPaused(true));
        else video.pause();
      }} />}
      {episodeFooter && <div className="episodeFooter">{episodeFooter}
        <EpisodeProgress duration={duration} position={position} buffered={buffered} loading={!err && buffering && !paused}
          seek={value => { if (ref.current) ref.current.currentTime = value; setPosition(value); }} />
      </div>}
      {err && <p className="videoError" role="alert">Unable to play this episode. {onRetry && <button onClick={onRetry}>Retry</button>}</p>}
    </>
  );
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
  openEpisodes,
  active = true,
  onPlaying,
  onEnded,
  rate,
  onRateChange,
}: {
  episode: Row;
  detail: Row;
  info: Row;
  login: () => void;
  next: () => void;
  previous?: () => void;
  scope: string;
  index: number;
  openEpisodes?: () => void;
  active?: boolean;
  onPlaying?: () => void;
  onEnded?: () => void;
  rate?: number;
  onRateChange?: (value: number) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [initialProgress] = useState(() => {
    if (!openEpisodes) return 0;
    const saved = readHistory(scope).find(row => String(row.itemKey) === String(detail.itemKey) &&
      String(row.itemType) === String(detail.itemType) && Number(row.episode) === index);
    return Number(saved?.progress) || 0;
  });
  const logged = !!session(),
    member = isMember(info);
  const gate = access(episode, logged, member);
  const cost = unlockCost(episode);
  const id = String(episode.dramaId ?? episode.episodeId ?? episode.id),
    skitId = String(detail.itemKey);
  const [block, setBlock] = useState(gate),
    [error, fail] = useState(""),
    [grant, setGrant] = useState<Row>(),
    [attempt, retry] = useState(0),
    [busy, lock] = useState(false);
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
    const inline = gate === "play" && mediaUrl(episode.dramaSerie);
    const direct =
      inline &&
      !new URL(inline).pathname.includes("/skit/media/play") &&
      !new URL(inline).pathname.endsWith("/skit/play");
    async function fetchGrant() {
      if (direct && !attempt && gate === "play")
        return { url: inline, format: episode.playbackFormat };
      // Refresh the authorized detail when the CDN redirect cannot be followed with API headers.
      const fresh = await api(
        "skit/v2/detail",
        { itemType: "2", itemKey: skitId },
        undefined,
        ctl.signal,
      );
      if (fresh.itemType !== 2 || String(fresh.itemKey) !== skitId)
        throw Error("Invalid playback identity.");
      const row = records(fresh.dramas).find(
        (e) => String(e.dramaId ?? e.id) === id,
      );
      if (!row) throw Error("Episode unavailable.");
      const state = access(row, !!session(), isMember(info));
      if (state !== "play")
        throw new ApiError(
          state === "login" ? 401 : 403,
          "Playback authorization required.",
        );
      const src = mediaUrl(row.dramaSerie);
      if (
        src &&
        !new URL(src).pathname.includes("/skit/media/play") &&
        !new URL(src).pathname.endsWith("/skit/play")
      )
        return { url: src, format: row.playbackFormat };
      return api(
        "skit/media/play",
        { skitId, dramaId: id },
        undefined,
        ctl.signal,
      );
    }
    const source = fetchGrant();
    source
      .then((r) => {
        if (!ctl.signal.aborted) {
          if (!mediaUrl(r?.url)) throw Error("Missing playback authorization.");
          setGrant(r);
        }
      })
      .catch((e) => {
        if (ctl.signal.aborted) return;
        if (e instanceof ApiError && Math.abs(e.code) === 403)
          setBlock(access(episode, logged, member, 403));
        else if (e instanceof ApiError && Math.abs(e.code) === 401)
          setBlock("login");
        else fail(e.message);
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
    logged,
    member,
    episode,
  ]);
  async function unlock() {
    if (busy) return;
    lock(true);
    fail("");
    try {
      if (coinBalance(info) < cost) {
        go("/store/coin");
        return;
      }
      const owner = session();
      if (!owner) {
        login();
        return;
      }
      let confirmed = false;
      try {
        const r = await api(
          "skit/buyDrama",
          {},
          { skitId: Number(skitId), dramaId: Number(id) },
        );
        confirmed =
          r == null ||
          typeof r === "string" ||
          (typeof r === "object" &&
            String(r.skitId) === skitId &&
            String(r.dramaId) === id);
      } catch (e) {
        if (
          e instanceof ApiError &&
          ![-1, 408, 429].includes(e.code) &&
          !(Math.abs(e.code) >= 500 && Math.abs(e.code) < 600)
        )
          throw e;
      }
      if (owner !== session()) return;
      if (!confirmed) {
        const fresh = await api("skit/v2/detail", {
          itemType: "2",
          itemKey: skitId,
        });
        if (
          String(fresh.itemKey) !== skitId ||
          !records(fresh.dramas).some(
            (row) => String(row.dramaId ?? row.id) === id && episodeOwned(row),
          )
        )
          throw Error("Episode unlock has not been confirmed.");
      }
      if (owner !== session()) return;
      retry((v) => v + 1);
      setBlock("play");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const footer = openEpisodes && <>
              <strong>{detail.title}</strong>
              {Array.isArray(detail.genres) && <small>{detail.genres.join(" · ")}</small>}
              <button onClick={openEpisodes}>Episodes {String(index + 1).padStart(2, "0")}</button>
            </>;
  return (
    <div className="videoStage" ref={stage} data-active={active}>
      {grant && block === "play" ? (
        <>
          <Video
            active={active}
            onPlaying={onPlaying}
            onRetry={() => retry(value => value + 1)}
            key={grant.url}
            poster={mediaUrl(episode.cover || detail.cover)}
            initialProgress={initialProgress}
            episodeFooter={footer}
            subtitles={episode.subtitles}
            url={grant.url}
            format={grant.format || ""}
            next={onEnded ?? next}
            played={(progress) => remember(scope, detail, index, progress)}
          />
          {active && <VideoControls
            stage={stage}
            selectedRate={rate}
            onRateChange={onRateChange}
            episode={episode}
            work={skitId}
            login={login}
            next={next}
            previous={previous}
          />}
        </>
      ) : (
        <>
          <Cover src={episode.cover || detail.cover} />
          {footer && <div className="episodeFooter">{footer}
            <EpisodeProgress loading={block === "play" && !error} />
          </div>}
          <div className="gate">
            {block === "login" ? (
              <button className="primary" onClick={login}>
                Sign In
              </button>
            ) : block === "unlock" ? (
              <button className="primary" disabled={busy} onClick={unlock}>
                Unlock · {cost} Coins
              </button>
            ) : block === "retry" ? (
              <button
                onClick={() => {
                  retry((v) => v + 1);
                  setBlock("play");
                }}
              >
                Retry
              </button>
            ) : (
              !error && <Spinner />
            )}
            {error && (
              <>
                <p>{error}</p>
                <button onClick={() => retry((v) => v + 1)}>Retry</button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
function StoryMenuBackdrop({ detail }: { detail: Row }) {
  const source = detail.presentation?.menuBackdrop;
  const publicUrl = mediaUrl(typeof source === "string" ? source : source?.url);
  const mediaId = source?.mediaId || (!publicUrl && typeof source === "string" && /^[^\s/?:#]+$/.test(source) ? source : "");
  const grant = useData(mediaId ? "interactive/v1/play/media" : null, {
    itemKey: detail.itemKey, publishedReleaseId: detail.publishedReleaseId,
    manifestHash: detail.manifestHash, mediaId,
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
  type,
  id,
  info,
  login,
  scope,
  episode,
}: {
  type: string;
  id: string;
  info: Row;
  login: () => void;
  scope: string;
  episode?: string;
}) {
  const req = useData("skit/v2/detail", { itemType: type, itemKey: id }),
    d = req.data;
  const status = useData(
    session() && type !== "2" ? "skit/v2/actionStatus" : null,
    { itemType: type, itemKey: id },
  );
  const [sheet, show] = useState(false),
    [busy, lock] = useState(false),
    [collected, mark] = useState<boolean>(),
    [error, fail] = useState("");
  const [rate, setRate] = useState(1);
  const [playingIndex, setPlayingIndex] = useState<number>();
  const [completed, setCompleted] = useState(false);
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
        <Empty>Content unavailable</Empty>
      </>
    );
  const eps = records(
    type === "2" ? d.dramas : type === "3" ? d.episodes : d.chapters,
  );
  const n = Number(episode ?? 0),
    current = eps[n],
    saved = collected ?? truth(status.data?.isCollected ?? d.isCollected);
  const play = (i: number) => {
    show(false);
    setCompleted(false);
    const path = "/detail/" + type + "/" + encodeURIComponent(id) + "/watch/" + i;
    go(path, type === "2" && episode !== undefined);
  };
  async function collect() {
    if (!session()) {
      login();
      return;
    }
    if (busy) return;
    lock(true);
    try {
      if (type === "2") {
        await api(
          "skit/collect",
          {},
          { skitId: Number(id), status: saved ? 0 : 1 },
        );
        mark(!saved);
      } else {
        const result = await api(
          "skit/v2/collect",
          {},
          { itemType: +type, itemKey: id, status: saved ? 0 : 1 },
        );
        mark(truth(result.isCollected));
      }
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const storyKey = [
    "story",
    scope,
    id,
    d.publishedReleaseId,
    d.manifestHash,
  ].join(":");
  const chapter = episode?.startsWith("chapter-")
    ? episode.slice(8)
    : undefined;
  if (type === "4")
    return (
      <>
      <Story detail={d} scope={scope} chapter={chapter} playing={episode !== undefined} />
      {episode === undefined && <div className="storyMenu" data-style={d.style}>
        <StoryMenuBackdrop detail={d} />
        <header className="storyMenuNav">
          <button aria-label="Back" onClick={back}><img width="20" height="20" src="/images/CaretLeft.png" alt="" /></button>
          <CharacterEntry key={id} work={id} />
        </header>
        <div className="storyMenuScroll"><article>
          <h1>{d.title}</h1>
          <small>INTERACTIVE STORY</small>
          {d.description && <p>{d.description}</p>}
          {Number(d.style) === 1 && <small className="branchLabel">BRANCH CUT</small>}
          <div className="storyMenuActions">
            <button onClick={() => play(0)}>
              <span aria-hidden="true">▶</span>
              {localStorage.getItem(storyKey) ? "Continue" : Number(d.style) === 1 ? "Begin" : "Start Game"}
            </button>
            <button onClick={() => show(true)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M12 5c-3-2-7-2-10-1v15c3-1 7-1 10 1 3-2 7-2 10-1V4c-3-1-7-1-10 1Zm0 0v15" /></svg>
              Chapters
            </button>
          </div>
        </article></div>
        {sheet && (
          <Sheet variant="chapters" title="Chapters" close={() => show(false)}>
            {eps.map((c, i) => (
              <div key={c.id} className="row">
                <span>
                  Chapter {c.number ?? i + 1}　{c.title}
                </span>
                {i === 0 ||
                localStorage.getItem(storyKey + ":chapter:" + c.id) ? (
                  <button
                    onClick={() => {
                      show(false);
                      go("/detail/4/" + id + "/watch/chapter-" + c.id);
                    }}
                  >
                    Play chapter
                  </button>
                ) : (
                  <small>🔒</small>
                )}
              </div>
            ))}
            <h2>Story Tree</h2>
            {records(
              JSON.parse(localStorage.getItem(storyKey + ":journal") || "[]"),
            ).map((node) => (
              <p key={node.id}>{node.title || node.id}</p>
            ))}
          </Sheet>
        )}
      </div>}
      </>
    );
  if (type === "2" && episode === undefined) {
    const last =
      Number(
        readHistory(scope).find(
          (row) => String(row.itemKey) === id && String(row.itemType) === type,
        )?.episode,
      ) || 0;
    const previewUrl = mediaUrl(d.previewVideo || d.trailerUrl);
    return (
      <ShortDetail
        detail={d}
        episodes={eps}
        saved={saved}
        busy={busy}
        collect={collect}
        error={error}
        watch={(i) => play(i ?? Math.min(last, eps.length - 1))}
        locked={(e) => access(e, !!session(), isMember(info)) !== "play"}
        preview={
          previewUrl ? (
            <div className="videoStage">
              <Video url={previewUrl} format="" subtitles={[]} next={() => {}} played={() => {}} />
            </div>
          ) : eps[0] && (
            <EpisodePlayer
              detail={d}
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
    return <RadioDetail key={id + ":" + episode} detail={d} episodes={eps}
      initial={eps[initial] ? initial : 0} startPlaying={episode !== undefined}
      saved={saved} busy={busy} collect={collect} error={error} remember={i => remember(scope, d, i)} />;
  }
  const buttons = (
    <div className="episodeGrid">
      {eps.map((e, i) => (
        <button
          className={episode !== undefined && i === n ? "on" : ""}
          key={i}
          onClick={() => play(i)}
        >
          {type === "2" && access(e, !!session(), isMember(info)) !== "play"
            ? "🔒 "
            : ""}
          {e.episodeNumber ?? e.sort ?? i + 1}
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
                <button aria-label="Back" onClick={back}><img src="/images/CaretLeft.png" alt="" /></button>
                <button aria-label="Episodes" onClick={() => show(true)}><img src="/images/filter.png" alt="" /></button>
              </div>
              <VideoPager noun="episode" index={n} count={eps.length} select={play} page={i => {
                const ep = eps[i], active = i === n;
                if (!active && ((playingIndex !== n && playingIndex !== i) ||
                  access(ep, !!session(), isMember(info)) !== "play")) return <Cover src={ep.cover || d.cover} />;
                return <EpisodePlayer
                  key={String(ep.dramaId ?? ep.episodeId ?? ep.id ?? i)}
                  active={active}
                  rate={rate} onRateChange={setRate}
                  onPlaying={() => setPlayingIndex(i)}
                  openEpisodes={() => show(true)}
                  detail={d} episode={ep} info={info} login={login} scope={scope} index={i}
                  next={() => { if (i + 1 < eps.length) play(i + 1); }}
                  onEnded={() => {
                    if (i + 1 < eps.length) play(i + 1);
                    else setCompleted(true);
                  }}
                />;
              }} />
              {completed && <Sheet title="Series completed" variant="confirmation" close={() => setCompleted(false)}>
                <button className="primary" onClick={() => setCompleted(false)}>Done</button>
              </Sheet>}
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
                {type === "3" ? "▶　Play" : "▶　Watch Now"}
              </button>
              <button disabled={busy} onClick={collect}>
                {saved ? "✓ Collected" : "+ Collect"}
              </button>
            </div>
            <h2>
              {type === "4" ? "Chapters" : "Episodes"}　{eps.length}
            </h2>
            {type === "4"
              ? eps.map((c, i) => <p key={i}>{c.title || c.chapterTitle}</p>)
              : buttons}
          </article>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {sheet && (
        <EpisodeSheet episodes={eps} current={n} locked={e => access(e, !!session(), isMember(info)) !== "play"} play={play} close={() => show(false)} />
      )}
    </>
  );
}
