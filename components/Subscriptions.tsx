"use client";
import { useState } from "react";
import { api, records, Row } from "../lib/client";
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
      select(undefined);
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
      {list.map((v) => (
        <section key={v.orderId}>
          <h2>{v.name}</h2>
          <p>{v.description || v.payName}</p>
          <b>
            {v.currency} {v.price}
          </b>
          <p>
            {v.renewalDate
              ? "Renews on " + v.renewalDate
              : v.expirationDate
                ? "Expires on " + v.expirationDate
                : ""}
          </p>
          {+v.canCancel === 1 && (
            <button
              onClick={() => select({ kind: "cancel", order: v.orderId })}
            >
              Cancel Subscription
            </button>
          )}
          {+v.canRefund === 1 && (
            <button
              onClick={() => select({ kind: "refund", order: v.orderId })}
            >
              Request Refund
            </button>
          )}
        </section>
      ))}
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
