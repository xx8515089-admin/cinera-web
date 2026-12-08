"use client";
import TransientNotice from "./TransientNotice";
import { currentLanguage } from "../lib/language";
import { translate } from "../lib/messages";
import ChatImageCard from "./ChatImageCard";
import FlutterIcon from "./FlutterIcon";
import { useEffect, useRef, useState } from "react";
import { checkSparks, refreshSparks, settled, trackSparks, useSparksBalance } from "../lib/sparks";
import { chat, ChatBillingError, claimChat, sparksOwner, streamReply } from "../lib/chat";
import { back, go, mediaUrl, records, Row, session, useData } from "../lib/client";
import { Cover, Notice, Empty, Sheet } from "./UI";
export default function Characters({
  work,
  scope,
  character, loginThen,
}: {
  work: string;
  scope: string;
  character?: string; loginThen:(path:string)=>void;
}) {
  const draftId = JSON.stringify([scope, work, character]);
  const savedDraft = history.state?.chatDraft;
  const restore = savedDraft?.id === draftId ? savedDraft : undefined;
  const [revision, reload] = useState(0),
    [people, setPeople] = useState<Row[]>([]),
    [person, select] = useState<Row>(),
    [profile, askProfile] = useState(false),
    [loading, load] = useState(true),
    [error, fail] = useState(""),
    [conversation, setConversation] = useState(""),
    [messages, setMessages] = useState<Row[]>([]),
    [draft, write] = useState<string>(restore?.text ?? ""),
    [busy, lock] = useState(false);
  const [castIndex,setCastIndex] = useState(0), [historyPage,setHistoryPage] = useState(1), [hasOlder,setOlder] = useState(false);
  const castTrack = useRef<HTMLDivElement>(null);
  const story = useData(character ? null : "skit/v2/detail", {itemKey:work,itemType:"4"});
  const wallet = useSparksBalance(scope);
  const [sendError, setSendError] = useState("");
  const [needsSparks, setNeedsSparks] = useState(false);
  function reportSendError(e: unknown) {
    setNeedsSparks(e instanceof ChatBillingError && e.code === "INSUFFICIENT_BALANCE");
    setSendError((e as Error).message);
  }
  const [expanded,expand] = useState(false);
  const [hideArt,setHideArt] = useState(false);
  const chatPage = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<"CHAT" | "IMAGE">(restore?.mode === "IMAGE" ? "IMAGE" : "CHAT");
  const [picker, showPicker] = useState(false);
  const sending = useRef(false);
  const unlocking = useRef(false);
  useEffect(() => {
    if (!sendError || needsSparks) return;
    const timer = window.setTimeout(() => setSendError(""), 5000);
    return () => clearTimeout(timer);
  }, [sendError, needsSparks]);
  useEffect(() => {
    const field = input.current;
    if (field) {
      field.style.height = "auto";
      field.style.height = field.scrollHeight + "px";
    }
  }, [draft, conversation]);
  const [editingOption,setEditingOption] = useState(false);
  useEffect(() => {
    const viewport = window.visualViewport, page = chatPage.current;
    if (!viewport || !page) return;
    const resize = () => page.style.setProperty("--chat-height", viewport.height + "px");
    resize(); viewport.addEventListener("resize",resize);
    return () => viewport.removeEventListener("resize",resize);
  }, [character]);
  const sparks = () => {
    history.replaceState({...history.state, chatDraft:{id:draftId, text:draft, mode}}, "");
    if (session()) go("/store/sparks");
    else loginThen("/store/sparks");
  };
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
      setHideArt(entry.characterAvatarHidden === true);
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
  async function unlockImage(message: Row) {
    const imageId = message.generatedImageId ?? message.imageId;
    const c = ctl.current;
    if (!c || !imageId || unlocking.current) return;
    unlocking.current = true;
    setSendError("");
    try {
      const owner = await sparksOwner();
      const result = await chat("generatedImages/unlock", c.signal, undefined, {imageId});
      if (c.signal.aborted) return;
      if (typeof result?.locked !== "boolean" || !mediaUrl(result.mediaUrl)) throw Error("Unable to confirm image unlock.");
      setMessages(rows => rows.map(row => (row.generatedImageId ?? row.imageId) === imageId
        ? {...row, mediaUrl: result.mediaUrl, locked: result.locked} : row));
      refreshSparks(owner);
    } catch (e) {
      if (!c.signal.aborted) reportSendError(e);
    } finally { unlocking.current = false; }
  }
  async function send(text: string, generationType = mode) {
    const c = ctl.current;
    if (!text.trim() || text.length > 4000 || sending.current || busy || !conversation || !c) return;
    sending.current = true;
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = bytes[6] & 15 | 64;
    bytes[8] = bytes[8] & 63 | 128;
    const hex = Array.from(bytes, b=>b.toString(16).padStart(2,"0")).join("");
    const requestId = [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-");
    lock(true);
    if (savedDraft) history.replaceState({...history.state, chatDraft:null}, "");
    write("");
    setEditingOption(false);
    fail("");
    setMessages((m) => [...m, { id: requestId, role: 2, content: text }]);
    setSendError("");
    let reply = "", owner = "";
    let confirmed = false;
    try {
      owner = await sparksOwner();
      if (c.signal.aborted) return;
      trackSparks(owner, requestId);
      await streamReply(
        {
          conversationId: conversation,
          clientRequestId: requestId,
          content: text,
          generationType,
        },
        c.signal,
        (event, data) => {
          if ((event === "usage" || event === "done") && settled(data, requestId)) confirmed = true;
          if (event === "start") {
            reply = String(data.messageId);
            setMessages((m) => [...m, { id: reply, role: 3, content: "", generatingImage: generationType === "IMAGE" }]);
          }
          if (event === "image" && reply) {
            const {imageId, mediaUrl, locked, unlockCoins} = data;
            setMessages(rows => rows.map(row => row.id === reply
              ? {...row, generatedImageId: imageId, mediaUrl, locked, unlockCoins, generatingImage:false} : row));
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
                      generatingImage: false, options: data.options,
                    },
              ),
            );
        },
      );
      if (generationType === "IMAGE" && !confirmed) refreshSparks(owner);
      checkSparks(owner, requestId, confirmed ? "settled" : "done");
    } catch (e) {
      const rejected = e instanceof ChatBillingError;
      if (owner) checkSparks(owner, requestId, rejected ? "rejected" : "interrupted");
      if (!c.signal.aborted) {
        reportSendError(e);
        if (rejected) {
          setMessages(rows => rows.filter(m => m.id !== requestId && !(m.id === reply && !m.content)));
          write(current => current || text);
        } else {
          setMessages(rows => rows.filter(row => row.id !== reply || row.content || row.mediaUrl));
          const history = await chat("conversations/messages", c.signal, {conversationId:conversation,page:"1",pageSize:"20"}).catch(() => null);
          if (history && !c.signal.aborted) {
            const restored = records(history).reverse();
            const ids = new Set(restored.map(row => String(row.id)));
            const hasPrompt = restored.some(row => row.clientRequestId === requestId && Number(row.role) === 2);
            setMessages(rows => [...rows.filter(row => !ids.has(String(row.id)) && !(hasPrompt && row.id === requestId)), ...restored]);
          }
        }
      }
    } finally {
      sending.current = false;
      if (!c.signal.aborted) lock(false);
    }
  }
  function selectCast(i:number) { setCastIndex(Math.max(0,Math.min(i,people.length-1))); expand(false); }
  const stamp = messages.slice().reverse().find(m => typeof m.createdAt === "string" && m.createdAt)?.createdAt;
  const messageDay = stamp ? new Date(stamp) : null;
  const dayLabel = messageDay && Number.isFinite(messageDay.getTime())
    ? (messageDay.toDateString() === new Date().toDateString() ? "Today" : stamp.slice(0, 10))
    : "";
  const current = people[Math.min(castIndex,people.length-1)];
  const balanceButton = <button className="sparkEntry" aria-label={wallet?.unavailable ? translate("Sparks balance unavailable. Open recharge.") : translate("Recharge Sparks")} onClick={sparks}><img src="/images/store/sparks_flame_glossy.webp" alt=""/> <span>{wallet?.value?.toLocaleString(currentLanguage()) ?? "—"} Sparks</span></button>;
  const castHeader = <header className="castHeader"><button aria-label={translate("Back")} onClick={back}><FlutterIcon name="caretLeft" size={20} /></button><div><small>{translate("Characters")}</small><strong>{story.data?.title}</strong></div>{balanceButton}</header>;
  if (!character && !loading && !error && current) return <section className="castPage">
    <div className="castTrack" ref={castTrack} onScroll={e=>{const i=Math.round(e.currentTarget.scrollLeft/e.currentTarget.clientWidth); if(i!==castIndex){selectCast(i);}}}>
      {people.map((p,i)=><div key={p.id ?? p.characterId}><Cover src={p.cover || p.characterCover}/>
        {i === castIndex && mediaUrl(p.videoCover) && <video aria-hidden="true" muted loop autoPlay playsInline src={mediaUrl(p.videoCover)} poster={mediaUrl(p.cover || p.characterCover)}/>}</div>)}
    </div>
    {castHeader}
    <section className="castInfo"><div className="castCount">{castIndex+1} / {people.length}<i/>{translate("Characters")}</div><h1>{current.name || current.characterName}</h1>
      {Array.isArray(current.tags) && <div className="castTags">{current.tags.filter((tag:unknown)=>typeof tag==="string").map((tag:string,i:number)=><span key={i}>{tag}</span>)}</div>}
      {(current.role || current.characterRole) && <p>{current.role || current.characterRole}</p>}
      {current.description && <button className="castDescription" aria-expanded={expanded} onClick={()=>expand(!expanded)}>{current.description}</button>}
      <div className="castPortraits">{people.map((p,i)=><button key={p.id ?? p.characterId} aria-label={p.name || p.characterName} aria-pressed={castIndex===i}
        onClick={()=>castTrack.current?.scrollTo({left:i*castTrack.current.clientWidth,behavior:"smooth"})}><Cover src={p.cover || p.characterCover}/></button>)}</div>
      <button className="castChatAction" onClick={()=>go("/characters/"+work+"/"+(current.id ?? current.characterId))}><FlutterIcon name="chatTeardropDots" size={18} /><b>{translate("Chat with")} {current.name || current.characterName}</b><FlutterIcon name="arrowRight" size={19} /></button>
    </section>
  </section>;
  return (
    <div className={character ? "conversationPage" : "castPage"} ref={chatPage}>
      {character && !hideArt && <div className="conversationArt" aria-hidden="true"><Cover src={person?.chatBackground || person?.cover || person?.characterCover}/></div>}
      {character ? <header className="castHeader"><button onClick={back} aria-label={translate("Back")}><FlutterIcon name="caretLeft" size={18} /></button><button className="switchCharacter" onClick={()=>showPicker(true)} aria-label={translate("Switch character")}><strong>{person?.name || person?.characterName || translate("Characters")}</strong><FlutterIcon name="keyboard_arrow_down_rounded" size={19} /></button>{balanceButton}</header> : castHeader}
      {picker && <Sheet title={translate("Your cast")} close={()=>showPicker(false)}>{people.map(p=>{
        const id = String(p.id ?? p.characterId);
        return <button className="chatPickerRow" key={id} aria-pressed={id===character} onClick={()=>{showPicker(false); if(id!==character) go("/characters/"+work+"/"+id);}}><Cover src={p.cover || p.characterCover}/>{p.name || p.characterName}</button>;
      })}{!loading && !error && !people.length && <p>{translate("No characters available yet.")}</p>}</Sheet>}
      <Notice state={{ loading, error, retry: () => reload((n) => n + 1) }} />
      {!loading && !error && !character && <Empty>{translate("No characters available yet.")}</Empty>}
      {profile && <Sheet variant="login" title={translate("Before we begin")} close={back}>
        <p>{translate("Add your nickname and birthday to start chatting.")}</p>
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
            placeholder={translate("Nickname")}
          />
          <input
            type="date"
            name="birthday"
            required
            max={new Date().toLocaleDateString("en-CA")}
            onClick={(event) => {
              if (navigator.userActivation?.isActive !== false) {
                event.currentTarget.showPicker?.();
              }
            }}
          />
          <button disabled={busy} className="primary">
            {translate("Start chatting")}
          </button>
          {error && <TransientNotice message={error} />}
        </form>
      </Sheet>}
      {conversation && (
        <>
          <article className="messages"><div className="messageStack">
            {dayLabel && <small className="chatDate">{dayLabel}</small>}
            {hasOlder && <button disabled={busy} onClick={earlier}>{translate("Earlier messages")}</button>}
            {messages.filter(m=>Number(m.role)!==1).map((m, i) => (
              <div className={+m.role === 2 ? "chatMessage sent" : "chatMessage received"} key={m.id || i}>
                {m.narration && <small>{m.narration}</small>}
                {m.content && <p>{m.content}</p>}
                {(m.generatingImage || m.mediaUrl || Number(m.contentType) === 2) &&
                  <ChatImageCard message={m} unlock={() => unlockImage(m)}/>}
              </div>
            ))}
            {mode === "CHAT" && !editingOption && messages.at(-1)?.options?.map((v: string,i:number) => (
              <div className="replySuggestion" key={i}>
                <button aria-label={translate("Edit suggestion") + " "+(i+1)} disabled={busy || !!error} onClick={()=>{write(v);setEditingOption(true);input.current?.focus();}}><FlutterIcon name="pencilSimple" size={18} /></button>
                <button disabled={busy || !!error} onClick={()=>send(v)}>{v}</button>
                <button aria-label={translate("Send suggestion") + " "+(i+1)} disabled={busy || !!error} onClick={()=>send(v)}><FlutterIcon name="arrowUp" size={18} /></button>
              </div>
            ))}
            {sendError && <div className="chatStatus" role="status">{sendError}
              {needsSparks && <button onClick={sparks}>{session() ? translate("Get Sparks") : translate("Sign in")}</button>}
            </div>}
            </div>
          </article>
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              void send(draft);
            }}
          >
            <div className="composerModes" aria-label={translate("Message mode")}>
              <button type="button" aria-pressed={mode === "CHAT"} onClick={()=>setMode("CHAT")}>{translate("Chat")}</button>
              <button type="button" aria-pressed={mode === "IMAGE"} onClick={()=>setMode("IMAGE")}>{translate("Image")}</button>
            </div>

            <div className="composerLine"><textarea
              rows={1}
              maxLength={4000}
              ref={input}
              value={draft}
              onChange={(e) => {write(e.target.value);if(!e.target.value)setEditingOption(false);}}
              placeholder={mode === "IMAGE" ? translate("Describe a scene…") : translate("Message") + " "+(person?.name || person?.characterName || "")+"…"}
            />
            <button
              disabled={busy || !!error || !draft.trim()}
              aria-label={mode === "IMAGE" ? translate("Generate image") : translate("Send")}
            >
              <FlutterIcon name="paperPlaneTilt" size={20} />
            </button></div>
          </form>
        </>
      )}
    </div>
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
      <FlutterIcon name="chatTeardropDots" size={20} />
      {translate("AI Chat")}
    </button>
  ) : null;
}
