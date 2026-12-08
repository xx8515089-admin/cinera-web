"use client";
import TransientNotice from "./TransientNotice";
import { translate } from "../lib/messages";
import { useRef, useState } from "react";
import { api, session, useData } from "../lib/client";
import FlutterIcon from "./FlutterIcon";
import { Sheet } from "./UI";

export default function CompletionSheet({ skitId, dramaId, close, onRated }: {
  skitId: string; dramaId: string | number; close: () => void; onRated: () => void;
}) {
  const previous = useData(session() ? "attitude/findByUserAttitude" : null, { skitId }).data;
  const stored = previous?.attitude ?? previous?.userAttitude ?? previous?.status ?? previous?.value ?? previous;
  const [choice, select] = useState<0 | 1>();
  const rating = choice ?? ([0, 1, "0", "1"].includes(stored) ? Number(stored) : undefined);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const submitting = useRef(false);

  async function confirm(event: React.MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget;
    if (submitting.current) return;
    if (rating === undefined) { setMessage("Please choose like or dislike."); return; }
    submitting.current = true;
    setBusy(true);
    setMessage("");
    try {
      await api("attitude/createOrUpdate", {}, { skitId: Number(skitId) || skitId, dramaId: Number(dramaId) || "", attitude: rating });
      if (button.isConnected) onRated();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Submit failed, please try again.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <Sheet title={translate("Nice Job")} variant="completion" close={close}>
    <div className="completionBadge"><img src="/images/ic_fire.png" alt="" />{translate("Watched all episodes")}</div>
    <div className="completionRating" role="group" aria-label={translate("How is This Show?")}>
      <p>{translate("How is This Show?")}</p>
      {[1, 0].map(value => <button key={value} aria-label={value ? translate("Like") : translate("Dislike")}
        aria-pressed={rating === value} disabled={busy} onClick={() => { select(value === 1 ? 1 : 0); setMessage(""); }}>
        {value ? <img src={rating === 1 ? "/images/active-thumbs_up.png" : "/images/thumbs_up.png"} alt="" />
          : <FlutterIcon name="thumb_down_rounded" size={28} />}
      </button>)}
    </div>
    {message && <TransientNotice message={message} />}
    <button className="completionConfirm" onClick={confirm} disabled={busy}>{busy ? translate("Submitting...") : translate("Confirm")}</button>
  </Sheet>;
}
