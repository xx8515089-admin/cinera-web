"use client";
import { translate } from "../lib/messages";
import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { googleClientId } from "../lib/googleClientId";

type Identity = {
  initialize(options: { client_id: string; callback(result: {credential?: string}): void }): void;
  renderButton(target: HTMLElement, options: Record<string, string | (() => void)>): void;
};

export default function GoogleLoginButton({ disabled, onStart, onCredential, onError }: {
  disabled: boolean; onStart: () => void; onCredential: (credential: string) => void; onError: (message: string) => void;
}) {
  const target = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [failed, setFailed] = useState(false);
  const handlers = useRef({disabled, onStart, onCredential, onError});
  useEffect(() => { handlers.current = {disabled, onStart, onCredential, onError}; }, [disabled, onStart, onCredential, onError]);
  useEffect(() => {
    const id = (window as Window & {google?: {accounts?: {id?: Identity}}}).google?.accounts?.id;
    const container = target.current;
    if (!ready || !container || !id || !window.isSecureContext) return;
    let active = true;
    id.initialize({client_id: googleClientId, callback: result => {
      if (!active || handlers.current.disabled) return;
      if (result.credential) handlers.current.onCredential(result.credential);
      else handlers.current.onError("Google did not return a sign-in credential.");
    }});
    id.renderButton(container, {type:"icon", theme:"outline_dark", size:"large", shape:"circle",
      click_listener: () => { if (active && !handlers.current.disabled) handlers.current.onStart(); }});
    setRendered(true);
    return () => { active = false; container.replaceChildren(); };
  }, [ready]);
  return <>
    <Script src="https://accounts.google.com/gsi/client" onReady={()=>setReady(true)} onError={()=>setFailed(true)} />
    <div className="googleLoginSlot">
      <div className="googleLoginControl" ref={target} inert={disabled || !rendered} style={{visibility:rendered ? "visible" : "hidden"}} />
    {!rendered && <button aria-label={translate("Continue with Google")} type="button" disabled={disabled} onClick={()=>
      onError(!window.isSecureContext ? "Open https://web.cinerapro.com to sign in with Google." :
        failed ? "Google sign-in could not load. Refresh the page and try again." : "Google sign-in is loading. Please try again shortly.")}>
      <img src="/images/google.png" width="24" height="24" alt="" />
    </button>}
    </div>
  </>;
}
