"use client";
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
        <div className="chatImageProgress"><b>Creating your scene…</b><span>Bringing your idea to life</span><i /></div>
      </div> : <>
        <img src={url} alt={locked ? "Locked scene preview" : "Generated scene"} />
        {locked ? <div className="chatImageLock">
          <FlutterIcon name="lockKey" size={24}/><b>A scene just for you</b><span>Ready to reveal</span>
          <button disabled={submitting || !(message.generatedImageId ?? message.imageId) || message.unlockCoins == null}
            onClick={() => dialog.current?.showModal()}>Unlock · {message.unlockCoins ?? "—"} Sparks</button>
        </div> : <button className="chatImageOpen" aria-label="Open image" onClick={() => dialog.current?.showModal()}>
          <FlutterIcon name="arrowsOutSimple" size={17}/>
        </button>}
      </>}
    </div>
    <dialog ref={dialog} className={locked ? "chatImageConfirm" : "chatImageViewer"} aria-label={locked ? "Unlock image?" : "Generated image"}
      onClick={e => { if (e.target === dialog.current) dialog.current?.close(); }}>
      {locked ? <div><h2>Unlock image?</h2><div>{message.unlockCoins} Sparks</div><footer>
        <button onClick={() => dialog.current?.close()}>Cancel</button>
        <button onClick={async () => {
          dialog.current?.close(); setSubmitting(true);
          try { await unlock(); } finally { setSubmitting(false); }
        }}>Unlock</button>
      </footer></div> : <>
        <button aria-label="Back" onClick={() => dialog.current?.close()}><FlutterIcon name="caretLeft" size={22}/></button>
        <img src={url || undefined} alt="Generated scene" loading="lazy"/>
      </>}
    </dialog>
  </div>;
}
