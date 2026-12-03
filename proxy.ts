import { NextRequest, NextResponse } from "next/server";

// Flutter campaign links use type_channel_work, with an optional episode or entry key.
export function proxy(request: NextRequest) {
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();
  const url = request.nextUrl.clone();
  const params = url.searchParams;
  const route = url.pathname === "/" ? params.get("deep_link") || params.get("type") || "" : url.pathname;
  const parts = route.replace(/^\/+|\/+$/g, "").split(/[_/]/);
  const [type, channel, work, ...tail] = parts;
  if (!/^[0-3]$/.test(type)) return NextResponse.next();

  // Query values are already decoded. Path values need decoding once before URLSearchParams encodes them.
  const fromPath = url.pathname !== "/";
  const decode = (value = "") => fromPath ? decodeURIComponent(value) : value;
  try {
    // /3/12?channelId=meta is the query-channel form of /3_meta_12.
    const workOnly = type !== "0" && route.startsWith("/") && parts.length === 2 &&
      params.has("channelId") && !params.has("itemKey") && !params.has("skitId");
    if (channel && !workOnly) params.set("channelId", decode(channel));
    const itemKey = (params.get("itemKey") || params.get("skitId") || decode(workOnly ? channel : work)).trim();
    params.delete("deep_link");
    params.delete("type");
    if (type === "0") {
      url.pathname = "/store/member";
      if (itemKey) params.set("skitId", itemKey);
    } else {
      const numericId = /^\d+$/.test(itemKey) && !/^0+$/.test(itemKey);
      const legacyId = type === "3" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(itemKey);
      if (!numericId && !legacyId) return new NextResponse("Invalid campaign work ID", {status:400});
      const id = numericId ? itemKey.replace(/^0+/, "") : itemKey.toLowerCase();
      const episodeId = params.get("dramaId") || params.get("episodeId") || decode(tail[0]);
      let episode = "0";
      if (type === "1" && episodeId) {
        if (!/^\d+$/.test(episodeId)) return new NextResponse("Invalid episode ID", {status:400});
        episode = "id-" + episodeId;
      }
      if (type === "3" && tail.length && !params.has("entryKey"))
        params.set("entryKey", decode(tail.join("_")));
      url.pathname = "/detail/" + (Number(type) + 1) + "/" + id + "/watch/" + episode;
    }
  } catch (error) {
    if (error instanceof URIError) return new NextResponse("Invalid campaign link", {status:400});
    throw error;
  }
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    "/:campaign([0-3](?:_.*)?)/:rest*",
    {source:"/", has:[{type:"query", key:"deep_link"}]},
    {source:"/", has:[{type:"query", key:"type", value:"[0-3]"}]},
  ],
};
