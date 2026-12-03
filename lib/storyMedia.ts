import { api, ApiError, mediaUrl, records, session, type Row } from "./client";
import { API_BASE } from "./transport";

function storyMediaUrl(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    return mediaUrl(new URL(value, API_BASE).href);
  } catch {
    return "";
  }
}

export async function storySource(pub: Row, mediaId: string, signal: AbortSignal, position?: number, video = true) {
  const r = await api(
    "interactive/v1/play/media",
    {
      itemKey: pub.itemKey,
      publishedReleaseId: pub.publishedReleaseId,
      manifestHash: pub.manifestHash,
      mediaId,
      capabilities:"hls-fmp4",
      ...(position !== undefined && Number.isFinite(position) && position > 0
        ? { resumePositionMs: String(Math.floor(position * 1000)), resumeHintVersion: "1" } : {}),
    },
    undefined,
    signal,
  );
  if (
    r.itemType !== 4 ||
    r.itemKey !== pub.itemKey ||
    r.publishedReleaseId !== pub.publishedReleaseId ||
    r.manifestHash !== pub.manifestHash ||
    r.mediaId !== mediaId
  )
    throw Error();
  return mediaSource(r.media,video);
}

function mediaSource(m:Row, video:boolean) {
  if (video && m?.format !== "hls") throw Error("This scene has no published HLS stream.");
  const url = storyMediaUrl(m.url);
  if (
    !url ||
    !Number.isFinite(Date.parse(m.expiresAt)) ||
    Date.parse(m.expiresAt) <= Date.now()
  )
    throw Error();
  return { url, format: m.format, expiresAtMs: Date.parse(m.expiresAt) };
}

// Only speculative requests wait for a batch. Active playback and resume seeks use the single endpoint.
export function storyPrefetch(pub:Row, signal:AbortSignal) {
  type Grant = ReturnType<typeof mediaSource>;
  type Pending = {id:string; video:boolean; resolve:(source:Grant)=>void; reject:(error:unknown)=>void};
  const owner = session();
  let waiting:Pending[] = [], timer:ReturnType<typeof setTimeout> | undefined;
  async function send(group:Pending[]) {
    try {
      if (signal.aborted || session() !== owner) throw Error("Playback session changed.");
      const ids = [...new Set(group.map(r=>r.id))];
      const response = await api("interactive/v1/play/media/batch",{},{
        itemKey:pub.itemKey, publishedReleaseId:pub.publishedReleaseId, manifestHash:pub.manifestHash,
        capabilities:["hls-fmp4"], mediaIds:ids,
      },signal);
      if (response?.itemKey !== pub.itemKey || response.publishedReleaseId !== pub.publishedReleaseId ||
          response.manifestHash !== pub.manifestHash) throw new ApiError(-409,"Publication changed.");
      const rows = records(response.items);
      for (const request of group) {
        try {
          const matches = rows.filter(item=>item.mediaId === request.id);
          if (matches.length !== 1) throw Error("Missing or duplicate media result.");
          const item = matches[0];
          if (item.code !== 0 || (item.status !== undefined && item.status !== "ok"))
            throw new ApiError(Number(item.code) || -422,"Media unavailable.");
          request.resolve(mediaSource(item.media,request.video));
        } catch (error) { request.reject(error); }
      }
    } catch (error) { for (const request of group) request.reject(error); }
  }
  return (id:string,video:boolean) => new Promise<Grant>((resolve,reject)=>{
    waiting.push({id,video,resolve,reject});
    timer ??= setTimeout(()=>{
      timer = undefined;
      const queued = waiting;
      waiting = [];
      while (queued.length) void send(queued.splice(0,7));
    },8);
  });
}
