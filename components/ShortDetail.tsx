"use client";
import TransientNotice from "./TransientNotice";
import { translate } from "../lib/messages";
import FlutterIcon from "./FlutterIcon";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { back, truth, type Row } from "../lib/client";
import { shortDramaCount } from "../lib/shortDramaCounts";
import { compactEngagementCount, Cover, EpisodeSheet, type AccessMarker } from "./UI";
export default function ShortDetail({
  detail,
  episodes, currentEpisode,
  saved,
  busy,
  collect,
  watch,
  preview,
  marker,
  error,
}: {
  detail: Row;
  episodes: Row[]; currentEpisode: number;
  saved: boolean;
  busy: boolean;
  collect: () => void;
  watch: (i?: number) => void;
  preview: ReactNode;
  marker: (e: Row) => AccessMarker;
  error: string;
}) {
  const root = useRef<HTMLDivElement>(null),
    body = useRef<HTMLDivElement>(null),
    drag = useRef<{ y: number; top: number; scroll: number } | null>(null);
  const [bounds, size] = useState({ h: 0, min: 0, max: 0 }),
    [offset, shift] = useState<number | null>(null),
    [expanded, expand] = useState(false),
    [playing, showPreview] = useState(false),
    [sheet, showSheet] = useState(false);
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
  const count = shortDramaCount(detail, "collect");
  const collectCount = count === undefined ? undefined : Math.max(0, count + Number(saved) - Number(truth(detail.isCollected ?? detail.collected)));
  const genres = (detail.genres || [])
    .map((genre: string | Row) => typeof genre === "string" ? genre : genre?.genre)
    .filter(Boolean).join(" / ");
  function badge(compact: boolean) {
    return (
      <button
        className={"collectBadge" + (compact ? " pinned" : "")}
        style={!compact && pinned ? { visibility: "hidden" } : undefined}
        aria-label={translate("Save")}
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
        {!compact && translate(saved ? "Saved" : "Save")}
        {!compact && collectCount !== undefined && <small>{compactEngagementCount(collectCount)}</small>}
      </button>
    );
  }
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
        aria-label={translate("Back")}
        onClick={() => (playing ? showPreview(false) : back())}
      >
        <img src="/images/CaretLeft.png" width="24" alt="" />
      </button>
      <div className="previewControls">
        <button
          className="previewPlay"
          aria-label={translate("Preview")}
          disabled={!preview}
          onClick={() => showPreview(true)}
        >
          <FlutterIcon name="play_arrow_rounded" size={36} />
        </button>
      </div>
      <div
        className="glassPanel"
        style={{ borderRadius: pinned ? "0" : "30px 30px 0 0" }}
        onPointerDown={(e) => {
          if ((e.target as Element).closest("button")) return;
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
          <div className="shortCopyHeader">
            <div>
              {genres && <div className="genres">{genres}</div>}
              <h1>{detail.title}</h1>
              <div className="detailTags">
                {(detail.tags || []).map((s: string) => (
                  <span key={s}>{s}</span>
                ))}
              </div>
            </div>
            {badge(false)}
          </div>
          <p>{detail.description}</p>
          {error && <TransientNotice message={error} />}
        </div>
      </div>
      {pinned && badge(true)}
      <div className="detailFooter">
        <button disabled={!episodes.length} onClick={() => watch()}>
          {translate("Watch now")}
        </button>
        <button onClick={() => showSheet(true)}>{translate("Episodes")}</button>
      </div>
      {sheet && (
        <EpisodeSheet episodes={episodes} current={currentEpisode} marker={marker} close={() => showSheet(false)} play={watch} />
      )}
    </div>
  );
}
