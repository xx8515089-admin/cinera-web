"use client";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { back, type Row } from "../lib/client";
import { Cover, Sheet } from "./UI";
export default function ShortDetail({
  detail,
  episodes,
  saved,
  busy,
  collect,
  watch,
  preview,
  locked,
  error,
}: {
  detail: Row;
  episodes: Row[];
  saved: boolean;
  busy: boolean;
  collect: () => void;
  watch: (i?: number) => void;
  preview: ReactNode;
  locked: (e: Row) => boolean;
  error: string;
}) {
  const root = useRef<HTMLDivElement>(null),
    body = useRef<HTMLDivElement>(null),
    drag = useRef<{ y: number; top: number; scroll: number } | null>(null);
  const [bounds, size] = useState({ h: 0, min: 0, max: 0 }),
    [offset, shift] = useState<number | null>(null),
    [expanded, expand] = useState(false),
    [playing, showPreview] = useState(false),
    [sheet, showSheet] = useState(false),
    [group, setGroup] = useState(0);
  useLayoutEffect(() => {
    function measure() {
      if (!root.current || !body.current) return;
      const h = root.current.clientHeight,
        max = h * 0.55;
      size({
        h,
        max,
        min: Math.max(
          Math.min(64, max),
          Math.min(max, h - body.current.offsetHeight),
        ),
      });
    }
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root.current!);
    ro.observe(body.current!);
    return () => ro.disconnect();
  }, []);
  const top = offset ?? (expanded ? bounds.min : bounds.max),
    pinned = top <= 88;
  const genres = (detail.genres || [])
    .map((genre: string | Row) => typeof genre === "string" ? genre : genre?.genre)
    .filter(Boolean).join(" / ");
  return (
    <div
      ref={root}
      className={"shortDetail" + (playing ? " previewing" : "")}
      style={
        {
          "--panelTop": bounds.h ? top + "px" : "55%",
          "--snap": offset === null ? "260ms" : "0ms",
        } as React.CSSProperties
      }
    >
      <div className="shortArt">
        <Cover src={detail.cover || detail.banner} />
      </div>
      {playing && <div className="inlinePreview">{preview}</div>}
      <button
        className="detailBack"
        aria-label="Back"
        onClick={() => (playing ? showPreview(false) : back())}
      >
        <img src="/images/CaretLeft.png" width="24" alt="" />
      </button>
      <button
        className="previewPlay"
        aria-label="Preview"
        disabled={!preview}
        onClick={() => showPreview(true)}
      >
        ▶
      </button>
      <div
        className="glassPanel"
        style={{ borderRadius: pinned ? "0" : "30px 30px 0 0" }}
        onPointerDown={(e) => {
          drag.current = {
            y: e.clientY,
            top,
            scroll: e.currentTarget.scrollTop,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (drag.current) {
            const pos =
              drag.current.top +
              e.clientY -
              drag.current.y -
              drag.current.scroll;
            e.currentTarget.scrollTop = Math.max(0, bounds.min - pos);
            shift(Math.max(bounds.min, Math.min(bounds.max, pos)));
          }
        }}
        onPointerUp={(e) => {
          if (drag.current) {
            const dy = e.clientY - drag.current.y;
            if (Math.abs(dy) > 8)
              expand(dy < 0 || e.currentTarget.scrollTop > 0);
            drag.current = null;
            shift(null);
          }
        }}
        onPointerCancel={() => {
          drag.current = null;
          shift(null);
        }}
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > 8) expand(e.deltaY > 0);
        }}
      >
        <div ref={body} className="shortCopy">
          <div className="grip" />
          {genres && <div className="genres">{genres}</div>}
          <h1>{detail.title}</h1>
          <div className="detailTags">
            {(detail.tags || []).map((s: string) => (
              <span key={s}>{s}</span>
            ))}
          </div>
          <p>{detail.description}</p>
          {error && <small role="alert">{error}</small>}
        </div>
      </div>
      <button
        className={"collectBadge" + (pinned ? " pinned" : "")}
        aria-label="Collect"
        aria-pressed={saved}
        disabled={busy}
        onClick={collect}
      >
        <b>
          <img
            width="20"
            height="20"
            src={saved ? "/images/active-star.png" : "/images/star.png"}
            alt=""
          />
        </b>
        {!pinned && "Collect"}
        {!pinned && detail.collectCount > 0 && (
          <small>
            {Intl.NumberFormat("en", { notation: "compact" }).format(
              detail.collectCount,
            )}
          </small>
        )}
      </button>
      <div className="detailFooter">
        <button disabled={!episodes.length} onClick={() => watch()}>
          Watch now
        </button>
        <button onClick={() => showSheet(true)}>Episodes</button>
      </div>
      {sheet && (
        <Sheet title="Episodes List" close={() => showSheet(false)}>
          <div className="episodeSelector">
            {episodes.length > 20 && (
              <div className="episodeGroups">
                {Array.from(
                  { length: Math.ceil(episodes.length / 20) },
                  (_, i) => (
                    <button
                      key={i}
                      aria-pressed={group === i}
                      onClick={() => setGroup(i)}
                    >
                      {i * 20 + 1}–{Math.min(episodes.length, (i + 1) * 20)}
                    </button>
                  ),
                )}
              </div>
            )}
            <div className="episodeTiles">
              {episodes.slice(group * 20, group * 20 + 20).map((e, i) => (
                <button key={i} onClick={() => watch(group * 20 + i)}>
                  {locked(e) && <small aria-label="Locked">▣</small>}
                  {e.episodeNumber ?? group * 20 + i + 1}
                </button>
              ))}
            </div>
          </div>
        </Sheet>
      )}
    </div>
  );
}
