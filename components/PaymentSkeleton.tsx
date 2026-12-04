import { translate } from "../lib/messages";
type Kind = "member" | "coin" | "sparks" | "methods";

export default function PaymentSkeleton({kind, styleId}: {kind:Kind; styleId:number}) {
  if (kind === "methods") return <div role="status" aria-label={translate("Loading payment methods")} className="methodGrid methodSkeleton"><i/><i/></div>;
  const layout = kind === "sparks" || styleId >= 3 ? (kind === "coin" ? "grid" : "passes")
    : styleId === 0 ? (kind === "coin" ? "legacyCoins" : "legacyPlan")
    : styleId === 2 && kind === "member" ? "carousel" : "rows";
  if (layout === "legacyPlan") {
    const bars = [[170,28,0],[92,14,12],[64,16,12],[210,18,24],[190,18,10],[202,18,10],[154,34,24],[159,2,20],[326,52,"auto"],["100%",52,12]] as const;
    return <div role="status" aria-label={translate("Loading member offers")} className="paymentSkeleton" data-layout="legacyPlan">
      <div className="legacyPlanPlaceholder" aria-hidden="true">{bars.map(([width,height,marginTop],i)=>
        <i key={i} style={{width,height,marginTop,borderRadius:height/2}}/>)}</div>
    </div>;
  }
  const count = layout === "legacyCoins" ? 4 : layout === "rows" && kind === "coin" ? 5 : 3;
  return <div className="paymentSkeleton" data-layout={layout} role="status" aria-label={translate("Loading") + " " + kind + " " + translate("offers")}>
    {layout === "grid" && <i className="skeletonTitle"/>}
    <div className="skeletonItems" aria-hidden="true">{Array.from({length:count},(_,i)=>
      <div className="skeletonCard" key={i}>
        <div className="skeletonCopy"><i/><i/><i/><i/></div>
        <div className="skeletonPrice"><i/><i/></div>
      </div>)}</div>
  </div>;
}
