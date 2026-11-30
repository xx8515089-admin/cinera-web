"use client";
import { useEffect, useLayoutEffect, useRef } from "react";
import { back, go, link, mediaUrl, Row } from "../lib/client";
export function Head({ title }: { title: string }) {
  return (
    <header className="bar">
      <button aria-label="Back" onClick={back}>
        ‹
      </button>
      <strong>{title}</strong>
      <span />
    </header>
  );
}
export function Notice({
  state,
}: {
  state: { loading?: boolean; error?: string; retry: () => void };
}) {
  return state.loading ? (
    <div role="status" aria-label="Loading" className="spinner" />
  ) : state.error ? (
    <div className="empty" role="alert">
      <p>{state.error}</p>
      <button onClick={state.retry}>Retry</button>
    </div>
  ) : null;
}
export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="empty">
      <img width="80" src="/images/empty.png" alt="" />
      <p>{children}</p>
    </div>
  );
}
export function Cover({ src, alt = "" }: { src: unknown; alt?: string }) {
  const url = mediaUrl(src);
  return url ? (
    <img className="cover" loading="lazy" src={url} alt={alt} />
  ) : (
    <span className="cover" />
  );
}
export function Cards({
  items,
  mode = "grid",
  mixed = false,
}: {
  items: Row[];
  mode?: string;
  mixed?: boolean;
}) {
  return (
    <div className={"cards " + mode}>
      {items.map((i, n) => (
        <button className="card" key={link(i) + n} onClick={() => go(link(i))}>
          <Cover src={i.cover || i.banner} />
          <div>
            {mode === "rank" && <small>#{n + 1} </small>}
            <b>{i.title}</b>
            {mixed && (
              <small>
                {
                  ["", "", "Short drama", "Audio drama", "Interactive story"][
                    i.itemType
                  ]
                }
              </small>
            )}
          </div>
        </button>
      ))}
    </div>
  );
}
export function Sheet({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div className="sheet">
        <div className="sheetHead">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            ×
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Nav({ active }: { active: string }) {
  const tabs = [
    ["discover", "Discover", "home"],
    ["for-you", "For You", "foryou"],
    ["my-list", "My List", "mylist"],
    ["me", "Me", "profile"],
  ];
  const capsule = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = capsule.current;
    if (!el) return;
    const selected = el.querySelector<HTMLButtonElement>("button.selected");
    const label = selected?.querySelector("b");
    function measure() {
      if (!el) return;
      const available = el.clientWidth - 12;
      const width = label ? label.scrollWidth + 50 : available / 4;
      const fits = !!label && width + 132 <= available;
      el.dataset.label = String(fits);
      el.style.setProperty(
        "--selectedWidth",
        (fits ? width : available / 4) + "px",
      );
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    let alive = true;
    document.fonts.ready.then(() => {
      if (alive) measure();
    });
    return () => {
      alive = false;
      ro.disconnect();
    };
  }, [active]);
  return (
    <nav>
      <button
        className={"glass playTab " + (active === "play" ? "selected" : "")}
        onClick={() => go("/play")}
      >
        <svg
          viewBox="0 0 28 24"
          width="26"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M8 5h12c4 0 5 5 6 11s-3 8-7 1H9c-4 7-8 5-7 0S4 5 8 5Z" />
          <path d="M6 10h6m-3-3v6m9-3h1m2 3h1" />
        </svg>
        Play
      </button>
      <div
        className="glass capsule"
        ref={capsule}
        style={
          {
            "--selectedIndex": Math.max(
              0,
              tabs.findIndex(([id]) => id === active),
            ),
          } as React.CSSProperties
        }
      >
        <span
          aria-hidden="true"
          className={"navMarker " + (active === "play" ? "hidden" : "")}
        />
        {tabs.map(([id, label, icon]) => (
          <button
            aria-label={label}
            aria-current={active === id ? "page" : undefined}
            key={id}
            className={active === id ? "selected" : ""}
            onClick={() => go("/" + id)}
          >
            <img
              width="24"
              height="24"
              src={
                "/images/" + (active === id ? "active-" : "") + icon + ".png"
              }
              alt=""
            />
            {active === id && <b>{label}</b>}
          </button>
        ))}
      </div>
    </nav>
  );
}
