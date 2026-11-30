"use client";
import { prepareChatLogin } from "../lib/chat";
import Subscriptions from "./Subscriptions";
import { useRef, useState } from "react";
import {
  api,
  go,
  isMember,
  mediaUrl,
  link,
  records,
  Row,
  session,
  useData,
} from "../lib/client";
import { Cover, Empty, Head, Notice, Sheet } from "./UI";
import { legacyCards, Pager } from "./Catalog";
import { readHistory } from "../lib/history";
function tokenFrom(r: Row): string {
  for (const [k, v] of Object.entries(r || {})) {
    if (
      [
        "authorization",
        "token",
        "accessToken",
        "access_token",
        "authToken",
      ].includes(k) &&
      typeof v === "string" &&
      v
    )
      return v;
    if (v && typeof v === "object") {
      const t = tokenFrom(v);
      if (t) return t;
    }
  }
  return "";
}
export function Login({ close }: { close: () => void }) {
  const [step, set] = useState("email"),
    [email, emailSet] = useState(""),
    [pw, password] = useState(""),
    [code, codeSet] = useState(""),
    [busy, lock] = useState(false),
    [msg, say] = useState("");
  const label: Record<string, string> = {
    email: "Continue",
    new: "Sign Up",
    login: "Sign In",
    reset: "Reset & Sign In",
  };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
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
          type: "email",
          accountId: email,
          email,
          password: pw,
          ...(prepareId ? { prepareId } : {}),
        },
      );
      const t = tokenFrom(r);
      if (!t) throw Error("Sign-in was not confirmed.");
      session(t);
      close();
    } catch (e) {
      say((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <Sheet variant="login"
      title={
        {
          email: "Welcome",
          new: "Create Account",
          login: "Welcome Back",
          reset: "Reset Password",
        }[step] || ""
      }
      close={close}
    >
      <p>
        {
          {
            email: "Enter your email to continue",
            new: "Create a password to start watching",
            login: "Sign in to continue watching",
            reset: "Set a password to log in",
          }[step]
        }
      </p>
      <form onSubmit={submit}>
        <input
          type="email"
          required
          autoFocus
          placeholder="Email"
          autoComplete="email"
          readOnly={step !== "email"}
          value={email}
          onChange={(e) => emailSet(e.target.value.trim())}
        />
        {step !== "email" && (
          <input
            type="password"
            required
            placeholder="Password"
            autoComplete={
              step === "login" ? "current-password" : "new-password"
            }
            value={pw}
            onChange={(e) => password(e.target.value)}
          />
        )}
        {step === "reset" && (
          <>
            <input
              placeholder="Verification code"
              required
              value={code}
              onChange={(e) => codeSet(e.target.value)}
            />
            <button
              disabled={busy}
              type="button"
              onClick={async () => {
                lock(true);
                try {
                  await api("user/sendVerifyCode", {}, { email });
                  say("Code sent");
                } catch (e) {
                  say((e as Error).message);
                } finally {
                  lock(false);
                }
              }}
            >
              Send Code
            </button>
          </>
        )}
        {step === "login" && (
          <button type="button" onClick={() => set("reset")}>
            Forgot Password?
          </button>
        )}
        <button className="primary" disabled={busy}>
          {label[step]}
        </button>
      </form>
      {msg && <p role="status">{msg}</p>}
    </Sheet>
  );
}
const menu = [
  ["account", "Account Management"],
  ["achievements", "Achievements"],
  ["coins", "Coins Record"],
  ["orders", "Order Management"],
  ["subscriptions", "Subscription Management"],
  ["terms", "Terms Of Service"],
  ["feedback", "Feedback"],
  ["privacy", "Privacy Policy"],
  ["language", "Language"],
];
export const protectedPages = ["account", "coins", "orders", "subscriptions"];
export function Me({ info, login }: { info: Row; login: () => void }) {
  const [confirm, set] = useState(false);
  return (
    <div className="me">
      <h3>Me</h3>
      <div className="profile">
        {session() ? (
          <>
            <div className="avatar">
              {mediaUrl(info?.profile) ? (
                <img src={info.profile} alt="" />
              ) : (
                (info?.nickname || "U")[0]
              )}
            </div>
            <b>{info?.nickname || "User"}</b>
            <button onClick={() => go("/store/coin")}>
              <img src="/images/coin.png" width="22" alt="Coins" />{" "}
              {info?.balance ?? 0}{" "}
              <img src="/images/add.png" width="20" alt="Add" />
            </button>
          </>
        ) : (
          <button className="primary" onClick={login}>
            Sign In
          </button>
        )}
      </div>
      <button className="member" onClick={() => go("/store/member")}>
        <img className="memberCrown" src="/images/ic_crown.png" alt="" />
        <h2>Unlimited Drama</h2>
        <p>
          {isMember(info)
            ? "Member active"
            : "Enjoy exclusive series, movies and more."}
        </p>
        <b>JOIN NOW</b>
      </button>
      <div className="menu">
        {menu
          .filter(
            ([id]) =>
              id !== "subscriptions" || localStorage.getItem("channelId"),
          )
          .map(([id, title]) => (
            <button
              key={id}
              onClick={() => {
                if (protectedPages.includes(id) && !session()) login();
                else go("/me/" + id);
              }}
            >
              {title}
              <img width="16" src="/images/arrow-right2.png" alt="" />
            </button>
          ))}
      </div>
      {session() && (
        <button className="row" onClick={() => set(true)}>
          Sign Out
        </button>
      )}
      {confirm && (
        <Sheet variant="confirmation" title="Sign Out" close={() => set(false)}>
          <p>Are you sure you want to sign out?</p>
          <button onClick={() => set(false)}>Cancel</button>
          <button
            className="primary"
            onClick={() => {
              session("");
              set(false);
            }}
          >
            Sign Out
          </button>
        </Sheet>
      )}
    </div>
  );
}
export function ProfilePage({
  id,
  info,
  login,
}: {
  id: string;
  info: Row;
  login: () => void;
}) {
  const [page, setPage] = useState(1),
    [msg, say] = useState(""),
    [busy, lock] = useState(false),
    [language, setLang] = useState(localStorage.getItem("language") || "en");
  const [deleting, confirmDelete] = useState(false);
  const path: Record<string, string> = {
    coins: "user/coinRecord/list",
    orders: "payment/orderRecord/list",
    subscriptions: "payment/subscription/list",
  };
  const denied = protectedPages.includes(id) && !session();
  const r = useData((!denied && path[id]) || null, {
    page: String(page),
    pageSize: "20",
  });
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    lock(true);
    try {
      await api(
        id === "feedback" ? "user/feedback/submit" : "user/bindEmail",
        {},
        id === "feedback" ? { ...data, feedbackType: 2 } : data,
      );
      say(id === "feedback" ? "Feedback submitted" : "Email linked");
    } catch (e) {
      say((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <Head title={menu.find((m) => m[0] === id)?.[1] || ""} />
      {denied ? (
        <button className="primary" onClick={login}>
          Sign In
        </button>
      ) : (
        <>
          {["terms", "privacy"].includes(id) && (
            <iframe
              className="legal"
              title={id}
              src={
                "/legal/" +
                (id === "terms" ? "terms_of_service" : "privacy_policy") +
                ".html"
              }
            />
          )}
          {id === "language" && (
            <div className="menu">
              {[
                ["en", "English"],
                ["es", "Español"],
                ["pt", "Português"],
                ["ar", "العربية"],
              ].map(([k, v]) => (
                <button
                  key={k}
                  onClick={() => {
                    localStorage.setItem("language", k);
                    setLang(k);
                    dispatchEvent(new Event("languagechange"));
                  }}
                >
                  {v}
                  {language === k ? "　✓" : ""}
                </button>
              ))}
            </div>
          )}
          {id === "achievements" && (
            <article>
              <h2>Your progress</h2>
              <div className="award">
                <img src="/images/achievement_progress.png" alt="" />6 badges
                earned
              </div>
              <h2>Awards</h2>
              <small>6 of 24 unlocked</small>
              <div className="awards">
                {[
                  "First Episode",
                  "Binge Watcher",
                  "Season Complete",
                  "Seven Day Streak",
                  "Heart Collector",
                  "Story Veteran",
                ].map((a) => (
                  <div key={a}>
                    <img
                      src={
                        "/images/achievement_" +
                        a.toLowerCase().replaceAll(" ", "_") +
                        ".png"
                      }
                      alt=""
                    />
                    <b>{a}</b>
                  </div>
                ))}
              </div>
              <h2>Next milestone</h2>
              <p>Save 25 series　10 / 25</p>
              <progress value="10" max="25" />
            </article>
          )}
          {id === "account" && info?.bindEmail && (
            <p className="row">{info.bindEmail}</p>
          )}
          {(id === "feedback" || (id === "account" && !info?.bindEmail)) && (
            <form onSubmit={submit}>
              {id === "feedback" ? (
                <>
                  <textarea
                    required
                    name="content"
                    placeholder="Tell us more"
                  />
                  <input name="contact" placeholder="Contact (optional)" />
                </>
              ) : (
                <>
                  <p>{info?.email || "Bind email"}</p>
                  <input
                    type="email"
                    required
                    name="email"
                    placeholder="Email"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async (e) => {
                      const input = e.currentTarget.form?.elements.namedItem(
                        "email",
                      ) as HTMLInputElement;
                      if (!input.reportValidity()) return;
                      lock(true);
                      try {
                        await api(
                          "user/sendVerifyCode",
                          {},
                          { email: input.value },
                        );
                        say("Code sent");
                      } catch (e) {
                        say((e as Error).message);
                      } finally {
                        lock(false);
                      }
                    }}
                  >
                    Send Code
                  </button>
                  <input required name="code" placeholder="Verification code" />
                </>
              )}
              <button className="primary" disabled={busy}>
                Submit
              </button>
            </form>
          )}
          {id === "account" && (
            <>
              <button className="row" onClick={() => confirmDelete(true)}>
                Delete Account
              </button>
              {deleting && (
                <Sheet variant="confirmation"
                  title="Delete Account"
                  close={() => {
                    if (!busy) confirmDelete(false);
                  }}
                >
                  <p>
                    Are you sure you want to permanently delete your account?
                  </p>
                  <button onClick={() => confirmDelete(false)}>Cancel</button>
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
                    Delete
                  </button>
                </Sheet>
              )}
            </>
          )}
          {id === "subscriptions" && <Subscriptions state={r} />}
          {path[id] && id !== "subscriptions" && (
            <>
              <Notice state={r} />
              {records(r.data).map((v, i) => (
                <div className="row" key={i}>
                  <b>{v.name || v.orderId || v.describe || v.coin}</b>
                  <small>{v.createTime || v.createdAt}</small>
                </div>
              ))}
              {r.data && !records(r.data).length && (
                <Empty>No records yet</Empty>
              )}
              <Pager page={page} set={setPage} data={r.data} />
            </>
          )}
        </>
      )}
      {msg && <p role="status">{msg}</p>}
    </>
  );
}
const libraryTabs = ["Collect", "History", "Like"];
export function MyList({ scope, login }: { scope: string; login: () => void }) {
  const [active, setActive] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  return (
    <div className="library">
      <h3>My List</h3>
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
            {tab}
          </button>
        ))}
      </div>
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
          <LibraryPanel
            key={tab}
            tab={tab}
            active={active === i}
            scope={scope}
            login={login}
          />
        ))}
      </div>
    </div>
  );
}
function LibraryPanel({
  tab,
  active,
  scope,
  login,
}: {
  tab: string;
  active: boolean;
  scope: string;
  login: () => void;
}) {
  const [page, pageSet] = useState(1);
  const [editing, edit] = useState(false),
    [selected, choose] = useState<string[]>([]),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  async function remove() {
    if (!selected.length || busy) return;
    lock(true);
    try {
      if (tab === "History") {
        localStorage.setItem(
          "history:" + scope,
          JSON.stringify(
            readHistory(scope).filter(
              (i) => !selected.includes(i.itemType + ":" + i.itemKey),
            ),
          ),
        );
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
      r.retry();
    } catch (e) {
      fail((e as Error).message);
      r.retry();
    } finally {
      lock(false);
    }
  }
  const path = tab === "Like" ? "skit/myLikeList" : "skit/myCollectList";
  const r = useData(active && session() && tab !== "History" ? path : null, {
    page: String(page),
    pageSize: "20",
  });
  const items: Row[] = tab === "History" ? readHistory(scope) : legacyCards(r.data);
  return (
    <div className="libraryPanel" aria-hidden={!active} inert={!active}>
      <Notice state={r} />
      {!!items.length && (
        <>
          <div className="libraryTools">
            <span>
              {editing
                ? selected.length + " Selected"
                : items.length + " Short Dramas In The List"}
            </span>
            <button
              aria-label={editing ? "Done" : "Edit"}
              onClick={() => {
                edit(!editing);
                choose([]);
              }}
            >
              {editing ? (
                "Done"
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
                    <span className="libraryCheck">{checked ? "✓" : ""}</span>
                  )}
                  <Cover src={i.cover} />
                  {history && (
                    <span className="historyInfo">
                      <b>{i.title}</b>
                      {i.genre && <small>{i.genre}</small>}
                      <small>
                        {+i.itemType !== 4 && percent + "% · "}
                        {i.episodeName ||
                          "Episode " + (Number(i.episode || 0) + 1)}
                      </small>
                      {+i.itemType !== 4 && <progress max="100" value={percent} />}
                      {i.viewedAt && (
                        <small>
                          {days === 0
                            ? "Viewed Today"
                            : days === 1
                              ? "Viewed Yesterday"
                              : "Viewed " + days + " Days Ago"}
                        </small>
                      )}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {editing && (
            <button
              className="libraryRemove"
              disabled={busy || !selected.length}
              onClick={remove}
            >
              Remove ({selected.length})
            </button>
          )}
          {error && <p role="alert">{error}</p>}
        </>
      )}
      {!items.length && !r.loading && !r.error && (
        <div className="libraryEmpty">
          <img src="/images/empty.png" width="54" height="52" alt="" />
          <strong>
            {!session() && tab !== "History"
              ? "Sign in to view your list"
              : "No saved series"}
          </strong>
          <span>
            {!session() && tab !== "History"
              ? "Your collect and like list will appear here."
              : "Go To Chapter Details — Add To\nFavorites"}
          </span>
          <button
            onClick={
              !session() && tab !== "History" ? login : () => go("/discover")
            }
          >
            {!session() && tab !== "History" ? "Sign In" : "Go to Read"}
          </button>
        </div>
      )}
      <Pager page={page} set={pageSet} data={r.data} />
    </div>
  );
}
export function Store({
  type,
  login,
  info,
}: {
  type: string;
  login: () => void;
  info: Row;
}) {
  const coin = type === "coin",
    r = useData(
      coin ? "payment/coin/price/list" : "payment/subscription/price/list",
    ),
    ways = useData("payment/payWay/list");
  const [item, choose] = useState<Row>(),
    [way, method] = useState(""),
    [error, fail] = useState(""),
    [busy, lock] = useState(false);
  const products = records(r.data).filter((p) => Number(p.status ?? 1) === 1),
    methods = records(ways.data).filter(
      (p) =>
        !!localStorage.getItem("channelId") &&
        Number(p.status ?? 1) === 1 &&
        !/apple|appstore|iap|in.app.purchase/i.test(p.name),
    );
  async function order() {
    if (!session()) {
      login();
      return;
    }
    if (!item || !way || busy) return;
    lock(true);
    try {
      const result = await api(
        "payment/" + (coin ? "coin" : "member"),
        {},
        {
          [coin ? "coinId" : "memberId"]: item.id,
          payName: way,
          skitId: "",
          targetUrl: location.origin + "/me/orders",
          cancelUrl: location.href,
        },
      );
      const url = mediaUrl(
        result.url ||
          result.payUrl ||
          result.paymentUrl ||
          result.checkoutUrl ||
          result.redirectUrl ||
          result.paymentLink ||
          result.payLink,
      );
      if (!url) throw Error("Payment link unavailable");
      location.assign(url);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <Head title={coin ? "Coins" : "Unlimited Drama"} />
      <div className="tabs">
        <button onClick={() => go("/store/member")}>Membership</button>
        <button onClick={() => go("/store/coin")}>Coins</button>
      </div>
      <article>
        <Notice state={r} />
        {products.map((p) => (
          <button
            className={"row " + (item?.id === p.id ? "on" : "")}
            key={p.id}
            disabled={
              p.locked === true ||
              (p.isMemberSpecial === 1 && p.locked !== false)
            }
            onClick={() => choose(p)}
          >
            <b>{p.name || p.coin + " Coins"}</b>
            <span>{p.priceDescribe || p.currentCost}</span>
          </button>
        ))}
        {item && (
          <>
            <h2>Payment method</h2>
            <Notice state={ways} />
            {methods.map((p) => (
              <button
                className={"row " + (p.name === way ? "on" : "")}
                key={p.id}
                onClick={() => method(p.name)}
              >
                {p.name}
              </button>
            ))}
            {ways.data && !methods.length && (
              <Empty>No web payment methods available</Empty>
            )}
            <button className="primary" disabled={!way || busy} onClick={order}>
              Continue
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </article>
    </>
  );
}
