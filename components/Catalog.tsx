"use client";
import { useEffect, useState, useMemo, useRef } from "react";
import { go, link, records, Row, truth, useData } from "../lib/client";
import { Cards, Cover, Empty, Head, Notice } from "./UI";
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
                alt="Play"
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
  play,
  more,
  login,
}: {
  home: ReturnType<typeof useData>;
  play: boolean;
  more?: string;
  login: () => void;
}) {
  const [tab, setTab] = useState(0);
  const tabs = records(home.data?.init);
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
  const list = play ? playList : modules(tabs[tab]);
  const hero = play
    ? undefined
    : list.find((m) => +m.style === 1 && !m.title?.trim() && m.items.length);
  const header = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = header.current,
      main = el?.closest("main");
    if (!el || !main) return;
    const update = () => {
      el.style.setProperty(
        "--scroll",
        String(Math.min(1, main.scrollTop / 60)),
      );
    };
    update();
    main.addEventListener("scroll", update);
    return () => main.removeEventListener("scroll", update);
  }, [more]);
  if (more) {
    const m = tabs.flatMap(modules).find((m) => String(m.id) === more);
    return (
      <>
        <Head title={m?.title || "More"} />
        <Cards items={m?.items || []} />
        <Notice state={home} />
      </>
    );
  }
  return (
    <>
      <div ref={header} className={"catalogHeader " + (hero ? "overHero" : "")}>
        <header className="brand">
          <span className={play ? "interactiveBrand" : ""}>
            {play ? "INTERACTIVE" : "Choice TV"}
          </span>
          {!play && (
            <button aria-label="Search" onClick={() => go("/search")}>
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
                {f ? "Featured" : "All"}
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
                onClick={() => setTab(n)}
              >
                {t.title || "Discover"}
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
            <section key={n}>
              {records(m.advertising).map((a, k) => (
                <Cover key={k} src={a.image} />
              ))}
            </section>
          );
        if (
          m === hero ||
          !m.items.length ||
          (!play && ![1, 2, 3].includes(+m.style))
        )
          return null;
        if (play && !m.title && !m.subtitle && m.style !== 2)
          return (
            <StoryCarousel
              key={m.id + ":" + featured}
              items={m.items}
              login={login}
            />
          );
        return (
          <section key={n}>
            <div className="sectionTitle">
              <h2>{m.title || m.subtitle}</h2>
              {truth(m.more) && (
                <button aria-label="More" onClick={() => go("/more/" + m.id)}>
                  ›
                </button>
              )}
            </div>
            <Cards
              items={
                +m.style === 3 && truth(m.more) ? m.items.slice(0, 4) : m.items
              }
              mode={
                play
                  ? "grid"
                  : { 1: "shelf", 2: "wide", 3: "homeRank" }[+m.style] || "grid"
              }
              mixed={+m.contentType === 5}
            />
          </section>
        );
      })}
      {!home.loading && !home.error && !list.some((m) => m.items.length) && (
        <Empty>No stories available</Empty>
      )}
    </>
  );
}
export function Search() {
  const [term, set] = useState(""),
    [keyword, search] = useState(""),
    [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => {
      search(term.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [term]);
  const state = useData(keyword ? "skit/search" : "skit/hotRanking", {
    page: String(page),
    pageSize: "20",
    ...(keyword ? { keyword } : {}),
  });
  return (
    <>
      <Head title="Search" />
      <input
        className="search"
        type="search"
        autoFocus
        placeholder="Search"
        value={term}
        onChange={(e) => set(e.target.value)}
      />
      <h2>{keyword ? "Search results" : "Trending Now"}</h2>
      <Notice state={state} />
      <Cards items={legacyCards(state.data)} mode="rank" />
      {state.data && !records(state.data).length && <Empty>No results</Empty>}
      <Pager page={page} set={setPage} data={state.data} />
    </>
  );
}
export function Pager({
  page,
  set,
  data,
}: {
  page: number;
  set: (n: number) => void;
  data: any;
}) {
  return (
    <div className="pager">
      {page > 1 && <button onClick={() => set(page - 1)}>‹ Previous</button>}
      {(page < Number(data?.pages) || page * 20 < Number(data?.total)) && (
        <button onClick={() => set(page + 1)}>Next ›</button>
      )}
    </div>
  );
}
export function legacyCards(data: any) {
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
      <h1>Choose Your Interests</h1>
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
        {selection.length ? "Confirm" : "Skip"}
      </button>
    </div>
  );
}
