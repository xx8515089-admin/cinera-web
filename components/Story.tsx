"use client";
import { useEffect, useRef, useState } from "react";
import { api, go, mediaUrl, records, Row, useData } from "../lib/client";
import { API_BASE } from "../lib/transport";
import { PlaybackButton, Sheet, Spinner } from "./UI";
function storyMediaUrl(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    return mediaUrl(new URL(value, API_BASE).href);
  } catch {
    return "";
  }
}

function ChoiceCountdown({ seconds }: { seconds: number }) {
  const [tick, setTick] = useState({ current: seconds, previous: null as number | null });
  if (tick.current !== seconds) setTick({ current: seconds, previous: tick.current });
  return <div className="storyCountdown">Choices begin in <strong key={seconds}>
    {tick.previous !== null && <span className="tickOut" aria-hidden="true">{tick.previous}s</span>}
    <span className="tickIn">{seconds}s</span>
  </strong></div>;
}

type Host = Window & {
  ContentBridge: { postMessage: (s: string) => void };
  setContentPlaybackRate: (speed: number) => void;
  startContent: (m: Row, h: string, s: Row | null) => void;
  contentMediaReply: (id: number, result: Row) => void;
  contentPlaybackCommand: (command: Row) => boolean;
  contentSubtitleLanguage: string;
  setContentPlaybackActive: (active: boolean, lifecycle: boolean) => void;
  destroyContentPlayback: () => void;
};
export default function Story({
  detail,
  scope,
  chapter,
}: {
  detail: Row;
  scope: string;
  chapter?: string;
}) {
  const ids = {
    itemKey: detail.itemKey,
    publishedReleaseId: detail.publishedReleaseId,
    ...(detail.manifestHash ? { manifestHash: detail.manifestHash } : {}),
  };
  const request = useData("interactive/v1/play/manifest", ids);
  const ref = useRef<HTMLIFrameElement>(null),
    [loaded, ready] = useState(false),
    [state, set] = useState<Row>({}),
    [controlsVisible, showControls] = useState(false),
    [chaptersOpen, showChapters] = useState(false),
    [rate, setRate] = useState(1),
    [error, fail] = useState("");
  const checkpointRejected = useRef(false);
  const modalOpen = useRef(false);
  const host = () => ref.current?.contentWindow as Host | undefined;
  useEffect(() => {
    const w = host(),
      pub = request.data;
    if (!loaded || !pub || !w) return;
    const manifest = pub.manifest,
      hash = pub.manifestHash,
      release = pub.publishedReleaseId;
    if (
      pub.itemType !== 4 ||
      pub.itemKey !== detail.itemKey ||
      release !== detail.publishedReleaseId ||
      manifest?.releaseId !== release ||
      !/^([a-f0-9]{64})$/i.test(hash) ||
      (detail.manifestHash && detail.manifestHash !== hash) ||
      !["jellyfish-interactive-1", "jellyfish-interactive-2"].includes(
        manifest.runtimeVersion,
      )
    ) {
      fail("The published story has changed.");
      return;
    }
    const key = ["story", scope, detail.itemKey, release, hash].join(":");
    const ctl = new AbortController();
    let latest: Row = {};
    async function receive(raw: string) {
      if (ctl.signal.aborted) return;
      const msg = JSON.parse(raw);
      if (msg.event === "toggleControls" && !modalOpen.current) showControls(visible => !visible);
      if (msg.event === "presentation") {
        latest = msg.state;
        set(latest);
        if (latest.paused) showControls(true);
      }
      if (msg.event === "checkpointRejected") checkpointRejected.current = true;
      if (["failed", "playbackError", "checkpointRejected"].includes(msg.event))
        fail("Unable to play this scene.");
      if (msg.event === "checkpoint") {
        const saved = JSON.stringify({
          ...msg.checkpoint,
          manifestHash: hash,
          runtime: manifest.runtimeVersion,
        });
        localStorage.setItem(key, saved);
        const node = records(manifest.document.nodes).find(
          (n) => n.id === msg.checkpoint.engine?.state?.currentNodeId,
        );
        if (
          node?.chapterId &&
          !localStorage.getItem(key + ":chapter:" + node.chapterId)
        )
          localStorage.setItem(key + ":chapter:" + node.chapterId, saved);
        const visited = new Set(latest.visitedNodeIds || []);
        if (node) visited.add(node.id);
        const scenes = records(manifest.document.nodes)
          .filter((n) => visited.has(n.id))
          .map((n) => ({ id: n.id, title: n.title, chapterId: n.chapterId }));
        if (scenes.length)
          localStorage.setItem(key + ":journal", JSON.stringify(scenes));
      }
      if (msg.mediaId && msg.id) {
        try {
          if (!records(manifest.media).some((m) => m.id === msg.mediaId))
            throw Error();
          const r = await api(
            "interactive/v1/play/media",
            {
              itemKey: pub.itemKey,
              publishedReleaseId: release,
              manifestHash: hash,
              mediaId: msg.mediaId,
            },
            undefined,
            ctl.signal,
          );
          if (
            r.itemType !== 4 ||
            r.itemKey !== pub.itemKey ||
            r.publishedReleaseId !== release ||
            r.manifestHash !== hash ||
            r.mediaId !== msg.mediaId
          )
            throw Error();
          const m =
            records(r.media.sources).find(
              (s) => s.format === "progressive" && storyMediaUrl(s.url),
            ) || r.media;
          const url = storyMediaUrl(m.url);
          if (
            !url ||
            !Number.isFinite(Date.parse(m.expiresAt)) ||
            Date.parse(m.expiresAt) <= Date.now()
          )
            throw Error();
          if (!ctl.signal.aborted)
            w!.contentMediaReply(msg.id, {
              url,
              format: m.format,
              expiresAtMs: Date.parse(m.expiresAt),
            });
        } catch {
          if (!ctl.signal.aborted)
            w!.contentMediaReply(msg.id, {
              error: "Media authorization failed.",
            });
        }
      }
    }
    w.ContentBridge = {
      postMessage: (s) => {
        void receive(s).catch(() => fail("Story unavailable."));
      },
    };
    let saved = null;
    try {
      saved = JSON.parse(
        localStorage.getItem(chapter ? key + ":chapter:" + chapter : key) ||
          "null",
      );
      if (chapter && !saved && chapter !== detail.chapters?.[0]?.id) {
        fail("Continue the story to unlock this chapter.");
        return;
      }
    } catch {}
    w.contentSubtitleLanguage = localStorage.getItem("language") || navigator.language.split("-")[0];
    const visibility = () => w.setContentPlaybackActive(!document.hidden && !modalOpen.current, !modalOpen.current);
    visibility();
    w.startContent(manifest, hash, saved);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      // The bridge publishes the final checkpoint synchronously during teardown.
      try { w.destroyContentPlayback(); } finally { ctl.abort(); }
    };
  }, [loaded, request.data, detail, scope, chapter]);
  const command = (type: string, id?: string) => {
    if (document.hidden || modalOpen.current) return false;
    return host()?.contentPlaybackCommand({ type, id, visitId: state.visitId });
  };
  useEffect(() => {
    if (!controlsVisible || state.paused || state.buffering || chaptersOpen) return;
    const timer = setTimeout(() => showControls(false), 3000);
    return () => clearTimeout(timer);
  }, [controlsVisible, state.paused, state.buffering, chaptersOpen, rate]);
  const problem = error || request.error || state.error;
  const loading = !problem && (!state.visitId || (state.buffering && !state.paused && !state.choiceReady));
  const branchCut = Number(request.data?.style ?? detail.style) === 1;
  const ending = state.nodeType === "ending" && state.ready;
  const choices = records(state.choices);
  const choosing = !problem && state.choiceReady && choices.length > 0;
  const [feedback, setFeedback] = useState<{ view: Row; id: string; chapterLabel?: string } | null>(null);
  useEffect(() => {
    if (!feedback) return;
    if (problem || loading || chaptersOpen || (choosing && feedback.view.visitId !== state.visitId)) {
      setFeedback(null);
      return;
    }
    const timer = setTimeout(() => setFeedback(null), branchCut ? 580 : 1320);
    return () => clearTimeout(timer);
  }, [feedback, problem, loading, chaptersOpen, choosing, state.visitId, branchCut]);
  const displayedFeedback = !problem && !loading && !chaptersOpen &&
    (!choosing || feedback?.view.visitId === state.visitId) ? feedback : null;
  const panel = displayedFeedback?.view ?? state;
  function choose(id: string) {
    if (displayedFeedback || !choosing || state.paused || state.buffering) return;
    if (command("choose", id) && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      setFeedback({ view: state, id, chapterLabel });
  }
  useEffect(() => {
    if (!choosing || document.hidden || modalOpen.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const frames = Array.from({ length: 33 }, (_, i) => {
      const t = i / 32, pulse = Math.sin(6 * Math.PI * t) * (1 - t) ** 2;
      return { transform: `translate(${.9 * pulse}%, ${-.4 * pulse}%) scale(${1 + .02 * Math.abs(pulse)})` };
    });
    const animation = ref.current?.animate(frames, 320);
    return () => animation?.cancel();
  }, [choosing, state.visitId]);
  const chapters = records(request.data?.manifest?.document?.chapters ?? detail.chapters);
  const current = chapters.find(c => c.id === state.chapterId);
  const chapterLabel = current?.number ? "Chapter " + current.number : current?.title;
  const toolsVisible = controlsVisible || state.paused;
  const menuPath = "/detail/4/" + encodeURIComponent(detail.itemKey);
  const menu = () => location.replace("#" + menuPath);
  function openChapters() {
    if (document.hidden || modalOpen.current || problem || !state.visitId) return;
    modalOpen.current = true;
    host()?.setContentPlaybackActive(false, false);
    showChapters(true);
  }
  function closeChapters() {
    modalOpen.current = false;
    showChapters(false);
    host()?.setContentPlaybackActive(!document.hidden, true);
  }
  function changeRate() {
    const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    host()?.setContentPlaybackRate(next);
    setRate(next);
  }
  function retryPlayback() {
    if (request.error) return request.retry();
    if (checkpointRejected.current) return restart();
    if (state.visitId && command("retry")) { fail(""); return; }
    if (chapter && state.visitId) go(menuPath + "/watch/0");
    else location.reload();
  }
  function restart() {
    localStorage.removeItem(
      [
        "story",
        scope,
        detail.itemKey,
        detail.publishedReleaseId,
        request.data?.manifestHash,
      ].join(":"),
    );
    if (chapter) go(menuPath + "/watch/0");
    else location.reload();
  }
  return (
    <div className="story" data-style={request.data?.style ?? detail.style}>
      <iframe
        ref={ref}
        src="/story/index.html"
        title={detail.title}
        allow="autoplay; fullscreen"
        onLoad={() => ready(true)}
      />
      <div className="storyShade" />
      {!ending && <div className="storyTop">
        <button aria-label="Back" onClick={menu}><img src="/images/CaretLeft.png" alt="" /></button>
        {toolsVisible && <>
          {!branchCut && <div className="storyHeading"><strong>{detail.title}</strong><small>{chapterLabel}</small></div>}
          <button className="storySpeed" aria-label={"Playback speed " + rate + "×"} onClick={changeRate}>{rate}×</button>
          <button aria-label="Chapters" onClick={openChapters}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M12 5c-3-2-7-2-10-1v15c3-1 7-1 10 1 3-2 7-2 10-1V4c-3-1-7-1-10 1Zm0 0v15" /></svg>
          </button>
        </>}
      </div>}
      {loading && <Spinner />}
      {state.choiceCountdownSeconds > 0 && !choosing && !loading && !problem && !state.paused && !chaptersOpen &&
        <ChoiceCountdown seconds={state.choiceCountdownSeconds} />}
      {!loading && !problem && state.canPause && toolsVisible && (!choosing || state.paused) && (
        <PlaybackButton paused={state.paused} onClick={() => {
          command("toggle");
          showControls(true);
        }} />
      )}
      {!problem && !choosing && !ending && state.subtitleText &&
        <p className="storySubtitle">{state.subtitleText}</p>}
      {(choosing || displayedFeedback) && <>
        {choosing && !displayedFeedback && state.sourceWidth > 0 && state.sourceHeight > 0 && <div className="storyPicture" style={{
          width: "min(100cqw, " + (100 * state.sourceWidth / state.sourceHeight) + "cqh)",
          height: "min(100cqh, " + (100 * state.sourceHeight / state.sourceWidth) + "cqw)",
        }}>{choices.filter(c => c.hotspot).map(c => (
          <button key={c.id} className="storyHotspot" aria-label={c.label} disabled={state.paused || state.buffering}
            style={{left: c.hotspot.x * 100 + "%", top: c.hotspot.y * 100 + "%", width: c.hotspot.width * 100 + "%", height: c.hotspot.height * 100 + "%"}}
            onClick={() => choose(c.id)} />
        ))}</div>}
        <section key={panel.visitId} className="storyChoices" data-accepted={!!displayedFeedback} aria-label="Story choices">
          <header>
            {!branchCut && <small>CHOOSE YOUR FATE</small>}
            <strong>{panel.title}</strong>
            {branchCut && <small>{displayedFeedback?.chapterLabel ?? chapterLabel}</small>}
            {!displayedFeedback && state.remainingMs != null && <time>{Math.ceil(state.remainingMs / 1000)}s</time>}
          </header>
          {records(panel.choices).map((c, i) => <button key={c.id} data-selected={displayedFeedback?.id === c.id}
            style={branchCut ? { animationDelay: Math.min(i * 50, 248) + "ms", animationDuration: (620 - Math.min(i * 50, 248)) + "ms" } : undefined}
            disabled={!!displayedFeedback || state.paused || state.buffering} onClick={() => choose(c.id)}>
            <span>{branchCut ? String(i + 1).padStart(2, "0") : i < 26 ? String.fromCharCode(65 + i) : i + 1}</span>
            {c.label}
          </button>)}
        </section>
      </>}
      {(problem || ending) && <div className="storyOutcome">
        {problem ? <p role="alert">{problem}</p> : <>
          <small>{detail.title}</small><h2>{state.title}</h2><p>{state.summary}</p>
        </>}
        <button onClick={problem ? retryPlayback : restart}>{problem ? "Retry" : "Play Again"}</button>
        {!problem && <button onClick={openChapters}>Replay a chapter</button>}
        <button onClick={menu}>Story menu</button>
      </div>}
      {chaptersOpen && <Sheet variant="chapters" title="Chapters" close={closeChapters}>
        {chapters.map((c, i) => {
          const saved = localStorage.getItem(["story",scope, detail.itemKey, detail.publishedReleaseId, request.data?.manifestHash,"chapter",c.id].join(":"));
          return <button className="row" key={c.id} disabled={i > 0 && !saved} onClick={() => {
            showChapters(false);
            const path = menuPath + "/watch/chapter-" + encodeURIComponent(c.id);
            if (location.hash === "#" + path) location.reload();
            else go(path);
          }}>Chapter {c.number ?? i + 1}　{c.title}</button>;
        })}
      </Sheet>}
    </div>
  );
}
