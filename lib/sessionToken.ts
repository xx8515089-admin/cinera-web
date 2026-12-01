export function tokenFrom(r: object): string {
  for (const [k, v] of Object.entries(r || {})) {
    if (
      [
        "authorization",
        "token",
        "accessToken",
        "access_token",
        "authToken",
      ].includes(k) &&
      typeof v === "string" &&
      v
    )
      return v;
    if (v && typeof v === "object") {
      const t = tokenFrom(v);
      if (t) return t;
    }
  }
  return "";
}
