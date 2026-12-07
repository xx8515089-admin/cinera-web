import type { Row } from "./client";

export function shortDramaCount(row: Row | undefined, kind: "like" | "collect" | "view"): number | undefined {
  if (!row) return;
  const value = kind === "view" ? row.viewTimes :
    kind === "like" ? row.likeCount ?? row.likeTimes ?? row.likes :
      row.collectCount ?? row.collectTimes ?? row.collects;
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return;
  const count = Number(value);
  if (Number.isSafeInteger(count) && count >= 0) return count;
}

export type EpisodeEngagement = WeakMap<Row, { liked?: boolean; saved?: boolean }>;
