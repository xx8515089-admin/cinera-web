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

export function legalUrl(document: "terms_of_service" | "privacy_policy" | "subscription_terms") {
  const lang = currentLanguage();
  return "/legal/" + document + (lang === "en" ? "" : "." + lang) + ".html";
}

export function formatPrice(value: unknown, currency: unknown) {
  if (value == null || String(value).trim() === "" || !Number.isFinite(Number(value))) return "";
  const code = String(currency ?? "").trim().toUpperCase();
  if (!code) return String(value);
  if (!/^[A-Z]{3}$/.test(code)) return String(value) + " " + code;
  return new Intl.NumberFormat(currentLanguage(), {style:"currency", currency:code}).format(Number(value));
}
