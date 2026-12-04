"use client";
import { translate } from "../lib/messages";
import { selectSubtitle, subtitleSources } from "../lib/subtitles";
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
  selectedRate,
  onRateChange,
}: {
  stage: React.RefObject<HTMLDivElement | null>;
  episode: Row;
  work: string;
  login: () => void;
  selectedRate?: number;
  onRateChange?: (value: number) => void;
}) {
  const [liked, like] = useState(truth(episode.isLiked)),
    [saved, save] = useState(truth(episode.isCollected)),
    [busy, lock] = useState(false);
  const [sheet, show] = useState(""),
    [reason, select] = useState(""),
    [note, say] = useState("");
  const [selector, openSelector] = useState(""), [localRate, setRate] = useState(1);
  const rate = selectedRate ?? localRate;
  useEffect(() => {
    const video = stage.current?.querySelector("video");
    if (video) video.defaultPlaybackRate = video.playbackRate = rate;
  }, [stage, rate]);
  const [subtitle, setSubtitle] = useState("");
  const sources = subtitleSources(episode.subtitles);
  const languages = Object.keys(sources).filter(lang => mediaUrl(sources[lang]));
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
    let last = -Infinity;
    // Completed holds and pager drags suppress the click before it reaches here.
    function tap(e: MouseEvent) {
      if (!(e.target instanceof HTMLVideoElement) || e.detail === 0) return;
      const now = performance.now();
      if (now - last < 300) void action("like", true);
      last = now;
    }
    el.addEventListener("click", tap);
    return () => el.removeEventListener("click", tap);
  }, [stage, liked, login]);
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
          aria-label={translate("Like episode")}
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
          aria-label={translate("Collect episode")}
          aria-pressed={saved}
          disabled={busy}
          onClick={() => action("collect")}
        >
          <img
            src={"/images/" + (saved ? "active-star" : "star") + ".png"}
            alt=""
          />
        </button>
        <button aria-label={translate("Share")} onClick={share}>
          <FlutterIcon name="share_rounded" size={26} />
        </button>
        <button aria-label={translate("More")} onClick={() => show("More")}>
          <FlutterIcon name="more_horiz_rounded" size={28} />
        </button>
      </div>
      {emoji && (
        <div className="emoji" aria-hidden>
          {emoji}
        </div>
      )}
      {note && (
        <div className="toast" role="status">
          {translate(note)}
        </div>
      )}
      {sheet && (
        <Sheet key={sheet} variant={sheet === "More" ? "more" : sheet === "Report" ? "report" : "actions"} title={translate(sheet)} close={() => show("")}>
          {sheet === "More" ? (
            <>
              {languages.length > 0 && <>
                <button className="row" aria-expanded={selector === "language"} onClick={() => openSelector(selector === "language" ? "" : "language")}>{translate("Subtitle Language")}</button>
                {selector === "language" && <div className="sheetChips">{["Off", ...languages].map(lang =>
                  <button key={lang} aria-pressed={lang === (subtitle || stage.current?.querySelector("track")?.srclang)} onClick={() => {
                    setSubtitle(lang);
                    openSelector("");
                    stage.current?.querySelector("video")?.dispatchEvent(new CustomEvent("subtitle-language", {detail: lang}));
                  }}>{lang === "Off" ? translate(lang) : lang}</button>
                )}</div>}
              </>}
              <button className="row" aria-expanded={selector === "speed"} onClick={() => openSelector(selector === "speed" ? "" : "speed")}>{translate("Playback Speed")} <small>{rate}×</small></button>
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
                {translate("Report")}
              </button>
              <button className="row" onClick={share}>{translate("Share")}</button>
              <button className="row" onClick={() => show("Emoji")}>
                {translate("Emoji")}
              </button>
            </>
          ) : sheet === "Report" ? (
            <form onSubmit={report}>
              <fieldset>
                <legend>{translate("Please select a reason")}</legend>
                {["I just don't like it", "Intellectual property infringement and counterfeits",
                  "Undisclosed branded content", "Other"].map(option => (
                  <label key={option} className="reportReason">{translate(option)}
                    <input type="radio" name="reason" required checked={reason === option}
                      value={option} onChange={() => select(option)} />
                  </label>
                ))}
              </fieldset>
              <textarea
                required={reason === "Other"}
                name="content"
                placeholder={translate("Details")}
              />
              <input name="contact" placeholder={translate("Contact (optional)")} />
              <button disabled={busy} className="primary">
                {translate("Submit")}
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
    const sources = subtitleSources(raw);
    const lang = selectSubtitle(sources, chosen || currentLanguage());
    if (!lang) return;
    const src = mediaUrl(sources[lang]);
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
