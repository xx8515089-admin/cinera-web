"use client";
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";
import { api } from "../lib/client";
import { translate } from "../lib/messages";
import FlutterIcon from "./FlutterIcon";

const emojis = Array.from("😀😃😄😁😆😅😂🙂😉😊😍😘😋😎😏😐😑😬😴😮😲😢😭😡😱😳😇😜😝😛😌😔😤😷");
type Bubble = {id: number; content: string; drift: number; duration: number; own: boolean};

export default function EpisodeReactions({ stage, work, episode, onError }: {
  stage: RefObject<HTMLDivElement | null>; work: string; episode: number; onError: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const picker = useRef<HTMLDivElement>(null);
  const sequence = useRef(0);

  function react(content: string, own: boolean) {
    const bubble = { id: ++sequence.current, content, own, drift: Math.random() * 24 - 12, duration: 1200 + Math.random() * 300 };
    setBubbles(active => !own && active.length >= 8 ? active : [...active.slice(-7), bubble]);
  }

  useEffect(() => {
    const video = stage.current?.querySelector("video");
    if (!video) return;
    const ctl = new AbortController();
    let lastTime = -1;
    let windowStart = -1;
    let request = 0;
    let comments: {second: number; content: string}[] = [];
    function advance(time: number) {
      if (time < lastTime) lastTime = time - 0.001;
      for (const comment of comments) {
        if (comment.second > lastTime && comment.second <= time && time - comment.second < 1.2)
          react(comment.content, false);
      }
      lastTime = time;
    }
    function sample() {
      if (!video || video.paused || video.seeking) return;
      const time = video.currentTime;
      const start = Math.floor(time / 30) * 30;
      if (start === windowStart) {
        advance(time);
        return;
      }
      windowStart = start;
      comments = [];
      const ticket = ++request;
      void api("skit/bubble/list", { skitId: work, dramaId: String(episode), startSec: String(start), endSec: String(start + 30) }, undefined, ctl.signal)
        .then(rows => {
          if (ctl.signal.aborted || request !== ticket || !Array.isArray(rows)) return;
          const seen = new Set<string>();
          for (const row of rows) {
            if (!row || typeof row.content !== "string" || !row.content || row.videoTime == null) continue;
            const second = Number(row.videoTime);
            const key = String(row.id ?? (second + ":" + row.content));
            if (!Number.isFinite(second) || seen.has(key)) continue;
            seen.add(key);
            comments.push({second, content: row.content});
          }
          lastTime = Math.max(start - 0.001, time - 1.2);
          if (!video.paused) advance(video.currentTime);
        }).catch(() => {});
    }
    sample();
    video.addEventListener("playing", sample);
    video.addEventListener("timeupdate", sample);
    return () => {
      ctl.abort();
      video.removeEventListener("playing", sample);
      video.removeEventListener("timeupdate", sample);
    };
  }, [episode, stage, work]);

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !picker.current?.contains(event.target)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    const player = stage.current;
    const close = () => setOpen(false);
    player?.addEventListener("hide-episode-controls", close);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      player?.removeEventListener("hide-episode-controls", close);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open, stage]);

  function send(content: string) {
    setOpen(false);
    react(content, true);
    const videoTime = Math.floor(stage.current?.querySelector("video")?.currentTime || 0);
    void api("skit/bubble/send", {}, {skitId: Number(work), dramaId: episode, content, videoTime})
      .catch(error => { if (picker.current) onError(error.message); });
  }
  return <div className="episodeReactionPicker" data-open={open} ref={picker}>
    <button aria-label={translate("Emoji")} aria-expanded={open} onClick={() => setOpen(!open)}>
      <FlutterIcon name="sentiment_satisfied_alt_rounded" size={28}/>
    </button>
    <div className="episodeReactionBar" aria-hidden={!open} inert={!open}>
      {emojis.map((item, index) => <button key={item} onClick={() => send(item)}
        style={{"--delay": Math.min(index * 16, 240) + "ms"} as CSSProperties}>{item}</button>)}
    </div>
    {stage.current && createPortal(<div className="episodeReactions" aria-hidden="true">
      {bubbles.map(b => <div key={b.id}>
        <span className="episodeReactionBubble" style={{"--drift": b.drift + "px", animationDuration: b.duration + "ms"} as CSSProperties}
          onAnimationEnd={() => setBubbles(items => items.filter(item => item.id !== b.id))}>{b.content}</span>
        {b.own && <div className="episodeReactionBurst"><span>{b.content}</span><i>{b.content}</i><i>{b.content}</i></div>}
      </div>)}
    </div>, stage.current)}
  </div>;
}
