"use client";
import TransientNotice from "./TransientNotice";
import { translate } from "../lib/messages";
import { fiveStarScore } from "../lib/storyScore";
import FlutterIcon from "./FlutterIcon";
import { useLayoutEffect, useRef, useState } from "react";
import { go, link, Row } from "../lib/client";
import { useContentCollection } from "../lib/contentCollection";
import { compactEngagementCount, Cover } from "./UI";

function StoryCard({ item, login }: { item: Row; login: () => void }) {
  const {collected, busy, error, toggle} = useContentCollection("4", String(item.itemKey), login);
  const score = fiveStarScore(item.score);
  const rawViews = item.viewTimes;
  const views = typeof rawViews === "number" ? Math.trunc(rawViews)
    : typeof rawViews === "string" && /^[+-]?\d+$/.test(rawViews.trim()) ? Number(rawViews) : NaN;
  const open = () => go(link(item));
  return (
    <article className="featuredCard">
      <button className="cardArt" aria-label={item.title} onClick={open}>
        <Cover src={item.cover || item.banner} />
      </button>
      <span className="pick"><FlutterIcon name="sparkle" size={10} />{translate("EDITOR’S PICK")}</span>
      <div className="cardInfo">
        <div className="storyMetrics">
          {score != null && (
            <b className="rating">{score.toFixed(1)}</b>
          )}
          <span>{Number.isFinite(views) ? compactEngagementCount(views) + " · " + translate("Browse") : translate("Browse")}</span>
        </div>
        <h2 onClick={open}>{item.title}</h2>
        <div className="cardActions">
          <button onClick={open}><FlutterIcon name="play_arrow_rounded" size={18} /> {translate("Start your story")}</button>
          <button
            aria-label={
              collected ? translate("Remove from collection") : translate("Add to collection")
            }
            aria-pressed={collected}
            disabled={busy}
            onClick={toggle}
          >
            <FlutterIcon size={23} name={collected ? "check_rounded" : "add_rounded"} />
          </button>
        </div>
        {error && <TransientNotice message={error} />}
      </div>
    </article>
  );
}
export default function StoryCarousel({
  items,
  login,
}: {
  items: Row[];
  login: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null),
    [index, set] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const count = items.length,
      loop = count > 1;
    let step = 0,
      frame = 0,
      timer = 0,
      settle = 0,
      active = false,
      auto = false;
    function paint() {
      if (!el || !step) return;
      const page = el.scrollLeft / step;
      set((Math.round(page) - (loop ? 1 : 0) + count) % count);
      Array.from(el.children).forEach((child, i) => {
        const d = Math.max(-1, Math.min(1, i - page)),
          t = Math.abs(d),
          p = t * t * (3 - 2 * t);
        (child.firstElementChild as HTMLElement).style.transform =
          "translate(" +
          d * 10 +
          "px," +
          p * 16 +
          "px) rotate(" +
          Math.sign(d) * p * 0.065 +
          "rad)";
      });
    }
    function stop() {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      auto = false;
      el!.style.scrollSnapType = "";
    }
    function schedule() {
      clearTimeout(timer);
      if (!loop || active || document.hidden) return;
      timer = window.setTimeout(() => {
        if (!el) return;
        auto = true;
        el.style.scrollSnapType = "none";
        const start = el.scrollLeft,
          end = (Math.round(start / step) + 1) * step,
          at = performance.now();
        function tick(now: number) {
          const t = Math.min(1, (now - at) / 960);
          el!.scrollLeft =
            start + (end - start) * t * t * t * (10 + t * (-15 + 6 * t));
          if (t < 1) frame = requestAnimationFrame(tick);
          else {
            auto = false;
            el!.style.scrollSnapType = "";
            normalize();
          }
        }
        frame = requestAnimationFrame(tick);
      }, 4000);
    }
    function normalize() {
      if (!el || active || auto) return;
      const i = Math.round(el.scrollLeft / step);
      if (loop && i === 0) el.scrollLeft = count * step;
      else if (loop && i === count + 1) el.scrollLeft = step;
      paint();
      schedule();
    }
    function resize() {
      stop();
      step = el!.clientWidth * 0.82;
      el!.scrollLeft = loop ? step : 0;
      paint();
      schedule();
    }
    function scroll() {
      paint();
      clearTimeout(settle);
      if (!auto && !active) settle = window.setTimeout(normalize, 140);
    }
    function down() {
      active = true;
      stop();
    }
    function up() {
      active = false;
      clearTimeout(settle);
      settle = window.setTimeout(normalize, 180);
    }
    function visible() {
      document.hidden ? stop() : schedule();
    }
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    el.addEventListener("scroll", scroll);
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    document.addEventListener("visibilitychange", visible);
    return () => {
      stop();
      clearTimeout(settle);
      ro.disconnect();
      el.removeEventListener("scroll", scroll);
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [items]);
  const all =
    items.length > 1 ? [items[items.length - 1], ...items, items[0]] : items;
  return (
    <div className="showcase">
      <div
        className="showcaseBg"
        style={{
          backgroundImage:
            "url(" + JSON.stringify(items[index]?.cover || "") + ")",
        }}
      />
      <div className="storyTrack" ref={ref}>
        {all.map((i, n) => (
          <div className="storySlide" key={n + ":" + i.itemKey}>
            <StoryCard item={i} login={login} />
          </div>
        ))}
      </div>
    </div>
  );
}
