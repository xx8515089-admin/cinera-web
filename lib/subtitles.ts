const retiredLabels = new Set([
  "繁體中文香港", "繁体中文香港", "香港繁體字", "香港繁体字",
  "香港繁體中文", "香港繁体中文", "traditionalchinesehongkong", "traditionalchinesehk",
  "chinesetraditionalhongkong", "chinesetraditionalhk",
]);

function subtitleLanguage(value: unknown) {
  if (typeof value !== "string") return "";
  const normalized = value.trim().toLowerCase().replace(/_/g, "-");
  const label = normalized.replace(/[\s()（）,，-]/g, "");
  const parts = normalized.split("-").filter(Boolean);
  if (retiredLabels.has(label) ||
      (parts[0] === "zh" && (parts.includes("hk") || parts.includes("hant")))) return "";
  return parts.join("-");
}

export function subtitleSources(raw: unknown): Record<string, string> {
  const result: Record<string, string> = Object.create(null);
  function add(language: unknown, url: unknown) {
    const key = subtitleLanguage(language);
    if (key && typeof url === "string" && url.trim()) result[key] = url.trim();
  }
  if (Array.isArray(raw)) {
    for (const track of raw) add(track?.language, track?.url);
  } else if (raw && typeof raw === "object") {
    for (const [language, url] of Object.entries(raw)) add(language, url);
  }
  return result;
}

export function selectSubtitle(sources: Record<string, string>, preferred: string) {
  const language = subtitleLanguage(preferred);
  return [language, language.split("-")[0], "en"].find(key => key && sources[key]);
}
