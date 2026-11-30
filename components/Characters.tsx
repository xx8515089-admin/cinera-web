"use client";
import { useEffect, useRef, useState } from "react";
import { chat, claimChat, streamReply } from "../lib/chat";
import { back, go, mediaUrl, records, Row, session, useData } from "../lib/client";
import { Cover, Head, Notice, Empty, Sheet } from "./UI";
export default function Characters({
  work,
  scope,
  character, loginThen,
}: {
  work: string;
  scope: string;
  character?: string; loginThen:(path:string)=>void;
}) {
  const [revision, reload] = useState(0),
    [people, setPeople] = useState<Row[]>([]),
    [person, select] = useState<Row>(),
    [profile, askProfile] = useState(false),
    [loading, load] = useState(true),
    [error, fail] = useState(""),
    [conversation, setConversation] = useState(""),
    [messages, setMessages] = useState<Row[]>([]),
    [draft, write] = useState(""),
    [busy, lock] = useState(false);
  const [castIndex,setCastIndex] = useState(0), [historyPage,setHistoryPage] = useState(1), [hasOlder,setOlder] = useState(false);
  const castTrack = useRef<HTMLDivElement>(null);
  const balance = useData(session() ? "api/v2/digital-human/coins/balance" : null, {device:"web"});
  const sparks = () => session() ? go("/store/sparks") : loginThen("/store/sparks");
  const ctl = useRef<AbortController>(null);
  useEffect(() => {
    const c = new AbortController();
    ctl.current = c;
    load(true);
    fail("");
    (async () => {
      const entries = records(
        await chat("characters/list", c.signal, {
          bizComicId: work,
          bizContentType: "4",
        }),
      ).filter((p) => +(p.status ?? 1) === 1);
      if (c.signal.aborted) return;
      setPeople(entries);
      if (!character) return;
      const p = entries.find(
        (x) => String(x.id ?? x.characterId) === character,
      );
      if (!p) throw Error("Character unavailable.");
      select(p);
      await claimChat(scope, c.signal);
      const profile = await chat("userProfile/getName", c.signal);
      if (
        profile.nicknameConfigured !== true ||
        profile.birthdayConfigured === false
      ) {
        askProfile(true);
        return;
      }
      askProfile(false);
      const entry = await chat(
        p.conversationId ? "conversations/enter" : "conversations",
        c.signal,
        undefined,
        p.conversationId
          ? { conversationId: p.conversationId }
          : { characterId: character },
      );
      if (!entry.id) throw Error("Conversation unavailable.");
      const history = records(
        await chat("conversations/messages", c.signal, {
          conversationId: String(entry.id),
          page: "1",
          pageSize: "20",
        }),
      ).reverse();
      if (!c.signal.aborted) {
        setConversation(String(entry.id)); setHistoryPage(1); setOlder(history.length === 20);
        setMessages(
          history.length
            ? history
            : [
                ...records(entry.openingMessages),
                ...(entry.greeting ? [entry.greeting] : []),
              ],
        );
      }
    })()
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message);
      })
      .finally(() => {
        if (!c.signal.aborted) load(false);
      });
    return () => c.abort();
  }, [scope, work, character, revision]);
  async function earlier() {
    const c = ctl.current;
    if (!c || busy || !hasOlder) return;
    lock(true);
    try {
      const rows = records(await chat("conversations/messages", c.signal, {conversationId:conversation,page:String(historyPage+1),pageSize:"20"}));
      if (c.signal.aborted) return;
      setHistoryPage(historyPage+1); setOlder(rows.length === 20);
      setMessages(existing => {
        const ids = new Set(existing.map(m=>String(m.id)));
        return [...rows.reverse().filter(m=>!ids.has(String(m.id))), ...existing];
      });
    } catch(e) { if(!c.signal.aborted) fail((e as Error).message); }
    finally { if(!c.signal.aborted) lock(false); }
  }
  async function send(text: string) {
    const c = ctl.current;
    if (!text.trim() || busy || !conversation || !c) return;
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = bytes[6] & 15 | 64;
    bytes[8] = bytes[8] & 63 | 128;
    const hex = Array.from(bytes, b=>b.toString(16).padStart(2,"0")).join("");
    const requestId = [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-");
    lock(true);
    write("");
    fail("");
    setMessages((m) => [...m, { id: requestId, role: 2, content: text }]);
    let reply = "";
    try {
      await streamReply(
        {
          conversationId: conversation,
          clientRequestId: requestId,
          content: text,
          generationType: "CHAT",
        },
        c.signal,
        (event, data) => {
          if (event === "start") {
            reply = String(data.messageId);
            setMessages((m) => [...m, { id: reply, role: 3, content: "" }]);
          }
          if (reply && (event === "delta" || event === "done"))
            setMessages((m) =>
              m.map((v) =>
                v.id !== reply
                  ? v
                  : {
                      ...v,
                      content:
                        event === "delta"
                          ? v.content + (data.content || "")
                          : (data.content ?? v.content),
                      options: data.options,
                    },
              ),
            );
        },
      );
    } catch (e) {
      if (!c.signal.aborted) fail((e as Error).message);
    } finally {
      if (!c.signal.aborted) lock(false);
    }
  }
  const current = people[Math.min(castIndex,people.length-1)];
  const balanceButton = <button className="sparkEntry" aria-label="Recharge Sparks" onClick={sparks}><img src="/images/store/sparks_flame_glossy.webp" alt=""/> {balance.data?.remainingCoins ?? "—"}</button>;
  if (!character && !loading && !error && current) return <section className="castPage">
    <div className="castTrack" ref={castTrack} onScroll={e=>setCastIndex(Math.round(e.currentTarget.scrollLeft/e.currentTarget.clientWidth))}>
      {people.map((p,i)=><div key={p.id ?? p.characterId}><Cover src={p.cover || p.characterCover}/>
        {i === castIndex && mediaUrl(p.videoCover) && <video aria-hidden="true" muted loop autoPlay playsInline src={mediaUrl(p.videoCover)} poster={mediaUrl(p.cover || p.characterCover)}/>}</div>)}
    </div>
    <Head title="Characters" action={balanceButton}/>
    <section className="castInfo"><small>{castIndex+1} / {people.length}　 Characters</small><h1>{current.name || current.characterName}</h1>
      {Array.isArray(current.tags) && <p>{current.tags.filter((tag:unknown)=>typeof tag==="string").join(" · ")}</p>}
      <strong>{current.role || current.characterRole}</strong><p>{current.description}</p>
      <div className="castPortraits">{people.map((p,i)=><button key={p.id ?? p.characterId} aria-label={p.name || p.characterName} aria-pressed={castIndex===i}
        onClick={()=>castTrack.current?.scrollTo({left:i*castTrack.current.clientWidth,behavior:"smooth"})}><Cover src={p.cover || p.characterCover}/></button>)}</div>
      <button className="primary" onClick={()=>go("/characters/"+work+"/"+(current.id ?? current.characterId))}>Chat with {current.name || current.characterName}</button>
    </section>
  </section>;
  return (
    <>
      <Head action={balanceButton} title={person?.name || person?.characterName || "Characters"} />
      <Notice state={{ loading, error, retry: () => reload((n) => n + 1) }} />
      {!loading && !error && !character && <Empty>No characters available yet.</Empty>}
      {profile && <Sheet variant="login" title="Before we begin" close={back}>
        <p>Add your nickname and birthday to start chatting.</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!ctl.current) return;
            const data = Object.fromEntries(new FormData(e.currentTarget));
            lock(true);
            try {
              await chat(
                "userProfile/nickName",
                ctl.current.signal,
                undefined,
                data,
              );
              reload((n) => n + 1);
            } catch (e) {
              fail((e as Error).message);
            } finally {
              lock(false);
            }
          }}
        >
          <input
            name="nickname"
            required
            maxLength={20}
            placeholder="Nickname"
          />
          <input
            type="date"
            name="birthday"
            required
            max={new Date().toLocaleDateString("en-CA")}
          />
          <button disabled={busy} className="primary">
            Start chatting
          </button>
          {error && <p role="alert">{error}</p>}
        </form>
      </Sheet>}
      {conversation && (
        <>
          <article className="messages">
            {hasOlder && <button disabled={busy} onClick={earlier}>Earlier messages</button>}
            {messages.map((m, i) => (
              <div className={+m.role === 2 ? "sent" : ""} key={m.id || i}>
                {m.narration && <small>{m.narration}</small>}
                <p>{m.content}</p>
                {!m.locked && m.mediaUrl && <Cover src={m.mediaUrl} />}
              </div>
            ))}
            {messages.at(-1)?.options?.map((v: string) => (
              <button
                disabled={busy || !!error}
                key={v}
                onClick={() => send(v)}
              >
                {v}
              </button>
            ))}
          </article>
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              void send(draft);
            }}
          >
            <input
              value={draft}
              onChange={(e) => write(e.target.value)}
              placeholder="Message"
            />
            <button
              disabled={busy || !!error || !draft.trim()}
              className="primary"
            >
              Send
            </button>
          </form>
        </>
      )}
    </>
  );
}
export function CharacterEntry({ work }: { work: string }) {
  const [available, set] = useState(false);
  useEffect(() => {
    if (!/^[1-9]\d*$/.test(work)) return;
    const c = new AbortController();
    chat("characters/list", c.signal, { bizComicId: work, bizContentType: "4" })
      .then((list) => {
        if (!c.signal.aborted)
          set(records(list).some((p) => +(p.status ?? 1) === 1));
      })
      .catch(() => {});
    return () => c.abort();
  }, [work]);
  return available ? (
    <button className="storyChatEntry" onClick={() => go("/characters/" + work)}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <path d="M20.5 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.4 0-2.8-.3-4-.9L3 20l1.2-4.4A8.5 8.5 0 1 1 20.5 11.5Z" />
        <path d="M8 10h8m-8 4h5" />
      </svg>
      AI Chat
    </button>
  ) : null;
}
