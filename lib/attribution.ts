function fromQuery(params: URLSearchParams, ...keys: string[]) {
  for (const key of keys) {
    const value = params.get(key)?.trim();
    if (value) return value;
  }
  return null;
}

export function isAdPlaybackEntry(url: URL) {
  return /^\/detail\/[123]\/[^/]+\/watch\/[^/]+\/?$/.test(url.pathname) &&
    !!fromQuery(url.searchParams, "channelId", "click_id", "fbclid", "fbcild", "facebookPixelCode", "pixel_id");
}

export function captureAttribution(params: URLSearchParams) {
  const channel = fromQuery(params, "channelId");
  const click = fromQuery(params, "click_id", "fbclid", "fbcild");
  const pixel = fromQuery(params, "facebookPixelCode", "pixel_id");
  if (channel) localStorage.setItem("channelId", channel);
  if (click) localStorage.setItem("click_id", click);
  if (pixel) localStorage.setItem("pixel_id", pixel);
  for (const key of ["fbclid", "fbcild", "facebookPixelCode"]) {
    const value = fromQuery(params, key);
    if (value) localStorage.setItem(key, value);
  }
}

export function requestAttribution() {
  return {
    channelId: localStorage.getItem("channelId")?.trim() || "",
    click_id: localStorage.getItem("click_id") || localStorage.getItem("fbclid") || null,
    pixel_id: localStorage.getItem("pixel_id") || localStorage.getItem("facebookPixelCode") || null,
  };
}

export function fillMissingChannel(value: unknown) {
  const channel = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  if (channel && channel.toLowerCase() !== "null" && !localStorage.getItem("channelId")?.trim())
    localStorage.setItem("channelId", channel);
}

export type Attribution = ReturnType<typeof requestAttribution>;

// Bodyless requests (including interactive session POSTs) carry attribution in the URL.
export function appendAttribution(url: URL, attribution: Attribution) {
  for (const [key, value] of Object.entries(attribution)) {
    if (value && !url.searchParams.has(key)) url.searchParams.set(key, value);
  }
  return url;
}

export function attributionHeaders({channelId}: Attribution): Record<string, string> {
  return channelId ? {"R-18": "1", channelId} : {"R-18": "0"};
}
