"use client";
import { currentLanguage } from "../lib/language";
import FlutterIcon from "./FlutterIcon";
import { useEffect, useRef, useState } from "react";
import { api, mediaUrl, Row, session, truth } from "../lib/client";
import { Sheet } from "./UI";
export default function VideoControls({
  stage,
  episode,
  work,
  login,
  next,
  previous,
  selectedRate,
  onRateChange,
}: {
  stage: React.RefObject<HTMLDivElement | null>;
  episode: Row;
  work: string;
  login: () => void;
  next: () => void;
  previous?: () => void;
  selectedRate?: number;
  onRateChange?: (value: number) => void;
}) {
  const [liked, like] = useState(truth(episode.isLiked)),
    [saved, save] = useState(truth(episode.isCollected)),
    [busy, lock] = useState(false);
  const [fast, speed] = useState(false),
    [sheet, show] = useState(""),
    [reason, select] = useState(""),
    [note, say] = useState("");
  const [selector, openSelector] = useState(""), [localRate, setRate] = useState(1);
  const rate = selectedRate ?? localRate;
  useEffect(() => {
    const video = stage.current?.querySelector("video");
    if (video) video.defaultPlaybackRate = video.playbackRate = rate;
  }, [stage, rate]);
  const [subtitle, setSubtitle] = useState("");
  const subtitleSources = Array.isArray(episode.subtitles)
    ? Object.fromEntries(episode.subtitles.map((s: Row) => [s.language, s.url]))
    : episode.subtitles || {};
  const languages = Object.keys(subtitleSources).filter(lang => mediaUrl(subtitleSources[lang]));
  const [emoji, animate] = useState("");
  const busyRef = useRef(false);
  const id = Number(episode.dramaId ?? episode.episodeId ?? episode.id);
  async function action(kind: string, force = false) {
    if (!session()) {
      login();
      return;
    }
    if (busyRef.current) return;
    const isLike = kind === "like",
      active = isLike ? liked : saved;
    if (active && force) return;
    busyRef.current = true;
    lock(true);
    try {
      await api(
        "skit/" + (isLike ? "likeDrama" : "collectDrama"),
        {},
        { dramaId: id, status: active ? 0 : 1 },
      );
      (isLike ? like : save)(!active);
      if (isLike && !active) animate("❤️");
    } catch (e) {
      say((e as Error).message);
    } finally {
      busyRef.current = false;
      lock(false);
    }
  }
  useEffect(() => {
    if (!emoji) return;
    const t = setTimeout(() => animate(""), 900);
    return () => clearTimeout(t);
  }, [emoji]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => say(""), 3000);
    return () => clearTimeout(t);
  }, [note]);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    let hold: ReturnType<typeof setTimeout>,
      last = 0,
      x = 0,
      y = 0,
      held = false, moved = false;
    function release() {
      clearTimeout(hold);
      if (held) {
        const v = el?.querySelector("video");
        if (v) v.playbackRate = v.defaultPlaybackRate;
        speed(false);
      }
    }
    function down(e: PointerEvent) {
      if (
        !(e.target instanceof HTMLVideoElement) ||
        e.offsetY > e.target.clientHeight - 54
      )
        return;
      x = e.clientX;
      y = e.clientY;
      held = false;
      moved = false;
      hold = setTimeout(() => {
        const v = el?.querySelector("video");
        if (v && !v.paused) {
          v.playbackRate = 2;
          held = true;
          speed(true);
        }
      }, 500);
    }
    function move(e: PointerEvent) {
      if (Math.max(Math.abs(e.clientY - y), Math.abs(e.clientX - x)) > 8) {
        moved = true;
        release();
      }
    }
    function up(e: PointerEvent) {
      release();
      if (
        !(e.target instanceof HTMLVideoElement) ||
        held ||
        e.offsetY > e.target.clientHeight - 54
      )
        return;
      if (Math.abs(e.clientY - y) > 65 && Math.abs(e.clientX - x) < 65) {
        if (previous) {
          if (e.clientY < y) next();
          else previous();
        }
        return;
      }
      if (moved) return;
      const now = performance.now();
      if (now - last < 300) void action("like", true);
      last = now;
    }
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", release);
    el.addEventListener("pointerleave", release);
    return () => {
      release();
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", release);
      el.removeEventListener("pointerleave", release);
    };
  }, [stage, liked, login, next, previous]);
  async function share() {
    try {
      const r = await api(
        "share/generate",
        {},
        { skitId: Number(work), dramaId: id },
      );
      const url =
        typeof r === "string"
          ? r
          : r.shortUrl || r.shortLink || r.shareUrl || r.url;
      const text = r.shareText || url;
      if (!text) throw Error("Share link unavailable.");
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        say("Link copied");
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") say((e as Error).message);
    }
  }
  async function report(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    lock(true);
    try {
      await api(
        "user/feedback/report/drama",
        {},
        { ...data, reason, skitId: Number(work), dramaId: id },
      );
      show("");
      say("Report submitted");
    } catch (e) {
      say((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <div className="rail">
        <button
          aria-label="Like episode"
          aria-pressed={liked}
          disabled={busy}
          onClick={() => action("like")}
        >
          <img
            src={"/images/" + (liked ? "active-thumbs_up" : "thumbs_up") + ".png"}
            alt=""
          />
        </button>
        <button
          aria-label="Collect episode"
          aria-pressed={saved}
          disabled={busy}
          onClick={() => action("collect")}
        >
          <img
            src={"/images/" + (saved ? "active-star" : "star") + ".png"}
            alt=""
          />
        </button>
        <button aria-label="Share" onClick={share}>
          <FlutterIcon name="share_rounded" size={26} />
        </button>
        <button aria-label="More" onClick={() => show("More")}>
          <FlutterIcon name="more_horiz_rounded" size={28} />
        </button>
      </div>
      {emoji && (
        <div className="emoji" aria-hidden>
          {emoji}
        </div>
      )}
      {fast && <div className="toast fastForwardHint"><FlutterIcon name="play_arrow_rounded" size={14} /><FlutterIcon name="play_arrow_rounded" size={14} /> 2×</div>}
      {note && (
        <div className="toast" role="status">
          {note}
        </div>
      )}
      {sheet && (
        <Sheet key={sheet} variant={sheet === "More" ? "more" : sheet === "Report" ? "report" : "actions"} title={sheet} close={() => show("")}>
          {sheet === "More" ? (
            <>
              {languages.length > 0 && <>
                <button className="row" aria-expanded={selector === "language"} onClick={() => openSelector(selector === "language" ? "" : "language")}>Subtitle Language</button>
                {selector === "language" && <div className="sheetChips">{["Off", ...languages].map(lang =>
                  <button key={lang} aria-pressed={lang === (subtitle || stage.current?.querySelector("track")?.srclang)} onClick={() => {
                    setSubtitle(lang);
                    openSelector("");
                    stage.current?.querySelector("video")?.dispatchEvent(new CustomEvent("subtitle-language", {detail: lang}));
                  }}>{lang}</button>
                )}</div>}
              </>}
              <button className="row" aria-expanded={selector === "speed"} onClick={() => openSelector(selector === "speed" ? "" : "speed")}>Playback Speed <small>{rate}×</small></button>
              {selector === "speed" && <div className="sheetChips">{[0.5,0.75,1,1.25,1.5,2].map(value =>
                <button key={value} aria-pressed={rate === value} onClick={() => {
                  const video = stage.current?.querySelector("video");
                  if (video) video.defaultPlaybackRate = video.playbackRate = value;
                  setRate(value);
                  onRateChange?.(value);
                  openSelector("");
                }}>{value}×</button>
              )}</div>}
              <button className="row" onClick={() => show("Report")}>
                Report
              </button>
              <button className="row" onClick={share}>Share</button>
              <button className="row" onClick={() => show("Emoji")}>
                Emoji
              </button>
            </>
          ) : sheet === "Report" ? (
            <form onSubmit={report}>
              <fieldset>
                <legend>Please select a reason</legend>
                {["I just don't like it", "Intellectual property infringement and counterfeits",
                  "Undisclosed branded content", "Other"].map(option => (
                  <label key={option} className="reportReason">{option}
                    <input type="radio" name="reason" required checked={reason === option}
                      value={option} onChange={() => select(option)} />
                  </label>
                ))}
              </fieldset>
              <textarea
                required={reason === "Other"}
                name="content"
                placeholder="Details"
              />
              <input name="contact" placeholder="Contact (optional)" />
              <button disabled={busy} className="primary">
                Submit
              </button>
            </form>
          ) : (
            <div className="tabs">
              {["❤️", "😂", "😮", "😢", "🔥"].map((v) => (
                <button
                  key={v}
                  onClick={async () => {
                    show("");
                    try {
                      await api(
                        "skit/bubble/send",
                        {},
                        {
                          skitId: Number(work),
                          dramaId: id,
                          content: v,
                          videoTime: Math.floor(
                            stage.current?.querySelector("video")
                              ?.currentTime || 0,
                          ),
                        },
                      );
                      animate(v);
                    } catch (e) {
                      say((e as Error).message);
                    }
                  }}
                >
                  {v}
                </button>
              ))}
            </div>
          )}
        </Sheet>
      )}
    </>
  );
}
export function useSubtitles(
  video: React.RefObject<HTMLVideoElement | null>,
  raw: unknown,
) {
  const [chosen, choose] = useState("");
  useEffect(() => {
    const element = video.current;
    const change = (e: Event) => choose((e as CustomEvent<string>).detail);
    element?.addEventListener("subtitle-language", change);
    return () => element?.removeEventListener("subtitle-language", change);
  }, [video]);
  useEffect(() => {
    const v = video.current;
    if (!v || !raw || chosen === "Off" || typeof raw !== "object") return;
    const sources: Row = Array.isArray(raw)
      ? Object.fromEntries(raw.map((x) => [x.language, x.url]))
      : raw;
    const lang =
      chosen || currentLanguage();
    const src = mediaUrl(
      sources[lang] || sources[lang.split("-")[0]] || sources.en,
    );
    if (!src) return;
    const ctl = new AbortController();
    const track = document.createElement("track");
    let objectUrl = "";
    (async () => {
      const r = await fetch(src, { signal: ctl.signal });
      if (!r.ok) return;
      const s = await r.text();
      if (ctl.signal.aborted) return;
      const vtt = s.trimStart().startsWith("WEBVTT")
        ? s
        : "WEBVTT\n\n" + s.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
      objectUrl = URL.createObjectURL(new Blob([vtt], { type: "text/vtt" }));
      track.kind = "subtitles";
      track.srclang = lang;
      track.label = "Subtitles";
      track.src = objectUrl;
      track.default = true;
      v.appendChild(track);
      track.track.mode = "showing";
    })().catch(() => {});
    return () => {
      ctl.abort();
      track.remove();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [video, raw, chosen]);
}
