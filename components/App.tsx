"use client";
import { usePathname } from "next/navigation";
import { accountScope } from "../lib/transport";
import { readHistory } from "../lib/history";
import Characters from "./Characters";
import { useEffect, useMemo, useRef, useState } from "react";
import { go, link, records, Row, session, useData } from "../lib/client";
import { Catalog, Interests, Search } from "./Catalog";
import { Login, Me, MyList, ProfilePage, Store } from "./Account";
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
    [tab, select] = useState(0),
    [index, set] = useState(0);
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
  const e = eps[index];
  const y = useRef(0);
  const move = (n: number) => set(Math.min(Math.max(n, 0), eps.length - 1));
  return (
    <div
      className="feed"
      onTouchStart={(event) => {
        y.current = event.touches[0].clientY;
      }}
      onTouchEnd={(event) => {
        const dy = event.changedTouches[0].clientY - y.current;
        if (Math.abs(dy) > 65) move(index + (dy < 0 ? 1 : -1));
      }}
    >
      <div className="tabs">
        {tabs.map((v, i) => (
          <button
            key={i}
            className={tab === i ? "on" : ""}
            onClick={() => {
              select(i);
              set(0);
            }}
          >
            {v.tabName || v.name || v.title}
          </button>
        ))}
      </div>
      <Notice state={req} />
      {e ? (
        <>
          <EpisodePlayer
            key={tab + ":" + index}
            detail={{
              itemType: 2,
              itemKey: String(e.skitId ?? e.seriesId ?? e.id),
              title: e.skitName ?? e.title,
              cover: e.cover,
            }}
            episode={e}
            info={info}
            login={login}
            scope={scope}
            index={index}
            next={() => move(index + 1)}
          />
          <div className="feedTitle">
            <b>{e.skitName || e.title}</b>
            <button onClick={() => go("/detail/2/" + (e.skitId ?? e.id))}>
              Episodes ›
            </button>
          </div>
        </>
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
  stage,
  setStage,
}: {
  stage: string;
  setStage: (stage: string) => void;
  path: string[];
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
    user = useData(session() ? "user/info" : null),
    info = user.data || {};
  const valid = records(fresh.data?.init).length > 0;
  const data = valid ? fresh.data : cached;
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
          <Search />
        ) : page === "characters" ? (
          <Characters work={a} scope={scope} character={b} />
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
            <ProfilePage id={a} info={info} login={login} />
          ) : (
            <Me info={info} login={login} />
          )
        ) : page === "store" ? (
          <Store type={a} login={login} info={info} />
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
          login={() => setAuth(true)}
        />
      ) : null}
      {auth && <Login close={() => setAuth(false)} />}
    </div>
  );
}
