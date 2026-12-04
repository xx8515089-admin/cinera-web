"use client";
import { translate } from "../lib/messages";
import { useRef, useState } from "react";
import { mediaUrl, type Row } from "../lib/client";
import FlutterIcon from "./FlutterIcon";

export default function ChatImageCard({message, unlock}: {message: Row; unlock: () => Promise<void>}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const url = mediaUrl(message.mediaUrl);
  const generating = message.generatingImage || (!url && Number(message.contentType) === 2 && Number(message.status) === 1);
  const locked = Boolean(message.locked);
  if (!url && !generating) return null;
  return <div className="chatImageCard">
    <div className="chatImageFrame" data-locked={locked && !generating}>
      {generating ? <div className="chatImageLoading" role="status">
        <div className="chatImageGlyph"><FlutterIcon name="imageSquare" size={48}/></div>
        <div className="chatImageProgress"><b>{translate("Creating your scene…")}</b><span>{translate("Bringing your idea to life")}</span><i /></div>
      </div> : <>
        <img src={url} alt={locked ? translate("Locked scene preview") : translate("Generated scene")} />
        {locked ? <div className="chatImageLock">
          <FlutterIcon name="lockKey" size={24}/><b>{translate("A scene just for you")}</b><span>{translate("Ready to reveal")}</span>
          <button disabled={submitting || !(message.generatedImageId ?? message.imageId) || message.unlockCoins == null}
            onClick={() => dialog.current?.showModal()}>{translate("Unlock ·")} {message.unlockCoins ?? "—"} Sparks</button>
        </div> : <button className="chatImageOpen" aria-label={translate("Open image")} onClick={() => dialog.current?.showModal()}>
          <FlutterIcon name="arrowsOutSimple" size={17}/>
        </button>}
      </>}
    </div>
    <dialog ref={dialog} className={locked ? "chatImageConfirm" : "chatImageViewer"} aria-label={locked ? translate("Unlock image?") : translate("Generated image")}
      onClick={e => { if (e.target === dialog.current) dialog.current?.close(); }}>
      {locked ? <div><h2>{translate("Unlock image?")}</h2><div>{message.unlockCoins} Sparks</div><footer>
        <button onClick={() => dialog.current?.close()}>{translate("Cancel")}</button>
        <button onClick={async () => {
          dialog.current?.close(); setSubmitting(true);
          try { await unlock(); } finally { setSubmitting(false); }
        }}>{translate("Unlock")}</button>
      </footer></div> : <>
        <button aria-label={translate("Back")} onClick={() => dialog.current?.close()}><FlutterIcon name="caretLeft" size={22}/></button>
        <img src={url || undefined} alt={translate("Generated scene")} loading="lazy"/>
      </>}
    </dialog>
  </div>;
}
