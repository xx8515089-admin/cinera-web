"use client";
import TransientNotice from "./TransientNotice";
import { legalUrl, currentLanguage } from "../lib/language";
import { translate } from "../lib/messages";
import FlutterIcon from "./FlutterIcon";
import { useState } from "react";
import { api, records, Row, useData } from "../lib/client";
import { Notice, Sheet } from "./UI";
const currencySymbols: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", CNY: "¥", RMB: "¥", JPY: "¥" };

function subscriptionPrice(item: Row) {
  if (item.price == null || String(item.price).trim() === "" || !Number.isFinite(Number(item.price))) return "";
  const currency = String(item.currency ?? "").trim().toUpperCase();
  return (currencySymbols[currency] ?? (currency ? currency + " " : "")) + Number(item.price).toFixed(2);
}

function subscriptionTimeline(item: Row) {
  for (const [field, label] of [["renewalDate", "Renews on"], ["expirationDate", "Expires on"], ["purchaseDate", "Purchased on"]]) {
    const raw = String(item[field] ?? "").trim();
    if (!raw) continue;
    const date = new Date(raw.replace(" ", "T"));
    return translate(label) + " " + (Number.isNaN(date.getTime()) ? raw :
      date.toLocaleDateString(currentLanguage(), { month: "long", day: "numeric", year: "numeric", timeZone: /Z$|[+-]\d{2}:?\d{2}$|^\d{4}-\d{2}-\d{2}$/.test(raw) ? "UTC" : undefined }));
  }
  return "";
}

export default function Subscriptions({
  state,
}: {
  state: { data?: Row; error?: string; loading?: boolean; retry: () => void };
}) {
  const [action, select] = useState<{
      kind: "cancel" | "refund";
      order: string;
    }>(),
    [busy, setBusy] = useState(false),
    [error, fail] = useState("");
  const [detail,inspect] = useState<Row>(), [options,showPlans] = useState(false), [plan,choosePlan] = useState<number>();
  const plans = useData(options ? "payment/subscription/plan/change/list" : null);
  const selectedPlan = records(plans.data?.plans).find(p => p.memberId === plan);
  const canChange = !!detail?.payName && Number(plans.data?.canChange) === 1 && Number(selectedPlan?.canSelect) === 1 &&
    Number(plan) > 0 && Number(plan) !== Number(plans.data?.selectedMemberId);
  async function changePlan() {
    if (!canChange || busy) return;
    setBusy(true); fail("");
    try {
      await api("payment/member",{}, {memberId:plan,payName:detail!.payName,skitId:"",targetUrl:location.origin+"/me/subscriptions",cancelUrl:location.href});
      showPlans(false); inspect(undefined); state.retry();
    } catch(e) {fail((e as Error).message);}
    finally {setBusy(false);}
  }
  const logo = String(state.data?.logo ?? "").trim();
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!action || busy) return;
    const reason = String(
      new FormData(e.currentTarget).get("reason") || "",
    ).trim();
    setBusy(true);
    fail("");
    try {
      if (action.kind === "cancel")
        await api("payment/subscription/cancel", {}, {});
      else
        await api(
          "payment/subscription/refund/apply",
          {},
          { orderId: action.order, reason },
        );
      select(undefined); inspect(undefined);
      state.retry();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="subscriptionList">
      <Notice state={state} />
      {state.data && !state.loading && !state.error && ["active", "inactive"].map(group => {
        const items = records(state.data?.[group]);
        return <section key={group}>
          <h2>{group === "active" ? translate("Active") : translate("Inactive")}</h2>
          <div className="subscriptionGroup">
            {items.length === 0 && <p>{translate(group === "active" ? "No active subscriptions" : "No inactive subscriptions")}</p>}
            {items.map(item => <button className="subscriptionRecord" key={item.orderId} onClick={() => {inspect(item); fail("");}}>
              <span className="subscriptionLogo">
                <FlutterIcon name="subscriptions_rounded" size={25} />
                {/^https?:\/\//i.test(logo) && <img key={logo} src={logo} alt="" onError={e => { e.currentTarget.hidden = true; }} />}
              </span>
              <span className="subscriptionCopy">
                <strong>{state.data?.name || item.name || translate("Subscription")}</strong>
                <span>{item.description || item.payName || item.name || translate("Subscription")}</span>
                <small>{subscriptionTimeline(item)}</small>
              </span>
              <span className="subscriptionPrice">{subscriptionPrice(item)}</span>
              <FlutterIcon name="chevron_right_rounded" size={23} />
            </button>)}
          </div>
        </section>;
      })}
      {detail && !action && !options && <Sheet title={detail.name || translate("Subscription")} variant="subscription" close={()=>inspect(undefined)}>
        <p>{detail.description || detail.payName}</p><p>{[subscriptionPrice(detail), detail.payName].filter(Boolean).join(" · ")}</p>
        <p>{detail.renewalDate ? translate("Renews on") + " "+detail.renewalDate : detail.expirationDate ? translate("Expires on") + " "+detail.expirationDate : detail.purchaseDate ? translate("Purchased on") + " "+detail.purchaseDate : ""}</p>
        <button className="row" onClick={()=>{choosePlan(undefined);fail("");showPlans(true);}}>{translate("View Plans")}</button>
        {+detail.canCancel === 1 && <button className="row" onClick={()=>select({kind:"cancel",order:detail.orderId})}>{translate("Unsubscribe")}</button>}
        {+detail.canRefund === 1 && <button className="row" onClick={()=>select({kind:"refund",order:detail.orderId})}>{translate("Request a Refund")}</button>}
        <a href={legalUrl("subscription_terms")} target="_blank" rel="noopener">{translate("About Subscriptions and Privacy")}</a>
      </Sheet>}
      {options && <Sheet title={translate("Available options")} variant="subscription" close={()=>{if(!busy) showPlans(false);}}>
        <Notice state={plans}/>{records(plans.data?.plans).map(p=><button className="subscriptionTile" key={p.memberId}
          aria-pressed={Number(plan ?? plans.data?.selectedMemberId) === Number(p.memberId)}
          disabled={busy || (Number(p.canSelect)!==1 && p.memberId!==plans.data?.selectedMemberId)}
          onClick={()=>choosePlan(p.memberId)}>{p.title}<small>{p.priceText || p.billingPriceText}</small></button>)}
        {plans.data && !plans.loading && !plans.error && !records(plans.data.plans).length && <p>{translate("No subscription plans available")}</p>}
        {canChange && <button className="primary" disabled={busy} onClick={changePlan}>{translate("Change Subscription")}</button>}
        {error && <TransientNotice message={error} />}
      </Sheet>}
      {action && (
        <Sheet variant={action.kind === "cancel" ? "confirmation" : "subscription"}
          title={
            action.kind === "cancel" ? translate("Cancel Subscription") : translate("Request Refund")
          }
          close={() => {
            if (!busy) select(undefined);
          }}
        >
          <form onSubmit={submit}>
            {action.kind === "refund" ? (
              <textarea name="reason" required placeholder={translate("Reason")} />
            ) : (
              <p>{translate("Confirm cancellation of your subscription?")}</p>
            )}
            {error && <TransientNotice message={error} />}
            {action.kind === "cancel" && <button type="button" disabled={busy} onClick={() => select(undefined)}>{translate("Cancel")}</button>}
            <button className="primary" disabled={busy}>
              {translate("Confirm")}
            </button>
          </form>
        </Sheet>
      )}
    </article>
  );
}
