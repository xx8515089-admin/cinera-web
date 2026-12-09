"use client";
import TransientNotice from "./TransientNotice";
import { playbackCache } from "../lib/playbackCache";
import { translate } from "../lib/messages";
import { requestSignal } from "../lib/requestSignal";
import { attributionHeaders, requestAttribution, fillMissingChannel } from "../lib/attribution";
import { legalUrl, currentLanguage, languageOptions } from "../lib/language";
import FacebookLoginButton from "./FacebookLoginButton";
import GoogleLoginButton from "./GoogleLoginButton";
import { tokenFrom } from "../lib/sessionToken";
import StoreCoinArt from "./StoreCoinArt";
import FlutterIcon from "./FlutterIcon";
import { createPortal } from "react-dom";
import { prepareChatLogin } from "../lib/chat";
import Subscriptions from "./Subscriptions";
import AccountRecords, {FeedbackSheet} from "./AccountRecords";
import Achievements from "./Achievements";
import { useEffect, useRef, useState } from "react";
import {
  api,
  back,
  go,
  isMember,
  membershipExpiry,
  mediaUrl,
  link,
  records,
  Row,
  session,
  useData,
} from "../lib/client";
import { Cover, Empty, Head, Notice, Sheet } from "./UI";
import { usePagedRecords } from "./PagedRecords";
import { legacyCards } from "./Catalog";
import { setContentCollected } from "../lib/contentCollection";
import { readHistory } from "../lib/history";
function LoginField({name, children, ...input}: React.InputHTMLAttributes<HTMLInputElement> & {name:string}) {
  return <div className="loginField" data-filled={!!input.value}>
    <label htmlFor={"login-" + name}>{translate(name)}</label>
    <div><input {...input} id={"login-" + name} placeholder={translate(name)} required />{children}</div>
  </div>;
}
export function Login({ close, success = close }: { close: () => void; success?: () => void }) {
  const [step, set] = useState("email"),
    [email, emailSet] = useState(""),
    [pw, password] = useState(""),
    [code, codeSet] = useState(""),
    [busy, lock] = useState(false),
    [msg, say] = useState("");
  const [visible, reveal] = useState(false), [remaining, countdown] = useState(0);
  useEffect(() => {
    if (!remaining) return;
    const timer = setTimeout(() => countdown(n => Math.max(0,n - 1)), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);
  const [waitingForProvider, setWaitingForProvider] = useState(false);
  // Closing the Google account chooser can return focus without a credential callback.
  useEffect(() => {
    if (!waitingForProvider) return;
    const stopWaiting = () => setWaitingForProvider(false);
    const visible = () => { if (!document.hidden) stopWaiting(); };
    const timeout = window.setTimeout(stopWaiting, 60000);
    window.addEventListener("focus", stopWaiting);
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("focus", stopWaiting);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [waitingForProvider]);
  function startProvider() {
    say("");
    setWaitingForProvider(true);
  }
  function providerError(message: string) {
    setWaitingForProvider(false);
    say(message);
  }
  const loginRequest = useRef<AbortController | null>(null);
  useEffect(() => () => loginRequest.current?.abort(), []);
  async function socialLogin(provider: "google" | "facebook", credential: string) {
    setWaitingForProvider(false);
    if (busy || loginRequest.current) return;
    const request = new AbortController();
    loginRequest.current = request;
    lock(true);
    say("");
    try {
      const owner = session();
      const prepareId = await prepareChatLogin();
      const attribution = requestAttribution();
      const response = await fetch("/api/auth/" + provider, {
        method: "POST",
        headers: {"Content-Type": "application/json", ...attributionHeaders(attribution)},
        signal: requestSignal(20000, request.signal),
        body: JSON.stringify({
          credential, prepareId,
          language: currentLanguage(),
          ...attribution,
        }),
      });
      if (!response.headers.get("content-type")?.includes("application/json")) {
        throw Error("The sign-in service is unavailable. Please try again later.");
      }
      const result = await response.json();
      if (!response.ok || typeof result.token !== "string" || !result.token)
        throw Error(result.message || "Sign-in was not confirmed.");
      if (!request.signal.aborted && session() === owner) {
        fillMissingChannel(result.channelId);
        session(result.token);
        success();
      }
    } catch (error) {
      if (!request.signal.aborted) say((error as Error).message);
    } finally {
      loginRequest.current = null;
      if (!request.signal.aborted) lock(false);
    }
  }
  function previousStep() {
    if (busy) return;
    say(""); codeSet(""); reveal(false);
    if (step === "reset") set("login");
    else { set("email"); password(""); }
  }
  const canSubmit = !!email.trim() && (step === "email" || !!pw.trim()) && (step !== "reset" || !!code.trim());
  const label: Record<string, string> = {
    email: "Continue",
    new: "Sign Up",
    login: "Sign In",
    reset: "Reset & Sign In",
  };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setWaitingForProvider(false);
    if (busy) return;
    lock(true);
    say("");
    try {
      if (step === "email") {
        const r = await api("user/checkEmailExists", { email: email.trim() });
        set(
          +r.status !== 1
            ? "new"
            : +r.isBindPassword === 1
              ? "login"
              : +r.isThirdParty === 1
                ? "reset"
                : "new",
        );
        return;
      }
      if (step === "reset")
        await api("user/resetEmailPassword", {}, { email, password: pw, code });
      const prepareId = await prepareChatLogin();
      const r = await api(
        "user/register",
        {},
        {
          ...requestAttribution(),
          type: "email",
          accountId: email,
          email,
          password: pw,
          ...(prepareId ? { prepareId } : {}),
        },
      );
      const t = tokenFrom(r);
      if (!t) throw Error("Sign-in was not confirmed.");
      fillMissingChannel(r?.info?.channelId ?? r?.channelId);
      session(t);
      success();
    } catch (e) {
      say((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return createPortal(
    <Sheet variant="login" backAction={step !== "email" ? previousStep : undefined}
      title={translate({
          email: "Welcome",
          new: "Create Account",
          login: "Welcome Back",
          reset: "Reset Password",
        }[step] || "")}
      close={close}
    >
      <p>
        {translate({
            email: "Enter your email to continue",
            new: "Create a password to start watching",
            login: "Sign in to continue watching",
            reset: "Set a password to log in",
          }[step] ?? "")}
      </p>
      <form className="loginForm" onSubmit={submit}>
        <LoginField name="Email" type="email" autoComplete="email" disabled={step !== "email"}
          value={email} onChange={e => emailSet(e.target.value.trim())} />
        {step !== "email" && <LoginField name="Password" type={visible ? "text" : "password"}
          autoComplete={step === "login" ? "current-password" : "new-password"} value={pw} onChange={e => password(e.target.value)}>
          <button type="button" aria-label={visible ? translate("Hide password") : translate("Show password")} aria-pressed={visible} onClick={() => reveal(!visible)}>
            <FlutterIcon name={visible ? "visibility_rounded" : "visibility_off_rounded"} size={19} />
          </button>
        </LoginField>}
        {step === "login" && <button className="loginForgot" type="button" onClick={() => {say("");set("reset");}}>{translate("Forgot Password?")}</button>}
        {step === "reset" && <LoginField name="Verification Code" autoComplete="one-time-code" value={code} onChange={e => codeSet(e.target.value)}>
          <button type="button" disabled={busy || remaining > 0} onClick={async () => {
            lock(true);
            try { await api("user/sendVerifyCode", {}, {email}); countdown(60); say("Verification code sent"); }
            catch (e) { say((e as Error).message); }
            finally { lock(false); }
          }}>{remaining ? remaining + "s" : translate("Send")}</button>
        </LoginField>}
        <button className="primary" disabled={busy || !canSubmit}>{busy || waitingForProvider ? <span className="loginPending" role="status" aria-label={translate("Signing in")}><span className="spinner" /></span> : translate(label[step])}</button>
      </form>
      {msg && <TransientNotice message={msg} />}
      {step === "email" && <>
      <div className="loginDivider">{translate("or")}</div>
      <div className="loginSocial">
        <GoogleLoginButton disabled={busy} onStart={startProvider} onCredential={credential=>socialLogin("google", credential)} onError={providerError} />
        <FacebookLoginButton disabled={busy} onStart={startProvider} onCredential={credential=>socialLogin("facebook", credential)} onError={providerError} /></div></>}
      <p className="loginTerms">{translate("By continuing, you agree to our")} <a target="_blank" rel="noopener" href={legalUrl("terms_of_service")}>{translate("Terms of Service")}</a> {translate("and")} <a target="_blank" rel="noopener" href={legalUrl("privacy_policy")}>{translate("Privacy Policy")}</a></p>
    </Sheet>, document.body
  );
}
const menu = [
  ["account", "Account Management"],
  ["coins", "Coins Record"],
  ["orders", "Order Management"],
  ["subscriptions", "Subscription Management"],
  ["terms", "Terms Of Service"],
  ["feedback", "Feedback"],
  ["privacy", "Privacy Policy"],
  ["language", "Language"],
];
export const protectedPages = ["account", "coins", "orders", "subscriptions"];
export function Me({ info, login, loginThen }: { info: Row; login: () => void; loginThen:(path:string)=>void }) {
  const [confirm, set] = useState(false), [feedback,showFeedback] = useState(false);
  const avatar = mediaUrl(info.profile);
  const [failedAvatar, setFailedAvatar] = useState("");
  const member = isMember(info);
  const expiresAt = membershipExpiry(info);
  const until = expiresAt === undefined ? "" : new Date(expiresAt).toLocaleDateString(currentLanguage(), {month:"long",day:"numeric",year:"numeric"});
  return (
    <div className="me">
      <h3>{translate("Me")}</h3>
      <div className="profile">
        {session() ? (
          <>
            <div className="avatar" data-member={member}>
              {avatar && failedAvatar !== avatar
                ? <img src={avatar} alt="" onError={() => setFailedAvatar(avatar)}/>
                : (info.nickname || "User")[0].toUpperCase()}
            </div>
            <b className="meNickname">{info.nickname || translate("User")}</b>
            <button className="meCoinBalance" aria-label={translate("Recharge coins, balance") + " " + (info.balance ?? "—")} onClick={() => go("/store/coin")}>
              <StoreCoinArt size={22}/>
              <span>{info.balance ?? "—"}</span>
              <img src="/images/add.png" width="24" height="24" alt=""/>
            </button>
          </>
        ) : (
          <button className="primary" onClick={login}>
            {translate("Sign In")}
          </button>
        )}
      </div>
      <button className="member" onClick={() => go("/store/member")}>
        <img className="memberCrown" src="/images/ic_crown.png" alt="" />
        <h2>{translate("Unlimited Drama")}</h2>
        <p>
          {member
            ? (until ? translate("Member active until") + " " + until : translate("Member active"))
            : translate("Enjoy exclusive series, movies and more.")}
        </p>
        <b>{translate("JOIN NOW")}</b>
      </button>
      <div className="menu">
        {menu.map(([id, title]) => (
            <button
              key={id}
              onClick={() => {
                if (id === "feedback") showFeedback(true);
                else if (protectedPages.includes(id) && !session()) loginThen("/me/"+id);
                else go("/me/" + id);
              }}
            >
              {translate(title)}
              <img width="16" src="/images/arrow-right2.png" alt="" />
            </button>
          ))}
        {session() && <button className="meSignOut" onClick={() => set(true)}>{translate("Sign Out")}</button>}
      </div>
      {feedback && <FeedbackSheet info={info} close={()=>showFeedback(false)}/>}
      {confirm && (
        <Sheet variant="confirmation" title={translate("Sign Out")} close={() => set(false)}>
          <p>{translate("Are you sure you want to sign out?")}</p>
          <button onClick={() => set(false)}>{translate("Cancel")}</button>
          <button
            className="primary"
            onClick={() => {
              session("");
              set(false);
            }}
          >
            {translate("Sign Out")}
          </button>
        </Sheet>
      )}
    </div>
  );
}
function BindEmailSheet({close, bound}: {close: () => void; bound: (email: string) => void}) {
  const [email, setEmail] = useState(""), [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState(""), [remaining, setRemaining] = useState(0);
  const [pending, setPending] = useState<"send" | "bind" | null>(null);
  const [message, setMessage] = useState("");
  const [codeSentNotice, showCodeSentNotice] = useState(false);
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!codeSentNotice) return;
    notice.current?.showPopover?.();
    const timer = window.setTimeout(() => showCodeSentNotice(false), 2200);
    return () => window.clearTimeout(timer);
  }, [codeSentNotice]);
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const canBind = validEmail && email === sentTo && code.trim().length >= 4 && !pending;
  useEffect(() => {
    if (!remaining) return;
    const timer = window.setTimeout(() => setRemaining(remaining - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [remaining]);
  async function send() {
    if (!validEmail || pending || remaining) return;
    setPending("send"); setMessage("");
    try {
      await api("user/sendVerifyCode", {}, {email});
      setSentTo(email); setRemaining(60); showCodeSentNotice(true);
    } catch (e) { setMessage((e as Error).message); }
    finally { setPending(null); }
  }
  async function bind(e: React.FormEvent) {
    e.preventDefault();
    if (!canBind) return;
    setPending("bind"); setMessage("");
    try { await api("user/bindEmail", {}, {email, code:code.trim()}); bound(email); }
    catch (e) { setMessage((e as Error).message); }
    finally { setPending(null); }
  }
  return <Sheet title={translate("Bind Email")} variant="login" close={() => {if (!pending) close();}}>
    <p>{translate("Enter your email to bind to this account")}</p>
    <form className="loginForm bindEmailForm" onSubmit={bind}>
      <LoginField name="Email" type="email" autoComplete="email" value={email} disabled={!!pending}
        onChange={e => {setEmail(e.target.value.trim()); setCode(""); setSentTo(""); setMessage("");}} />
      <LoginField name="Verification Code" inputMode="numeric" autoComplete="one-time-code" value={code}
        onChange={e => setCode(e.target.value)} disabled={pending === "bind"}>
        <button type="button" onClick={send} disabled={!validEmail || !!pending || remaining > 0}>
          {remaining ? remaining + "s" : pending === "send" ? translate("Sending") : sentTo ? translate("Resend") : translate("Send")}
        </button>
      </LoginField>
      <button className="primary" disabled={!canBind}>{pending === "bind" ? translate("Binding...") : translate("Bind Email")}</button>
      {message && <TransientNotice message={message} />}
    </form>
    {codeSentNotice && <div className="codeSentNotice" role="status" popover="manual" ref={notice}>
      <FlutterIcon name="check_rounded" size={16} />{translate("Verification code sent")}
    </div>}
  </Sheet>;
}

export function ProfilePage({
  id,
  info,
  infoLoading,
  login,
}: {
  id: string;
  info: Row;
  infoLoading:boolean;
  login: () => void;
}) {
  const [binding, showBinding] = useState(false), [boundEmail,saveEmail] = useState(""),
    [msg, say] = useState(""),
    [busy, lock] = useState(false),
    [language, setLang] = useState(currentLanguage());
  const [deleting, confirmDelete] = useState(false);
  const path: Record<string, string> = {

    subscriptions: "payment/subscription/list",
  };
  const denied = protectedPages.includes(id) && !session();
  const r = useData((!denied && path[id]) || null, {
    page: "1",
    pageSize: "20",
  });
  if (id === "feedback") return <FeedbackSheet info={info} close={back}/>;
  if (id === "achievements") return <Achievements />;
  return (
    <>
      {(id === "subscriptions" || id === "orders") ? (
        <header className="bar accountListBar">
          <button aria-label={translate("Back")} onClick={back}><FlutterIcon name="arrow_back_ios_new_rounded" size={20} /></button>
          <strong>{id === "orders" ? translate("Order Management") : translate("Subscription Management")}</strong>
        </header>
      ) : <Head title={translate(menu.find((m) => m[0] === id)?.[1] || "")} />}
      {denied ? (
        <button className="primary" onClick={login}>
          {translate("Sign In")}
        </button>
      ) : (
        <>
          {["terms", "privacy"].includes(id) && (
            <iframe
              className="legal"
              title={id}
              src={legalUrl(id === "terms" ? "terms_of_service" : "privacy_policy")}
            />
          )}
          {id === "language" && (
            <div className="languageMenu">
              {languageOptions.map(([k, v, translation]) => (
                <button
                  key={k} aria-pressed={language === k}
                  onClick={() => {
                    if (language === k) return;
                    localStorage.setItem("language", k);
                    setLang(k);
                    dispatchEvent(new Event("languagechange"));
                  }}
                >
                  <span>{v}{translation && <small>{translate(translation)}</small>}</span>{language === k && <FlutterIcon name="check_rounded" size={18} />}
                </button>
              ))}
            </div>
          )}
          {id === "account" && <div className="accountGroup">
            <button disabled={infoLoading || !!(boundEmail || info.bindEmail)} onClick={() => {say("");showBinding(true);}}>{translate("Bind Email")} <span>{boundEmail || info.bindEmail || <FlutterIcon name="caretRight" size={16} />}</span></button>
            <button onClick={()=>confirmDelete(true)}>{translate("Delete Account")}</button>
          </div>}
          {binding && <BindEmailSheet close={() => showBinding(false)} bound={email => {
            saveEmail(email); showBinding(false); say("Email bound successfully");
          }} />}
          {id === "account" && (
            <>
              {deleting && (
                <Sheet variant="confirmation"
                  title={translate("Delete Account")}
                  close={() => {
                    if (!busy) confirmDelete(false);
                  }}
                >
                  <p>
                    {translate("This action is irreversible. All your data, including watch history, coins, and subscriptions will be permanently deleted.")}
                  </p>
                  <button onClick={() => confirmDelete(false)}>{translate("Cancel")}</button>
                  <button
                    disabled={busy}
                    onClick={async () => {
                      lock(true);
                      try {
                        await api("user/deleteAccount", {}, {});
                        session("");
                        go("/me");
                      } catch (e) {
                        say((e as Error).message);
                        confirmDelete(false);
                      } finally {
                        lock(false);
                      }
                    }}
                  >
                    {translate("Delete")}
                  </button>
                </Sheet>
              )}
            </>
          )}
          {id === "subscriptions" && <Subscriptions state={r} />}
          {(id === "orders" || id === "coins") && <AccountRecords coins={id === "coins"} info={info}/>}
        </>
      )}
      {!binding && msg && <TransientNotice message={msg} />}
    </>
  );
}
const libraryTabs = ["Collect", "History", "Like"];
export function MyList({ scope, login }: { scope: string; login: () => void }) {
  const [active, setActive] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const [editFooter, setEditFooter] = useState<HTMLDivElement | null>(null);
  const [collectionType, setCollectionType] = useState("2");
  return (
    <div className="library">
      <header className="libraryHeader">
        <h3>{translate("My List")}</h3>
        <div className="tabs">
          {libraryTabs.map((tab, i) => (
            <button
              key={tab}
              className={i === active ? "on" : ""}
              onClick={() =>
                track.current?.scrollTo({
                  left: track.current.clientWidth * i,
                  behavior: "smooth",
                })
              }
            >
              {translate(tab === "Collect" ? "Saved" : tab === "Like" ? "Liked" : tab)}
            </button>
          ))}
        </div>
      </header>
      <div
        className="libraryTrack"
        ref={track}
        onScroll={(e) =>
          setActive(
            Math.round(
              e.currentTarget.scrollLeft / e.currentTarget.clientWidth,
            ),
          )
        }
      >
        {libraryTabs.map((tab, i) => (
          <div className="libraryPanel" key={tab} aria-hidden={active !== i} inert={active !== i}>
          {tab === "Collect" && session() && <div className="tabs" aria-label={translate("Collection type")}>
            {["Short Dramas", "Audio Dramas", "Interactive Stories"].map((label, n) => {
              const type = String(n + 2);
              return <button key={type} className={collectionType === type ? "on" : ""}
                aria-pressed={collectionType === type} onClick={() => setCollectionType(type)}>{translate(label)}</button>;
            })}
          </div>}
          <LibraryPanel
            key={tab === "Collect" ? collectionType : tab}
            collectionType={tab === "Collect" ? collectionType : "2"}
            tab={tab}
            editFooter={editFooter}
            active={active === i}
            scope={scope}
            login={login}
          />
          </div>
        ))}
      </div>
      <div className="libraryFooter" ref={setEditFooter} />
    </div>
  );
}
function LibraryPanel({
  tab,
  collectionType,
  editFooter,
  active,
  scope,
  login,
}: {
  tab: string;
  collectionType: string;
  editFooter: HTMLDivElement | null;
  active: boolean;
  scope: string;
  login: () => void;
}) {

  const [editing, edit] = useState(false),
    [selected, choose] = useState<string[]>([]),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  const contentList = tab === "Collect" && collectionType !== "2";
  async function remove() {
    if (!selected.length || busy) return;
    lock(true);
    try {
      if (tab === "History") {
        playbackCache.setItem(
          "history:" + scope,
          JSON.stringify(
            readHistory(scope).filter(
              (i) => !selected.includes(i.itemType + ":" + i.itemKey),
            ),
          ),
        );
      } else if (contentList) {
        for (const key of selected) {
          await setContentCollected(collectionType, key.slice(key.indexOf(":") + 1), false);
          choose(previous => previous.filter(value => value !== key));
        }
      } else {
        await api(
          "skit/batchCancelCollectLike",
          {},
          {
            targetType: 1,
            actionType: tab === "Like" ? 2 : 1,
            ids: selected.map((k) => Number(k.split(":")[1])),
          },
        );
      }
      choose([]);
      edit(false);
      refresh();
    } catch (e) {
      fail((e as Error).message);
      refresh();
    } finally {
      lock(false);
    }
  }
  const path = contentList ? "skit/v2/myCollectList" : tab === "Like" ? "skit/myLikeList" : "skit/myCollectList";
  const {state:r, rows, loadMore, refresh} = usePagedRecords(active && session() && tab !== "History" ? path : null, contentList ? { itemType: collectionType } : {});
  const items: Row[] = tab === "History" ? readHistory(scope) : contentList ? rows : legacyCards(rows);
  return (
    <>
      <Notice state={r} />
      {!!items.length && (
        <>
          <div className="libraryTools">
            <span>
              {editing
                ? selected.length + " " + translate("Selected")
                : items.length + (contentList ? " " + translate("In The List") : " " + translate("Short Dramas In The List"))}
            </span>
            <button
              aria-label={editing ? translate("Done") : translate("Edit")}
              onClick={() => {
                edit(!editing);
                choose([]);
              }}
            >
              {editing ? (
                translate("Done")
              ) : (
                <img src="/images/edit.png" width="16" alt="" />
              )}
            </button>
          </div>
          <div className={tab === "History" ? "historyRows" : "libraryPosters"}>
            {items.map((i) => {
              const k = i.itemType + ":" + i.itemKey,
                checked = selected.includes(k),
                history = tab === "History",
                days = Math.floor((Date.now() - Number(i.viewedAt)) / 86400000),
                percent = Math.max(
                  0,
                  Math.min(100, Math.floor(Number(i.progress || 0) * 100)),
                );
              return (
                <button
                  key={k}
                  disabled={busy || (!editing && contentList && i.available === false)}
                  aria-label={i.title}
                  aria-pressed={editing ? checked : undefined}
                  onClick={() => {
                    if (editing) {
                      choose(
                        checked
                          ? selected.filter((x) => x !== k)
                          : [...selected, k],
                      );
                    } else {
                      go(
                        link(i) +
                          (history && [2, 3, 4].includes(+i.itemType)
                            ? "/watch/" + (i.episode || 0)
                            : ""),
                      );
                    }
                  }}
                >
                  {editing && (
                    <span className="libraryCheck">{checked && <FlutterIcon name="check_rounded" size={16} />}</span>
                  )}
                  <Cover src={i.cover} />
                  {history && (
                    <span className="historyInfo">
                      <b>{i.title}</b>
                      {i.genre && <small>{i.genre}</small>}
                      <small>
                        {+i.itemType !== 4 && percent + "% · "}
                        {i.episodeName ||
                          (i.episode != null ? translate("Episode") + " " + (Number(i.episode) + 1) : "")}
                      </small>
                      {+i.itemType !== 4 && <progress max="100" value={percent} />}
                      {i.viewedAt && (
                        <small>
                          {days === 0
                            ? translate("Viewed Today")
                            : days === 1
                              ? translate("Viewed Yesterday")
                              : translate("Viewed") + " " + days + " " + translate("Days Ago")}
                        </small>
                      )}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {loadMore}
          {editing && active && editFooter && createPortal(
            <div className="libraryEditBar">
              <button type="button" aria-pressed={selected.length === items.length} disabled={busy}
                onClick={() => choose(selected.length === items.length ? [] : items.map(i=>i.itemType + ":" + i.itemKey))}>
                <span aria-hidden="true">{selected.length === items.length && <FlutterIcon name="check_rounded" size={14}/>}</span>{translate("Select All")}
              </button>
              <button className="libraryRemove" disabled={busy || !selected.length} onClick={remove}>
                {busy ? <span className="deleteSpinner" aria-hidden="true" /> : <FlutterIcon name="delete_outline_rounded" size={16} />}
                {busy ? translate("Deleting...") : selected.length ? translate("Delete") + " (" + selected.length + ")" : translate("Delete")}
              </button>
            </div>, editFooter
          )}
          {error && <TransientNotice message={error} />}
        </>
      )}
      {!items.length && !r.loading && !r.error && (
        <div className="libraryEmpty">
          <img src="/images/empty.png" width="54" height="52" alt="" />
          <strong>
            {!session() && tab !== "History"
              ? translate("Sign in to view your list")
              : translate(tab === "History" ? "No watch history yet" : tab === "Like" ? "No liked shows yet" : "No saved series")}
          </strong>
          <span>
            {!session() && tab !== "History"
              ? translate("Your saved and liked shows will appear here.")
              : translate(tab === "History" ? "Shows you watch will appear here." : tab === "Like" ? "Shows you like will appear here." : "Shows you save will appear here.")}
          </span>
          <button
            onClick={
              !session() && tab !== "History" ? login : () => go("/discover")
            }
          >
            {!session() && tab !== "History" ? translate("Sign In") : translate("Browse shows")}
          </button>
        </div>
      )}
    </>
  );
}
