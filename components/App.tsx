"use client";
import TransientNotice from "./TransientNotice";
import { playbackCache, preparePlaybackCache } from "../lib/playbackCache";
import { translate } from "../lib/messages";
import { captureAttribution, isAdPlaybackEntry } from "../lib/attribution";
import { currentLanguage } from "../lib/language";
import { usePathname } from "next/navigation";
import { accountScope } from "../lib/transport";
import { readHistory } from "../lib/history";
import { PlaybackSound } from "./PlaybackSound";
import VideoPager from "./VideoPager";
import FlutterIcon from "./FlutterIcon";
import Characters from "./Characters";
import { useEffect, useMemo, useRef, useState } from "react";
import { go, itemTypeForDetailRoute, link, mediaUrl, records, Row, session, useData } from "../lib/client";
import { Catalog, Interests, Search } from "./Catalog";
import PaymentSkeleton from "./PaymentSkeleton";
import Store from "./Store";
import { Login, Me, MyList, ProfilePage } from "./Account";
import { type CoinStoreRenderer, Detail, EpisodePlayer } from "./Playback";
import { Cover, Empty, Head, Nav, Notice, Spinner } from "./UI";
function Feed({
  coinStore,
  info,
  login,
  scope,
}: {
  coinStore: CoinStoreRenderer;
  info: Row;
  login: (action?: () => Promise<void>, cancel?: () => void) => void;
  scope: string;
}) {
  const req = useData("skit/show"),
    [tab, select] = useState<number>(() => history.state?.feedTab ?? 0),
    [index, set] = useState<number>(() => history.state?.feedIndex ?? 0);
  const tabs = records(
    req.data?.tabs ??
      req.data?.tab ??
      req.data?.showTabs ??
      req.data?.chosenTabs ??
      req.data?.list,
  ).filter((t) => +(t.status ?? 1) === 1);
  const t = tabs[tab],
    eps = records(
      t?.dramas ??
        t?.dramaList ??
        t?.skitEpisodes ??
        t?.skitEpisodeList ??
        t?.episodes ??
        t?.items ??
        t?.list,
    );
  useEffect(() => {
    if (!tabs.length) return;
    if (tab >= tabs.length) { select(0); set(0); }
    else if (index >= eps.length) set(Math.max(0, eps.length - 1));
  }, [tab, index, tabs.length, eps.length]);
  const tabPositions = useRef<Record<string, number>>(history.state?.feedPositions ?? {});
  const tabKey = (i: number) => String(tabs[i]?.id ?? tabs[i]?.tabName ?? i);
  useEffect(() => {
    if (!eps[index]) return;
    tabPositions.current[tabKey(tab)] = index;
    history.replaceState({...history.state, feedTab:tab, feedIndex:index, feedPositions:{...tabPositions.current}}, "");
  }, [tab, index, req.data]);
  function selectCategory(i: number) {
    if (i === tab || !tabs[i]) return;
    select(i);
    set(tabPositions.current[tabKey(i)] ?? 0);
  }
  const swipe = useRef<{x:number; y:number; time:number} | null>(null);
  const e = eps[index];
  const move = (n: number) => set(Math.min(Math.max(n, 0), eps.length - 1));
  return (
    <div className="feed" onTouchStart={event=>{
      const touch = event.touches[0];
      swipe.current = event.touches.length === 1 && !(event.target as Element).closest("button,input,dialog,.feedHeader")
        ? {x:touch.clientX, y:touch.clientY, time:performance.now()} : null;
    }} onTouchCancel={()=>{swipe.current=null;}} onTouchEnd={event=>{
      const start = swipe.current;
      swipe.current = null;
      if (!start || event.currentTarget.querySelector(".videoStage[data-fast-forward],dialog[open]")) return;
      const touch = event.changedTouches[0], dx = touch.clientX - start.x;
      const speed = Math.abs(dx) / Math.max(1,performance.now()-start.time);
      if (Math.abs(dx) > Math.abs(touch.clientY-start.y)*1.5 && (Math.abs(dx)>=56 || (Math.abs(dx)>16 && speed>=.65)))
        selectCategory(tab + (dx<0 ? 1 : -1));
    }}>
      {tabs.length > 0 && <header className="feedHeader">
        <div className="feedHeading">
          <h1>{translate("For you")}</h1>
          <button aria-label={translate("Search")} onClick={() => {
            history.replaceState({...history.state, feedTab:tab, feedIndex:index}, "");
            go("/search");
          }}>
            <img width="24" height="24" src="/images/search.png" alt="" />
          </button>
        </div>
        <div className="feedTabs" role="group" aria-label={translate("For you categories")}>
        {tabs.map((v, i) => (
          <button
            key={i}
            aria-pressed={tab === i}
            onClick={() => selectCategory(i)}
          >
            {v.tabName || v.name || v.title}
          </button>
        ))}
        </div>
      </header>}
      <Notice state={req} />
      {e ? (
        <VideoPager key={tab} index={index} count={eps.length} select={move} page={i => {
          const item = eps[i];
          const work = String(item.skitId ?? item.seriesId ?? item.id);
          const title = item.skitName || item.seriesName || item.title;
          const genreList = item.skitGenres ?? item.genres;
          const genres = Array.isArray(genreList) ? genreList.map(g=>typeof g === "string" ? g : g?.genre || g?.name).filter(Boolean) : [];
          const description = item.skitDescription ?? item.description ?? item.workIntroduction;
          return <EpisodePlayer coinStore={coinStore} active={i === index}
            detail={{itemType:2, itemKey:work, title, cover:item.cover, genres}}
            episode={item} info={info} login={login} scope={scope}
            index={Math.max(0, Number(item.episodeNumber ?? item.episodeNo ?? item.number ?? 1)-1)}
            feedFooter={<div className="feedTitle"><b>{title}</b>
              {genres.length > 0 && <small>{genres.join(" / ")}</small>}
              {description && <p>{description}</p>}
              <button onClick={()=>go(link({itemType:2, itemKey:work}))}>{translate("Watch now")}</button></div>}
            next={() => move(i + 1)} />;
        }} />
      ) : (
        !req.loading && !req.error && <Empty>{translate("No episodes available")}</Empty>
      )}
    </div>
  );
}
function Shell({
  language,
  adPlaybackEntry,
  path,
  login,
  scope,
  onStartupError,
  loginThen,
  stage,
  setStage,
}: {
  language: ReturnType<typeof currentLanguage>;
  adPlaybackEntry: boolean;
  stage: string;
  setStage: (stage: string) => void;
  path: string[];
  loginThen:(path:string)=>void;
  onStartupError: (message: string) => void;
  login: (action?: () => Promise<void>, cancel?: () => void) => void;
  scope: string;
}) {
  const channelId = localStorage.getItem("channelId")?.trim() || "";
  const cacheKey = JSON.stringify(["home-init-v1", scope, language, channelId]);
  const cached = useMemo(() => {
    try {
      const value = JSON.parse(playbackCache.getItem(cacheKey) || "null");
      return records(value?.init).length ? value : undefined;
    } catch {
      return undefined;
    }
  }, [cacheKey]);
  const [page = "discover", a, b, , ep] = path,
    nav = ["discover", "play", "for-you", "my-list", "me"].includes(page) && !a;
  const detailType = page === "detail" ? itemTypeForDetailRoute(a) : undefined;
  // Refresh on entry to a work's player, without refetching for every episode or branch.
  const playerKey = ep !== undefined && (detailType === "2" || detailType === "4")
    ? [detailType, b].join("/") : page === "for-you" ? page : "";
  const user = useData(scope === "guest" ? null : "user/info", {language}, JSON.stringify([scope, playerKey]));
  // A wallet refresh temporarily clears useData.data. Keep the active story's
  // membership key stable until the same account returns its updated profile.
  const [lastProfile, setLastProfile] = useState<{scope: string; info: Row}>();
  useEffect(() => {
    if (user.data) setLastProfile({scope, info: user.data});
  }, [scope, user.data]);
  const profile = user.data ?? (lastProfile?.scope === scope ? lastProfile.info : undefined);
  const info = profile ?? {};
  const [profileChecked, setProfileChecked] = useState(false);
  useEffect(() => {
    if (user.data || user.error) setProfileChecked(true);
  }, [user.data, user.error]);
  const waitingForChannel = scope !== "guest" && !channelId && !profileChecked;
  const fresh = useData(waitingForChannel ? null : "skit/v2/init", channelId ? {language, channelId} : {language});
  useEffect(() => {
    window.addEventListener("walletchange", user.retry);
    return () => window.removeEventListener("walletchange", user.retry);
  }, [user.retry]);
  const valid = records(fresh.data?.init).length > 0;
  const data = valid ? fresh.data : cached;
  const hasChannel = !!channelId;
  const configuredStyle = data?.mobile?.paymentPageType ?? 0;
  const validStyle = Number.isInteger(configuredStyle) && configuredStyle >= 0 && configuredStyle <= 3;
  const home = data ? { ...fresh, data, loading: false, error: undefined } : fresh;
  useEffect(() => {
    if (!valid) return;
    try {
      playbackCache.setItem(cacheKey, JSON.stringify(fresh.data));
    } catch {
      // A full storage quota should not block this visit.
    }
  }, [valid, cacheKey, fresh.data]);
  const retryHome = fresh.retry;
  useEffect(() => {
    if (fresh.loading || data) return;
    const timer = setTimeout(retryHome, 3000);
    return () => clearTimeout(timer);
  }, [fresh.loading, data, retryHome]);
  useEffect(() => {
    if (stage !== "initial" || waitingForChannel) return;
    try {
      const first = !localStorage.getItem("launched");
      const deepLink = location.pathname.split("/").filter(Boolean).join("/");
      const showInterests = first && (!deepLink || deepLink === "discover") && !hasChannel;
      if (showInterests && !data) return;
      if (first) localStorage.setItem("launched", "1");
      setStage(showInterests ? "interests" : "ready");
    } catch {
      onStartupError("Allow site storage in your browser, then retry.");
    }
  }, [stage, data, hasChannel, waitingForChannel, setStage, onStartupError, path]);
  const history =
    stage === "ready" && page === "discover"
      ? readHistory(scope)[0]
      : undefined;
  if (waitingForChannel) return <Spinner/>;
  if (stage === "initial" && page === "discover" && !hasChannel && !localStorage.getItem("launched"))
    return <><button className="startupSearch" aria-label={translate("Search")} onClick={() => go("/search")}><img src="/images/search.png" alt="" width="24" height="24"/></button>{fresh.error && !data ? <Notice state={fresh}/> : <Spinner/>}</>;
  if (stage === "interests")
    return (
      <Interests
        genres={records(home.data?.genre)}
        done={() => setStage("ready")}
      />
    );
  function renderStore(type: string, beforeCheckout?: () => void, onBack?: () => void) {
    if (type !== "sparks" && hasChannel && (!data || !validStyle))
      return <>{onBack && <Head title="" onBack={onBack}/>} {fresh.loading ? <div className="rechargeContent"><PaymentSkeleton kind={type === "coin" ? "coin" : "member"} styleId={1}/></div>
        : <Notice state={{error:"Unable to load payment options.", retry:fresh.retry}} />}</>;
    return <Store scope={scope} key={JSON.stringify([type,scope])} type={type} styleId={hasChannel ? configuredStyle : 4}
      requireUnlockedCoins={detailType === "3" && type === "coin"}
      manageSubscriptions={() => session() ? go("/me/subscriptions") : loginThen("/me/subscriptions")}
      login={login} info={info} beforeCheckout={beforeCheckout} onBack={onBack}/>;
  }
  const needsPlaybackAccount = scope !== "guest" && (page === "for-you" || (detailType === "2"));
  const documentScroll = (nav && (page === "discover" || page === "me" || page === "my-list")) ||
    page === "search" || page === "store" || detailType === "3" || (page === "detail" && a === "0");
  return (
    <>
      <main
        data-page={page}
        data-document-scroll={documentScroll || undefined}
        key={language + ":" + (detailType === "4" ? [scope, page, a, b].join("/") : detailType === "2" && ep !== undefined ? [scope, page, a, b, "watch"].join("/") : path.join("/"))}
        className={nav ? "withNav" : ""}
      >
        <PlaybackSound adEntry={adPlaybackEntry}>
        {needsPlaybackAccount && !profile && (user.loading || user.error) ? (
          <Notice state={user} />
        ) : ["discover", "play", "more"].includes(page) ? (
          <Catalog
            scope={scope}
            home={home}
            login={login}
            play={page === "play"}
            more={page === "more" ? a : undefined}
          />
        ) : page === "search" ? (
          <Search genres={records(home.data?.genre)} />
        ) : page === "characters" ? (
          <Characters key={JSON.stringify([scope,a,b])} work={a} scope={scope} character={b} loginThen={loginThen}/>
        ) : page === "detail" && a === "0" ? (
          renderStore("member")
        ) : detailType && b ? (
          <Detail
            type={detailType}
            id={b}
            info={info}
            login={login}
            scope={scope}
            coinStore={(beforeCheckout, close) => renderStore("coin", beforeCheckout, close)}
            episode={ep}
          />
        ) : page === "me" ? (
          a ? (
            <ProfilePage id={a} info={info} infoLoading={user.loading} login={login} />
          ) : (
            <Me info={info} login={login} loginThen={loginThen} />
          )
        ) : page === "store" ? (
          renderStore(a)
        ) : page === "my-list" ? (
          <MyList scope={scope} login={login} />
        ) : page === "for-you" ? (
          <Feed coinStore={(before, close) => renderStore("coin", before, close)} info={info} login={login} scope={scope} />
        ) : (
          <Empty>
            {translate("Page unavailable")}{" "}
            <button onClick={() => go("/discover")}>{translate("Discover")}</button>
          </Empty>
        )}
        </PlaybackSound>
      </main>
      {history && <ContinuePlaying key={scope + ":" + history.viewedAt} entry={history} scope={scope} />}
      {nav && <Nav active={page} />}
    </>
  );
}
function ContinuePlaying({ entry, scope }: { entry: Row; scope: string }) {
  const dismissKey = "resume-dismissed:" + scope;
  const [dismissed, dismiss] = useState(() => localStorage.getItem(dismissKey) === String(entry.viewedAt));
  const [collapsed, collapse] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => collapse(true), 3000);
    return () => clearTimeout(timer);
  }, []);
  if (dismissed) return null;
  const episode = Number(entry.episode || 0);
  const progress = Math.max(0, Math.min(1, Number(entry.progress) || 0));
  const interactive = Number(entry.itemType) === 4;
  const subtitle = interactive ? translate(entry.episodeName || "Continue story") : entry.episode != null && Number.isSafeInteger(episode) && episode >= 0 ? translate("Continuing From Episode {number}").replace("{number}", String(episode + 1)) : translate("Continue Playing");
  const resume = () => go(link(entry) + "/watch/" + episode);
  function close() {
    localStorage.setItem(dismissKey, String(entry.viewedAt));
    dismiss(true);
  }
  const label = `${translate("Continue Playing")} ${entry.title}, ${subtitle}`;
  if (collapsed && Number(entry.itemType) === 3) {
    return <div className="resume audioMini">
      <button className="audioMiniCard" aria-label={label} onClick={resume}>
        <span className="audioMiniDisc">
          <FlutterIcon name="headphones_rounded" size={36}/>
          {mediaUrl(entry.cover) && <img src={mediaUrl(entry.cover)} alt="" onError={e => { e.currentTarget.hidden = true; }}/>}
          <svg className="audioMiniProgress" viewBox="0 0 84 84" aria-hidden="true">
            <circle cx="42" cy="42" r="41" fill="none" stroke="#ffffff1f" strokeWidth="2"/>
            <circle cx="42" cy="42" r="41" fill="none" stroke="#ffffffb3" strokeWidth="2"
              pathLength="1" strokeDasharray={`${progress} 1`} transform="rotate(-90 42 42)"/>
          </svg>
          <span className="audioMiniPlay"><FlutterIcon name="play_arrow_rounded" size={23}/></span>
        </span>
      </button>
      <button className="audioMiniClose" aria-label={translate("Dismiss continue playing")} onClick={close}><FlutterIcon name="close_rounded" size={14}/></button>
      <button className="audioMiniOpen" aria-label={translate("Details")} onClick={() => go(link(entry))}><FlutterIcon name="open_in_full_rounded" size={13}/></button>
    </div>;
  }
  return <div className="resume" data-collapsed={collapsed}>
    <button className="resumeCard" aria-label={label} onClick={resume}>
      {!interactive && <span className="resumeTrack"><i style={{ width: progress * 100 + "%" }} /></span>}
      <Cover src={entry.cover} />
      <span className="resumeInfo"><strong>{entry.title}</strong><small>{subtitle}</small></span>
      <img className="resumePlay" src="/images/PlayCircle2.png" alt="" />
    </button>
    {collapsed && <button className="resumeDismiss" aria-label={translate("Dismiss continue playing")} onClick={close}><img src="/images/close.png" width="14" height="14" alt="" /></button>}
  </div>;
}
export default function App() {
  const route = usePathname();
  const [uiLanguage, setUiLanguage] = useState<ReturnType<typeof currentLanguage>>("en");
  const [adEntryPath, setAdEntryPath] = useState<string | null>(null);
  const cancelSignIn = useRef<(() => void) | undefined>(undefined);
  const afterSignIn = useRef<(() => Promise<void>) | undefined>(undefined);
  const [actionError, setActionError] = useState("");
  const [mounted, init] = useState(false),
    [stage, setStage] = useState("initial"),
    [startupError, setStartupError] = useState(""),
    [auth, setAuth] = useState(false),
    [afterLogin, setAfterLogin] = useState(""),
    [revision, bump] = useState(0),
    [scope, setScope] = useState("guest");
  useEffect(() => {
    const root = document.documentElement;
    const onPointerDown = () => { root.dataset.pointerFocus = "true"; };
    const onKeyDown = () => { delete root.dataset.pointerFocus; };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      delete root.dataset.pointerFocus;
    };
  }, []);
  useEffect(() => {
    let generation = 0;
    let hadSession: boolean;
    try {
      hadSession = !!session();
      localStorage.getItem("launched");
    } catch {
      setStartupError("Allow site storage in your browser, then retry.");
      return;
    }
    const account = async (event?: Event) => {
      const n = ++generation;
      let scope: string;
      try {
        [scope] = await Promise.all([accountScope(session()), preparePlaybackCache()]);
      } catch (error) {
        if (generation === n) {
          setStartupError(error instanceof Error ? error.message : "Could not start your session.");
        }
        return;
      }
      if (generation !== n) return;
      setScope(scope);
      setStartupError("");
      setAuth(hadSession && scope === "guest" && (location.pathname === "/store/sparks" ||
        ((event as CustomEvent | undefined)?.detail?.expired && /^\/detail\/[23]\//.test(location.pathname))));
      hadSession = scope !== "guest";
      bump((v) => v + 1);
      init(true);
    };
    const migrateLegacyLink = () => {
      if (location.pathname !== "/" || !location.hash.startsWith("#/")) return;
      const url = new URL(location.hash.slice(1), location.origin);
      if (url.origin !== location.origin) return;
      const query = new URLSearchParams(location.search);
      url.searchParams.forEach((value, key) => query.set(key, value));
      url.search = query.toString();
      location.replace(url.href);
    };
    let language = currentLanguage();
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    setUiLanguage(language);
    const lang = () => {
      const next = currentLanguage();
      if (next === language) return;
      language = next;
      document.documentElement.lang = next;
      document.documentElement.dir = next === "ar" ? "rtl" : "ltr";
      setUiLanguage(next);
    };
    const stored = (e: StorageEvent) => {
      if (e.key === "language" || e.key === null) lang();
      if (e.key === "auth_token" || e.key === null) void account();
    };
    try {
      const entry = new URL(location.href);
      if (isAdPlaybackEntry(entry)) setAdEntryPath(entry.pathname);
      captureAttribution(entry.searchParams);
      migrateLegacyLink();
    } catch {
      setStartupError("Browser privacy settings prevented startup. Open this page in your browser and retry.");
      return;
    }
    void account();
    addEventListener("hashchange", migrateLegacyLink);
    addEventListener("account", account);
    addEventListener("storage", stored);
    addEventListener("languagechange", lang);
    return () => {
      generation++;
      removeEventListener("hashchange", migrateLegacyLink);
      removeEventListener("account", account);
      removeEventListener("storage", stored);
      removeEventListener("languagechange", lang);
    };
  }, []);
  useEffect(() => { setAuth(false); cancelSignIn.current?.(); cancelSignIn.current = undefined; afterSignIn.current = undefined; setActionError(""); }, [route]);
  useEffect(() => {
    if (adEntryPath && route !== adEntryPath) setAdEntryPath(null);
  }, [adEntryPath, route]);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function show() {
      clearTimeout(timer);
      setNotice(translate("Feedback submitted."));
      timer = setTimeout(() => setNotice(""), 3500);
    }
    window.addEventListener("feedback-submitted", show);
    return () => { clearTimeout(timer); window.removeEventListener("feedback-submitted", show); };
  }, []);
  const guestOrders = mounted && scope === "guest" && /^\/me\/orders\/?$/.test(route) && !session();
  return (
    <div className="device">
      {startupError ? (
        <Empty><TransientNotice message={startupError} /> <button onClick={() => location.reload()}>{translate("Retry")}</button></Empty>
      ) : mounted ? (
        <Shell
          language={uiLanguage}
          adPlaybackEntry={adEntryPath !== null && route === adEntryPath}
          stage={stage}
          setStage={setStage}
          onStartupError={setStartupError}
          key={revision}
          path={guestOrders ? ["me"] : route.split("/").filter(Boolean)}
          scope={scope}
          loginThen={path=>{cancelSignIn.current = undefined;afterSignIn.current = undefined;setAfterLogin(path);setAuth(true);}}
          login={(action, cancel)=>{
            cancelSignIn.current = cancel;
            afterSignIn.current = typeof action === "function" ? action : undefined;
            setActionError(""); setAfterLogin(""); setAuth(true);
          }}
        />
      ) : <Spinner/>}
      {notice && <div className="toast feedbackNotice" role="status">{notice}</div>}
      {actionError && <button className="toast" role="alert" onClick={() => setActionError("")}>{actionError}</button>}
      {(auth || guestOrders) && <Login close={() => {
        setAuth(false);
        cancelSignIn.current?.();
        cancelSignIn.current = undefined;
        afterSignIn.current = undefined;
        if (guestOrders) go("/me", true);
      }} success={() => {
        setAuth(false);
        cancelSignIn.current = undefined;
        const action = afterSignIn.current;
        afterSignIn.current = undefined;
        if (action) void action().catch(error => setActionError(error.message));
        if (!guestOrders && afterLogin) go(afterLogin);
      }} />}
    </div>
  );
}
