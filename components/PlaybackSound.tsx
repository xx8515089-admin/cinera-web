"use client";
import { createContext, useContext, useState, type ReactNode } from "react";

import { createPortal } from "react-dom";
import { Sheet } from "./UI";

type SoundMode = "muted" | "audible";
const Sound = createContext<{mode: SoundMode | null; choose: (mode: SoundMode) => void}>({
  mode: null, choose: () => {},
});

export function PlaybackSound({children}: {children: ReactNode}) {
  const [mode, choose] = useState<SoundMode | null>(null);
  return <Sound.Provider value={{mode, choose}}>{children}</Sound.Provider>;
}

export function usePlaybackSound() {
  return {muted: useContext(Sound).mode !== "audible"};
}

export function SoundChoice({onChange}: {onChange: (muted: boolean) => void}) {
  const {mode, choose} = useContext(Sound);
  function select(next: SoundMode) {
    onChange(next === "muted");
    choose(next);
  }
  if (mode === null) {
    return createPortal(
      <Sheet title="Enable playback sound?" close={() => choose("muted")}>
        <p className="soundPromptText">Playback starts muted. Allow sound for this player?</p>
        <button type="button" className="primary" onClick={() => select("audible")}>Enable sound</button>
      </Sheet>,
      document.body,
    );
  }
  return <button type="button" className="playbackSoundToggle" onClick={event => {
    event.stopPropagation();
    select(mode === "muted" ? "audible" : "muted");
  }}>{mode === "muted" ? "Turn sound on" : "Mute sound"}</button>;
}
