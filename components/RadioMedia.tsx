"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, type AudioHTMLAttributes, type RefObject } from "react";
import { mediaUrl, type Row } from "../lib/client";
import { attachHls } from "../lib/hlsPlayback";
import { API_BASE } from "../lib/transport";

export function audioUrl(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return "";
  try { return mediaUrl(new URL(value, API_BASE).href); } catch { return ""; }
}

export default function RadioMedia({ descriptor, elementRef, gain = 1, failed, ...props }: AudioHTMLAttributes<HTMLAudioElement> & {
  descriptor?: Row; elementRef?: RefObject<HTMLAudioElement | null>; gain?: number; failed?: () => void;
}) {
  const internal = useRef<HTMLAudioElement>(null);
  const bind = useCallback((node: HTMLAudioElement | null) => {
    internal.current = node;
    if (elementRef) elementRef.current = node;
  }, [elementRef]);
  useLayoutEffect(() => {
    const el = internal.current;
    if (elementRef || !el) return;
    el.pause();
    if (el.readyState >= 1 && el.currentTime > 0) el.currentTime = 0;
  }, [elementRef]);
  const failure = useRef(failed);
  failure.current = failed;
  const failedSource = useRef<Row | null>(null);
  const url = audioUrl(descriptor?.url);
  useEffect(() => {
    const el = internal.current;
    if (!el || !url || !descriptor) return;
    const controller = new AbortController();
    let blob = "", detach: (() => void) | undefined;
    failedSource.current = null;
    const fail = () => {
      if (controller.signal.aborted) return;
      failedSource.current = descriptor;
      failure.current?.();
    };
    el.addEventListener("error", fail);
    const headers = descriptor.httpHeaders;
    if (descriptor.format === "hls") detach = attachHls(el, {url, headers}, fail);
    else if (!Object.keys(headers ?? {}).length) el.src = url;
    else {
      const loadProgressive = async () => {
        const res = await fetch(url, {headers, signal:controller.signal, credentials:"omit"});
        if (!res.ok) throw Error("Media unavailable");
        const data = await res.blob();
        if (!controller.signal.aborted) el.src = blob = URL.createObjectURL(data);
      };
      void loadProgressive().catch(fail);
    }
    return () => {
      controller.abort();
      el.removeEventListener("error", fail);
      detach?.();
      el.removeAttribute("src");
      el.load();
      if (blob) URL.revokeObjectURL(blob);
    };
  }, [descriptor, url]);
  const active = !!failed;
  useEffect(() => {
    if (active && descriptor && failedSource.current === descriptor) failure.current?.();
  }, [active, descriptor]);
  const amplifier = useRef<{context: AudioContext; volume: GainNode} | null>(null);
  useEffect(() => () => {
    if (amplifier.current) void amplifier.current.context.close();
    amplifier.current = null;
  }, []);
  return <audio {...props} ref={bind} crossOrigin={gain > 1 ? "anonymous" : undefined}
    onVolumeChange={event => {
      const amp = amplifier.current;
      if (amp) {
        amp.volume.gain.value = event.currentTarget.muted ? 0 : Math.max(0, gain);
        if (!event.currentTarget.muted) void amp.context.resume().catch(() => {});
      }
    }}
    onPlay={event => {
      const el = event.currentTarget;
      if (gain > 1 && !amplifier.current && typeof AudioContext === "function") {
        const context = new AudioContext(), volume = context.createGain();
        context.createMediaElementSource(el).connect(volume).connect(context.destination);
        amplifier.current = {context, volume};
      }
      if (amplifier.current) {
        el.volume = 1;
        amplifier.current.volume.gain.value = el.muted ? 0 : Math.max(0, gain);
        if (!el.muted) void amplifier.current.context.resume().catch(()=>{});
      } else el.volume = Math.max(0, Math.min(1, gain));
      props.onPlay?.(event);
    }} />;
}
