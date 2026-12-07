"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export default function VideoPager({ index, count, select, page }: {
  index: number; count: number; select: (index: number) => void; page: (index: number) => React.ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [mobileBrowser, setMobileBrowser] = useState(false);
  const documentPaging = mobileBrowser && count > 1;
  useLayoutEffect(() => {
    const mobile = matchMedia("(hover: none) and (pointer: coarse) and (display-mode: browser)");
    const update = () => setMobileBrowser(mobile.matches && CSS.supports("height", "100svh") && CSS.supports("selector(:has(*))"));
    update();
    mobile.addEventListener("change", update);
    return () => mobile.removeEventListener("change", update);
  }, []);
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
    const rail = track.current;
    const scroller = rail ? window : el;
    // The root snap points use the small viewport so Safari can resize the
    // visible player during a swipe without moving the destination episode.
    const step = () => rail?.firstElementChild?.getBoundingClientRect().height || el.clientHeight;
    const position = () => rail ? window.scrollY / step() : first + el.scrollTop / el.clientHeight;
    function align() {
      if (rail) window.scrollTo(0, index * step());
      el.scrollTop = (index - first) * el.clientHeight;
      el.removeAttribute("data-dragging");
    }
    function settle() {
      clearTimeout(timer);
      if (touching.current || mouse.current || committed || !el.clientHeight) return;
      const pos = position(), slot = Math.round(pos);
      if (Math.abs(slot - pos) * step() > 1) return;
      el.removeAttribute("data-dragging");
      const target = Math.max(0, Math.min(count - 1, slot));
      if (target !== index) {
        committed = true;
        onSelect.current(target);
      }
    }
    function scroll() {
      const pos = position();
      if (rail) el.scrollTop = (pos - first) * el.clientHeight;
      el.toggleAttribute("data-dragging", Math.abs(pos - index) * step() > 1);
      clearTimeout(timer);
      timer = setTimeout(settle, 120);
    }
    align();
    let stride = step();
    const resize = new ResizeObserver(() => {
      if (stride !== step()) { stride = step(); align(); }
      else if (rail) scroll();
    });
    resize.observe(el);
    scroller.addEventListener("scroll", scroll, {passive:true});
    scroller.addEventListener("scrollend", settle);
    el.addEventListener("touchend", scroll);
    return () => {
      clearTimeout(timer);
      resize.disconnect();
      scroller.removeEventListener("scroll", scroll);
      scroller.removeEventListener("scrollend", settle);
      el.removeEventListener("touchend", scroll);
    };
  }, [index, first, last, count, documentPaging]);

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
  return <><div className="videoPager" ref={viewport} data-document-paging={documentPaging || undefined}
    onTouchStart={() => { touching.current = true; suppressClick.current = false; }}
    onTouchEnd={e => { touching.current = e.touches.length > 0; }}
    onTouchCancel={() => { touching.current = false; }}
    onPointerDown={e => {
      if (documentPaging || e.pointerType !== "mouse" || e.button !== 0) return;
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
  </div>{documentPaging && createPortal(<div className="videoScrollTrack" aria-hidden="true" ref={track}>
    {Array.from({length:count}, (_, i) => <div key={i} />)}
  </div>, document.body)}</>;
}
