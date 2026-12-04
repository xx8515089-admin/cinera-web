export const languageOptions = [
  ["en", "English"],
  ["es", "Español", "Spanish"],
  ["pt", "Português", "Portuguese"],
  ["ar", "العربية", "Arabic"],
] as const;

export function supportedLanguage(value: unknown) {
  const base = typeof value === "string" ? value.trim().toLowerCase().split(/[-_]/)[0] : "";
  return languageOptions.find(([code]) => code === base)?.[0] ?? "en";
}

export function currentLanguage() {
  if (typeof window === "undefined") return "en";
  try {
    return supportedLanguage(localStorage.getItem("language") || navigator.language);
  } catch {
    return supportedLanguage(navigator.language);
  }
}
