"use client";
import { translate } from "../lib/messages";
import { selectSubtitle, subtitleSources } from "../lib/subtitles";
import { currentLanguage } from "../lib/language";
import EpisodeReactions from "./EpisodeReactions";
import FlutterIcon from "./FlutterIcon";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api, mediaUrl, Row, session, truth } from "../lib/client";
import { episodeReactions, shortDramaCount, type EpisodeEngagement } from "../lib/shortDramaCounts";
import { compactEngagementCount, Sheet } from "./UI";
export default function VideoControls({
  stage,
  episode,
  work,
  login,
  shortDrama,
  detail,
  engagement,
  selectedRate,
  onRateChange,
}: {
  stage: React.RefObject<HTMLDivElement | null>;
  episode: Row;
  work: string;
  login: () => void;
  shortDrama: boolean;
  detail: Row;
  engagement: EpisodeEngagement;
  selectedRate?: number;
  onRateChange?: (value: number) => void;
}) {
  const initialLike = truth(episode.isLiked ?? episode.liked ?? episode.isLike);
  const initialSave = truth(episode.isCollected ?? episode.collected);
  const reactions = episodeReactions(engagement, episode);
  const values = useSyncExternalStore(reactions.subscribe, reactions.read, reactions.read);
  const liked = values.liked ?? initialLike, saved = values.saved ?? initialSave;
  const [busy, lock] = useState(false);
  const likes = (shortDramaCount(episode, "like") ?? shortDramaCount(detail, "like") ?? 0) + Number(liked) - Number(initialLike);
  const saves = (shortDramaCount(episode, "collect") ?? shortDramaCount(detail, "collect") ?? 0) + Number(saved) - Number(initialSave);
  const [sheet, show] = useState(""),
    [reason, select] = useState(""),
    [note, say] = useState("");
  const [selector, openSelector] = useState(""), [localRate, setRate] = useState(1);
  const rate = selectedRate ?? localRate;
  const [autoUnlock, setAutoUnlock] = useState(true);
  const [sharing, setSharing] = useState(false);
  function openMore() {
    openSelector("");
    try { setAutoUnlock(localStorage.getItem("shortDrama.autoUnlockEpisodes") !== "false"); } catch {}
    show("More");
  }
  function toggleAutoUnlock() {
    try {
      localStorage.setItem("shortDrama.autoUnlockEpisodes", String(!autoUnlock));
      setAutoUnlock(!autoUnlock);
    } catch { say("Unable to save. Please try again."); }
  }
  useEffect(() => {
    const video = stage.current?.querySelector("video");
    if (!video) return;
    if (video.defaultPlaybackRate !== rate) video.defaultPlaybackRate = rate;
    if (video.playbackRate !== rate) video.playbackRate = rate;
  }, [stage, rate]);
  const [subtitle, setSubtitle] = useState("");
  const sources = subtitleSources(episode.subtitles);
  const languages = Object.keys(sources).filter(lang => mediaUrl(sources[lang]));
  const currentSubtitle = subtitle || selectSubtitle(sources, currentLanguage()) || "Off";
  const languageLabel = (value: string) => value === "Off" ? translate("Off") : value.toUpperCase();
  const speedLabel = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value)) + "x";
  const [emoji, animate] = useState("");
  const [tapLikes, setTapLikes] = useState<{id:number; x:number; y:number; tilt:number}[]>([]);
  const tapId = useRef(0);
  const lastTap = useRef<{time:number; x:number; y:number} | null>(null);
  const id = Number(episode.dramaId ?? episode.episodeId ?? episode.id);
  async function action(kind: string, force = false) {
    if (!session()) {
      login();
      return;
    }
    const isLike = kind === "like",
      field = isLike ? "liked" : "saved",
      active = reactions.read()[field] ?? (isLike ? initialLike : initialSave);
    if (reactions.pending.has(field)) return;
    if (active && force) return;
    let confirmed = !active;
    reactions.pending.add(field);
    reactions.update(field, !active);
    if (isLike && !active && (!shortDrama || !force)) animate("❤️");
    try {
      await api(
        "skit/" + (isLike ? "likeDrama" : "collectDrama"),
        {},
        { dramaId: id, status: active ? 0 : 1 },
      );
    } catch (e) {
      confirmed = active;
      say((e as Error).message);
    } finally {
      reactions.pending.delete(field);
      reactions.update(field, confirmed);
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

    // Completed holds and pager drags suppress the click before it reaches here.
    function tap(e: MouseEvent) {
      if (!(e.target instanceof HTMLVideoElement) || e.detail === 0) return;
      const now = performance.now();
      const previous = lastTap.current;
      if (!previous || now - previous.time >= 300 || Math.hypot(e.clientX - previous.x, e.clientY - previous.y) > 48) {
        lastTap.current = {time:now, x:e.clientX, y:e.clientY};
        return;
      }
      lastTap.current = null;
      void action("like", true);
    }
    function doubleTap(event: Event) {
      const {x,y} = (event as CustomEvent<{x:number; y:number}>).detail;
      if (session() && el) {
        const bounds = el.getBoundingClientRect();
        const tapLike = {id: ++tapId.current, x:x - bounds.left, y:y - bounds.top, tilt:(Math.random() - .5) * .4};
        setTapLikes(items => [...items.slice(-14), tapLike]);
      }
      void action("like", true);
    }
    if (shortDrama) {
      el.addEventListener("episode-double-tap", doubleTap);
      return () => el.removeEventListener("episode-double-tap", doubleTap);
    }
    el.addEventListener("click", tap);
    return () => el.removeEventListener("click", tap);
  }, [stage, reactions, id, initialLike, login, shortDrama]);
  async function share() {
    if (sharing) return;
    setSharing(true);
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
    } finally { setSharing(false); }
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
          data-engagement={shortDrama ? "like" : undefined}
          aria-label={translate("Like episode")}
          aria-pressed={liked}
          disabled={reactions.pending.has("liked")}
          onClick={() => action("like")}
        >
          <span className="engagementIcon"><img
            src={"/images/" + (liked ? "active-thumbs_up" : "thumbs_up") + ".png"}
            alt=""
          /></span>
          {shortDrama && likes > 0 && <small>{compactEngagementCount(likes)}</small>}
        </button>
        <button
          data-engagement={shortDrama ? "collect" : undefined}
          aria-label={translate("Collect episode")}
          aria-pressed={saved}
          disabled={reactions.pending.has("saved")}
          onClick={() => action("collect")}
        >
          <span className="engagementIcon"><img
            src={"/images/" + (saved ? "active-star" : "star") + ".png"}
            alt=""
          /></span>
          {shortDrama && saves > 0 && <small>{compactEngagementCount(saves)}</small>}
        </button>
        {!shortDrama && <button aria-label={translate("Share")} onClick={share}>
          <FlutterIcon name="share_rounded" size={26} />
        </button>}
        <button aria-label={translate("More")} onClick={openMore}>
          <FlutterIcon name="more_horiz_rounded" size={28} />
        </button>
        {shortDrama && <EpisodeReactions key={work + ":" + id} work={work} episode={id} stage={stage} onError={say}/>}
      </div>
      {tapLikes.map(tap => <div key={tap.id} className="episodeTapLike" aria-hidden="true" style={{left:tap.x, top:tap.y}}
        onAnimationEnd={e => { if (e.target === e.currentTarget) setTapLikes(items => items.filter(item => item.id !== tap.id)); }}>
        <img src="/images/active-thumbs_up.png" alt="" style={{rotate:tap.tilt + "rad"}}/>
      </div>)}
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
              <div className="moreGroup">
                <button className="row" aria-expanded={selector === "language"} onClick={() => openSelector(selector === "language" ? "" : "language")}>
                  {translate("Subtitle Language")}<small>{languageLabel(currentSubtitle)}</small>
                </button>
                <div className="morePicker" data-open={selector === "language"} inert={selector !== "language"}>
                  <div><div className="sheetChips">{["Off", ...Array.from(new Set(["pt", "es", "en", "ar", ...languages]))].map(lang =>
                    <button key={lang} disabled={lang !== "Off" && !languages.includes(lang)} aria-pressed={lang === currentSubtitle} onClick={() => {
                      setSubtitle(lang);
                      openSelector("");
                      stage.current?.querySelector("video")?.dispatchEvent(new CustomEvent("subtitle-language", {detail: lang}));
                    }}>{languageLabel(lang)}</button>
                  )}</div></div>
                </div>
              </div>
              <div className="moreGroup">
                <button className="row" aria-expanded={selector === "speed"} onClick={() => openSelector(selector === "speed" ? "" : "speed")}>
                  {translate("Playback Speed")}<small>{speedLabel(rate)}</small>
                </button>
                <div className="morePicker" data-open={selector === "speed"} inert={selector !== "speed"}>
                  <div><div className="sheetChips">{[0.5,0.75,1,1.25,1.5,2].map(value =>
                    <button key={value} aria-pressed={rate === value} onClick={() => {
                      setRate(value);
                      onRateChange?.(value);
                      openSelector("");
                    }}>{speedLabel(value)}</button>
                  )}</div></div>
                </div>
              </div>
              <button className="row" role="switch" aria-checked={autoUnlock} onClick={toggleAutoUnlock}>
                {translate("Auto-unlock episodes")}<span className="moreSwitch" aria-hidden="true"/>
              </button>
              <button className="row" onClick={() => show("Report")}>{translate("Report")}</button>
              <button className="row" disabled={sharing} onClick={share} aria-busy={sharing}>
                {translate("Share")}{sharing && <span className="spinner"/>}
              </button>
              {!shortDrama && <button className="row" onClick={() => show("Emoji")}>
                {translate("Emoji")}
              </button>}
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
      const r = await fetch(src, { mode: "cors", credentials: "omit", signal: ctl.signal });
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
