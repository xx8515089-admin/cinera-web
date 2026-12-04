import { playbackCache } from "./playbackCache";
import { records, Row } from "./client";

export function readHistory(scope: string): Row[] {
  try {
    return records(
      JSON.parse(playbackCache.getItem("history:" + scope) || "[]"),
    );
  } catch {
    return [];
  }
}

export function writeHistory(scope: string, entry: Row) {
  const others = readHistory(scope).filter(row =>
    String(row.itemType) !== String(entry.itemType) || String(row.itemKey) !== String(entry.itemKey));
  playbackCache.setItem("history:" + scope, JSON.stringify([{ ...entry, viewedAt: Date.now() }, ...others].slice(0, 100)));
}
