"use client";
import { useEffect, useRef, type AudioHTMLAttributes, type RefObject } from "react";
import { mediaUrl, type Row } from "../lib/client";
import { attachHls } from "../lib/hlsPlayback";
import { API_BASE } from "../lib/transport";

export function audioUrl(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return "";
  try { return mediaUrl(new URL(value, API_BASE).href); } catch { return ""; }
}

// Each radio page owns its queue. Keep signed media only while its segment is
// current or queued, and reuse the download even if the handoff happens early.
export class RadioPreloadQueue {
  private entries = new Map<Row, {controller: AbortController; result: Promise<Blob | undefined>}>();
  retain(descriptors: Row[], upcoming: Row[]) {
    for (const [descriptor, entry] of this.entries) {
      if (!descriptors.includes(descriptor)) {
        entry.controller.abort();
        this.entries.delete(descriptor);
      }
    }
    for (const descriptor of upcoming) {
      const url = audioUrl(descriptor.url);
      if (!url || descriptor.format === "hls" || this.entries.has(descriptor)) continue;
      const controller = new AbortController();
      const result = fetch(url, {headers: descriptor.httpHeaders, signal: controller.signal, credentials: "omit"})
        .then(response => response.ok ? response.blob() : undefined).catch(() => undefined);
      this.entries.set(descriptor, {controller, result});
    }
  }
  get(descriptor: Row) { return this.entries.get(descriptor)?.result; }
}

export default function RadioMedia({ descriptor, elementRef, queue, gain = 1, failed, ...props }: AudioHTMLAttributes<HTMLAudioElement> & {
  descriptor: Row; queue?: RadioPreloadQueue; elementRef?: RefObject<HTMLAudioElement | null>; gain?: number; failed?: () => void;
}) {
  const internal = useRef<HTMLAudioElement>(null);
  const ref = elementRef ?? internal;
  const failure = useRef(failed);
  failure.current = failed;
  const url = audioUrl(descriptor.url);
  useEffect(() => {
    const el = ref.current;
    if (!el || !url) return;
    const controller = new AbortController();
    let blob = "", detach: (() => void) | undefined;
    const fail = () => { if (!controller.signal.aborted) failure.current?.(); };
    el.addEventListener("error", fail);
    const headers = descriptor.httpHeaders;
    if (descriptor.format === "hls") detach = attachHls(el, {url, headers}, fail);
    else {
      const queued = queue?.get(descriptor);
      const loadProgressive = async () => {
        const prepared = await queued;
        if (controller.signal.aborted) return;
        if (prepared) {
          el.src = blob = URL.createObjectURL(prepared);
          return;
        }
        if (!Object.keys(headers ?? {}).length) { el.src = url; return; }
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
  }, [descriptor, queue, ref, url]);
  const amplifier = useRef<{context: AudioContext; volume: GainNode} | null>(null);
  useEffect(() => () => {
    if (amplifier.current) void amplifier.current.context.close();
    amplifier.current = null;
  }, []);
  return <audio {...props} ref={ref} crossOrigin={gain > 1 ? "anonymous" : undefined}
    onVolumeChange={event => {
      const amp = amplifier.current;
      if (amp) {
        amp.volume.gain.value = event.currentTarget.muted ? 0 : Math.max(0, gain);
        if (!event.currentTarget.muted) void amp.context.resume().catch(() => {});
      }
    }}
    onPlay={event => {
      const el = event.currentTarget;
      if (gain > 1 && !amplifier.current) {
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
