"use client";
import { translate } from "../lib/messages";
import { useRef, useState, type PointerEvent } from "react";

export default function EpisodeProgress({ position = 0, duration = 0, buffered = [], loading = false, seek, audio = false }: {
  position?: number; duration?: number; buffered?: [number, number][];
  loading?: boolean; audio?: boolean; seek?: (position: number) => void;
}) {
  const [preview, setPreview] = useState<number | null>(null);
  const dragPointer = useRef<number | null>(null);
  function audioTime(event: PointerEvent<HTMLInputElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (event.clientX - bounds.left) / Math.max(1, bounds.width))) * duration;
  }
  const shown = preview ?? position;
  const fraction = (time: number) => duration > 0 ? Math.max(0, Math.min(1, time / duration)) : 0;
  return <div className="episodeProgress" data-loading={loading && preview === null} data-audio={audio} data-dragging={preview !== null}>
    <input aria-label={translate("Playback position")} type="range" min={0} max={duration || 1} step="any"
      value={Math.min(shown, duration)} disabled={!duration || !seek}
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return;
        if (audio) e.preventDefault();
        dragPointer.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        setPreview(audio ? audioTime(e) : position);
      }}
      onPointerMove={e => { if (audio && dragPointer.current === e.pointerId) setPreview(audioTime(e)); }}
      onPointerUp={e => {
        if (dragPointer.current !== e.pointerId) return;
        dragPointer.current = null;
        seek?.(audio ? audioTime(e) : Number(e.currentTarget.value));
        setPreview(null);
      }}
      onLostPointerCapture={() => { dragPointer.current = null; setPreview(null); }}
      onPointerCancel={() => { dragPointer.current = null; setPreview(null); }}
      onChange={e => { const value = Number(e.currentTarget.value); if (preview === null) seek?.(value); else setPreview(value); }} />
    <div className="episodeTrack" aria-hidden="true">
      {buffered.map(([start, end]) => <i key={start} className="episodeBuffered"
        style={{left: fraction(start) * 100 + "%", width: (fraction(end) - fraction(start)) * 100 + "%"}} />)}
      <i className="episodePlayed" style={{width: fraction(shown) * 100 + "%"}} />
      {audio && <span className="audioThumbTravel"><i style={{left: fraction(shown) * 100 + "%"}} /></span>}
    </div>
  </div>;
}
