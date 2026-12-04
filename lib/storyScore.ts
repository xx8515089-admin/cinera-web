// Older publications use a ten-point score.
export function fiveStarScore(raw: unknown) {
  if (typeof raw !== "number" && !(typeof raw === "string" && raw.trim())) return null;
  const score = Number(raw);
  if (!Number.isFinite(score) || score < 0 || score > 10) return null;
  return score > 5 ? score / 2 : score;
}
