"use client";
import TransientNotice from "./TransientNotice";
import { formatPrice, currentLanguage } from "../lib/language";
import { translate } from "../lib/messages";
import { useState } from "react";
import { api, back, Row, truth } from "../lib/client";
import StoreCoinArt from "./StoreCoinArt";
import PagedRecords from "./PagedRecords";
import { Sheet } from "./UI";

export function FeedbackSheet({info, orderId, close}: {info:Row; orderId?:string; close:() => void}) {
  const [editedEmail,setEmail] = useState<string>();
  const email = editedEmail ?? String([info.email,info.bindEmail,info.account,info.userEmail,info.mail].find(v => typeof v === "string" && v.includes("@")) ?? "");
  const [content,setContent] = useState(""), [busy,lock] = useState(false), [error,fail] = useState("");
  async function submit(e:React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!content.trim()) { fail("Please enter your feedback content."); return; }
    lock(true);fail("");
    try {
      await api("user/feedback/submit",{}, {feedbackType:orderId === undefined ? 2 : 3,contact:email.trim(),content:content.trim(),orderId:orderId && /^\d+$/.test(orderId) && Number.isSafeInteger(Number(orderId)) ? Number(orderId) : orderId});
      close();
      window.dispatchEvent(new Event("feedback-submitted"));
    } catch(e) {fail((e as Error).message);}
    finally {lock(false);}
  }
  return <Sheet routeBacked={close === back} variant="feedback" title={orderId === undefined ? translate("Feedback") : translate("Order Feedback")} close={() => {if(!busy) close();}}>
    <form onSubmit={submit} className="feedbackForm">
      <label className="feedbackField"><span>{translate("Email Address")}</span><input type="email" required value={email} autoComplete="email"
        onChange={e => setEmail(e.target.value)} placeholder={translate("Email Address")} /></label>
      <label className="feedbackField"><span>{translate("Feedback Content")}</span><textarea required value={content}
        onChange={e => setContent(e.target.value)} placeholder={translate("Feedback Content")} /></label>
      {error && <TransientNotice message={error} />}
      <button className="primary" disabled={busy}>{busy ? translate("Submitting...") : translate("Submit")}</button>
    </form></Sheet>;
}
function orderTitle(row:Row) {
  if (Number(row.coin)>0) return row.coin+" "+translate("Coins Package");
  if (row.memberId>0 || truth(row.member) || (Number(row.type)===2 && row.coin==null))
    return [translate("Prime Member"), translate(({1:"Monthly", 2:"Annual"})[Number(row.memberType)] ?? "")].filter(Boolean).join(" ");
  return translate("Order");
}
export default function AccountRecords({coins,info}: {coins:boolean;info:Row}) {
  const [order,feedback] = useState<string>();
  return <div className={coins ? "accountRecords" : "orderRecords"}><PagedRecords path={coins ? "user/coinRecord/list" : "payment/orderRecord/list"} empty={coins ? "No records yet" : "No orders yet"}>{rows =>
    rows.map((r,i) => {
      const raw = String(r.createdAt ?? r.date ?? r.updatedAt ?? r.createTime ?? "");
      const date = new Date(raw);
      const amount = r.coin == null || String(r.coin).trim() === "" ? NaN : Number(r.coin);
      return <div className="recordLine" key={String(r.id ?? r.orderId ?? i)+":"+i}>
        <div><strong>{coins ? [r.recordInfo,r.description,r.source,r.dramaName,r.skitName].find(v=>String(v??"").trim()) || translate("Coin record") : orderTitle(r)}</strong>
        <small>{Number.isNaN(+date) ? raw : date.toLocaleDateString(currentLanguage(),{month:"long",day:"numeric",year:"numeric"})}</small></div>
        {coins ? <b className="coinRecordAmount">{Number.isFinite(amount) ? (amount > 0 ? "+" : "") + amount : "—"}<StoreCoinArt size={20}/></b> :
        <><b>{r.money == null ? "-" : formatPrice(r.money, r.currency)}</b>
        <button aria-label={translate("Order feedback")} onClick={()=>feedback(String(r.orderId ?? ""))}><img src="/images/question2.png" alt=""/></button></>}
      </div>;
    })}</PagedRecords>{order !== undefined && <FeedbackSheet info={info} orderId={order} close={()=>feedback(undefined)}/>}</div>;
}
