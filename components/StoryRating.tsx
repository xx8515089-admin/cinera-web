"use client";
import { translate } from "../lib/messages";
import { useRef, useState } from "react";
import { api, ApiError, session, type Row } from "../lib/client";
import { requestAttribution } from "../lib/attribution";
import { currentLanguage } from "../lib/language";
import FlutterIcon from "./FlutterIcon";

export default function StoryRating({ detail, totals, myScore, login, onSaved, onTotals, refreshDetail }: {
  detail: Row; totals: Row; myScore?: number | null; login: () => void;
  onSaved: (score: number) => void; onTotals: (totals: Row) => void; refreshDetail: () => void;
}) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const pending = useRef(false);
  async function rate(score: number) {
    if (!session()) { login(); return; }
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    let saved = false;
    try {
      const {channelId} = requestAttribution();
      const result = await api("skit/v2/score", {}, {
        itemType: 4, itemKey: String(detail.itemKey), score,
        language: currentLanguage(), ...(channelId ? {channelId} : {}),
      });
      if (!Number.isInteger(result?.myScore) || result.myScore < 1 || result.myScore > 5)
        throw Error("Unable to confirm your rating.");
      saved = true;
      onSaved(result.myScore);
      const updated = await api("skit/v2/detail", {itemType:"4", itemKey:String(detail.itemKey)});
      if (updated?.itemType !== 4 || updated.itemKey !== detail.itemKey) throw Error("Invalid story details.");
      onTotals(updated);
    } catch (failure) {
      const code = failure instanceof ApiError ? Math.abs(failure.code) : 0;
      if (code === 401) login();
      else if (code === 404) refreshDetail();
      else if (saved) setError("Rating saved. The latest rating totals could not be loaded.");
      else setError(failure instanceof Error ? failure.message : "Unable to save your rating.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const count = totals.ratingCount;
  return <section className="storyRating" aria-label={translate("Story ratings")}>
    <div className="storyRatingStats">
      {detail.score != null && <span>{translate("Story score")} <strong>{detail.score}</strong></span>}
      <span>{totals.userAverageScore == null ? translate("No user ratings yet") : <>{translate("User rating")} <strong>{totals.userAverageScore} / 5</strong></>}
        {Number.isInteger(count) && <> · {count} {count === 1 ? translate("rating") : translate("ratings")}</>}</span>
    </div>
    <div className="storyRatingStars" role="group" aria-label={translate("Your rating")} aria-busy={busy}>
      <span>{translate("Your rating")}</span>
      {[1, 2, 3, 4, 5].map(value => <button key={value} type="button" disabled={busy}
        aria-label={value + (value === 1 ? " " + translate("star") : " " + translate("stars"))} aria-pressed={value === myScore}
        onClick={() => void rate(value)}>
        <FlutterIcon size={23} name={value <= (myScore ?? 0) ? "star_rounded" : "star_border_rounded"} />
      </button>)}
    </div>
    {error && <p role="alert">{translate(error)}</p>}
  </section>;
}
