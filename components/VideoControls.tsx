"use client";
import { translate } from "../lib/messages";
import { selectSubtitle, subtitleSources } from "../lib/subtitles";
import { currentLanguage } from "../lib/language";
import EpisodeReactions from "./EpisodeReactions";
import FlutterIcon from "./FlutterIcon";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api, autoUnlockEpisodesEnabled, autoUnlockEpisodesKey, mediaUrl, Row, session, truth } from "../lib/client";
import { episodeReactions, shortDramaCount, type EpisodeEngagement } from "../lib/shortDramaCounts";
import { compactEngagementCount, Sheet } from "./UI";
export default function VideoControls({
  stage,
  episode,
  work,
  login,
  engagement,
  selectedRate: rate,
  onRateChange,
}: {
  stage: React.RefObject<HTMLDivElement | null>;
  episode: Row;
  work: string;
  login: () => void;
  engagement: EpisodeEngagement;
  selectedRate: number;
  onRateChange: (value: number) => void;
}) {
  const initialLike = truth(episode.isLiked ?? episode.liked ?? episode.isLike);
  const initialSave = truth(episode.isCollected ?? episode.collected);
  const reactions = episodeReactions(engagement, episode);
  const values = useSyncExternalStore(reactions.subscribe, reactions.read, reactions.read);
  const liked = values.liked ?? initialLike, saved = values.saved ?? initialSave;
  const [busy, lock] = useState(false);
  const likeCount = shortDramaCount(episode, "like");
  const collectCount = shortDramaCount(episode, "collect");
  const likes = likeCount === undefined ? undefined : Math.max(0, likeCount + Number(liked) - Number(initialLike));
  const saves = collectCount === undefined ? undefined : Math.max(0, collectCount + Number(saved) - Number(initialSave));
  const [sheet, show] = useState(""),
    [reason, select] = useState(""),
    [note, say] = useState("");
  const [selector, openSelector] = useState("");
  const [autoUnlock, setAutoUnlock] = useState(true);
  const [sharing, setSharing] = useState(false);
  function openMore() {
    openSelector("");
    setAutoUnlock(autoUnlockEpisodesEnabled());
    show("More");
  }
  function toggleAutoUnlock() {
    try {
      localStorage.setItem(autoUnlockEpisodesKey, String(!autoUnlock));
      setAutoUnlock(!autoUnlock);
    } catch { say("Unable to save. Please try again."); }
  }
  const [subtitle, setSubtitle] = useState("");
  const sources = subtitleSources(episode.subtitles);
  const languages = Object.keys(sources).filter(lang => mediaUrl(sources[lang]));
  const currentSubtitle = subtitle || selectSubtitle(sources, currentLanguage()) || "Off";
  const languageLabel = (value: string) => value === "Off" ? translate("Off") : value.toUpperCase();
  const speedLabel = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value)) + "x";
  const [tapLikes, setTapLikes] = useState<{id:number; x:number; y:number; tilt:number}[]>([]);
  const tapId = useRef(0);
  const id = Number(episode.dramaId ?? episode.episodeId ?? episode.id);
  async function action(kind: string, force = false) {
    const account = session();
    if (!account) {
      login();
      return;
    }
    const isLike = kind === "like",
      field = isLike ? "liked" : "saved",
      active = reactions.read()[field] ?? (isLike ? initialLike : initialSave);
    if (active && force) return;
    if (isLike) {
      reactions.scheduleLike(active, async target => {
        if (session() !== account) throw Error("Please sign in again.");
        await api("skit/likeDrama", {}, { dramaId: id, status: Number(target) });
      }, e => say((e as Error).message));
      return;
    }
    if (reactions.pending.has(field)) return;
    let confirmed = !active;
    reactions.pending.add(field);
    reactions.update(field, !active);
    try {
      await api(
        "skit/collectDrama",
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
    if (!note) return;
    const t = setTimeout(() => say(""), 3000);
    return () => clearTimeout(t);
  }, [note]);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;

    function doubleTap(event: Event) {
      const {x,y} = (event as CustomEvent<{x:number; y:number}>).detail;
      if (session() && el) {
        const bounds = el.getBoundingClientRect();
        const tapLike = {id: ++tapId.current, x:x - bounds.left, y:y - bounds.top, tilt:(Math.random() - .5) * .4};
        setTapLikes(items => [...items.slice(-14), tapLike]);
      }
      void action("like", true);
    }
    el.addEventListener("episode-double-tap", doubleTap);
    return () => el.removeEventListener("episode-double-tap", doubleTap);
  }, [stage, reactions, id, initialLike, login]);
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
          data-engagement="like"
          aria-label={translate("Like episode")}
          aria-pressed={liked}
          onClick={() => action("like")}
        >
          <span className="engagementIcon"><img
            src={"/images/" + (liked ? "active-thumbs_up" : "thumbs_up") + ".png"}
            alt=""
          /></span>
          {likes !== undefined && <small>{compactEngagementCount(likes)}</small>}
        </button>
        <button
          data-engagement="collect"
          aria-label={translate("Save episode")}
          aria-pressed={saved}
          disabled={reactions.pending.has("saved")}
          onClick={() => action("collect")}
        >
          <span className="engagementIcon"><img
            src={"/images/" + (saved ? "active-star" : "star") + ".png"}
            alt=""
          /></span>
          {saves !== undefined && <small>{compactEngagementCount(saves)}</small>}
        </button>
        <button aria-label={translate("More")} onClick={openMore}>
          <FlutterIcon name="more_horiz_rounded" size={28} />
        </button>
        <EpisodeReactions key={work + ":" + id} work={work} episode={id} stage={stage} onError={say}/>
      </div>
      {tapLikes.map(tap => <div key={tap.id} className="episodeTapLike" aria-hidden="true" style={{left:tap.x, top:tap.y}}
        onAnimationEnd={e => { if (e.target === e.currentTarget) setTapLikes(items => items.filter(item => item.id !== tap.id)); }}>
        <img src="/images/active-thumbs_up.png" alt="" style={{rotate:tap.tilt + "rad"}}/>
      </div>)}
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
                      onRateChange(value);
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
            </>
          ) : (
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
  const [caption, setCaption] = useState("");
  useEffect(() => {
    const element = video.current;
    const change = (e: Event) => choose((e as CustomEvent<string>).detail);
    element?.addEventListener("subtitle-language", change);
    return () => element?.removeEventListener("subtitle-language", change);
  }, [video]);
  useEffect(() => {
    setCaption("");
    const v = video.current;
    if (!v || !raw || chosen === "Off" || typeof raw !== "object") return;
    const sources = subtitleSources(raw);
    const lang = selectSubtitle(sources, chosen || currentLanguage());
    if (!lang) return;
    const src = mediaUrl(sources[lang]);
    if (!src) return;
    const ctl = new AbortController();
    const track = document.createElement("track");
    function syncCaption() {
      if (ctl.signal.aborted) return;
      const cues = Array.from(track.track.activeCues ?? []);
      setCaption(cues.map(cue => (cue as VTTCue).getCueAsHTML().textContent).join("\n"));
    }
    let objectUrl = "";
    (async () => {
      const r = await fetch(src, { mode: "cors", credentials: "omit", cache: "no-store", signal: ctl.signal });
      if (!r.ok) throw Error("HTTP " + r.status);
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
      track.addEventListener("load", syncCaption);
      track.track.addEventListener("cuechange", syncCaption);
      v.appendChild(track);
      // Keep native cue timing, but render above the episode footer.
      track.track.mode = "hidden";
    })().catch(error => {
      if (!ctl.signal.aborted) console.warn("Subtitle load failed", lang, error);
    });
    return () => {
      ctl.abort();
      track.removeEventListener("load", syncCaption);
      track.track.removeEventListener("cuechange", syncCaption);
      track.remove();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [video, raw, chosen]);
  return caption;
}
