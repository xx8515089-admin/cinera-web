"use client";
import { useEffect, useRef, useState } from "react";
import { api, back, mediaUrl, records, Row, useData } from "../lib/client";
import { API_BASE } from "../lib/transport";
import { Notice } from "./UI";
function storyMediaUrl(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    return mediaUrl(new URL(value, API_BASE).href);
  } catch {
    return "";
  }
}

type Host = Window & {
  ContentBridge: { postMessage: (s: string) => void };
  startContent: (m: Row, h: string, s: Row | null) => void;
  contentMediaReply: (id: number, result: Row) => void;
  contentPlaybackCommand: (command: Row) => void;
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
    [error, fail] = useState("");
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
      if (msg.event === "presentation") {
        latest = msg.state;
        set(latest);
      }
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
    w.startContent(manifest, hash, saved);
    const visibility = () => w.setContentPlaybackActive(!document.hidden, true);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      ctl.abort();
      document.removeEventListener("visibilitychange", visibility);
      w.destroyContentPlayback();
    };
  }, [loaded, request.data, detail, scope, chapter]);
  const command = (type: string, id?: string) =>
    host()?.contentPlaybackCommand({ type, id, visitId: state.visitId });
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
    location.reload();
  }
  return (
    <div className="story">
      <iframe
        ref={ref}
        src="/story/index.html"
        title={detail.title}
        allow="autoplay; fullscreen"
        onLoad={() => ready(true)}
      />
      <div className="storyTop">
        <button aria-label="Back" onClick={back}>
          ‹
        </button>
        {state.canPause && (
          <button onClick={() => command("toggle")}>
            {state.paused ? "▶" : "Ⅱ"}
          </button>
        )}
      </div>
      <div className="storyBottom">
        <Notice state={request} />
        {state.paused && state.canPause && state.sourceWidth > 0 && !error && !state.choiceReady ? (
          <button onClick={() => command("toggle")}>Tap to play</button>
        ) : error || state.error ? (
          <>
            <p role="alert">{error || state.error}</p>
            <button onClick={restart}>Restart</button>
          </>
        ) : (
          <>
            {state.subtitleText && (
              <p>
                {state.subtitleSpeaker} {state.subtitleText}
              </p>
            )}
            {state.choiceReady &&
              records(state.choices).map((c) => (
                <button key={c.id} onClick={() => command("choose", c.id)}>
                  {c.label}
                </button>
              ))}
            {state.nodeType === "ending" && state.ready && (
              <>
                <h2>{state.title}</h2>
                <button onClick={restart}>Play Again</button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
