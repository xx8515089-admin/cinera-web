"use client";
import { useLayoutEffect, useRef } from "react";

export default function VideoPager({ index, count, select, page }: {
  index: number; count: number; select: (index: number) => void; page: (index: number) => React.ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const mouse = useRef<{y:number; top:number; moved:boolean} | null>(null);
  const touching = useRef(false);
  const suppressClick = useRef(false);
  const onSelect = useRef(select);
  useLayoutEffect(() => { onSelect.current = select; }, [select]);

  const first = Math.max(0, index - 1);
  const last = Math.min(count - 1, index + 1);
  useLayoutEffect(() => {
    const el = viewport.current!;
    let timer: ReturnType<typeof setTimeout>;
    let committed = false;
    function align() {
      el.scrollTop = (index - first) * el.clientHeight;
      el.removeAttribute("data-dragging");
    }
    function settle() {
      clearTimeout(timer);
      if (touching.current || mouse.current || committed || !el.clientHeight) return;
      const slot = Math.round(el.scrollTop / el.clientHeight);
      if (Math.abs(slot * el.clientHeight - el.scrollTop) > 1) return;
      el.removeAttribute("data-dragging");
      const target = Math.max(first, Math.min(last, first + slot));
      if (target !== index) {
        committed = true;
        onSelect.current(target);
      }
    }
    function scroll() {
      el.toggleAttribute("data-dragging", Math.abs(el.scrollTop - (index - first) * el.clientHeight) > 1);
      clearTimeout(timer);
      timer = setTimeout(settle, 120);
    }
    align();
    let height = el.clientHeight;
    const resize = new ResizeObserver(() => {
      if (height !== el.clientHeight) { height = el.clientHeight; align(); }
    });
    resize.observe(el);
    el.addEventListener("scroll", scroll, {passive:true});
    el.addEventListener("scrollend", settle);
    el.addEventListener("touchend", scroll);
    return () => {
      clearTimeout(timer);
      resize.disconnect();
      el.removeEventListener("scroll", scroll);
      el.removeEventListener("scrollend", settle);
      el.removeEventListener("touchend", scroll);
    };
  }, [index, first, last]);

  // Touch and trackpad gestures use the browser's compositor. Mouse dragging
  // needs an explicit track because desktop browsers normally select text.
  function releaseMouse(el: HTMLDivElement, cancelled = false) {
    const drag = mouse.current;
    if (!drag) return;
    mouse.current = null;
    if (!drag.moved) return;
    const offset = el.scrollTop - drag.top;
    const direction = !cancelled && Math.abs(offset) >= el.clientHeight * .22 ? Math.sign(offset) : 0;
    const target = Math.max(first, Math.min(last, index + direction));
    el.removeAttribute("data-mouse-drag");
    el.scrollTo({top:(target - first) * el.clientHeight, behavior:"smooth"});
  }
  return <div className="videoPager" ref={viewport}
    onTouchStart={() => { touching.current = true; suppressClick.current = false; }}
    onTouchEnd={e => { touching.current = e.touches.length > 0; }}
    onTouchCancel={() => { touching.current = false; }}
    onPointerDown={e => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      suppressClick.current = false;
      if ((e.target as Element).closest("button,input,a,dialog,textarea,select")) return;
      mouse.current = {y:e.clientY, top:e.currentTarget.scrollTop, moved:false};
    }}
    onPointerMove={e => {
      const drag = mouse.current;
      if (e.pointerType !== "mouse" || !drag) return;
      if (!e.buttons) { releaseMouse(e.currentTarget, true); return; }
      const distance = drag.y - e.clientY;
      if (!drag.moved && Math.abs(distance) < 3) return;
      if (!drag.moved) {
        drag.moved = true;
        suppressClick.current = true;
        e.currentTarget.dataset.mouseDrag = "";
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      e.currentTarget.scrollTop = drag.top + distance;
    }}
    onPointerUp={e => { if (e.pointerType === "mouse") releaseMouse(e.currentTarget); }}
    onLostPointerCapture={e => { if (e.pointerType === "mouse") releaseMouse(e.currentTarget, true); }}
    onClickCapture={e => { if (suppressClick.current) { suppressClick.current = false; e.preventDefault(); e.stopPropagation(); } }}>
    {Array.from({length:last-first+1}, (_, slot) => {
      const i = first + slot;
      return <div key={i} className="videoPage" inert={i !== index} aria-hidden={i !== index}>{page(i)}</div>;
    })}
  </div>;
}
