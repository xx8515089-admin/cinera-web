"use client";
import TransientNotice from "./TransientNotice";
import { formatPrice, currentLanguage } from "../lib/language";
import { translate } from "../lib/messages";
import { useSparksBalance } from "../lib/sparks";
import PaymentSkeleton from "./PaymentSkeleton";
import StoreCoinArt from "./StoreCoinArt";
import FlutterIcon from "./FlutterIcon";
import { useEffect, useRef, useState } from "react";
import { api, mediaUrl, records, Row, session, useData } from "../lib/client";
import { Head, Notice, Sheet } from "./UI";

const terms = [
  [
    "Pass Benefits and VIP Access",
    "Monthly and Annual Passes include the following benefits:\n\n• Instant coins — Receive the coins included in your plan when you purchase or renew your pass.\n\n• Daily rewards — Starting the day after purchase, log in daily to claim additional coins until your pass expires. No daily reward is issued on the purchase date, when instant coins are credited.\n\n• Ad-free viewing — Enjoy eligible stories without ads.\n\n• Priority customer support — Receive priority assistance.\n\nVIP access covers eligible premium short dramas, episodes, and exclusive content. Benefits and coin amounts are those shown for your selected plan. Use of VIP services is subject to the Terms of Use and Privacy Policy."
  ],
  [
    "Renewal and Cancellation",
    "Subscriptions renew automatically according to your selected billing cycle unless auto-renewal is turned off at least 24 hours before the next renewal date.\n\nUse Manage Subscriptions below or your payment provider settings to review, change, or cancel your subscription. Cancellation stops future renewals; current benefits remain available until the paid period ends. Deleting the app or stopping use does not cancel your subscription."
  ],
  [
    "Promotional Offers",
    "First-purchase promotions apply only to the first qualifying payment during the stated promotional period. They do not apply to renewals and cannot be transferred or carried over to later billing cycles."
  ],
  [
    "Coin Purchases and Refunds",
    "Coin packages can be used to unlock short drama episodes and other paid content. Before paying, confirm the total price, coin quantity, and intended use.\n\nOnce coins are credited, purchases are final and non-refundable except where required by applicable law or where a technical error is confirmed. Used coins, unlocked episodes, and consumed digital content are not eligible for refunds."
  ],
  [
    "VIP Refund Requests",
    "VIP refund requests submitted within 14 days of the original purchase date may be considered following review. Eligibility may be revoked if you have accessed, watched, downloaded, or otherwise used VIP-exclusive content or benefits during that period."
  ],
  [
    "Payment Issues and Support",
    "Keep your payment details valid and up to date. Invalid details, insufficient funds, or expired payment credentials may cause purchases or renewals to fail.\n\nFor failed payments, missing coins, duplicate charges, or other transaction issues, contact us through Me > Feedback or email kaij@cinerapro.com."
  ]
];

type Kind = "member" | "coin" | "sparks";
type Offer = { kind: Kind; product: Row };
const artwork = (name: string) => "/images/store/" + name + ".webp";
const flame = artwork("sparks_flame_glossy");
const available = (data: unknown) => records(data).filter(p => Number(p.status ?? 1) === 1);
const digital = "api/v2/digital-human/";
const catalogOrder = (a: Row, b: Row) => Number(a.sort ?? 0) - Number(b.sort ?? 0) || Number(a.id) - Number(b.id);
const amount = (p: Row) => p.currentCost ?? p.subscriptionPrice?.cost ?? p.onetimePrice?.cost ?? p.originalCost;
const cost = (p: Row, value = amount(p)) => {
  if (value == null || String(value).trim() === "") return "";
  if (p.points != null) return [p.currency, value].filter(v => v != null && v !== "").join(" ");
  return formatPrice(value, p.currency ?? p.subscriptionPrice?.currency ?? p.onetimePrice?.currency);
};
function planFields(p: Row) {
  const description = String(p.describe ?? "").trim();
  const suffix = description.split("/").slice(1).join("/").trim();
  const name = String(p.name ?? "Subscription").trim();
  const period = (name + " " + suffix).toLowerCase();
  const count = period.match(/\d+(?:\.\d+)?/)?.[0] ?? "1";
  const unit = (period.includes("year") ? "Year" : period.includes("week") ? "Week" : "Month") + (count === "1" ? "" : "s");
  const percent = Number(p.originalCost) > Number(amount(p)) ? Math.round((1 - Number(amount(p)) / Number(p.originalCost)) * 100) : 0;
  return {name: translate(name), count, unit, description, periodPrice:description.replace(/\s*\/\s*/g,"/") || cost(p),
    discount: String(p.priceDescribe || (percent ? percent + "% off" : "")),
    detail: p.priceDescribe || (p.immediateCoins != null && p.dailyCoins != null
      ? p.immediateCoins + " " + translate("immediately") + " + " + p.dailyCoins + " " + translate("daily") : suffix && "/ " + suffix)};
}
const locked = (p: Row) => p.locked === true || (Number(p.isMemberSpecial) === 1 && p.locked !== false);

function MethodLogo({method}: {method: Row}) {
  const src = mediaUrl(method.logo);
  const [failed, setFailed] = useState("");
  return src && src !== failed
    ? <img src={src} alt="" onError={() => setFailed(src)} />
    : <span>{method.name}</span>;
}

export default function Store({type, styleId, info, login, scope, beforeCheckout, onBack, requireUnlockedCoins, manageSubscriptions}: {
  manageSubscriptions: () => void;
  requireUnlockedCoins?: boolean; beforeCheckout?: () => void; onBack?: () => void;
  scope: string; type: string; styleId: number; info: Row; login: () => void;
}) {
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const sparks = type === "sparks";
  const selectionKey = JSON.stringify(["store", scope, type, styleId, localStorage.getItem("channelId")]);
  const [saved] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(selectionKey) || "{}") ?? {}; }
    catch { return {}; }
  });
  const [coinsTab, setCoinsTab] = useState<boolean>(saved.coinsTab ?? type === "coin");
  const [passSheet, showPassSheet] = useState(false);
  const passStore = styleId === 3 || styleId === 4;
  const signedIn = !!session();
  const plans = useData(!sparks ? "payment/subscription/price/list" : null);
  const coins = useData(!sparks ? "payment/coin/price/list" : null);
  const packs = useData(sparks && signedIn ? digital + "points/config/list" : null, {device:"web"});
  const balance = useSparksBalance(sparks && signedIn ? scope : null);
  const ways = useData(!sparks ? "payment/payWay/list" : signedIn ? digital + "points/paymentWays" : null,
    sparks ? {device:"web"} : {});
  const methods = available(ways.data).filter(p => {
    if (typeof p.name !== "string" || !p.name.trim()) return false;
    if (p.device && String(p.device).trim().toLowerCase() !== "web") return false;
    const name = p.name.toLowerCase().replace(/[\s_-]+/g, "");
    return !/apple|appstore|inapppurchase|^iap$|苹果/.test(name);
  });
  if (!sparks) methods.sort(catalogOrder);
  const [choices, setChoices] = useState<Partial<Record<Kind, string>>>(saved.choices ?? {});
  function choose({kind,product}: Offer) {
    setChoices(previous => ({...previous, [kind]:String(product.id)}));
  }
  const [expandedMethods, setExpandedMethods] = useState(false);
  const horizontalMethods = !sparks && styleId === 2;
  const collapsibleMethods = !horizontalMethods && methods.length > 3;
  const visibleMethods = collapsibleMethods && !expandedMethods ? methods.slice(0, 2) : methods;
  const [methodName, setMethod] = useState<string>(saved.methodName ?? "");
  useEffect(() => {
    try { sessionStorage.setItem(selectionKey, JSON.stringify({coinsTab, choices, methodName})); } catch {}
  }, [selectionKey, coinsTab, choices, methodName]);
  const preferredMethod = methods.find(p => p.name === methodName) ?? methods[0];
  const [busy, lock] = useState(false), [error, fail] = useState("");
  const submitting = useRef(false);
  const target = useRef<HTMLHeadingElement>(null);
  const scrolled = useRef(false);
  const sparkPacks = available(packs.data);
  const planList = available(plans.data).sort(catalogOrder), coinList = available(coins.data).filter(p => !requireUnlockedCoins || p.locked === false);
  const initial = sparks ? sparkPacks[0] : coinsTab ? coinList.find(p => !locked(p) && Number(p.isHot) === 1) ?? coinList.find(p => !locked(p)) : planList[0];
  const kind = sparks ? "sparks" : coinsTab ? "coin" : "member";
  const currentList = sparks ? sparkPacks : coinsTab ? coinList : planList;
  const current = currentList.find(p => String(p.id) === choices[kind] && (kind !== "coin" || !locked(p))) ?? initial;
  const selected: Offer | undefined = current && {kind, product:current};
  useEffect(() => {
    if (coinsTab && passStore && !plans.loading && !coins.loading && target.current && !scrolled.current) {
      scrolled.current = true;
      target.current.scrollIntoView({block:"start"});
    }
  }, [coinsTab, passStore, plans.loading, coins.loading]);
  async function pay(method: string, offer = selected) {
    if (!signedIn) { login(); return; }
    if (!offer || submitting.current || !methods.some(p => p.name === method)) return;
    const {kind, product} = offer;
    submitting.current = true; lock(true); fail("");
    try {
      const result = await api(kind === "sparks" ? digital + "points/purchase" : "payment/" + kind, {}, {
        [kind === "coin" ? "coinId" : kind === "member" ? "memberId" : "pointConfigId"]: product.id,
        ...(kind === "sparks" ? {} : {skitId:""}), payName:method,
        targetUrl:beforeCheckout ? location.href : location.origin + (kind === "sparks" ? "/store/sparks" : "/me/orders"), cancelUrl:location.href,
      });
      if (kind === "sparks" && (typeof result?.order_id !== "string" || !result.order_id.trim()))
        throw Error("Could not confirm the new order.");
      const url = new URL(kind === "sparks" ? result.url : result.url || result.payUrl || result.paymentUrl || result.checkoutUrl || result.redirectUrl || result.paymentLink || result.payLink);
      if (url.protocol !== "https:") throw Error("Payment link unavailable");
      if (!mounted.current) return;
      beforeCheckout?.();
      location.assign(url.href);
    } catch (e) { fail((e as Error).message); }
    finally { submitting.current = false; lock(false); }
  }
  const active = (p: Row, kind: Kind) => selected?.kind === kind && selected.product.id === p.id;
  function pick(kind: Kind, product: Row) {
    const offer = {kind,product};
    choose(offer); fail("");
    if (!passStore) return;
    if (passSheet) closePassSheet();
    if (preferredMethod) void pay(preferredMethod.name, offer);
  }
  function closePassSheet() {
    showPassSheet(false);
    coins.retry();
  }
  function switchTab(coin: boolean) {
    if (coinsTab === coin) return;
    setCoinsTab(coin); fail("");
  }
  function showPlans() {
    if (passStore) showPassSheet(true);
    else switchTab(false);
  }
  function coinGrid(products: Row[], premium: boolean) {
    const list = styleId === 1 || styleId === 2;
    return <div className={list ? "coinTiles coinOfferRows" : "coinTiles"}>{products.map(p => {
      const badge = Number(p.isHot) === 1 ? "HOT" : p.priceDescribe || p.describe || "";
      const banner = String(p.priceDescribe || badge).replace(/^(\d+(?:\.\d+)?)%\s*off$/i,
        (_, percent) => percent + translate("% off"));
      const bonus = Number(p.awardCoin) || 0;
      return <button key={p.id} disabled={busy || (locked(p) ? !premium : passStore && !preferredMethod)}
        data-premium={premium} data-locked={locked(p)} aria-pressed={active(p,"coin")} onClick={() => locked(p) ? showPlans() : pick("coin",p)}>
        {list ? <span><strong>{p.coin ?? 0}{bonus > 0 && " + " + bonus} {translate("Coins")}</strong>
          <small>{bonus > 0 ? [badge, "+" + bonus + " " + translate("coins")].filter(Boolean).join(" ") : badge || translate("Standard coin package")}</small></span>
          : <><span className="coinBadge">{banner}</span><strong>{p.coin ?? 0}</strong>
            {styleId === 0 && bonus > 0 && <small>+{bonus} {translate("Bonus")}</small>}
            <StoreCoinArt coins={Number(p.coin)} />
            {styleId === 0 && p.describe && p.describe !== banner && <small>{p.describe}</small>}</>}
        <b>{locked(p) && <img src="/images/lock.png" width="14" height="14" alt="" />}{cost(p)}</b>
      </button>;
    })}</div>;
  }
  const passCards = <div className="passList" onScroll={styleId === 2 ? e => {
    const rail = e.currentTarget;
    const center = rail.getBoundingClientRect().left + rail.clientWidth / 2;
    let nearest = 0, distance = Infinity;
    Array.from(rail.children).forEach((card,i) => {
      const rect = card.getBoundingClientRect();
      const delta = Math.abs(rect.left + rect.width / 2 - center);
      if (delta < distance) { nearest = i; distance = delta; }
    });
    const product = planList[nearest];
    if (product && !active(product,"member")) choose({kind:"member",product});
  } : undefined}>{planList.map((p,index) => {
    const fields = planFields(p);
    const benefits = [
      ["Instant Full Access", "No Ads. No Waiting.", "Ultra HD on Demand"],
      ["Fresh Hits, All Yours", "Binge Without Breaks", "Crystal-Clear Streaming"],
      ["A Full Year Unlocked", "Zero Ads, All Year", "Premium HD Anytime"],
      ["More Stories for Less", "Watch Without Limits", "Smooth on Every Screen"],
    ];
    const benefitIndex = fields.unit.startsWith("Week") ? 0 : fields.unit.startsWith("Year") || Number(fields.count) >= 12 ? 2
      : Number(fields.count) <= 1 ? 1 : index % benefits.length;
    const points = fields.description.match(/^(.*?)\b(points)\b(.*)$/i);
    const original = p.originalCost != null && cost(p,p.originalCost) !== cost(p) && <del>{cost(p,p.originalCost)}</del>;
    return <button className={passStore ? "passCard passStoreCard" : "passCard"} disabled={busy || (passStore && !preferredMethod)} key={p.id} data-featured={Number(p.isHot) === 1}
      aria-pressed={active(p,"member")} onClick={e => {
        pick("member",p);
        if (styleId === 2) {
          const card = e.currentTarget, rail = card.parentElement!;
          rail.scrollBy({left:card.getBoundingClientRect().left - rail.getBoundingClientRect().left +
            (card.offsetWidth - rail.clientWidth)/2,behavior:"smooth"});
        }
      }}>
      {passStore ? <>
        <span className="passCopy"><strong>{fields.name.replace(/\s+subscription\s+plan/i,"\nSubscription Plan")}</strong>
          {(fields.description || p.coin != null) && <em>{points ? <>{points[1]}<span>{points[2]}</span>{points[3]}</>
            : fields.description || <>{p.coin} <span>{translate("points")}</span></>}</em>}
          {fields.detail && <small>{fields.detail}</small>}</span><span className="passPrice">{original}<b>{cost(p)}</b></span>
      </> : styleId === 1 ? <>
        <span className="modernPlanTitle"><strong>{fields.name}</strong><em>{fields.discount}</em></span>
        {original}<span className="modernPlanPrice">{cost(p)}<b>{fields.periodPrice}</b></span>
      </> : styleId === 2 ? <>
        <span>{Number(p.isHot) === 1 && <small>{translate("Most Popular")}</small>}<strong>{fields.count}</strong>{translate(fields.unit)}</span>
        <span>{cost(p)}{active(p,"member") ? benefits[benefitIndex].map(line => <small key={line}>{translate(line)}</small>) : <>{fields.discount && <small>{fields.discount}</small>}{original}</>}<b>{fields.periodPrice}</b></span>
      </> : <><span><strong>{fields.name}</strong>{fields.discount && <small>{fields.discount}</small>}</span><span>{original}{cost(p)}<b>{fields.periodPrice}</b></span></>}
    </button>})}</div>;
  return <section className={'recharge style' + styleId + (sparks ? ' sparksStore' : '')}>
    <Head onBack={onBack} title={sparks ? translate("Recharge") : ""} action={sparks ? <span className="sparkBalance"><img alt="" src={flame}/><span>{balance?.value?.toLocaleString(currentLanguage()) ?? "—"} Sparks</span></span> :
      styleId === 3 ? <span className="storeCoinBalance"><StoreCoinArt size={24}/><span>{info.balance ?? 0}</span></span> : undefined}/>
    <div className="rechargeContent">
    {sparks ? <>
      <div className="sparkHero"><b><img src={flame} alt=""/> Sparks</b><h1>{translate("Power every conversation")}<br/>{translate("with AI Sparks.")}</h1></div>
      <h2>{translate("Choose a Sparks pack")}</h2>{packs.loading ? <PaymentSkeleton kind="sparks" styleId={styleId}/> : <Notice state={packs}/>}
      {sparkPacks.map(p => <button className="sparkPack" aria-pressed={active(p,"sparks")} key={p.id} onClick={() => choose({kind:"sparks",product:p})}>
        <span><b><img src={flame} alt=""/> {Number(p.points ?? 0).toLocaleString(currentLanguage())}</b> {Number(p.awardPoints) > 0 ? "+ " + Number(p.awardPoints).toLocaleString(currentLanguage()) + " " + translate("bonus Sparks") : "Sparks"}
        {Number(p.awardPoints) > 0 && <small>+{Number(p.points) + Number(p.awardPoints)} Sparks</small>}</span>
        <span>{p.originalCost != null && <del>{cost(p,p.originalCost)}</del>}<strong>{cost(p)}</strong></span></button>)}
      {!signedIn ? <p>{translate("Sign in before purchasing Sparks.")}</p> : packs.data && !sparkPacks.length && <p>{translate("Sparks packs are currently unavailable.")}</p>}
      <p className="sparkPaymentNote">{translate("Sparks are credited after payment confirmation. Check your balance when you close checkout.")}</p>
    </> : <>
      {!passStore && <div className="storeHero">{styleId === 2 && <img src={artwork("prime-member-gift-v3")} alt=""/>}
        <h1>{coinsTab ? translate("Top Up Coins") : styleId === 2 ? translate("Prime Member") : translate("Unlimited Drama Starts Here")}</h1><p>{coinsTab ? translate("Unlock episodes on demand with coins.") : styleId === 2 ? translate("Unlimited Premium Access.") : translate("Unlimited Access To Exclusive Short Dramas.")}</p>
        {type === "coin" && <div className="storeTabs">{["member","coin"].map((k,i) => <button key={k} aria-pressed={coinsTab === !!i} onClick={() => switchTab(k === "coin")}>{i ? translate("Coins") : translate("Prime Member")}</button>)}</div>}</div>}
      {(passStore || !coinsTab) && <>{passStore && <h2>{translate("Select a Subscription Plan")}</h2>}{plans.loading ? <PaymentSkeleton kind="member" styleId={styleId}/> : <Notice state={plans}/>}
        {styleId === 0 && selected?.kind === "member" && <div className="legacyPlan"><strong>{translate(String(selected.product.name ?? ""))}</strong><small>{selected.product.priceDescribe}</small><h1>{cost(selected.product)}</h1><p>{planFields(selected.product).periodPrice}</p>{["Unlock Every Hit","Watch Without Ads","Stream in Ultra HD"].map(line => <div key={line}><FlutterIcon name="check_rounded" size={16} /> {translate(line)}</div>)}</div>}
        {passCards}
        {plans.data && !planList.length && <p>{translate("Membership plans are unavailable.")}</p>}</>}
      {(passStore || coinsTab) && <>{(passStore && !coins.loading && coinList.some(p => !Number(p.isMemberSpecial))) && <h2 ref={target} className={passStore ? "passSectionTitle" : undefined}>{passStore ? translate("Points packs") : translate("Top Up Coins")}</h2>}{coins.loading ? <PaymentSkeleton kind="coin" styleId={styleId}/> : <Notice state={coins}/>}
        {coinGrid(coinList.filter(p => !Number(p.isMemberSpecial)), false)}
        {coinList.some(p => Number(p.isMemberSpecial)) && <><h2 className={passStore ? "passSectionTitle special" : undefined}>{translate("Special deal")}</h2>
          {coinList.some(p => Number(p.isMemberSpecial) && locked(p)) && <button className="unlockPass" onClick={showPlans}><img src="/images/lock.png" width="16" height="16" alt="" /> {translate("Get a Subscription Plan to Unlock")}</button>}
          {coinGrid(coinList.filter(p => Number(p.isMemberSpecial)), true)}</>}
        {coins.data && !coinList.length && <p>{translate("Coin packages are unavailable.")}</p>}</>}
    </>}
    {(!sparks || signedIn) && <section className="storeMethods" data-dense={sparks || styleId !== 0}>
      <header><h2>{translate("Payment Methods")}</h2>
        {collapsibleMethods && <button className="methodToggle" aria-expanded={expandedMethods}
          onClick={() => setExpandedMethods(!expandedMethods)}>{expandedMethods ? translate("Less") : translate("More")} <FlutterIcon name="keyboard_arrow_down_rounded" size={16}/></button>}
      </header>
      {ways.loading ? <PaymentSkeleton kind="methods" styleId={styleId}/> : <Notice state={ways}/>}
      <div className="methodGrid" data-horizontal={horizontalMethods}>
        {visibleMethods.map(p => <button key={p.id ?? p.name} aria-label={p.name} disabled={busy}
          aria-pressed={preferredMethod?.name === p.name} onClick={() => setMethod(p.name)}>
          <MethodLogo method={p}/>
        </button>)}
      </div>
      {ways.data && !methods.length && <p>{translate("No web payment methods available")}</p>}
    </section>}
    {error && <TransientNotice message={error} />}
    {!sparks && <div className="storeTerms">{terms.map(([title,body]) => <section key={title}><h3>{translate(title)}</h3><p>{translate(body)}</p></section>)}
        <h3>{translate("Manage Subscriptions")}</h3><button onClick={manageSubscriptions}>{translate("You can view, change, or cancel your subscriptions")}<FlutterIcon name="caretRight" size={20}/></button></div>
    }
    </div>
    {(sparks || !passStore) && <footer><button disabled={busy || (sparks ? signedIn && (!selected || !preferredMethod) : !selected || (signedIn && !preferredMethod))} onClick={() => {
      if (!signedIn) login();
      else if (preferredMethod) void pay(preferredMethod.name);
    }}>
      {sparks ? translate("Get More Sparks") + (selected ? " · " + cost(selected.product) : "") : translate("Continue")}</button></footer>}
    {passSheet && <Sheet variant="subscription" title={translate("Select a Subscription Plan")} close={closePassSheet}>
      {plans.loading ? <PaymentSkeleton kind="member" styleId={styleId}/> : <Notice state={plans}/>}{passCards}{plans.data && !planList.length && <p>{translate("Membership plans are unavailable.")}</p>}
    </Sheet>}
  </section>;
}
