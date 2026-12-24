"use client";
import { translate } from "../lib/messages";
import { readHistory } from "../lib/history";
import { Fragment, useEffect, useState, useMemo, useRef } from "react";
import { go, link, records, Row, truth, useData } from "../lib/client";
import { Cards, Cover, Empty, Head, Notice } from "./UI";
import FlutterIcon from "./FlutterIcon";
import PagedRecords from "./PagedRecords";
import StoryCarousel from "./StoryCarousel";
export function modules(tab: Row | undefined) {
  return records(tab?.module).map((m) => {
    const seen = new Set<string>();
    const items = records(m.items).filter((i) => {
      const key = link(i);
      if (
        ![2, 3, 4].includes(+i.itemType) ||
        typeof i.itemKey !== "string" ||
        !i.itemKey.trim() ||
        seen.has(key) ||
        (+m.contentType !== 5 && +(m.contentType ?? 2) !== +i.itemType)
      )
        return false;
      seen.add(key);
      return true;
    });
    return { ...m, items } as Row;
  });
}
function StoryHistory({scope}: {scope:string}) {
  const entries = readHistory(scope).filter(row => Number(row.itemType) === 4 && row.itemKey);
  if (!entries.length) return null;
  return <section className="storyHistoryShelf">
    <h2>{translate("History")}</h2>
    <div>{entries.map(row => <button key={row.itemKey} onClick={() => go(link(row) + "/watch/0")}>
      <Cover src={row.cover}/>
      <span><strong>{row.title}</strong><small>{translate(row.episodeName || "Continue story")}</small>
        <b><FlutterIcon name="play_arrow_rounded" size={17}/>{translate("Continue")}</b>
      </span>
    </button>)}</div>
  </section>;
}
function PlayShelf({module}: {module:Row}) {
  const portrait = Number(module.style) === 2;
  const title = module.title?.trim() || module.subtitle?.trim();
  const items:Row[] = truth(module.more) ? module.items.slice(0,4) : module.items;
  return <section className="playSection" data-layout={portrait ? "portrait" : "gallery"}>
    {title && <div className="sectionTitle"><h2>{title}</h2>
      <button aria-label={translate("More") + " " + title} onClick={()=>go("/more/"+module.id)}><FlutterIcon name="caretRight" size={18}/></button>
    </div>}
    <div className="playShelf">{items.map((item,i)=><button key={link(item)} onClick={()=>go(link(item))}>
      <Cover src={item.cover || item.banner}/><strong>{item.title}</strong>
      {!portrait && <span aria-hidden="true">{String(i+1).padStart(2,"0")}<FlutterIcon name="caretRight" size={16}/></span>}
    </button>)}</div>
  </section>;
}
function Hero({ items }: { items: Row[] }) {
  const [index, set] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const thumbs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = thumbs.current,
      b = t?.children[index] as HTMLElement | undefined;
    if (t && b)
      t.scrollTo({
        left: Math.max(
          0,
          b.offsetLeft - t.offsetLeft - (t.clientWidth - b.offsetWidth) / 2,
        ),
        behavior: "smooth",
      });
  }, [index]);
  const frame = useRef(0);
  function stop() {
    cancelAnimationFrame(frame.current);
    if (track.current) track.current.style.scrollSnapType = "";
  }
  function move(n: number, ms = 400) {
    stop();
    const el = track.current;
    if (!el) return;
    const from = el.scrollLeft,
      to = n * el.clientWidth,
      start = performance.now();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.scrollLeft = to;
      return;
    }
    el.style.scrollSnapType = "none";
    function tick(now: number) {
      if (!el) return;
      const t = Math.min(1, (now - start) / ms),
        eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      el.scrollLeft = from + (to - from) * eased;
      if (t < 1) frame.current = requestAnimationFrame(tick);
      else stop();
    }
    frame.current = requestAnimationFrame(tick);
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  useEffect(() => {
    const el = track.current;
    if (!el || items.length < 2) return;
    let timer = 0,
      visible = false,
      pressed = false;
    function schedule() {
      clearTimeout(timer);
      if (visible && !document.hidden && !pressed)
        timer = window.setTimeout(
          () => move((index + 1) % items.length, 800),
          5000,
        );
    }
    const obs = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    });
    obs.observe(el);
    function down() {
      pressed = true;
      stop();
      schedule();
    }
    function up() {
      pressed = false;
      schedule();
    }
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      clearTimeout(timer);
      obs.disconnect();
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [index, items.length]);
  return (
    <div className="hero">
      <div
        ref={track}
        className="bannerTrack"
        onScroll={(e) => {
          const el = e.currentTarget;
          set(Math.round(el.scrollLeft / el.clientWidth));
        }}
      >
        {items.map((item) => (
          <button
            key={link(item)}
            className="heroMain"
            onClick={() => go(link(item))}
          >
            <Cover src={item.banner || item.cover} />
            <div>
              <h1>{item.title}</h1>
              <img
                width="70"
                height="70"
                src="/images/PlayCircle1.png"
                alt={translate("Start playback")}
              />
            </div>
          </button>
        ))}
      </div>
      <div className="thumbs" ref={thumbs}>
        {items.map((i, n) => (
          <button
            aria-label={i.title}
            key={link(i)}
            className={n === index ? "on" : ""}
            onClick={() => move(n)}
          >
            <Cover src={i.banner || i.cover} />
          </button>
        ))}
      </div>
    </div>
  );
}
export function Catalog({
  home,
  scope,
  play,
  more,
  login,
}: {
  home: ReturnType<typeof useData>;
  scope: string;
  play: boolean;
  more?: string;
  login: () => void;
}) {
  // Scope the selection to this Discover history entry, including browser Back.
  const [tabId, setTabId] = useState<string | undefined>(() => history.state?.discoverTabId);
  const tabs = records(home.data?.init);
  const tab = Math.max(0, tabs.findIndex(t => String(t.id) === tabId));
  const [featured, feature] = useState(false);
  const playList = useMemo(() => {
    const seen = new Set();
    return records(home.data?.init)
      .flatMap(modules)
      .filter((m) => +m.contentType === 4 && !seen.has(m.id) && seen.add(m.id))
      .map((m) => {
        const items = [...m.items].sort(
          (a, b) =>
            (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0),
        );
        if (featured)
          for (let n = items.length - 1; n > 0; n--) {
            const j = Math.floor(Math.random() * (n + 1));
            [items[j], items[n]] = [items[n], items[j]];
          }
        return { ...m, items } as Row;
      });
  }, [home.data, featured]);
  const list = play ? playList.filter(m=>m.items.length && +(m.type ?? 1) === 1) : modules(tabs[tab]).filter(m=>
    +(m.type ?? 1) === 1 ? m.items.length && [1,2,3].includes(+m.style) :
      records(m.advertising).some(a=>typeof a.image === "string" && a.image.trim()));
  const hero = play
    ? undefined
    : list.find((m) => +(m.type ?? 1) === 1 && +m.style === 1 && !m.title?.trim() && m.items.length);
  const header = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = header.current,
      main = el?.closest("main");
    if (!el || !main) return;
    const update = () => {
      el.style.setProperty("--scroll", String(Math.min(1, Math.max(0, main.scrollTop) / 60)));
    };
    update();
    main.addEventListener("scroll", update);
    return () => main.removeEventListener("scroll", update);
  }, [more]);
  if (more) {
    const m = tabs.flatMap(modules).find((m) => String(m.id) === more);
    return (
      <>
        <Head title={m?.title || translate("More")} />
        {m && +m.contentType === 2 && +m.style === 1 && m.items.length ? <Hero items={m.items}/> : <Cards items={m?.items || []} mode="wide" mixed={!!m && ![2,3,4].includes(+m.contentType)}/>}
        <Notice state={home} />
      </>
    );
  }
  return (
    <>
      <div ref={header} className={"catalogHeader " + (hero ? "overHero" : "")}>
        <header className="brand">
          <span className={play ? "interactiveBrand" : ""}>
            {play ? translate("INTERACTIVE") : "Choice TV"}
          </span>
          {!play && (
            <button aria-label={translate("Search")} onClick={() => go("/search")}>
              <img width="24" src="/images/search.png" alt="" />
            </button>
          )}
        </header>
        {play && (
          <div className="tabs">
            {[false, true].map((f, i) => (
              <button
                key={i}
                className={featured === f ? "on" : ""}
                onClick={() => feature(f)}
              >
                {f ? translate("Featured") : translate("All")}
              </button>
            ))}
          </div>
        )}
        {!play && (
          <div className="tabs">
            {tabs.map((t, n) => (
              <button
                key={t.id}
                className={n === tab ? "on" : ""}
                onClick={() => {
                  const id = String(t.id);
                  history.replaceState({...history.state, discoverTabId: id}, "");
                  setTabId(id);
                }}
              >
                {t.title || translate("Discover")}
              </button>
            ))}
          </div>
        )}
      </div>
      <Notice state={home} />
      {hero && <Hero key={hero.id} items={hero.items} />}
      {list.map((m, n) => {
        if ((m.type ?? 1) != 1)
          return play ? null : (
            <section key={n} className="homeAd"><small>{translate("Ad")}</small>
              {records(m.advertising).filter(a=>typeof a.image === "string" && a.image.trim()).map((a, k) => (
                <Cover key={k} src={a.image} />
              ))}
            </section>
          );
        if (m === hero) return null;
        if (play) return <Fragment key={m.id}>
          {!m.title?.trim() && !m.subtitle?.trim() && +m.style !== 2
            ? <StoryCarousel key={String(featured)} items={m.items} login={login}/>
            : <PlayShelf module={m}/>}
          {n === 0 && <StoryHistory scope={scope}/>}
        </Fragment>;
        const title = m.title?.trim() || m.subtitle?.trim();
        return (
          <section key={n}>
            {(title || truth(m.more)) && <div className="sectionTitle">
              <h2>{title}</h2>
              {truth(m.more) && (
                <button aria-label={translate("More")} onClick={() => go("/more/" + m.id)}>
                  <img src="/images/arrow-right.png" width="24" height="24" alt="" />
                </button>
              )}
            </div>}
            <Cards
              items={
                +m.style === 3 && truth(m.more) ? m.items.slice(0, 4) : m.items
              }
              mode={
                { 1: "shelf", 2: "wide", 3: "homeRank" }[+m.style] || "grid"
              }
              mixed={+m.contentType === 5}
            />
          </section>
        );
      })}
      {play && !list.length && <StoryHistory scope={scope}/>}
      {!home.loading && !home.error && !list.length && (
        <Empty>{translate("No stories available")}</Empty>
      )}
    </>
  );
}
export function Search({genres}: {genres:Row[]}) {
  const [term,setTerm] = useState(""), [keyword,search] = useState(""), [genre,filter] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => search(term.trim()), 500);
    return () => clearTimeout(timer);
  }, [term]);
  const query: Record<string,string> = {};
  if (keyword) query.keyword = keyword;
  if (genre) query.genreId = genre;
  return <section className="searchPage"><div className="searchTools">
    <Head title={translate("Search")}/>
    <label><input type="search" aria-label={translate("Search by title or keyword")} placeholder={translate("Search by title or keyword")}
      value={term} onChange={e => setTerm(e.target.value)} /><img src="/images/search.png" alt=""/></label>
    <div className="genreFilters">{genres.filter(g => g.genre?.trim()).map(g =>
      <button key={g.id} aria-pressed={genre === String(g.id)} onClick={() => { filter(genre === String(g.id) ? "" : String(g.id)); search(term.trim()); }}>{g.genre}</button>)}</div>
  </div>
  <PagedRecords key={JSON.stringify(query)} path={keyword || genre ? "skit/search" : "skit/hotRanking"} query={query} empty="No results">{rows =>
    <div className="searchResults">{legacyCards(rows).filter(r => r.itemKey && r.itemKey !== "undefined").map((r,i) =>
      <button key={link(r)+i} onClick={() => go(link(r))}><Cover src={r.cover}/><span>
        <strong>{r.title}</strong><small>{records(r.genres).map(g=>g.genre).filter(Boolean).join(" · ")}</small>
        <p>{r.workIntroduction || r.description}</p></span></button>)}</div>}
  </PagedRecords></section>;
}
export function legacyCards(data: any): Row[] {
  return records(data).map((r) => ({
    ...r,
    itemType: r.itemType ?? 2,
    itemKey: String(r.itemKey ?? r.skitId ?? r.id),
    title: r.title ?? r.skitName ?? r.name,
    cover: r.cover ?? r.skitCover ?? r.coverUrl,
  }));
}
export function Interests({
  genres,
  done,
}: {
  genres: Row[];
  done: () => void;
}) {
  const [selection, set] = useState<number[]>([]);
  return (
    <div className="interests">
      <h1>{translate("Choose Your Interests")}</h1>
      <div>
        {genres
          .filter((g) => g.genre?.trim())
          .slice(0, 9)
          .map((g, i) => (
            <button
              key={i}
              aria-pressed={selection.includes(i)}
              onClick={() =>
                set(
                  selection.includes(i)
                    ? selection.filter((n) => n !== i)
                    : [...selection, i],
                )
              }
            >
              <Cover src={g.cover} />
              <b>{g.genre}</b>
            </button>
          ))}
      </div>
      <button className="primary" onClick={done}>
        {selection.length ? translate("Confirm") : translate("Skip")}
      </button>
    </div>
  );
}
