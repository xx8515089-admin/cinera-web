"use client";
import { useEffect, type RefObject } from "react";

export function useFastForward(ref: RefObject<HTMLVideoElement | null>, active: boolean, url: string) {
  useEffect(() => {
    const video = ref.current;
    const stage = video?.parentElement;
    if (!active || !video || !stage) return;
    let gesture: {id: number; x: number; y: number} | undefined;
    let previous: {rate: number; paused: boolean} | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let consumeClick = false;

    function release() {
      clearTimeout(timer);
      gesture = undefined;
      if (!previous) return;
      const {rate, paused} = previous;
      previous = undefined;
      if (video!.playbackRate !== rate) video!.playbackRate = rate;
      if (paused) video!.pause();
      stage!.removeAttribute("data-fast-forward");
    }
    function down(e: PointerEvent) {
      if (!e.isPrimary) { release(); return; }
      consumeClick = false;
      if (e.button !== 0 || !(e.target instanceof Element) ||
          e.target.closest("button:not(.centerPlayback),input,a,dialog,.episodeProgress,.rail")) return;
      // Cancel native press handling without cancelling the vertical touch scroll.
      if (e.pointerType === "touch" && e.cancelable) e.preventDefault();
      release();
      const press = {id:e.pointerId, x:e.clientX, y:e.clientY};
      gesture = press;
      timer = setTimeout(() => {
        if (gesture !== press || document.hidden || document.querySelector("dialog[open]") ||
            video!.readyState < 1 || video!.ended || video!.error) return;
        previous = {rate:video!.playbackRate, paused:video!.paused};
        if (video!.playbackRate !== 2) video!.playbackRate = 2;
        consumeClick = true;
        stage!.setAttribute("data-fast-forward", "");
        if (previous.paused) void video!.play().catch(() => { if (gesture === press) release(); });
      }, 500);
    }
    function move(e: PointerEvent) {
      if (gesture?.id === e.pointerId && Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > 12) release();
    }
    function end(e: PointerEvent) {
      if (gesture?.id === e.pointerId) release();
    }
    function click(e: MouseEvent) {
      if (!consumeClick || e.detail === 0) return;
      consumeClick = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    }
    function preventNativeHold(e: Event) {
      if (e.target instanceof Element && e.target.closest(".videoGestureSurface,.centerPlayback")) e.preventDefault();
    }
    stage.addEventListener("pointerdown", down);
    stage.addEventListener("click", click, true);
    stage.addEventListener("contextmenu", preventNativeHold);
    stage.addEventListener("selectstart", preventNativeHold);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", release);
    return () => {
      release();
      stage.removeEventListener("pointerdown", down);
      stage.removeEventListener("click", click, true);
      stage.removeEventListener("contextmenu", preventNativeHold);
      stage.removeEventListener("selectstart", preventNativeHold);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", release);
    };
  }, [ref, active, url]);
}
