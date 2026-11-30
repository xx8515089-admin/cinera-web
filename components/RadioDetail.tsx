"use client";
import { useEffect, useRef, useState } from "react";
import { back, mediaUrl, records, Row, useData } from "../lib/client";
import { API_BASE } from "../lib/transport";
import { Cover, Sheet, Spinner } from "./UI";

function audioUrl(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return "";
  try { return mediaUrl(new URL(value, API_BASE).href); } catch { return ""; }
}
function time(seconds: number) {
  const n = Math.floor(seconds || 0);
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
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
  const [fault, setFault] = useState("");
  const audio = useRef<HTMLAudioElement>(null), music = useRef<HTMLAudioElement>(null);
  const delay = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingSeek = useRef(0);
  const resumeOnLoad = useRef(true);
  const episode = episodes[index];
  const req = useData(active && episode ? "skit/v2/detail" : null, {
    itemType: "3", itemKey: detail.itemKey, episodeKey: episode?.episodeKey,
  });
  const grant = req.data?.playback;
  const valid = grant && grant.itemKey === detail.itemKey && grant.episodeKey === episode?.episodeKey &&
    grant.publishedVersion === episode?.publishedVersion && grant.snapshotHash;
  const media = valid ? grant.media : undefined;
  const parts: Row[] = media?.format === "segment_playlist" ? records(media.items) : media ? [{media}] : [];
  const src = audioUrl(parts[part]?.media?.url);
  const lengths = parts.map((p,i) => Number(p.durationMs || p.media?.durationMs) / 1000 || (i === part ? duration : 0));
  const offset = lengths.slice(0,part).reduce((a,b) => a+b,0);
  const total = lengths.reduce((a,b) => a+b,0) || Number(episode?.durationMs || 0)/1000;
  useEffect(() => () => clearTimeout(delay.current), []);
  function choose(i: number) {
    clearTimeout(delay.current);
    pendingSeek.current = 0;
    resumeOnLoad.current = true;
    setFault(""); showSheet(false);
    if (i === index && part === 0 && audio.current) {
      audio.current.currentTime = 0;
      void audio.current.play().catch(() => setPlaying(false));
    }
    setTime(0); setDuration(0); setPart(0); select(i); setActive(true);
  }
  function toggle() {
    clearTimeout(delay.current);
    if (!active) return setActive(true);
    if (req.error || fault || !src) { setFault(""); req.retry(); return; }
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
  const problem = error || fault || req.error || (active && req.data && !src ? "This published episode is unavailable." : "");
  return <div className="radioDetail">
    <div className="radioArt" aria-hidden="true"><Cover src={detail.cover || detail.banner} /><Cover src={detail.cover || detail.banner} /></div>
    <header><button onClick={back} aria-label="Back"><img src="/images/CaretLeft.png" width="20" alt="" /></button>
      <button onClick={() => showSheet(true)} aria-label="Episodes List">☷</button></header>
    <div className="radioBody">
      <div className="radioControls">
        <button onClick={() => showSheet(true)} aria-label="Episodes List">☷</button>
        <button onClick={toggle} disabled={!episode || req.loading} aria-label={playing ? "Pause" : "Play"}>{req.loading ? <Spinner /> : playing ? "Ⅱ" : "▶"}</button>
        <button aria-label={saved ? "Remove saved program" : "Save program"} aria-pressed={saved} disabled={busy} onClick={collect}>{saved ? "★" : "☆"}</button>
      </div>
      <div className="radioProgress"><input type="range" aria-label="Playback position" min="0" max={total || 1} step=".1" value={Math.min(total,offset + currentTime)} disabled={!src || !total} onChange={e=>seek(Number(e.target.value))}/>
        <small>{time(offset + currentTime)}</small><small>{time(total)}</small></div>
      <article><h1>{detail.title}</h1>{problem && <p role="alert">{problem}</p>}
        <small>{(detail.tags || []).join(" · ")}</small>
        {!parts.some(p=>p.transcript?.text) && <p>{detail.description}</p>}
        {episode && <h2>{episode.title}</h2>}
        {parts.some(p=>p.transcript?.text) ? parts.map((p,i)=><p key={i} aria-current={i===part}>{p.transcript?.text}</p>) : <p>{episode?.description}</p>}
      </article>
    </div>
    {src && <audio ref={audio} key={index + ":" + part + ":" + src} src={src} autoPlay={resumeOnLoad.current}
      onLoadedMetadata={e=>{const a=e.currentTarget;setDuration(Number.isFinite(a.duration)?a.duration:0);if(pendingSeek.current){a.currentTime=pendingSeek.current;pendingSeek.current=0;}}}
      onTimeUpdate={e=>setTime(e.currentTarget.currentTime)}
      onPlaying={()=>{resumeOnLoad.current=true;setPlaying(true);remember(index);if(music.current){music.current.volume=Math.max(0,Math.min(1,Number(media?.musicVolume)||0));void music.current.play().catch(()=>{});}}}
      onPause={()=>{setPlaying(false);music.current?.pause();}} onError={()=>{setPlaying(false);setFault("Unable to play this episode.");}}
      onEnded={()=>{setPlaying(false);music.current?.pause();if(part+1<parts.length)delay.current=setTimeout(()=>{setTime(0);setPart(part+1);},Math.min(10000,Number(parts[part].pauseAfterMs)||0));else if(autoplay && index+1<episodes.length)choose(index+1);}} />}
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
