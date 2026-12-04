"use client";
import { translate } from "../lib/messages";
import { useState } from "react";

export default function EpisodeProgress({ position = 0, duration = 0, buffered = [], loading = false, seek, audio = false }: {
  position?: number; duration?: number; buffered?: [number, number][];
  loading?: boolean; audio?: boolean; seek?: (position: number) => void;
}) {
  const [preview, setPreview] = useState<number | null>(null);
  const shown = preview ?? position;
  const fraction = (time: number) => duration > 0 ? Math.max(0, Math.min(1, time / duration)) : 0;
  return <div className="episodeProgress" data-loading={loading && preview === null} data-audio={audio} data-dragging={preview !== null}>
    <input aria-label={translate("Playback position")} type="range" min={0} max={duration || 1} step="any"
      value={Math.min(shown, duration)} disabled={!duration || !seek}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); setPreview(position); }}
      onPointerUp={e => { seek?.(Number(e.currentTarget.value)); setPreview(null); }}
      onPointerCancel={() => setPreview(null)}
      onChange={e => { const value = Number(e.currentTarget.value); if (preview === null) seek?.(value); else setPreview(value); }} />
    <div className="episodeTrack" aria-hidden="true">
      {buffered.map(([start, end]) => <i key={start} className="episodeBuffered"
        style={{left: fraction(start) * 100 + "%", width: (fraction(end) - fraction(start)) * 100 + "%"}} />)}
      <i className="episodePlayed" style={{width: fraction(shown) * 100 + "%"}} />
      {audio && <span className="audioThumbTravel"><i style={{left: fraction(shown) * 100 + "%"}} /></span>}
    </div>
  </div>;
}
