"use client";
import { translate } from "../lib/messages";
import { createContext, useContext, useRef, useState, type ReactNode } from "react";

import { createPortal } from "react-dom";
import { Sheet } from "./UI";

const soundPreferenceKey = "playbackSoundAllowed";

const AudiblePlayback = createContext({current:false});

type SoundMode = "muted" | "audible";
const Sound = createContext<{mode: SoundMode | null; choose: (mode: SoundMode) => void}>({
  mode: null, choose: () => {},
});

export function PlaybackSound({children, adEntry}: {children: ReactNode; adEntry: boolean}) {
  const audiblePlayback = useRef(false);
  const [mode, choose] = useState<SoundMode | null>(() => {
    try {
      return localStorage.getItem(soundPreferenceKey) === "1" ? "audible" : null;
    } catch {
      return null;
    }
  });
  return <AudiblePlayback.Provider value={audiblePlayback}>
    <Sound.Provider value={{mode: adEntry ? mode : "audible", choose}}>{children}</Sound.Provider>
  </AudiblePlayback.Provider>;
}

export function usePlaybackSound() {
  return {audiblePlayback: useContext(AudiblePlayback), muted: useContext(Sound).mode !== "audible"};
}

export function SoundChoice({onChange}: {onChange: (muted: boolean) => void}) {
  const {mode, choose} = useContext(Sound);
  if (mode !== null) return null;
  const dismiss = () => choose("muted");
  function allowSound() {
    onChange(false);
    choose("audible");
    try {
      localStorage.setItem(soundPreferenceKey, "1");
    } catch {
      // The current player still honors consent when storage is unavailable.
    }
  }
  return createPortal(
    <Sheet variant="confirmation" title={translate("Enable playback sound?")} close={dismiss}>
      <p>{translate("Allow sound for this and future visits on this browser?")}</p>
      <button type="button" onClick={dismiss}>{translate("Not now")}</button>
      <button type="button" className="primary" onClick={allowSound}>{translate("Enable sound")}</button>
    </Sheet>,
    document.body,
  );
}
