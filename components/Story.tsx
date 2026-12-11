"use client";
import TransientNotice from "./TransientNotice";
import { playbackCache } from "../lib/playbackCache";
import { translate } from "../lib/messages";
import { requestSignal } from "../lib/requestSignal";
import { currentLanguage } from "../lib/language";
import FlutterIcon from "./FlutterIcon";
import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, go, link, mediaUrl, records, Row, useData } from "../lib/client";
import { writeHistory } from "../lib/history";
import { attachHls, detachHls } from "../lib/hlsPlayback";
import { storySource, storyPrefetch } from "../lib/storyMedia";
import { PlaybackButton, Spinner } from "./UI";
import { parseStorySrt, type StoryCue } from "../lib/storySubtitles";
import { storyOpening } from "../lib/storyEntry";
import StoryAccessSheet, { branchLabel, nodeAccess } from "./StoryAccessSheet";
import StoryTree from "./StoryTree";
import { readStoryValue, sceneDestination, storyCloud } from "../lib/storyProgress";
function BranchEtching() {
  return <svg className="branchEtching" width="168" height="76" viewBox="0 0 168 76" aria-hidden="true">
      <path d="M120 8l21.6 30-21.6 30-21.6-30z M120 21l12.24 17-12.24 17-12.24-17z M120 2v72 M90 38h60 M15 5l12 12-12 12L3 17z M15 47l12 12-12 12L3 59z M38 3l12 12-12 12 12 12-12 12 12 12-12 12"/>
    </svg>;
}

function StoryChoiceContent({index, branchCut, label, node}: {index: number; branchCut: boolean; label: string; node?: Row}) {
  const access = nodeAccess(node);
  const text = branchLabel(label, node);
  return <>
    <span className="choiceBadge">{index < 26 ? String.fromCharCode(65 + index) : index + 1}</span>
    {branchCut ? <>
      <span className="branchChoiceCopy"><em>ODYSSEY QUEST</em><b>{text}</b></span>
      <BranchEtching />
    </> : <span className="storyChoiceText">{text}</span>}
    {(access === "login" || access === "purchase") && <span className="storyChoiceAccess">
      {access === "purchase" ? <span className="storyChoiceLock" role="img" aria-label={translate("Locked")} /> : translate("Login")}
    </span>}
  </>;
}

function EndingActionContent({branchCut, label}: {branchCut: boolean; label: string}) {
  return <>
    {branchCut && <BranchEtching />}
    <span className="endingActionLabel">{label}</span>
    <svg className="endingActionArrow" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m6 3 5 5-5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
  </>;
}

function EndingActions({branchCut, openTree, restart}: {
  branchCut: boolean; openTree: () => void; restart: () => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function activate(label: string, action: () => void) {
    if (timer.current !== undefined) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return action();
    setSelected(label);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      setSelected(null);
      if (!document.hidden) action();
    }, branchCut ? 580 : 1320);
  }

  return <div className="storyEndingActions" data-accepted={selected !== null}>
    {[{label: "Open story tree", action: openTree}, {label: "Restart story", action: restart}].map(({label, action}) =>
      <button key={label} className="storyChoiceButton" aria-label={translate(label)} disabled={selected !== null}
        data-selected={selected === label} onClick={() => activate(label, action)}>
        <EndingActionContent branchCut={branchCut} label={translate(label)} />
      </button>
    )}
  </div>;
}

function ChoiceCountdown({ seconds }: { seconds: number }) {
  const [tick, setTick] = useState({ current: seconds, previous: null as number | null });
  if (tick.current !== seconds) setTick({ current: seconds, previous: tick.current });
  return <div className="storyCountdown">{translate("Choices begin in")} <strong key={seconds}>
    {tick.previous !== null && <span className="tickOut" aria-hidden="true">{tick.previous}s</span>}
    <span className="tickIn">{seconds}s</span>
  </strong></div>;
}

import { SoundChoice, usePlaybackSound } from "./PlaybackSound";

type Host = Window & {
  attachStoryHls: (video: HTMLMediaElement, url: string) => void;
  detachStoryHls: typeof detachHls;
  prepareContentResume: (spec: Row) => boolean;
  contentGrantNode: (id: string, doc: Row) => boolean;
  contentCancelNodeDialog: (id: string) => void;
  contentRefreshNodeAccess: (id: string, doc: Row) => boolean;
  contentCloudLockedNode?: string;
  ContentBridge: { postMessage: (s: string) => void; saveCheckpoint: (checkpoint: Row, kind: string) => void };
  setContentMuted: (muted: boolean) => void;
  setContentPlaybackRate: (speed: number) => void;
  startContent: (m: Row, h: string, s: Row | null) => void;
  contentMediaReply: (id: number, result: Row) => void;
  contentPlaybackCheckpoint: () => Row | null;
  contentPlaybackCommand: (command: Row) => boolean;
  contentSubtitleLanguage: string;
  contentNodeSubtitles?: Map<string, StoryCue[]>;
  setContentPlaybackActive: (active: boolean, lifecycle: boolean) => void;
  destroyContentPlayback: () => void;
};
type Resume = "loading" | "start" | "continue" | "restart";
type StoryProps = { membershipExpiry?: string | number; onResume: (mode: Resume) => void; refreshDetail: (mediaId?:string) => void; coinStore: (beforeCheckout: () => void, close: () => void) => React.ReactNode; login: (action?: () => Promise<void>, cancel?: () => void) => void; detail: Row; scope: string; chapter?: string; playing: boolean };
function playbackCheckpoint(key: string, chapter: string | undefined, doc: Row) {
  const latest = readStoryValue<Row | null>(key, null);
  if (!chapter) return latest;
  // Chapter bookmarks mark the entrance. Prefer the latest visit when returning
  // through the same link, including a choice that crossed into another chapter.
  const nodeId = latest?.engine?.state?.currentNodeId;
  if (nodeId && (latest?.entryChapter === chapter ||
      records(doc.nodes).some(node => node.id === nodeId && node.chapterId === chapter))) return latest;
  return readStoryValue<Row | null>(key + ":chapter:" + chapter, null);
}

export default function Story(props: StoryProps) {
  const entryKey = props.playing ? new URLSearchParams(location.search).get("entryKey") : null;
  const ids = {
    ...(entryKey ? {entryKey} : {}),
    capabilities:"hls-fmp4",
    itemKey: props.detail.itemKey,
    publishedReleaseId: props.detail.publishedReleaseId,
    ...(props.detail.manifestHash ? { manifestHash: props.detail.manifestHash } : {}),
  };
  const request = useData("interactive/v1/play/manifest", ids);
  // Going back to the menu needs a fresh engine; going forward adopts its prepared iframe.
  const [session, setSession] = useState({ playing: props.playing, generation: 0, menu:0 });
  if (session.playing !== props.playing)
    setSession({ menu:session.menu + (props.playing ? 0 : 1), playing: props.playing, generation: session.generation + (props.playing ? 0 : 1) });
  const [resumeCheck, setResumeCheck] = useState<{pub:Row; mode:Resume; menu:number; playing:boolean; point?:Row}>();
  const pub = request.data;
  useEffect(() => {
    if (!pub?.manifest?.document) { props.onResume(request.error ? "start" : "loading"); return; }
    let live = true;
    const key = ["story",props.scope,props.detail.itemKey,pub.publishedReleaseId,pub.manifestHash].join(":");
    const point = readStoryValue<Row|null>(key,null);
    const node = point?.engine?.state?.currentNodeId;
    const resolve = (mode:Resume, point?:Row) => {
      if (live) { setResumeCheck({pub,mode,menu:session.menu,playing:props.playing,point}); props.onResume(mode); }
    };
    const doc = pub.manifest.document;
    const visible = (id:string) => records(doc.nodes).some(n=>n.id === id);
    const localMode = node ? "continue" : "start";
    const pending = history.state?.storyAccess;
    if (props.playing && pending?.requiresLogin && props.scope !== "guest" &&
        pending.item === props.detail.itemKey && pending.hash === pub.manifestHash &&
        pending.point?.engine?.state?.currentNodeId === pending.from && visible(pending.from)) {
      resolve("continue", pending.point);
    } else if (props.playing && node && point?.pendingBranch?.from === node && visible(node) &&
        records(doc.nodes).some(n => n.id === point.pendingBranch.target && nodeAccess(n) === "allowed")) {
      resolve("continue", point);
    } else if (point?.engine?.finished && records(doc.nodes).some(n => n.id === node && n.type === "ending")) resolve("start");
    else if (node && !visible(node)) resolve("restart");
    else {
      const cloud = storyCloud(pub,key);
      if (cloud.authenticated) {
        props.onResume("loading");
        void cloud.refresh().then(graph => {
          if (!live) return;
          if (node) return resolve(graph.currentRun === null ? "restart" : "continue");
          const target = graph.currentRun?.nodeId;
          if (!target || !visible(target) || !graph.journey?.discoveredNodeIds?.includes(target)) return resolve("start");
          const destination = sceneDestination({...doc, entryNodeId:storyOpening(doc)},target,key,
            records(graph.journey.traversedEdges),pub);
          resolve(destination ? "continue" : "start",destination ?? undefined);
        }, () => resolve(localMode));
      } else resolve(localMode);
    }
    return () => { live = false; };
  }, [pub, session.menu, request.error, props.playing, props.scope, props.detail.itemKey, props.onResume]);
  useEffect(() => {
    // The mounted engine restores the active visit on visibilitychange. A new
    // manifest request also changes its React key and discards that decoder.
    const refresh = () => { if (!document.hidden && (!props.playing || request.error)) request.retry(); };
    document.addEventListener("visibilitychange",refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [props.playing,request.error,request.retry]);
  useEffect(() => {
    const raw = props.membershipExpiry;
    const numeric = Number(raw);
    const expiry = numeric > 0 ? numeric * (numeric < 1e12 ? 1000 : 1) : Date.parse(String(raw));
    let timer:ReturnType<typeof setTimeout>;
    function schedule() {
      const remaining = expiry - Date.now();
      if (remaining > 0) timer = setTimeout(schedule, Math.min(remaining,2147483647));
      else request.retry();
    }
    if (expiry > Date.now()) schedule();
    return () => clearTimeout(timer);
  }, [props.membershipExpiry,request.retry]);
  const refreshedMedia = useRef(new Set<string>());
  const [replay, setReplay] = useState<{point:Row|null;generation:number;source:Row;publication:Row} | null>(null);
  return <StoryPlayer restartRequired={resumeCheck?.mode === "restart"} checked={!!pub && resumeCheck?.pub === pub && resumeCheck?.menu === session.menu && resumeCheck.playing === props.playing}
    refreshMedia={(id,code) => {
      if (refreshedMedia.current.has(id)) return;
      refreshedMedia.current.add(id);
      if (code === 409) props.refreshDetail(id); else request.retry();
    }}
    request={replay?.generation === session.generation && replay.source === pub
      ? {...request, data:replay.publication} : request}
    destination={replay?.generation === session.generation ? replay.point : props.chapter ? null : resumeCheck?.point ?? null}
    onReplay={(point,publication)=>{
      const generation = session.generation + 1;
      setSession({...session,generation});
      setReplay({point,generation,source:pub,publication});
    }}
    key={request.requestKey + ":" + session.generation + ":" + (props.chapter ?? "")} {...props} />;
}
function StoryPlayer({ refreshDetail, restartRequired, checked, refreshMedia, coinStore, login, detail, scope, chapter, playing, destination, onReplay, request }: StoryProps & {restartRequired:boolean; checked:boolean; refreshMedia:(id:string,code:number)=>void;destination:Row|null;onReplay:(point:Row|null,publication:Row)=>void;request:ReturnType<typeof useData>}) {
  // Keep the server identity/hash for media and progress. Only the runtime view
  // uses the catalog opening, including during menu warm-up and scene replay.
  const publication = useMemo(() => {
    const pub = request.data, doc = pub?.manifest?.document;
    if (!doc) return pub;
    return {...pub, manifest:{...pub.manifest, document:{...doc, entryNodeId:storyOpening(doc)}}};
  }, [request.data]);
  const {muted} = usePlaybackSound();
  const ref = useRef<HTMLIFrameElement>(null),
    [loaded, ready] = useState(false),
    [state, set] = useState<Row>({}),
    [controlsVisible, showControls] = useState(false),
    [treeOpen, showTree] = useState(false),
    [rate, setRate] = useState(1),
    [error, fail] = useState("");
  const [updated, update] = useState<Row>();
  const currentPub = updated ?? publication;
  const updatedPub = useRef<Row | undefined>(undefined);
  const [gate, setGate] = useState<{id:string; option?:string; cloud?:boolean} | null>(null);
  const [sheet, showSheet] = useState(false);
  const gateRef = useRef<typeof gate>(null);
  const resumeChoice = useRef<Row | null>(null);
  const purchasedChoice = useRef<Row | null>(null);
  const unlockedTarget = useRef<string | null>(null);
  const checkpointRejected = useRef(false);
  const discardingCheckpoint = useRef(false);
  const modalOpen = useRef(false);
  const retryProgress = useRef<() => void>(() => {});
  const saveBeforeLeave = useRef<() => void>(() => {});
  const host = () => ref.current?.contentWindow as Host | undefined;
  const prepared = useRef<{ id: string; source: Promise<Awaited<ReturnType<typeof storySource>> | null>; spec: Row } | null>(null);
  useEffect(() => {
    const pub = publication;
    if (!checked || restartRequired || !pub || document.hidden) return;
    const manifest = pub.manifest, hash = pub.manifestHash, release = pub.publishedReleaseId;
    if (pub.itemType !== 4 || pub.itemKey !== detail.itemKey || release !== detail.publishedReleaseId ||
        manifest?.releaseId !== release || !/^[a-f0-9]{64}$/i.test(hash) ||
        (detail.manifestHash && hash !== detail.manifestHash)) return;
    let saved;
    try {
      const key = ["story", scope, detail.itemKey, release, hash].join(":");
      saved = destination ?? playbackCheckpoint(key, chapter, manifest.document);
    } catch { return; }
    if (saved && (saved.manifestHash !== hash || saved.runtime !== manifest.runtimeVersion ||
        !saved.engine || saved.engine.finished || saved.replayPath)) return;
    const engine = saved?.engine, doc = manifest.document;
    const nodeId = engine?.state?.currentNodeId ?? doc?.entryNodeId;
    const clipIndex = engine?.clipIndex ?? 0;
    const node = records(doc?.nodes).find(n => n.id === nodeId);
    const clip = records(doc?.clips).find(c => c.id === node?.clipIds?.[clipIndex]);
    if (nodeAccess(node) !== "allowed" || !clip?.mediaId || !records(manifest.media).some(m => m.id === clip.mediaId)) return;
    const ctl = new AbortController();
    const source = storySource(pub, clip.mediaId, ctl.signal, engine?.position).catch(() => null);
    prepared.current = {id: clip.mediaId, source, spec: {
      hash, releaseId: release, kind: saved ? "resume" : "entry", nodeId, clipIndex,
      clipId: clip.id, mediaId: clip.mediaId, position: engine?.position ?? (clip.trimStartMs ?? 0) / 1000,
      trimStart: (clip.trimStartMs ?? 0) / 1000, trimEnd: clip.trimEndMs == null ? null : clip.trimEndMs / 1000,
    }};
    return () => { ctl.abort(); prepared.current = null; };
  }, [checked, restartRequired, publication, detail, scope, destination, chapter]);
  useEffect(() => {
    const entry = prepared.current, w = host();
    if (playing || !loaded || !entry || !w) return;
    let live = true;
    void entry.source.then(media => {
      if (live && media) w.prepareContentResume({...entry.spec, ...media});
    });
    return () => { live = false; };
  }, [playing, loaded, checked, restartRequired, publication, detail, scope, destination, chapter]);
  useEffect(() => {
    const w = host(),
      pub = publication;
    if (!checked || !playing || !loaded || !pub || !w) return;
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
    if (!manifest.document?.entryNodeId) {
      fail("The opening scene of this story is unavailable.");
      return;
    }
    const key = ["story", scope, detail.itemKey, release, hash].join(":");
    const ctl = new AbortController();
    const prefetch = storyPrefetch(pub,ctl.signal);
    let latest: Row = {};
    function blockNode(id: string, option?: string, cloudOnly = false) {
      if (ctl.signal.aborted || !id || gateRef.current?.id === id) return;
      const blocked = {id, option, cloud:cloudOnly};
      gateRef.current = blocked;
      setGate(blocked);
      setFeedback(null);
      modalOpen.current = !!option;
      showSheet(!!option);
      w!.setContentPlaybackActive(false, true);
    }
    const cloud = storyCloud(pub,key, id => {
      if (ctl.signal.aborted || gateRef.current) return;
      w!.contentCloudLockedNode = id;
      blockNode(id, undefined, true);
    });
    let events:Row[] = [];
    let run:ReturnType<typeof cloud.run> | undefined;
    const flush = () => { if (!document.hidden) void cloud.flush().catch(()=>{}); };
    const subtitleCues = new Map<string, StoryCue[]>();
    w.contentNodeSubtitles = subtitleCues;
    const fetchingSubtitles = new Set<string>();
    async function loadSubtitles(nodeId?: string) {
      if (!nodeId || subtitleCues.has(nodeId) || fetchingSubtitles.has(nodeId)) return;
      const source = records(manifest.document.nodes).find(node => node.id === nodeId)?.subtitleUrl;
      if (typeof source !== "string") return;
      fetchingSubtitles.add(nodeId);
      try {
        const url = new URL(source);
        if (url.protocol !== "https:") return;
        const response = await fetch(url, { credentials: "omit", signal: requestSignal(10000, ctl.signal) });
        if (!response.ok) return;
        const cues = parseStorySrt(await response.text());
        if (!ctl.signal.aborted && cues.length) subtitleCues.set(nodeId, cues);
      } catch {
        // A new visit can retry an unavailable subtitle without interrupting video.
      } finally {
        fetchingSubtitles.delete(nodeId);
      }
    }
    const nodes = new Map(records(manifest.document.nodes).map(node => [node.id, node]));
    const clips = new Map(records(manifest.document.clips).map(clip => [clip.id, clip]));
    const chapters = new Map(records(manifest.document.chapters).map(chapter => [chapter.id, chapter]));
    let indexedVisit: string | undefined;

    function saveCheckpoint(checkpoint: Row, kind?: string) {
      if (ctl.signal.aborted || discardingCheckpoint.current) return;
      const engine = checkpoint.engine;
      const node = nodes.get(engine.state.currentNodeId);
      const mediaId = clips.get(node?.clipIds?.[engine.clipIndex])?.mediaId;
      const pending = purchasedChoice.current;
      if (pending && engine.state.currentNodeId === pending.target) purchasedChoice.current = null;
      const saved = JSON.stringify({ ...checkpoint,
        pendingBranch:pending && pending.from === engine.state.currentNodeId ? pending : undefined, entryChapter:chapter, cloudRunId:run?.id, events, mediaId, manifestHash: hash, runtime: manifest.runtimeVersion });
      playbackCache.setItem(key, saved);
      const loginChoice = history.state?.storyAccess;
      if (loginChoice?.requiresLogin && scope !== "guest" && loginChoice.item === detail.itemKey &&
          loginChoice.hash === hash && loginChoice.target === engine.state.currentNodeId) {
        const next = {...history.state};
        delete next.storyAccess;
        history.replaceState(next, "");
      }
      if (!node) return;
      const sceneKey = key + ":scene:" + node.id;
      // Slow media or a restored cloud visit can yield a normal checkpoint before an entry notification.
      if (kind === "entry" || !playbackCache.getItem(sceneKey)) playbackCache.setItem(sceneKey, saved);

      // Playback position changes between saves. The history and tree only change on visits.
      const visit = engine.state.visitId;
      if (visit && visit === indexedVisit) return;
      const chapterKey = key + ":chapter:" + node.chapterId;
      if (node.chapterId && !playbackCache.getItem(chapterKey)) playbackCache.setItem(chapterKey, saved);
      writeHistory(scope, { itemType: 4, itemKey: detail.itemKey, title: detail.title,
        cover: detail.cover || detail.banner, episode: 0, episodeName: chapters.get(node.chapterId)?.title || node.title || "Continue story" });

      const journalKey = key + ":journal";
      const previous = readStoryValue<Row[]>(journalKey, []);
      const scenes = new Map(previous.map(scene => [scene.id, scene]));
      let changed = false;
      for (const id of new Set([...engine.state.visitedNodeIds, node.id])) {
        const visited = nodes.get(id);
        if (visited && !scenes.has(id)) {
          scenes.set(id, {id, title: visited.title, chapterId: visited.chapterId});
          changed = true;
        }
      }
      const path = records(engine.history);
      for (let i = 0; i < path.length; i++) {
        const from = scenes.get(path[i].currentNodeId);
        const to = path[i + 1]?.currentNodeId ?? node.id;
        if (!from || !scenes.has(to) || from.next?.includes(to)) continue;
        from.next = [...(from.next || []), to];
        changed = true;
      }
      if (changed) playbackCache.setItem(journalKey, JSON.stringify([...scenes.values()]));
      indexedVisit = visit;
    }
    async function receive(raw: string) {
      if (ctl.signal.aborted) return;
      const msg = JSON.parse(raw);
      if (msg.event === "nodeGate") blockNode(msg.nodeId, msg.optionId);
      if (msg.event === "nodeGateCleared") {
        gateRef.current = null;
        setGate(null);
        showSheet(false);
        modalOpen.current = false;
      }
      if (msg.event === "toggleControls" && !modalOpen.current) showControls(visible => !visible);
      if (msg.event === "presentation") {
        if (msg.state.nodeId !== latest.nodeId || msg.state.visitId !== latest.visitId)
          void loadSubtitles(msg.state.nodeId);
        if (msg.state.paused && !latest.paused) showControls(true);
        latest = { visitedNodeIds: latest.visitedNodeIds, traversedEdges: latest.traversedEdges, ...msg.state };
        if (unlockedTarget.current && latest.nodeId === unlockedTarget.current) {
          const checkpoint = w!.contentPlaybackCheckpoint();
          if (checkpoint && checkpoint.engine?.state?.currentNodeId === latest.nodeId) {
            saveCheckpoint(checkpoint, "latest");
            unlockedTarget.current = null;
          }
        }
        const choice = resumeChoice.current;
        if (choice && !document.hidden && (!latest.paused || choice.requiresLogin || choice === purchasedChoice.current) && !latest.buffering && latest.choiceReady && latest.nodeId === choice.from && records(latest.choices).some(c =>
          c.id === choice.option && c.targetNodeId === choice.target)) {
          resumeChoice.current = null;
          queueMicrotask(() => {
            if (ctl.signal.aborted || latest.nodeId !== choice.from) return;
            if (latest.paused) w!.contentPlaybackCommand({type:"toggle", visitId:latest.visitId});
            const accepted = w!.contentPlaybackCommand({type:"choose", id:choice.option, visitId:latest.visitId});
            if (!accepted && latest.nodeId === choice.from && !gateRef.current) resumeChoice.current = choice;
          });
        }
        set(latest);
      }
      if (msg.event === "progress") {
        const event = msg.state;
        if (event.type !== "INVALID" && events.length < 10000) events.push(event);
        run?.record(event);
        if (event.type === "TRANSITION") {
          const edges = readStoryValue<Row[]>(key+":edges",[]);
          const {fromNodeId,toNodeId,optionId,edgeIndex,edgeId,outcome} = event;
          const edge = {fromNodeId,toNodeId,optionId,edgeIndex,edgeId,outcome};
          if (!edges.some(e=>JSON.stringify(e)===JSON.stringify(edge))) {
            playbackCache.setItem(key+":edges",JSON.stringify([...edges,edge]));
          }
        }
      }
      if (msg.event === "checkpointRejected") checkpointRejected.current = true;
      if (["failed", "playbackError", "checkpointRejected"].includes(msg.event))
        fail("Unable to play this scene.");
      if (msg.event === "checkpoint") saveCheckpoint(msg.checkpoint, msg.kind);
      if (msg.mediaId && msg.id) {
        try {
          if (!records((updatedPub.current ?? pub).manifest.media).some((m) => m.id === msg.mediaId && m.locked !== true))
            throw Error();
          const warm = prepared.current;
          let source = !msg.force && warm && warm.id === msg.mediaId ? await warm.source : null;
          if (!source || source.expiresAtMs <= Date.now() + 5000) {
            const video = records((updatedPub.current ?? pub).manifest.document.clips).some(clip=>clip.mediaId===msg.mediaId);
            source = msg.speculative ? await prefetch(msg.mediaId,video) : await storySource(pub,msg.mediaId,ctl.signal,
              resumeMediaId === msg.mediaId ? saved?.engine?.position : undefined,video);
          }
          if (!ctl.signal.aborted) w!.contentMediaReply(msg.id, source);
        } catch (failure) {
          if (!ctl.signal.aborted && !msg.speculative && failure instanceof ApiError) {
            const code = Math.abs(failure.code);
            if (code === 401) login();
            if (code === 409 || (!updatedPub.current && [403,404].includes(code))) refreshMedia(msg.mediaId,code);
          }
          if (!ctl.signal.aborted)
            w!.contentMediaReply(msg.id, {
              error: "Media authorization failed.",
            });
        }
      }
    }
    w.ContentBridge = {
      saveCheckpoint: (checkpoint, kind) => {
        try { saveCheckpoint(checkpoint, kind); } catch { fail("Story unavailable."); }
      },
      postMessage: (s) => {
        void receive(s).catch(() => fail("Story unavailable."));
      },
    };
    let saved: Row | null = null;
    try {
      saved = destination ?? playbackCheckpoint(key, chapter, manifest.document);
      if (saved?.engine?.finished && nodes.get(saved.engine.state.currentNodeId)?.type === "ending" && !destination && !chapter) saved = null;
      const returnKey = "story-checkout:" + location.pathname;
      const checkoutReturn = sessionStorage.getItem(returnKey);
      sessionStorage.removeItem(returnKey);
      const handoff = history.state?.storyAccess ?? (checkoutReturn && JSON.parse(checkoutReturn));
      if (handoff?.item === detail.itemKey && handoff.hash === hash && (!handoff.requiresLogin || scope !== "guest") &&
          (handoff.scope === scope || (handoff.scope === "guest" && scope !== "guest"))) {
        if (scope !== "guest" && !handoff.requiresLogin) window.dispatchEvent(new Event("walletchange"));
        saved = handoff.point ?? saved;
        resumeChoice.current = handoff;
        if (handoff.requiresLogin) {
          unlockedTarget.current = handoff.target;
        } else {
          const nextState = {...history.state};
          delete nextState.storyAccess;
          history.replaceState(nextState, "");
        }
      }
      const pending = saved?.pendingBranch;
      if (pending?.target && pending.from === saved?.engine?.state?.currentNodeId &&
          nodeAccess(nodes.get(pending.target)) === "allowed") {
        purchasedChoice.current = pending;
        resumeChoice.current = pending;
        unlockedTarget.current = pending.target;
      }
      const choice = resumeChoice.current;
      if (choice?.target && nodes.has(choice.target) && saved?.engine?.finished &&
          saved.engine.state.currentNodeId === choice.from) {
        // The runtime still evaluates the transition and gates its destination
        // against the current viewer's manifest before activating target media.
        saved = {...saved, engine:{...saved.engine, resumeAfterAccess:true}};
      }
      const openingChapter = records(manifest.document.nodes).find(node => node.id === manifest.document.entryNodeId)?.chapterId;
      if (chapter && !saved && chapter !== openingChapter) {
        fail("Continue the story to unlock this chapter.");
        return;
      }
    } catch {}
    if (saved && (restartRequired && !destination || !nodes.has(saved.engine?.state?.currentNodeId ?? saved.replayPath?.at(-1)?.toNodeId ?? saved.events?.[0]?.nodeId))) {
      if (restartRequired && !chapter && !destination && history.state?.restartStory === key) {
        const next = {...history.state}; delete next.restartStory; history.replaceState(next,"");
        saved = null;
      }
      else { checkpointRejected.current = true; fail("This saved scene is no longer available."); return; }
    }
    // Older checkpoints contain node and clip indexes, without the optional media ID.
    const resumeNode = saved && records(manifest.document.nodes).find(n => n.id === saved.engine?.state?.currentNodeId);
    const resumeClipId = resumeNode?.clipIds?.[saved?.engine?.clipIndex];
    const resumeMediaId = records(manifest.document.clips).find(c => c.id === resumeClipId)?.mediaId;
    w.contentSubtitleLanguage = currentLanguage();
    const visibility = () => { if (!modalOpen.current && !gateRef.current) w.setContentPlaybackActive(!document.hidden, true); };
    visibility();
    events = [...records(saved?.events)];
    const startNode = events[0]?.nodeId ?? manifest.document.entryNodeId;
    const startChapter = records(manifest.document.nodes).find(node => node.id === startNode)?.chapterId;
    run = cloud.run(events, startChapter ?? chapter, saved?.cloudRunId);
    retryProgress.current = flush;
    window.addEventListener("online",flush);
    document.addEventListener("visibilitychange",flush);
    flush();
    void loadSubtitles(resumeNode?.id ?? saved?.replayPath?.at(-1)?.toNodeId ?? manifest.document.entryNodeId);
    w.startContent(manifest, hash, saved);
    let capturedOnLeave = false;
    const capture = () => {
      const checkpoint = w.contentPlaybackCheckpoint();
      if (checkpoint) {
        w.ContentBridge.saveCheckpoint(checkpoint, "latest");
        capturedOnLeave = true;
      }
    };
    saveBeforeLeave.current = capture;
    window.addEventListener("pagehide", capture);
    window.addEventListener("popstate", capture);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      retryProgress.current = () => {};
      window.removeEventListener("online",flush);
      document.removeEventListener("visibilitychange",flush);
      run?.close();
      window.removeEventListener("pagehide", capture);
      window.removeEventListener("popstate", capture);
      saveBeforeLeave.current = () => {};
      // A detached iframe can report time zero during teardown.
      if (capturedOnLeave || !w.frameElement?.isConnected) ctl.abort();
      document.removeEventListener("visibilitychange", visibility);
      // The bridge publishes the final checkpoint synchronously during teardown.
      try { w.destroyContentPlayback(); } finally { ctl.abort(); }
    };
  }, [checked, restartRequired, playing, loaded, publication, detail, scope, chapter, destination]);
  const command = (type: string, id?: string) => {
    if (document.hidden || modalOpen.current) return false;
    return host()?.contentPlaybackCommand({ type, id, visitId: state.visitId });
  };
  const problem = error || request.error || state.error;
  const loading = !gate && !problem && (!state.visitId || (state.buffering && !state.paused && !state.choiceReady));
  const branchCut = Number(publication?.style ?? detail.style) === 1;
  const ending = state.nodeType === "ending" && state.ready;
  const nodes = records(currentPub?.manifest?.document?.nodes);
  const visibleChoices = (view:Row) => {
    const node = nodes.find(n=>n.id === view.nodeId);
    const options = records(node?.options);
    return records(view.choices).filter(c => options.some(o=>o.id === c.id && o.targetNodeId === c.targetNodeId) &&
      nodes.some(n=>n.id === c.targetNodeId));
  };
  const choices = visibleChoices(state);
  const gateNode = nodes.find(n => n.id === gate?.id);
  const forced = gate && gateNode && (!gate.option || !state.choiceReady);
  const choosing = !problem && (forced || (state.choiceReady && choices.length > 0));
  const [feedback, setFeedback] = useState<{ view: Row; id: string; chapterLabel?: string } | null>(null);
  useEffect(() => {
    if (!feedback) return;
    if (problem || loading || treeOpen || (choosing && feedback.view.visitId !== state.visitId)) {
      setFeedback(null);
      return;
    }
    const timer = setTimeout(() => setFeedback(null), branchCut ? 580 : 1320);
    return () => clearTimeout(timer);
  }, [feedback, problem, loading, treeOpen, choosing, state.visitId, branchCut]);
  const displayedFeedback = !problem && !loading && !treeOpen &&
    (!choosing || feedback?.view.visitId === state.visitId) ? feedback : null;
  const panel = forced ? {visitId:"gate-" + gate.id, title:translate("Continue story"), choices:[{id:gate.id,
    label:gateNode?.title || translate("Continue"), targetNodeId:gate.id}]} : displayedFeedback?.view ?? state;
  function openGate() {
    modalOpen.current = true;
    host()?.setContentPlaybackActive(false, true);
    showSheet(true);
  }
  function closeGate() {
    showSheet(false);
    modalOpen.current = false;
    if (history.state?.storyAccess) {
      const nextState = {...history.state};
      delete nextState.storyAccess;
      history.replaceState(nextState, "");
    }
    if (gate?.option && state.choiceReady) {
      gateRef.current = null;
      setGate(null);
      host()?.setContentPlaybackActive(!document.hidden, true);
      host()?.contentCancelNodeDialog(gate.id);
    }
  }
  function handoff(option = gate?.option, target = gate?.id, requiresLogin = false) {
    saveBeforeLeave.current();
    const key = ["story",scope,detail.itemKey,publication.publishedReleaseId,publication.manifestHash].join(":");
    history.replaceState({...history.state, storyAccess:{item:detail.itemKey, hash:publication.manifestHash,
      scope, from:state.nodeId, option, target, requiresLogin, point:readStoryValue(key,null)}}, "");
  }
  function grantNode(fresh: Row) {
    if (!gate) return;
    const doc = {...fresh.manifest.document, entryNodeId:storyOpening(fresh.manifest.document)};
    updatedPub.current = fresh;
    update(fresh);
    prepared.current = null;
    modalOpen.current = false;
    const w = host();
    gateRef.current = null;
    setGate(null);
    showSheet(false);
    w?.setContentPlaybackActive(!document.hidden, true);
    unlockedTarget.current = gate.id;
    const resumed = gate.cloud ? w?.contentRefreshNodeAccess(gate.id, doc) : w?.contentGrantNode(gate.id, doc);
    if (!resumed) fail("This branch could not be resumed. Please retry.");
    if (resumed) retryProgress.current();
  }
  function choose(id: string) {
    const target = forced && id === gate.id ? gate.id : choices.find(choice => choice.id === id)?.targetNodeId;
    if (scope === "guest" && nodeAccess(nodes.find(node => node.id === target)) === "login") {
      if (modalOpen.current || displayedFeedback) return;
      handoff(forced ? gate?.option : id, target, true);
      modalOpen.current = true;
      host()?.setContentPlaybackActive(false, true);
      login(undefined, () => {
        const next = {...history.state};
        if (next.storyAccess?.requiresLogin && next.storyAccess.target === target) {
          delete next.storyAccess;
          history.replaceState(next, "");
        }
        modalOpen.current = false;
        if (!gateRef.current) host()?.setContentPlaybackActive(!document.hidden, true);
      });
      return;
    }
    if (forced && id === gate.id) return openGate();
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
  const chapters = records(publication?.manifest?.document?.chapters ?? detail.chapters);
  const current = chapters.find(c => c.id === state.chapterId);
  const chapterLabel = current?.number ? translate("Chapter") + " " + current.number : current?.title;
  const [controlTap, recordControlTap] = useState(0);
  const centerButtonVisible = (controlsVisible || state.autoplayBlocked) && !gate && !sheet && !treeOpen && !loading && !problem &&
    !!state.canPause && (!choosing || state.paused);
  const controlsCanExpire = controlsVisible && !treeOpen && (state.paused || !state.buffering);
  useEffect(() => {
    if (!controlsCanExpire && !centerButtonVisible) return;
    const timer = setTimeout(() => showControls(false), 1000);
    return () => clearTimeout(timer);
  }, [controlsCanExpire, centerButtonVisible, state.paused, controlTap, rate]);
  const toolsVisible = controlsVisible || state.paused;
  const menuPath = link(detail);
  const menu = () => { saveBeforeLeave.current(); go(menuPath, true); };
  const pendingReplay = useRef<Row|null>(null);
  function openTree() {
    if (document.hidden || modalOpen.current || gateRef.current || problem || !state.visitId) return;
    if (!history.state?.storyTree) history.pushState({...history.state,storyTree:true},"");
    modalOpen.current = true;
    host()?.setContentPlaybackActive(false, true);
    saveBeforeLeave.current();
    showTree(true);
  }
  function closeTree() {
    if (history.state?.storyTree) { history.back(); return; }
    finishTree();
  }
  function finishTree() {
    modalOpen.current = false;
    showTree(false);
    if (pendingReplay.current) {
      const point=pendingReplay.current;
      pendingReplay.current=null;
      onReplay(point,updatedPub.current ?? publication);
    } else if (!document.hidden) host()?.setContentPlaybackActive(true, true);
  }
  useEffect(() => {
    if (!playing || !state.visitId) return;
    function navigate() {
      if (history.state?.storyTree && !modalOpen.current) openTree();
      else if (!history.state?.storyTree && modalOpen.current && !gateRef.current) finishTree();
    }
    navigate();
    window.addEventListener("popstate",navigate);
    return ()=>window.removeEventListener("popstate",navigate);
  },[playing,state.visitId]);
  function changeRate() {
    const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    host()?.setContentPlaybackRate(next);
    setRate(next);
  }
  function retryPlayback() {
    if (request.errorCode === 401) return login();
    if (request.errorCode === 409 || request.errorCode === 404) return refreshDetail();
    if (request.error) return request.retry();
    if (checkpointRejected.current) return restart();
    if (state.visitId && command("retry")) { fail(""); return; }
    if (updatedPub.current) {
      saveBeforeLeave.current();
      const key = ["story",scope,detail.itemKey,publication.publishedReleaseId,publication.manifestHash].join(":");
      const point = readStoryValue<Row|null>(key,null);
      if (state.nodeId && point?.engine?.state?.currentNodeId === state.nodeId) {
        onReplay(point,currentPub);
        request.retry();
      }
      return;
    }
    if (chapter && state.visitId) go(menuPath + "/watch/0");
    else onReplay(null,currentPub);
  }
  function restart() {
    discardingCheckpoint.current = true;
    playbackCache.removeItem(
      [
        "story",
        scope,
        detail.itemKey,
        detail.publishedReleaseId,
        publication?.manifestHash,
      ].join(":"),
    );
    if (chapter) go(menuPath + "/watch/0");
    else onReplay(null,currentPub);
  }
  const openingPoster = mediaUrl(detail.cover) || mediaUrl(detail.banner);
  const awaitingFrame = !state.firstFrameVisible && !ending && !choosing;
  return (
    <div className="story" hidden={!playing} data-style={publication?.style ?? detail.style}>
      <iframe
        ref={ref}
        src={process.env.STORY_PLAYER_ENTRY}
        title={detail.title}
        allow="autoplay; fullscreen"
        onLoad={() => {
          const w = host();
          if (!w) return;
          w.attachStoryHls = (video,url) => {
            attachHls(video,{url},()=>video.dispatchEvent(new Event("error")), {renewOnDenied:true, preferAndroidMse:true});
          };
          w.detachStoryHls = detachHls;
          w.setContentMuted(muted);
          ready(true);
        }}
      />
      {awaitingFrame && <div className="storyOpening" aria-hidden="true">
        {openingPoster && <img alt="" src={openingPoster} />}
      </div>}
      <div className="storyShade" />
      {playing && loaded && !gate && !treeOpen && !sheet && !ending && !problem &&
        <SoundChoice onChange={mute => host()?.setContentMuted(mute)} />}
      <div className="storyTop">
        <button aria-label={translate("Back")} onClick={menu}><FlutterIcon name="caretLeft" size={20} /></button>
        {!ending && toolsVisible && <>
          {!branchCut && <div className="storyHeading"><strong>{detail.title}</strong><small>{chapterLabel}</small></div>}
          <button className="storySpeed" aria-label={translate("Playback speed") + " " + rate + "×"} onClick={changeRate}>{rate}×</button>
          <button aria-label={translate("Story tree")} onClick={openTree}><FlutterIcon name="treeStructure" size={19} /></button>

        </>}
      </div>
      {(loading || (awaitingFrame && !state.paused && !gate && !problem)) && <Spinner />}
      {state.choiceCountdownSeconds > 0 && !choosing && !loading && !problem && !state.paused && !treeOpen &&
        <ChoiceCountdown seconds={state.choiceCountdownSeconds} />}
      {centerButtonVisible && (
        <PlaybackButton paused={state.paused} onClick={() => {
          recordControlTap(tap => tap + 1);
          command("toggle");
        }} />
      )}
      {!problem && !loading && !choosing && !displayedFeedback && !ending && state.subtitleText &&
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
        <section key={panel.visitId} className="storyChoices" data-accepted={!!displayedFeedback} aria-label={translate("Story choices")}>
          <header>
            {!branchCut && <small>{translate("CHOOSE YOUR FATE")}</small>}
            <strong>{panel.title?.trim() || (branchCut ? translate("CHOOSE YOUR PATH") : "")}</strong>
            {!displayedFeedback && state.remainingMs != null && <time>{Math.ceil(Math.max(0, state.remainingMs) / 1000)}{branchCut ? "" : "s"}</time>}
          </header>
          <div className="storyChoiceList">{(forced ? records(panel.choices).filter(c=>nodes.some(n=>n.id===c.targetNodeId)) : visibleChoices(panel)).map((c, i) => <button className="storyChoiceButton" key={c.id} data-selected={displayedFeedback?.id === c.id}
            style={branchCut ? { animationDelay: Math.min(i * 50, 248) + "ms", animationDuration: (620 - Math.min(i * 50, 248)) + "ms" } : undefined}
            disabled={!!displayedFeedback || (!forced && (state.paused || state.buffering))} onClick={() => choose(c.id)}>
            <StoryChoiceContent index={i} branchCut={branchCut} label={c.label} node={nodes.find(n => n.id === c.targetNodeId)} />
          </button>)}</div>
        </section>
      </>}
      {problem && <div className="storyOutcome">
        <TransientNotice message={problem} />
        <button onClick={retryPlayback}>{checkpointRejected.current ? translate("Restart story") : translate("Retry")}</button>
        <button onClick={menu}>{translate("Story menu")}</button>
      </div>}
      {playing && ending && !problem && !treeOpen && <div className="storyEndingBackdrop">
        <section className="storyEndingSheet" aria-labelledby="storyEndingTitle">
          <header>
            <small>{detail.title}</small>
            <h2 id="storyEndingTitle">{translate("This path ends here")}</h2>
          </header>
          {state.summary && <p className="storyEndingSummary">{state.summary}</p>}
          <EndingActions key={state.visitId} branchCut={branchCut} openTree={openTree} restart={restart} />
          <button className="storyEndingMenu" onClick={menu}>{translate("Back to story details")}</button>
        </section>
      </div>}
      {sheet && gate && currentPub && <StoryAccessSheet key={gate.id} publication={currentPub} id={gate.id}
        title={choices.find(c => c.id === gate.option)?.label ?? gateNode?.title ?? ""}
        onPurchased={() => {
          if (!state.nodeId || gate.cloud) return;
          purchasedChoice.current = {from:state.nodeId, option:gate.option, target:gate.id};
          saveBeforeLeave.current();
        }}
        close={closeGate} grant={grantNode} changed={() => {saveBeforeLeave.current(); refreshDetail();}}
        login={() => {handoff(gate.option, gate.id, scope === "guest"); login();}} coinStore={close => coinStore(() => {
          handoff();
          sessionStorage.setItem("story-checkout:" + location.pathname, JSON.stringify(history.state.storyAccess));
        }, close)} />}
      {treeOpen && currentPub && <StoryTree pub={currentPub} title={detail.title} current={state.nodeId}
        visited={state.visitedNodeIds ?? []} edges={records(state.traversedEdges)} source={storySource}
        storageKey={["story",scope,detail.itemKey,detail.publishedReleaseId,publication.manifestHash].join(":")}
        close={closeTree} replay={point=>{pendingReplay.current=point;closeTree();}} ending={ending}/>}
    </div>
  );
}
