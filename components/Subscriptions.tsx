"use client";
import FlutterIcon from "./FlutterIcon";
import { useState } from "react";
import { api, records, Row, useData } from "../lib/client";
import { Empty, Notice, Sheet } from "./UI";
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
  const list = [
    ...records(state.data?.active),
    ...records(state.data?.inactive),
  ];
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
    <article>
      <Notice state={state} />
      {state.data && !list.length && <Empty>No subscriptions yet</Empty>}
      {["active","inactive"].map(group => records(state.data?.[group]).length > 0 && <section key={group}>
        <h2>{group === "active" ? "Active" : "Inactive"}</h2>
        {records(state.data?.[group]).map(v => <button className="subscriptionTile" key={v.orderId} onClick={()=>{inspect(v);fail("");}}>
          <span><strong>{v.name || "Subscription"}</strong><small>{v.description || v.payName}</small></span><FlutterIcon name="caretRight" size={16} /></button>)}
      </section>)}
      {detail && !action && !options && <Sheet title={detail.name || "Subscription"} variant="subscription" close={()=>inspect(undefined)}>
        <p>{detail.description || detail.payName}</p><p>{detail.currency || "USD"} {Number(detail.price||0).toFixed(2)} · {detail.payName}</p>
        <p>{detail.renewalDate ? "Renews on "+detail.renewalDate : detail.expirationDate ? "Expires on "+detail.expirationDate : detail.purchaseDate ? "Purchased on "+detail.purchaseDate : ""}</p>
        <button className="row" onClick={()=>{choosePlan(undefined);fail("");showPlans(true);}}>View Plans</button>
        {+detail.canCancel === 1 && <button className="row" onClick={()=>select({kind:"cancel",order:detail.orderId})}>Unsubscribe</button>}
        {+detail.canRefund === 1 && <button className="row" onClick={()=>select({kind:"refund",order:detail.orderId})}>Request a Refund</button>}
        <a href="/legal/subscription_terms.html" target="_blank" rel="noopener">About Subscriptions and Privacy</a>
      </Sheet>}
      {options && <Sheet title="Available options" variant="subscription" close={()=>{if(!busy) showPlans(false);}}>
        <Notice state={plans}/>{records(plans.data?.plans).map(p=><button className="subscriptionTile" key={p.memberId}
          aria-pressed={Number(plan ?? plans.data?.selectedMemberId) === Number(p.memberId)}
          disabled={busy || (Number(p.canSelect)!==1 && p.memberId!==plans.data?.selectedMemberId)}
          onClick={()=>choosePlan(p.memberId)}>{p.title}<small>{p.priceText || p.billingPriceText}</small></button>)}
        {canChange && <button className="primary" disabled={busy} onClick={changePlan}>Change Subscription</button>}
        {error && <p role="alert">{error}</p>}
      </Sheet>}
      {action && (
        <Sheet variant={action.kind === "cancel" ? "confirmation" : "subscription"}
          title={
            action.kind === "cancel" ? "Cancel Subscription" : "Request Refund"
          }
          close={() => {
            if (!busy) select(undefined);
          }}
        >
          <form onSubmit={submit}>
            {action.kind === "refund" ? (
              <textarea name="reason" required placeholder="Reason" />
            ) : (
              <p>Confirm cancellation of your subscription?</p>
            )}
            {error && <p role="alert">{error}</p>}
            {action.kind === "cancel" && <button type="button" disabled={busy} onClick={() => select(undefined)}>Cancel</button>}
            <button className="primary" disabled={busy}>
              Confirm
            </button>
          </form>
        </Sheet>
      )}
    </article>
  );
}
