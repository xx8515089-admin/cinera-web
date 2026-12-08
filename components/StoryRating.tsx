"use client";
import TransientNotice from "./TransientNotice";
import { translate } from "../lib/messages";
import { useRef, useState } from "react";
import { api, ApiError, session, type Row } from "../lib/client";
import { requestAttribution } from "../lib/attribution";
import { currentLanguage } from "../lib/language";
import { fiveStarScore } from "../lib/storyScore";
import FlutterIcon from "./FlutterIcon";

export default function StoryRating({ detail, totals, myScore, login, onSaved, onTotals, refreshDetail }: {
  detail: Row; totals: Row; myScore?: number | null; login: () => void;
  onSaved: (score: number) => void; onTotals: (totals: Row) => void; refreshDetail: () => void;
}) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const pending = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, select] = useState(5);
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
      dialog.current?.close();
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
  const score = fiveStarScore(totals.score);
  const label = translate("Rate this story");
  return <section className="storyRating">
    <button className="storyRatingSummary" aria-label={score == null ? label : label + " · " + score + " / 5"}
      aria-haspopup="dialog" disabled={busy} onClick={() => {
        select(myScore ?? 5);
        setError("");
        dialog.current?.showModal();
      }}>
      {[0, 1, 2, 3, 4].map(index => <span className="ratingFraction" key={index}>
        <FlutterIcon name="star_rounded" size={20} />
        <span style={{width: Math.min(1, Math.max(0, (score ?? 0) - index)) * 100 + "%"}}>
          <FlutterIcon name="star_rounded" size={20} />
        </span>
      </span>)}
      {score != null && <strong>{score.toFixed(2).replace(/0$/, "")}</strong>}
      <span className="ratingEdit"><FlutterIcon name="edit_rounded" size={14} /></span>
    </button>
    {error && !dialog.current?.open && <TransientNotice message={error} />}
    <dialog ref={dialog} className="storyRatingDialog" aria-label={label}
      onCancel={event => { if (busy) event.preventDefault(); }}
      onClick={event => { if (event.target === dialog.current && !busy) dialog.current?.close(); }}>
      <div className="ratingDialogBody">
        <header><b>{label}</b><button aria-label={translate("Close")} disabled={busy} onClick={() => dialog.current?.close()}>
          <FlutterIcon name="close_rounded" size={24} />
        </button></header>
        <output>{selected.toFixed(1)}</output>
        <div className="ratingOptions" role="group" aria-label={translate("Your rating")}>
          {[1, 2, 3, 4, 5].map(value => <button key={value} disabled={busy} aria-pressed={selected === value}
            data-filled={value <= selected} aria-label={value + " " + translate(value === 1 ? "star" : "stars")}
            onClick={() => select(value)}><FlutterIcon size={32} name="star_rounded" /></button>)}
        </div>
        {error && dialog.current?.open && <TransientNotice message={error} />}
        <button className="submitRating" disabled={busy} aria-busy={busy} aria-label={translate("Submit rating")} onClick={() => void rate(selected)}>
          {busy ? <span className="spinner" /> : translate("Submit rating")}
        </button>
      </div>
    </dialog>
  </section>;
}
