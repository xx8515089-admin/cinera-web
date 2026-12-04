"use client";
import { translate } from "../lib/messages";
import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { facebookAppId, facebookVersion } from "../lib/facebookConfig";

type FacebookSDK = {
  init(config: {appId: string; version: string; xfbml: boolean}): void;
  login(callback: (result: {authResponse?: {accessToken: string}}) => void, config: {scope: string}): void;
};
let initialized: FacebookSDK | undefined;

export default function FacebookLoginButton({disabled, onStart, onCredential, onError}: {
  disabled: boolean; onStart: () => void; onCredential: (credential: string) => void; onError: (message: string) => void;
}) {
  const [failed, setFailed] = useState(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  function login() {
    if (!window.isSecureContext) return onError("Open https://web.cinerapro.com to sign in with Facebook.");
    const fb = (window as Window & {FB?: FacebookSDK}).FB;
    if (!fb) return onError(failed ? "Facebook sign-in could not load. Please refresh and try again." : "Facebook sign-in is loading. Please try again shortly.");
    try {
      if (initialized !== fb) {
        fb.init({appId:facebookAppId, version:facebookVersion, xfbml:false});
        initialized = fb;
      }
      onStart();
      fb.login(result => {
        if (!mounted.current) return;
        const token = result.authResponse?.accessToken;
        if (token) onCredential(token);
        else onError("Facebook sign-in was not completed.");
      }, {scope:"public_profile,email"});
    } catch { onError("Facebook sign-in is unavailable. Please try again."); }
  }
  return <>
    <Script src="https://connect.facebook.net/en_US/sdk.js" onError={()=>setFailed(true)} />
    <button type="button" aria-label={translate("Continue with Facebook")} disabled={disabled} onClick={login}>
      <img src="/images/facebook.png" width="24" height="24" alt="" />
    </button>
  </>;
}
