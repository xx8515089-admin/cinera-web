"use client";
import { useLayoutEffect, useRef } from "react";

type Drag = {
  id: number; x: number; y: number; lastY: number; lastTime: number;
  velocity: number; moving: boolean;
};

export default function VideoPager({ index, count, select, page, noun = "video" }: {
  noun?: string; index: number; count: number; select: (index: number) => void; page: (index: number) => React.ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const wheel = useRef({ time: 0, distance: 0, committed: false });
  const hint = useRef<HTMLDivElement>(null);
  const wheelTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const preview = (dy: number) => {
    const el = viewport.current;
    if (!el || !hint.current) return;
    const forward = dy < 0;
    const edge = forward ? index + 1 >= count : index === 0;
    const limit = el.clientHeight;
    const offset = edge ? Math.sign(dy) * Math.min(56, Math.abs(dy) * .22) : Math.max(-limit, Math.min(limit, dy));
    el.dataset.dragging = "true";
    el.style.setProperty("--drag-y", offset + "px");
    hint.current.textContent = edge ? (forward ? "Last " : "First ") + noun :
      (forward ? "↑  Next " : "↓  Previous ") + noun;
  };
  const clear = () => {
    drag.current = null;
    viewport.current?.removeAttribute("data-dragging");
    viewport.current?.style.removeProperty("--drag-y");
  };
  useLayoutEffect(() => { clear(); return () => clearTimeout(wheelTimer.current); }, [index, count]);
  return <div className="videoPager" ref={viewport}
    onWheel={e => {
      if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY) || (e.target as Element).closest("input,dialog")) return;
      const gesture = wheel.current;
      if (e.timeStamp - gesture.time > 180) { gesture.distance = 0; gesture.committed = false; }
      gesture.time = e.timeStamp;
      gesture.distance += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? e.currentTarget.clientHeight : 1);
      if (!gesture.committed) {
        preview(-gesture.distance);
        clearTimeout(wheelTimer.current);
        wheelTimer.current = setTimeout(clear, 180);
      }
      if (!gesture.committed && Math.abs(gesture.distance) >= 50) {
        gesture.committed = true;
        const next = Math.max(0, Math.min(count - 1, index + Math.sign(gesture.distance)));
        if (next !== index) select(next);
      }
    }}
    onPointerDown={e => {
      if (!e.isPrimary || e.button !== 0) return;
      suppressClick.current = false;
      if ((e.target as Element).closest("button,input,a,dialog,textarea,select")) return;
      clearTimeout(wheelTimer.current);
      drag.current = {id:e.pointerId, x:e.clientX, y:e.clientY, lastY:e.clientY, lastTime:e.timeStamp, velocity:0, moving:false};
    }}
    onPointerMove={e => {
      const g = drag.current;
      if (!g || g.id !== e.pointerId) return;
      const dy = e.clientY - g.y, dx = e.clientX - g.x;
      if (!g.moving) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
        if (Math.abs(dx) >= Math.abs(dy)) { clear(); return; }
        g.moving = true;
        suppressClick.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.dataset.dragging = "true";
      }
      const dt = e.timeStamp - g.lastTime;
      if (dt > 0) g.velocity = (e.clientY - g.lastY) * 1000 / dt;
      g.lastTime = e.timeStamp;
      g.lastY = e.clientY;
      preview(dy);
    }}
    onPointerUp={e => {
      const g = drag.current;
      if (!g || g.id !== e.pointerId) return;
      if (g.moving) {
        const distance = e.clientY - g.y;
        const speed = e.timeStamp - g.lastTime < 100 ? g.velocity : 0;
        const direction = Math.abs(speed) >= 520 ? Math.sign(speed) :
          Math.abs(distance) >= .22 * e.currentTarget.clientHeight ? Math.sign(distance) : 0;
        const next = Math.max(0, Math.min(count - 1, index - direction));
        if (next !== index) { drag.current = null; select(next); return; }
      }
      clear();
    }}
    onLostPointerCapture={e => { if (e.target === e.currentTarget && drag.current) clear(); }}
    onPointerCancel={clear}
    onClickCapture={e => { if (suppressClick.current) { suppressClick.current = false; e.preventDefault(); e.stopPropagation(); } }}>
    {[index - 1, index, index + 1].filter(i => i >= 0 && i < count).map(i =>
      <div key={i} className="videoPage" inert={i !== index} aria-hidden={i !== index}
        style={{transform: `translateY(calc(${(i - index) * 100}% + var(--drag-y, 0px)))`}}>
        {page(i)}
      </div>)}
    <div className="swipeHint" aria-hidden="true" ref={hint} />
  </div>;
}
