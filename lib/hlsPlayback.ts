import type { LoaderCallbacks, LoaderConfiguration, LoaderContext } from "hls.js";

export type HlsSource = { url: string; playlist?: string; headers?: Record<string, string> };
const attached = new WeakMap<HTMLMediaElement, () => void>();
const msePlayers = new WeakMap<HTMLMediaElement, import("hls.js").default>();
export function hlsBufferedToEnd(video: HTMLMediaElement) {
  return msePlayers.get(video)?.bufferedToEnd;
}
export function detachHls(video: HTMLMediaElement) { attached.get(video)?.(); }

// Only native playback needs a blob URL. Its child URIs must retain the
// authorization response's base rather than resolving against the blob.
function nativePlaylist(body: string, base: string) {
  const absolute = (uri: string) => new URL(uri, base).href;
  return body.split(/\r?\n/).map(line => {
    if (!line.trim()) return line;
    if (line.startsWith("#")) return line.replace(/\bURI="([^"]+)"/g, (_, uri) => 'URI="' + absolute(uri) + '"');
    return absolute(line.trim());
  }).join("\n");
}

export function attachHls(video: HTMLMediaElement, source: HlsSource, onError: () => void, options: {renewOnDenied?: boolean; preferAndroidMse?: boolean} = {}) {
  detachHls(video);
  let stopped = false, blob = "", player: import("hls.js").default | undefined;
  const stop = () => {
    stopped = true;
    attached.delete(video);
    msePlayers.delete(video);
    player?.destroy();
    if (blob) URL.revokeObjectURL(blob);
  };
  attached.set(video, stop);
  async function start() {
    const headers = Object.entries(source.headers ?? {});
    const androidMse = options.preferAndroidMse && /Android/i.test(navigator.userAgent) &&
      typeof MediaSource !== "undefined" && MediaSource.isTypeSupported('video/mp4; codecs="avc1.42E01E"');
    if (!androidMse && !headers.length && video.canPlayType("application/vnd.apple.mpegurl")) {
      if (source.playlist) blob = URL.createObjectURL(new Blob([nativePlaylist(source.playlist, source.url)],
        {type:"application/vnd.apple.mpegurl"}));
      video.src = blob || source.url;
      video.load();
      return;
    }
    const {default:Hls} = await import("hls.js");
    if (stopped) return;
    if (!Hls.isSupported()) throw Error("HLS unavailable");
    const playlist = source.playlist;
    class InlineLoader extends Hls.DefaultConfig.loader {
      load(context: LoaderContext, config: LoaderConfiguration, callbacks: LoaderCallbacks<LoaderContext>) {
        if (playlist && "type" in context && context.type === "manifest" && context.url === source.url) {
          this.context = context;
          const now = performance.now();
          this.stats.loading.start = this.stats.loading.first = this.stats.loading.end = now;
          this.stats.loaded = this.stats.total = playlist.length;
          callbacks.onSuccess({url:source.url, data:playlist, code:200},this.stats,context,null);
        } else super.load(context, config, callbacks);
      }
    }
    player = new Hls({...(playlist ? {loader:InlineLoader} : {}), ...(headers.length ? {
      xhrSetup(xhr: XMLHttpRequest, url: string) {
        if (new URL(url, source.url).origin === new URL(source.url).origin)
          for (const [name, value] of headers) xhr.setRequestHeader(name, value);
      }
    } : {})});
    let reported = false;
    player.on(Hls.Events.ERROR, (_, error) => {
      const status = error.response?.code;
      if (stopped || reported || !(error.fatal || (options.renewOnDenied && (status === 401 || status === 403)))) return;
      reported = true;
      onError();
    });
    msePlayers.set(video, player);
    player.attachMedia(video);
    player.loadSource(source.url);
  }
  start().catch(() => { if (!stopped) onError(); });
  return stop;
}
