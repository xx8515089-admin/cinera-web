import FlutterIcon from "./FlutterIcon";
import { mediaUrl } from "../lib/client";
import { translate } from "../lib/messages";

export default function AudioMiniPlayer({cover, label, playing, busy, progress, toggle, open, close}: {
  cover: string; label: string; playing: boolean; busy?: boolean; progress: number;
  toggle: () => void; open: () => void; close: () => void;
}) {
    return <div className="resume audioMini">
      <button className="audioMiniCard" aria-label={label} disabled={busy} onClick={toggle}>
        <span className="audioMiniDisc" data-playing={playing}>
          <FlutterIcon name="headphones_rounded" size={36}/>
          {mediaUrl(cover) && <img src={mediaUrl(cover)} alt="" onError={e => { e.currentTarget.hidden = true; }}/>}
          <svg className="audioMiniProgress" viewBox="0 0 84 84" aria-hidden="true">
            <circle cx="42" cy="42" r="41" fill="none" stroke="#ffffff1f" strokeWidth="2"/>
            <circle cx="42" cy="42" r="41" fill="none" stroke="#ffffffb3" strokeWidth="2"
              pathLength="1" strokeDasharray={`${progress} 1`} transform="rotate(-90 42 42)"/>
          </svg>
          <span className="audioMiniPlay">{busy ? <span className="spinner" /> : <FlutterIcon name={playing ? "pause_rounded" : "play_arrow_rounded"} size={23}/>}</span>
        </span>
      </button>
      <button className="audioMiniClose" aria-label={translate("Dismiss continue playing")} onClick={close}><FlutterIcon name="close_rounded" size={14}/></button>
      <button className="audioMiniOpen" aria-label={translate("Details")} onClick={open}><FlutterIcon name="open_in_full_rounded" size={13}/></button>
    </div>;
}
