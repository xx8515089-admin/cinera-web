"use client";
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
}: {
  stage: React.RefObject<HTMLDivElement | null>;
  episode: Row;
  work: string;
  login: () => void;
  next: () => void;
  previous?: () => void;
}) {
  const [liked, like] = useState(truth(episode.isLiked)),
    [saved, save] = useState(truth(episode.isCollected)),
    [busy, lock] = useState(false);
  const [fast, speed] = useState(false),
    [sheet, show] = useState(""),
    [reason, select] = useState(""),
    [note, say] = useState("");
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
      held = false;
    function release() {
      clearTimeout(hold);
      if (held) {
        const v = el?.querySelector("video");
        if (v) v.playbackRate = 1;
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
      hold = setTimeout(() => {
        const v = el?.querySelector("video");
        if (v && !v.paused) {
          v.playbackRate = 2;
          held = true;
          speed(true);
        }
      }, 500);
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
      const now = performance.now();
      if (now - last < 300) void action("like", true);
      last = now;
    }
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", release);
    el.addEventListener("pointerleave", release);
    return () => {
      release();
      el.removeEventListener("pointerdown", down);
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
            src={"/images/" + (liked ? "active_heart" : "heart") + ".png"}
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
          ↗
        </button>
        <button aria-label="More" onClick={() => show("More")}>
          •••
        </button>
      </div>
      {emoji && (
        <div className="emoji" aria-hidden>
          {emoji}
        </div>
      )}
      {fast && <div className="toast">▶▶ 2×</div>}
      {note && (
        <div className="toast" role="status">
          {note}
        </div>
      )}
      {sheet && (
        <Sheet title={sheet} close={() => show("")}>
          {sheet === "More" ? (
            <>
              <button className="row" onClick={() => show("Report")}>
                Report
              </button>
              <button className="row" onClick={() => show("Emoji")}>
                Emoji
              </button>
            </>
          ) : sheet === "Report" ? (
            <form onSubmit={report}>
              <select
                required
                value={reason}
                onChange={(e) => select(e.target.value)}
              >
                <option value="">Please select a reason</option>
                {[
                  "I just don't like it",
                  "Intellectual property infringement and counterfeits",
                  "Undisclosed branded content",
                  "Other",
                ].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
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
  useEffect(() => {
    const v = video.current;
    if (!v || !raw || typeof raw !== "object") return;
    const sources: Row = Array.isArray(raw)
      ? Object.fromEntries(raw.map((x) => [x.language, x.url]))
      : raw;
    const lang =
      localStorage.getItem("language") || navigator.language.toLowerCase();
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
  }, [video, raw]);
}
