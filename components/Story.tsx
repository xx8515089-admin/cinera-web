"use client";
import { useEffect, useRef, useState } from "react";
import { api, go, mediaUrl, records, Row, useData } from "../lib/client";
import { writeHistory } from "../lib/history";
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
  prepareContentResume: (spec: Row) => boolean;
  ContentBridge: { postMessage: (s: string) => void };
  setContentPlaybackRate: (speed: number) => void;
  startContent: (m: Row, h: string, s: Row | null) => void;
  contentMediaReply: (id: number, result: Row) => void;
  contentPlaybackCheckpoint: () => Row | null;
  contentPlaybackCommand: (command: Row) => boolean;
  contentSubtitleLanguage: string;
  setContentPlaybackActive: (active: boolean, lifecycle: boolean) => void;
  destroyContentPlayback: () => void;
};
async function storySource(pub: Row, mediaId: string, signal: AbortSignal, position?: number) {
  const r = await api(
    "interactive/v1/play/media",
    {
      itemKey: pub.itemKey,
      publishedReleaseId: pub.publishedReleaseId,
      manifestHash: pub.manifestHash,
      mediaId,
      ...(position !== undefined && Number.isFinite(position) && position > 0
        ? { resumePositionMs: String(Math.floor(position * 1000)), resumeHintVersion: "1" } : {}),
    },
    undefined,
    signal,
  );
  if (
    r.itemType !== 4 ||
    r.itemKey !== pub.itemKey ||
    r.publishedReleaseId !== pub.publishedReleaseId ||
    r.manifestHash !== pub.manifestHash ||
    r.mediaId !== mediaId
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
  return { url, format: m.format, expiresAtMs: Date.parse(m.expiresAt) };
}

type StoryProps = { detail: Row; scope: string; chapter?: string; playing: boolean };
export default function Story(props: StoryProps) {
  // Going back to the menu needs a fresh engine; going forward adopts its prepared iframe.
  const [session, setSession] = useState({ playing: props.playing, generation: 0 });
  if (session.playing !== props.playing)
    setSession({ playing: props.playing, generation: session.generation + (props.playing ? 0 : 1) });
  return <StoryPlayer key={session.generation + ":" + (props.chapter ?? "")} {...props} />;
}
function StoryPlayer({ detail, scope, chapter, playing }: StoryProps) {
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
  const saveBeforeLeave = useRef<() => void>(() => {});
  const host = () => ref.current?.contentWindow as Host | undefined;
  const enteredFromMenu = useRef(!playing);
  const prepared = useRef<{ id: string; source: Promise<Awaited<ReturnType<typeof storySource>> | null> } | null>(null);
  // Start the checkpoint's authorization alongside the manifest, including on a direct History visit.
  useEffect(() => {
    if (!detail.manifestHash || !detail.publishedReleaseId) return;
    const key = ["story", scope, detail.itemKey, detail.publishedReleaseId, detail.manifestHash].join(":");
    let saved;
    try { saved = JSON.parse(localStorage.getItem(chapter ? key + ":chapter:" + chapter : key) || "null"); }
    catch { return; }
    if (saved?.schemaVersion !== 1 || saved.manifestHash !== detail.manifestHash || typeof saved?.mediaId !== "string" ||
        !saved.mediaId || saved.engine?.finished || saved.replayPath || !Number.isFinite(saved.engine?.position)) return;
    const ctl = new AbortController();
    const source = Promise.resolve().then(() => ctl.signal.aborted ? null :
      storySource(detail, saved.mediaId, ctl.signal, saved.engine.position)).catch(() => null);
    prepared.current = { id: saved.mediaId, source };
    return () => { ctl.abort(); prepared.current = null; };
  }, [detail, scope, chapter]);
  useEffect(() => {
    const pub = request.data, w = host();
    if (!enteredFromMenu.current || !loaded || !pub || !w || document.hidden) return;
    const manifest = pub.manifest, hash = pub.manifestHash, release = pub.publishedReleaseId;
    if (pub.itemType !== 4 || pub.itemKey !== detail.itemKey || release !== detail.publishedReleaseId ||
        manifest?.releaseId !== release || !/^[a-f0-9]{64}$/i.test(hash) ||
        (detail.manifestHash && hash !== detail.manifestHash)) return;
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(["story", scope, detail.itemKey, release, hash].join(":")) || "null");
    } catch { return; }
    if (saved && (saved.manifestHash !== hash || saved.runtime !== manifest.runtimeVersion ||
        !saved.engine || saved.engine.finished || saved.replayPath)) return;
    const engine = saved?.engine, doc = manifest.document;
    const nodeId = engine?.state?.currentNodeId ?? doc?.entryNodeId;
    const clipIndex = engine?.clipIndex ?? 0;
    const node = records(doc?.nodes).find(n => n.id === nodeId);
    const clip = records(doc?.clips).find(c => c.id === node?.clipIds?.[clipIndex]);
    if (!clip?.mediaId || !records(manifest.media).some(m => m.id === clip.mediaId)) return;
    const ctl = new AbortController();
    const early = prepared.current;
    const source = early && early.id === clip.mediaId ? early.source :
      storySource(pub, clip.mediaId, ctl.signal, engine?.position).catch(() => null);
    prepared.current = { id: clip.mediaId, source };
    void source.then(media => {
      if (!ctl.signal.aborted && media) w.prepareContentResume({
        ...media, hash, releaseId: release, kind: saved ? "resume" : "entry", nodeId, clipIndex,
        clipId: clip.id, mediaId: clip.mediaId, position: engine?.position ?? (clip.trimStartMs ?? 0) / 1000,
        trimStart: (clip.trimStartMs ?? 0) / 1000, trimEnd: clip.trimEndMs == null ? null : clip.trimEndMs / 1000,
      });
    });
    return () => { ctl.abort(); prepared.current = null; };
  }, [loaded, request.data, detail, scope]);
  useEffect(() => {
    const w = host(),
      pub = request.data;
    if (!playing || !loaded || !pub || !w) return;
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
        const engine = msg.checkpoint.engine;
        const node = records(manifest.document.nodes).find(n => n.id === engine?.state?.currentNodeId);
        const clipId = node?.clipIds?.[engine?.clipIndex];
        const mediaId = records(manifest.document.clips).find(c => c.id === clipId)?.mediaId;
        const saved = JSON.stringify({ ...msg.checkpoint, mediaId, manifestHash: hash, runtime: manifest.runtimeVersion });
        localStorage.setItem(key, saved);
        if (node) {
          const chapter = records(manifest.document.chapters).find(c => c.id === node.chapterId);
          writeHistory(scope, { itemType: 4, itemKey: detail.itemKey, title: detail.title,
            cover: detail.cover || detail.banner, episode: 0, episodeName: chapter?.title || node.title || "Continue story" });
        }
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
          const warm = prepared.current;
          let source = !msg.force && warm && warm.id === msg.mediaId ? await warm.source : null;
          if (!source || source.expiresAtMs <= Date.now() + 5000)
            source = await storySource(pub, msg.mediaId, ctl.signal,
              !warm && !msg.speculative && resumeMediaId === msg.mediaId ? saved?.engine?.position : undefined);
          if (!ctl.signal.aborted) w!.contentMediaReply(msg.id, source);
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
    let saved: Row | null = null;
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
    // Older checkpoints contain node and clip indexes, without the optional media ID.
    const resumeNode = saved && records(manifest.document.nodes).find(n => n.id === saved.engine?.state?.currentNodeId);
    const resumeClipId = resumeNode?.clipIds?.[saved?.engine?.clipIndex];
    const resumeMediaId = records(manifest.document.clips).find(c => c.id === resumeClipId)?.mediaId;
    w.contentSubtitleLanguage = localStorage.getItem("language") || navigator.language.split("-")[0];
    const visibility = () => w.setContentPlaybackActive(!document.hidden && !modalOpen.current, !modalOpen.current);
    visibility();
    w.startContent(manifest, hash, saved);
    let capturedOnLeave = false;
    const capture = () => {
      const checkpoint = w.contentPlaybackCheckpoint();
      if (checkpoint) {
        void receive(JSON.stringify({ event: "checkpoint", checkpoint }));
        capturedOnLeave = true;
      }
    };
    saveBeforeLeave.current = capture;
    window.addEventListener("pagehide", capture);
    window.addEventListener("popstate", capture);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("pagehide", capture);
      window.removeEventListener("popstate", capture);
      saveBeforeLeave.current = () => {};
      // A detached iframe can report time zero during teardown.
      if (capturedOnLeave || !w.frameElement?.isConnected) ctl.abort();
      document.removeEventListener("visibilitychange", visibility);
      // The bridge publishes the final checkpoint synchronously during teardown.
      try { w.destroyContentPlayback(); } finally { ctl.abort(); }
    };
  }, [playing, loaded, request.data, detail, scope, chapter]);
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
  const menu = () => { saveBeforeLeave.current(); go(menuPath, true); };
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
    <div className="story" hidden={!playing} data-style={request.data?.style ?? detail.style}>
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
            if (location.pathname === path) location.reload();
            else go(path);
          }}>Chapter {c.number ?? i + 1}　{c.title}</button>;
        })}
      </Sheet>}
    </div>
  );
}
