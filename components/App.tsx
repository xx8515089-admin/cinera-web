"use client";
import FlutterIcon from "./FlutterIcon";
import { usePathname } from "next/navigation";
import { accountScope } from "../lib/transport";
import { readHistory } from "../lib/history";
import VideoPager from "./VideoPager";
import Characters from "./Characters";
import { useEffect, useMemo, useState } from "react";
import { go, link, records, Row, session, useData } from "../lib/client";
import { Catalog, Interests, Search } from "./Catalog";
import Store from "./Store";
import { Login, Me, MyList, ProfilePage } from "./Account";
import { Detail, EpisodePlayer } from "./Playback";
import { Cover, Empty, Nav, Notice } from "./UI";
function Feed({
  info,
  login,
  scope,
}: {
  info: Row;
  login: () => void;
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
  const e = eps[index];
  const move = (n: number) => set(Math.min(Math.max(n, 0), eps.length - 1));
  return (
    <div className="feed">
      {tabs.length > 0 && <header className="feedHeader">
        <div className="feedHeading">
          <h1>For you</h1>
          <button aria-label="Search" onClick={() => {
            history.replaceState({...history.state, feedTab:tab, feedIndex:index}, "");
            go("/search");
          }}>
            <img width="24" height="24" src="/images/search.png" alt="" />
          </button>
        </div>
        <div className="feedTabs" role="group" aria-label="For you categories">
        {tabs.map((v, i) => (
          <button
            key={i}
            aria-pressed={tab === i}
            onClick={() => {
              if (i === tab) return;
              select(i);
              set(0);
            }}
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
          return <>
            <EpisodePlayer active={i === index}
              detail={{ itemType: 2, itemKey: String(item.skitId ?? item.seriesId ?? item.id),
                title: item.skitName ?? item.title, cover: item.cover }}
              episode={item} info={info} login={login} scope={scope} index={i}
              next={() => move(i + 1)} />
            <div className="feedTitle">
              <b>{item.skitName || item.title}</b>
              <button onClick={() => go("/detail/2/" + (item.skitId ?? item.seriesId ?? item.id))}>Episodes <FlutterIcon name="caretRight" size={14} /></button>
            </div>
          </>;
        }} />
      ) : (
        !req.loading && !req.error && <Empty>No episodes available</Empty>
      )}
    </div>
  );
}
function Shell({
  path,
  login,
  scope,
  onStartupError,
  loginThen,
  stage,
  setStage,
}: {
  stage: string;
  setStage: (stage: string) => void;
  path: string[];
  loginThen:(path:string)=>void;
  onStartupError: (message: string) => void;
  login: () => void;
  scope: string;
}) {
  const cacheKey = JSON.stringify(["home-init-v1", scope, localStorage.getItem("language") || navigator.language, localStorage.getItem("channelId") || ""]);
  const cached = useMemo(() => {
    try {
      const value = JSON.parse(localStorage.getItem(cacheKey) || "null");
      return records(value?.init).length ? value : undefined;
    } catch {
      return undefined;
    }
  }, [cacheKey]);
  const fresh = useData("skit/v2/init"),
    user = useData(scope === "guest" ? null : "user/info"),
    info = user.data || {};
  const valid = records(fresh.data?.init).length > 0;
  const data = valid ? fresh.data : cached;
  const hasChannel = !!localStorage.getItem("channelId")?.trim();
  const configuredStyle = data?.mobile?.paymentPageType ?? 0;
  const validStyle = Number.isInteger(configuredStyle) && configuredStyle >= 0 && configuredStyle <= 3;
  const home = data ? { ...fresh, data, loading: false, error: undefined } : fresh;
  useEffect(() => {
    if (!valid) return;
    try {
      localStorage.setItem(cacheKey, JSON.stringify(fresh.data));
    } catch {
      // A full storage quota should not block this visit.
    }
  }, [valid, cacheKey, fresh.data]);
  const retryHome = fresh.retry;
  useEffect(() => {
    if (stage !== "splash" || fresh.loading || data) return;
    const timer = setTimeout(retryHome, 3000);
    return () => clearTimeout(timer);
  }, [stage, fresh.loading, data, retryHome]);
  useEffect(() => {
    if (stage !== "splash" || !data) return;
    try {
      const first = !localStorage.getItem("launched");
      if (first) localStorage.setItem("launched", "1");
      const deepLink = location.pathname.split("/").filter(Boolean).join("/");
      setStage(first && (!deepLink || deepLink === "discover") && !localStorage.getItem("channelId")
        ? "interests" : "ready");
    } catch {
      onStartupError("Allow site storage in your browser, then retry.");
    }
  }, [stage, data, setStage, onStartupError]);
  const [page = "discover", a, b, , ep] = path,
    nav = ["discover", "play", "for-you", "my-list", "me"].includes(page) && !a;
  const history =
    stage === "ready" && page === "discover"
      ? readHistory(scope)[0]
      : undefined;
  if (stage === "splash") return data ? null : <Splash retrying={!fresh.loading} />;
  if (stage === "interests")
    return (
      <Interests
        genres={records(home.data?.genre)}
        done={() => setStage("ready")}
      />
    );
  return (
    <>
      <main
        data-page={page}
        key={page === "detail" && a === "4" ? [scope, page, a, b].join("/") : page === "detail" && a === "2" && ep !== undefined ? [scope, page, a, b, "watch"].join("/") : path.join("/")}
        className={nav ? "withNav" : ""}
      >
        {["discover", "play", "more"].includes(page) ? (
          <Catalog
            home={home}
            login={login}
            play={page === "play"}
            more={page === "more" ? a : undefined}
          />
        ) : page === "search" ? (
          <Search genres={records(home.data?.genre)} />
        ) : page === "characters" ? (
          <Characters key={JSON.stringify([scope,a,b])} work={a} scope={scope} character={b} loginThen={loginThen}/>
        ) : page === "detail" ? (
          <Detail
            type={a}
            id={b}
            info={info}
            login={login}
            scope={scope}
            episode={ep}
          />
        ) : page === "me" ? (
          a ? (
            <ProfilePage id={a} info={info} infoLoading={user.loading} login={login} />
          ) : (
            <Me info={info} login={login} loginThen={loginThen} />
          )
        ) : page === "store" ? (
          a !== "sparks" && hasChannel && (!data || !validStyle)
            ? <Notice state={{loading:fresh.loading, error:"Unable to load payment options.", retry:fresh.retry}} />
            : <Store key={JSON.stringify([a,scope])} type={a} styleId={hasChannel ? configuredStyle : 4} login={login} info={info} />
        ) : page === "my-list" ? (
          <MyList scope={scope} login={login} />
        ) : page === "for-you" ? (
          <Feed info={info} login={login} scope={scope} />
        ) : (
          <Empty>
            Page unavailable{" "}
            <button onClick={() => go("/discover")}>Discover</button>
          </Empty>
        )}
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
  const subtitle = interactive ? entry.episodeName || "Continue story" : "Continuing From Episode " + (episode + 1);
  return <div className="resume" data-collapsed={collapsed}>
    <button className="resumeCard" aria-label={`Continue playing ${entry.title}, ${subtitle}`} onClick={() => go(link(entry) + "/watch/" + episode)}>
      {!interactive && <span className="resumeTrack"><i style={{ width: progress * 100 + "%" }} /></span>}
      <Cover src={entry.cover} />
      <span className="resumeInfo"><strong>{entry.title}</strong><small>{subtitle}</small></span>
      <img className="resumePlay" src="/images/PlayCircle2.png" alt="" />
    </button>
    {collapsed && <button className="resumeDismiss" aria-label="Dismiss continue playing" onClick={() => {
      localStorage.setItem(dismissKey, String(entry.viewedAt)); dismiss(true);
    }}><img src="/images/close.png" width="14" height="14" alt="" /></button>}
  </div>;
}
function Splash({ retrying = false }: { retrying?: boolean }) {
  return (
    <div className="splash">
      <span>Choice TV</span>
      {retrying && <p role="status">Reconnecting…</p>}
    </div>
  );
}
export default function App() {
  const route = usePathname();
  const [mounted, init] = useState(false),
    [stage, setStage] = useState("splash"),
    [startupError, setStartupError] = useState(""),
    [auth, setAuth] = useState(false),
    [afterLogin, setAfterLogin] = useState(""),
    [revision, bump] = useState(0),
    [scope, setScope] = useState("guest");
  useEffect(() => {
    let generation = 0;
    const account = async () => {
      const n = ++generation;
      let scope: string;
      try {
        scope = await accountScope(session());
      } catch (error) {
        if (generation === n) {
          setStartupError(error instanceof Error ? error.message : "Could not start your session.");
        }
        return;
      }
      if (generation !== n) return;
      setScope(scope);
      setStartupError("");
      setAuth(false);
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
    const stored = (e: StorageEvent) => {
      if (e.key === "auth_token" || e.key === null) void account();
    };
    const channel = new URLSearchParams(location.search).get("channelId");
    try {
      if (channel) localStorage.setItem("channelId", channel);
      migrateLegacyLink();
    } catch {
      setStartupError("Browser privacy settings prevented startup. Open this page in your browser and retry.");
      return;
    }
    void account();
    const lang = () => bump((v) => v + 1);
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
  useEffect(() => { setAuth(false); }, [route]);
  return (
    <div className="device">
      {startupError ? (
        <Empty>{startupError} <button onClick={() => location.reload()}>Retry</button></Empty>
      ) : mounted ? (
        <Shell
          stage={stage}
          setStage={setStage}
          onStartupError={setStartupError}
          key={revision}
          path={route.split("/").filter(Boolean)}
          scope={scope}
          loginThen={path=>{setAfterLogin(path);setAuth(true);}}
          login={()=>{setAfterLogin("");setAuth(true);}}
        />
      ) : null}
      {auth && <Login close={() => setAuth(false)} success={()=>{setAuth(false);if(afterLogin) go(afterLogin);}} />}
    </div>
  );
}
