"use client";
import FlutterIcon, { RadioEpisodesIcon } from "./FlutterIcon";
import { useEffect, useRef, useState } from "react";
import { back, mediaUrl, records, Row, useData } from "../lib/client";
import { API_BASE } from "../lib/transport";
import EpisodeProgress from "./EpisodeProgress";
import { Cover, Sheet, Spinner } from "./UI";

function audioUrl(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return "";
  try { return mediaUrl(new URL(value, API_BASE).href); } catch { return ""; }
}
function time(seconds: number) {
  const n = Math.floor(seconds || 0);
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}
function partsOf(grant?: Row): Row[] {
  const media = grant?.media;
  return media?.format === "segment_playlist" ? records(media.items) : media ? [{media}] : [];
}
function fresh(grant?: Row) {
  const deadlines = [grant?.expiresAt, grant?.media?.expiresAt, grant?.media?.backgroundMusic?.expiresAt,
    ...partsOf(grant).map(p => p.media?.expiresAt)].filter(Boolean);
  return deadlines.every(deadline => Date.parse(deadline) > Date.now() + 5000);
}

export default function RadioDetail({ detail, episodes, initial, startPlaying, saved, busy, collect, error, remember }: {
  detail: Row; episodes: Row[]; initial: number; startPlaying: boolean; saved: boolean; busy: boolean;
  collect: () => void; error: string; remember: (index: number) => void;
}) {
  const [index, select] = useState(initial), [part, setPart] = useState(0);
  const [sheet, showSheet] = useState(false), [autoplay, setAutoplay] = useState(true);
  const [active, setActive] = useState(startPlaying), [playing, setPlaying] = useState(false);
  const [currentTime, setTime] = useState(0), [duration, setDuration] = useState(0);
  const [confirmManual, setConfirmManual] = useState(false);
  const [previewPart, previewSegment] = useState<number | null>(null);
  const transcript = useRef<HTMLElement>(null);
  const [fault, setFault] = useState("");
  const audio = useRef<HTMLAudioElement>(null), music = useRef<HTMLAudioElement>(null);
  const delay = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingSeek = useRef(0);
  const resumeOnLoad = useRef(true);
  const episode = episodes[index];
  const [foreground, setForeground] = useState(!document.hidden);
  const [slot, setSlot] = useState(0);
  const next = episodes[index + 1];
  const queued = foreground && Number(next?.publishedVersion) > 0 ? next : undefined;
  const slots = slot === 0 ? [episode, queued] : [queued, episode];
  function query(e?: Row) {
    return {itemType:"3", itemKey:detail.itemKey, episodeKey:e?.episodeKey};
  }
  const first = useData((foreground || active) && slots[0] ? "skit/v2/detail" : null, query(slots[0]));
  const second = useData((foreground || active) && slots[1] ? "skit/v2/detail" : null, query(slots[1]));
  const requests = [first, second];
  function playback(i: number) {
    const g = requests[i].data?.playback, e = slots[i];
    return e && g?.itemKey === detail.itemKey && g.episodeKey === e.episodeKey &&
      g.publishedVersion === e.publishedVersion && g.snapshotHash ? g : undefined;
  }
  const req = requests[slot], grant = playback(slot);
  const media = grant?.media, parts = partsOf(grant);
  const standby = playback(1-slot);
  const src = audioUrl(parts[part]?.media?.url);
  const lengths = parts.map((p,i) => Number(p.durationMs || p.media?.durationMs) / 1000 || (i === part ? duration : 0));
  const offset = lengths.slice(0,part).reduce((a,b) => a+b,0);
  const total = lengths.reduce((a,b) => a+b,0) || Number(episode?.durationMs || 0)/1000;
  useEffect(() => {
    const pause = () => {
      setForeground(!document.hidden);
      if (!document.hidden) return;
      clearTimeout(delay.current);
      resumeOnLoad.current = false;
      audio.current?.pause();
      music.current?.pause();
    };
    document.addEventListener("visibilitychange",pause);
    return () => {clearTimeout(delay.current);document.removeEventListener("visibilitychange",pause);};
  }, []);
  function choose(i: number) {
    if (document.hidden) return;
    clearTimeout(delay.current);
    if (i === index + 1 && queued && (requests[1-slot].loading || (standby && fresh(standby)))) setSlot(1-slot);
    else if (i !== index || !fresh(grant)) req.retry();
    previewSegment(null);
    pendingSeek.current = 0;
    resumeOnLoad.current = true;
    setFault(""); showSheet(false);
    if (i === index && part === 0 && fresh(grant) && audio.current) {
      audio.current.currentTime = 0;
      void audio.current.play().catch(() => setPlaying(false));
    }
    if (i !== index || part !== 0) { setDuration(0); setPlaying(false); }
    setTime(0); setPart(0); select(i); setActive(true);
  }
  useEffect(() => {
    const element = audio.current;
    if (!active || !element || !src || !fresh(grant)) return;
    if (element.readyState >= 1) {
      setDuration(Number.isFinite(element.duration) ? element.duration : 0);
      if (pendingSeek.current) { element.currentTime = pendingSeek.current; pendingSeek.current = 0; }
    }
    if (!document.hidden && resumeOnLoad.current)
      void element.play().catch(() => { if (audio.current === element) setPlaying(false); });
    return () => { element.pause(); };
  }, [active, src, index, part, grant]);
  function toggle() {
    clearTimeout(delay.current);
    if (!active) {
      resumeOnLoad.current = true;
      if (req.error || (grant && !fresh(grant))) req.retry();
      setActive(true);
      return;
    }
    if (req.error || fault || !src || !fresh(grant)) { setFault(""); req.retry(); return; }
    const a = audio.current;
    if (!a) return;
    if (!a.paused) a.pause();
    else void a.play().catch(() => setFault("Unable to play this episode."));
  }
  function seek(value: number) {
    clearTimeout(delay.current);
    let target = value, i = 0;
    while (i < lengths.length - 1 && target >= lengths[i]) target -= lengths[i++];
    if (i !== part) { resumeOnLoad.current = playing; pendingSeek.current = target; setPart(i); }
    else if (audio.current) audio.current.currentTime = target;
    setTime(target);
  }
  useEffect(() => {
    if (playing && previewPart === null)
      transcript.current?.querySelector(".radioParagraph [aria-current=true]")?.scrollIntoView({block:"nearest"});
  }, [part, playing, previewPart]);
  function startSegment(i: number) {
    clearTimeout(delay.current);
    previewSegment(null);
    resumeOnLoad.current = true;
    pendingSeek.current = 0;
    setFault(""); setTime(0);
    if (part === i && audio.current && fresh(grant) && !req.error) {
      audio.current.currentTime = 0;
      if (active) void audio.current.play().catch(()=>setFault("Unable to play this episode."));
    }
    if (!fresh(grant) || req.error) req.retry();
    setPart(i); setActive(true);
  }
  const problem = error || fault || req.error || (active && req.data && !src ? "This published episode is unavailable." : "");
  return <div className="radioDetail">
    <div className="radioArt" aria-hidden="true"><Cover src={detail.cover || detail.banner} /><Cover src={detail.cover || detail.banner} /></div>
    <header><button onClick={back} aria-label="Back"><svg width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 1-8 7 8 7"/></svg></button>
      <button onClick={() => showSheet(true)} aria-label="Episodes List"><RadioEpisodesIcon outlined /></button></header>
    <div className="radioBody">
      <div className="radioControls">
        <button onClick={() => showSheet(true)} aria-label="Episodes List"><RadioEpisodesIcon /></button>
        <button onClick={toggle} disabled={!episode || (active && req.loading)} aria-label={playing ? "Pause" : "Play"}>{active && req.loading ? <Spinner /> : <FlutterIcon name={playing ? "pause_rounded" : "play_arrow_rounded"} />}</button>
        <button aria-label={saved ? "Remove saved program" : "Save program"} aria-pressed={saved} disabled={busy} onClick={collect}><FlutterIcon name={saved ? "star_rounded" : "star_border_rounded"} /></button>
      </div>
      <div className="radioProgress"><EpisodeProgress audio position={offset + currentTime} duration={total} seek={src ? seek : undefined} />
        <small>{time(offset + currentTime)}</small><small>{time(total)}</small></div>
      <article ref={transcript}><h1>{detail.title}</h1>{problem && <p role="alert">{problem}</p>}
        <small>{(detail.tags || []).join(" · ")}</small>
        {!parts.some(p=>p.transcript?.text) && <p>{detail.description}</p>}
        {episode && <h2>{episode.title}</h2>}
        {parts.some(p=>p.transcript?.text) ? parts.map((p,i)=>p.transcript?.text && <div className="radioParagraph" key={i}>
          <button aria-current={i===part} aria-pressed={previewPart===i} onClick={()=>previewSegment(i)}>{p.transcript.text}</button>

        </div>) : <p>{episode?.description}</p>}
        {previewPart !== null && <div className="radioParagraphActions"><button onClick={()=>{
          previewSegment(null);
          transcript.current?.querySelector("[aria-current=true]")?.scrollIntoView({block:"nearest"});
        }}>Return</button><button onClick={()=>startSegment(previewPart)}>Start Here</button></div>}
      </article>
    </div>
    {slots.flatMap((e,i) => {
      if (!e) return [];
      const selected = i === slot, items = partsOf(playback(i));
      const start = selected ? part : 0;
      return items.slice(start, start + (selected && foreground ? 2 : 1)).map((item,j) => {
        const source = audioUrl(item.media?.url);
        if (!source) return null;
        const key = JSON.stringify([e.episodeKey,e.publishedVersion,start+j,source]);
        if (!selected || j > 0) return <audio key={key} src={source} preload="auto" />;
        return <audio key={key} ref={audio} src={source} preload="auto"
      onLoadedMetadata={e=>{const a=e.currentTarget;setDuration(Number.isFinite(a.duration)?a.duration:0);if(pendingSeek.current){a.currentTime=pendingSeek.current;pendingSeek.current=0;}}}
      onTimeUpdate={e=>setTime(e.currentTarget.currentTime)}
      onPlaying={e=>{if(document.hidden){e.currentTarget.pause();return;}resumeOnLoad.current=true;setPlaying(true);remember(index);if(music.current){music.current.volume=Math.max(0,Math.min(1,Number(media?.musicVolume)||0));void music.current.play().catch(()=>{});}}}
      onPause={()=>{setPlaying(false);music.current?.pause();}} onError={()=>{setPlaying(false);setFault("Unable to play this episode.");}}
      onEnded={()=>{setPlaying(false);music.current?.pause();if(part+1<parts.length)delay.current=setTimeout(()=>{setTime(0);setPart(part+1);},Math.min(10000,Number(parts[part].pauseAfterMs)||0));else if(autoplay && index+1<episodes.length)choose(index+1);}} />;
      });
    })}
    {media?.backgroundMusic && <audio ref={music} loop src={audioUrl(media.backgroundMusic.url)} />}
    <footer><button aria-pressed={autoplay} onClick={()=>autoplay ? setConfirmManual(true) : setAutoplay(true)}>Autoplay</button>
      <button disabled={index+1>=episodes.length} onClick={()=>choose(index+1)}>Next</button></footer>
    {confirmManual && <Sheet variant="confirmation" title="Turn off Autoplay?" close={() => setConfirmManual(false)}>
      <p>Playback will stop after the current episode. You can play the next episode manually.</p>
      <div className="actions"><button onClick={() => setConfirmManual(false)}>Cancel</button>
        <button onClick={() => { setAutoplay(false); setConfirmManual(false); }}>Turn off</button></div>
    </Sheet>}
    {sheet && <Sheet variant="radio" title="Episodes List" close={()=>showSheet(false)}><div className="episodeTiles">{episodes.map((e,i)=><button key={e.episodeKey} aria-pressed={i===index} onClick={()=>choose(i)}>{e.episodeNumber ?? i+1}</button>)}</div>{!episodes.length && <p>No published episodes.</p>}</Sheet>}
  </div>;
}
