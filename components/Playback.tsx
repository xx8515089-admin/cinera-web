"use client";
import { useEffect, useRef, useState } from "react";
import {
  access,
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
import { Cover, Empty, Head, Notice, Sheet } from "./UI";
import { CharacterEntry } from "./Characters";
import Story from "./Story";
import ShortDetail from "./ShortDetail";
import VideoControls, { useSubtitles } from "./VideoControls";
export function readHistory(scope: string): Row[] {
  try {
    return records(
      JSON.parse(localStorage.getItem("history:" + scope) || "[]"),
    );
  } catch {
    return [];
  }
}
function remember(scope: string, d: Row, n: number, progress = 0) {
  const { itemKey, itemType, title, cover } = d;
  localStorage.setItem(
    "history:" + scope,
    JSON.stringify(
      [
        {
          itemKey,
          itemType,
          title,
          cover,
          episode: n,
          progress,
          viewedAt: Date.now(),
          genre: (d.genres || []).join(" / "),
          episodeName:
            (d.dramas || d.episodes || [])[n]?.title || "Episode " + (n + 1),
        },
        ...readHistory(scope).filter(
          (v) => v.itemType !== itemType || v.itemKey !== itemKey,
        ),
      ].slice(0, 100),
    ),
  );
}
function Video({
  url,
  format,
  next,
  played,
  subtitles,
}: {
  url: string;
  format: string;
  next: () => void;
  played: (progress: number) => void;
  subtitles: unknown;
}) {
  const ref = useRef<HTMLVideoElement>(null),
    [err, setErr] = useState(false);
  const lastWrite = useRef(0);
  useSubtitles(ref, subtitles);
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
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (!disposed) video.play().catch(() => {});
        });
        hls.loadSource(url);
        hls.attachMedia(video);
      } else video.src = url;
      video.play().catch(() => {});
    }
    attach().catch(() => setErr(true));
    const visibility = () => {
      if (document.hidden) video.pause();
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", visibility);
      hls?.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [url, format]);
  return (
    <>
      <video
        ref={ref}
        playsInline
        controls
        onError={() => setErr(true)}
        onPlay={(e) => {
          lastWrite.current = Date.now();
          const v = e.currentTarget;
          played(v.duration ? v.currentTime / v.duration : 0);
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (v.duration && Date.now() - lastWrite.current > 5000) {
            lastWrite.current = Date.now();
            played(v.currentTime / v.duration);
          }
        }}
        onEnded={next}
      />
      {err && <p role="alert">Unable to play this episode.</p>}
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
}: {
  episode: Row;
  detail: Row;
  info: Row;
  login: () => void;
  next: () => void;
  previous?: () => void;
  scope: string;
  index: number;
}) {
  const stage = useRef<HTMLDivElement>(null);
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
  return (
    <div className="videoStage" ref={stage}>
      {grant && block === "play" ? (
        <>
          <Video
            subtitles={episode.subtitles}
            url={grant.url}
            format={grant.format || ""}
            next={next}
            played={(progress) => remember(scope, detail, index, progress)}
          />
          <VideoControls
            stage={stage}
            episode={episode}
            work={skitId}
            login={login}
            next={next}
            previous={previous}
          />
        </>
      ) : (
        <>
          <Cover src={episode.cover || detail.cover} />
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
              !error && <div className="spinner" />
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
function AudioPlayer({
  detail,
  episode,
  played,
  next,
}: {
  detail: Row;
  episode: Row;
  played: () => void;
  next: () => void;
}) {
  const r = useData("skit/v2/detail", {
    itemType: "3",
    itemKey: detail.itemKey,
    episodeKey: episode.episodeKey,
  });
  const p = r.data?.playback,
    media = p?.media;
  const parts =
    media?.format === "segment_playlist"
      ? records(media.items)
      : media
        ? [{ media }]
        : [];
  const [n, set] = useState(0),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    music = useRef<HTMLAudioElement>(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const part = parts[n];
  if (r.loading || r.error) return <Notice state={r} />;
  if (
    p?.itemKey !== detail.itemKey ||
    p?.episodeKey !== episode.episodeKey ||
    p?.publishedVersion !== episode.publishedVersion ||
    !p?.snapshotHash ||
    !mediaUrl(part?.media?.url)
  )
    return <Empty>This published episode is unavailable.</Empty>;
  return (
    <div className="audioPlayer">
      <p>{part.transcript?.text}</p>
      {media.backgroundMusic && (
        <audio ref={music} loop src={mediaUrl(media.backgroundMusic.url)} />
      )}
      <audio
        key={n}
        controls
        autoPlay
        src={mediaUrl(part.media.url)}
        onPlay={() => {
          played();
          if (music.current) {
            music.current.volume = Math.max(
              0,
              Math.min(1, Number(media.musicVolume) || 0),
            );
            music.current.play().catch(() => {});
          }
        }}
        onPause={() => music.current?.pause()}
        onEnded={() => {
          timer.current = setTimeout(
            () => (n + 1 < parts.length ? set(n + 1) : next()),
            Math.min(10000, Number(part.pauseAfterMs) || 0),
          );
        }}
      />
    </div>
  );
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
    go("/detail/" + type + "/" + encodeURIComponent(id) + "/watch/" + i);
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
  if (episode !== undefined && type === "4")
    return <Story detail={d} scope={scope} chapter={chapter} />;
  if (type === "4")
    return (
      <div className="storyMenu">
        <Cover src={d.presentation?.menuBackdrop?.url || d.cover || d.banner} />
        <Head title="" />
        <article>
          <h1>{d.title}</h1>
          <p>{d.description}</p>
          <div className="actions">
            <button className="primary" onClick={() => play(0)}>
              {localStorage.getItem(
                ["story", scope, id, d.publishedReleaseId, d.manifestHash].join(
                  ":",
                ),
              )
                ? "Continue"
                : "Start Game"}
            </button>
            <button onClick={() => show(true)}>Chapters</button>
            <CharacterEntry work={id} />
          </div>
          <button disabled={busy} onClick={collect}>
            {saved ? "✓ Collected" : "+ Collect"}
          </button>
          {error && <p role="alert">{error}</p>}
        </article>
        {sheet && (
          <Sheet title="Chapters" close={() => show(false)}>
            {eps.map((c, i) => (
              <div key={c.id} className="row">
                <span>
                  Chapter {c.number ?? i + 1}　{c.title}
                </span>
                {i === 0 ||
                localStorage.getItem(storyKey + ":chapter:" + c.id) ? (
                  <button
                    onClick={() =>
                      go("/detail/4/" + id + "/watch/chapter-" + c.id)
                    }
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
      </div>
    );
  if (type === "2" && episode === undefined) {
    const last =
      Number(
        readHistory(scope).find(
          (row) => String(row.itemKey) === id && String(row.itemType) === type,
        )?.episode,
      ) || 0;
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
          eps[0] && (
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
      <Head title={episode === undefined ? "" : d.title} />
      {episode !== undefined && current ? (
        <>
          <div className="playback">
            {type === "2" ? (
              <EpisodePlayer
                key={id + ":" + n}
                detail={d}
                episode={current}
                info={info}
                login={login}
                scope={scope}
                index={n}
                previous={() => {
                  if (n > 0) play(n - 1);
                }}
                next={() => {
                  if (n + 1 < eps.length) play(n + 1);
                }}
              />
            ) : (
              <>
                <Cover src={d.cover} />
                <h1>{current.title}</h1>
                <AudioPlayer
                  key={n}
                  detail={d}
                  episode={current}
                  played={() => remember(scope, d, n)}
                  next={() => {
                    if (n + 1 < eps.length) play(n + 1);
                  }}
                />
              </>
            )}
          </div>
          <button className="row" onClick={() => show(true)}>
            Episodes · {n + 1} / {eps.length}　⌃
          </button>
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
        <Sheet title="Episodes" close={() => show(false)}>
          {buttons}
        </Sheet>
      )}
    </>
  );
}
