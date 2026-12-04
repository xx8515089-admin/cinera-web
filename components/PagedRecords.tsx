"use client";
import { translate } from "../lib/messages";
import { useEffect, useRef, useState } from "react";
import { records, Row, useData } from "../lib/client";
import { Empty, Notice } from "./UI";

// Mount a new list when the query changes so a late page cannot append to another filter.
export function usePagedRecords(path:string | null, query:Record<string,string> = {}) {
  const [page,setPage] = useState(1), [previous,keep] = useState<Row[]>([]);
  const state = useData(path,{...query,page:String(page),pageSize:"20"});
  const current = records(state.data), rows = previous.concat(current);
  const more = current.length > 0 && (Number(state.data?.pages) > page || Number(state.data?.total) > rows.length);
  const next = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = next.current;
    if (!button || !more) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) button.click();
    }, {rootMargin:"0px 0px 160px"});
    observer.observe(button);
    return () => observer.disconnect();
  }, [page,more]);
  function refresh() {
    keep([]); setPage(1); state.retry();
  }
  const loadMore = more && <button ref={next} className="listMore" onClick={() => {keep(rows);setPage(page+1);}}>{translate("Load more")}</button>;
  return {rows,state,loadMore,refresh};
}
export default function PagedRecords({path, query = {}, empty, children}: {
  path:string; query?:Record<string,string>; empty:string; children:(rows:Row[]) => React.ReactNode;
}) {
  const {rows,state,loadMore} = usePagedRecords(path,query);
  return <>{children(rows)}<Notice state={state}/>{state.data && !rows.length && <Empty>{translate(empty)}</Empty>}{loadMore}</>;
}
