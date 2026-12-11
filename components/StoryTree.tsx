"use client";
import { translate } from "../lib/messages";
import FlutterIcon from "./FlutterIcon";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { attachHls } from "../lib/hlsPlayback";
import { records, Row } from "../lib/client";
import { readStoryValue, sceneDestination, storyCloud } from "../lib/storyProgress";

type Point = {x:number;y:number};
type Camera = Point & {scale:number};
type SceneSource = (pub:Row,id:string,signal:AbortSignal,position?:number,video?:boolean)=>Promise<{url:string}>;
function SceneArt({pub,node,source}:{pub:Row;node:Row;source:SceneSource}) {
  const ref=useRef<HTMLSpanElement>(null), [url,setUrl]=useState("");
  const preview=useRef<HTMLVideoElement>(null);
  const clips=records(pub.manifest.document.clips);
  const first=clips.find(c=>c.id===node.clipIds?.[0]);
  const image=node.thumbnailMediaId || node.clipIds?.map((id:string)=>clips.find(c=>c.id===id)?.imageMediaId).find(Boolean);
  const id=image || first?.mediaId;
  useEffect(()=>{
    if (!id || !ref.current) return;
    const abort=new AbortController();
    const observer=new IntersectionObserver(entries=>{
      if (!entries.some(e=>e.isIntersecting)) return;
      observer.disconnect();
      void source(pub,id,abort.signal,undefined,!image).then(r=>{if (!abort.signal.aborted) setUrl(r.url);}).catch(()=>{});
    });
    observer.observe(ref.current);
    return ()=>{observer.disconnect();abort.abort();};
  },[id,pub,source,image]);
  useEffect(()=>{
    if (image || !url || !preview.current) return;
    return attachHls(preview.current,{url},()=>{});
  },[url,image]);
  return <span ref={ref} className="treeArt">{url && (image ? <img src={url} alt=""/> :
    <video ref={preview} onLoadedMetadata={e=>{e.currentTarget.currentTime=Math.max(.01,(first?.trimStartMs || 0)/1000);}} muted playsInline preload="metadata"/>)}</span>;
}
function layout(nodes:Row[], edges:Row[], width:number,height:number) {
  const w=Math.min(154,Math.max(112,width*127/375)), h=w*176/127,gap=w*35/127;
  const ranks=new Map(nodes.map(n=>[n.id,0])), incoming=new Map(nodes.map(n=>[n.id,0]));
  const known=edges.filter(e=>incoming.has(e.fromNodeId) && incoming.has(e.toNodeId));
  for (const e of known) incoming.set(e.toNodeId,incoming.get(e.toNodeId)!+1);
  const queue=nodes.filter(n=>!incoming.get(n.id)).map(n=>n.id);
  for (const id of queue) for (const e of known.filter(e=>e.fromNodeId===id)) {
    ranks.set(e.toNodeId,Math.max(ranks.get(e.toNodeId)!,ranks.get(id)!+1));
    incoming.set(e.toNodeId,incoming.get(e.toNodeId)!-1);
    if (!incoming.get(e.toNodeId)) queue.push(e.toNodeId);
  }
  const rows=new Map<number,Row[]>();
  for (const n of nodes) {const rank=ranks.get(n.id)!;if (!rows.has(rank)) rows.set(rank,[]);rows.get(rank)!.push(n);}
  const rowWidth=(count:number)=>count*w+Math.max(0,count-1)*gap;
  const fullWidth=Math.max(width,...[...rows.values()].map(row=>rowWidth(row.length)+80));
  const points=new Map<string,Point>();
  let top=20;
  for (const [,row] of [...rows].sort(([a],[b])=>a-b)) {
    function parentX(n:Row) {
      const parents=known.filter(e=>e.toNodeId===n.id).map(e=>points.get(e.fromNodeId)).filter(p=>!!p);
      return parents.length ? parents.reduce((v,p)=>v+p.x+w/2,0)/parents.length : fullWidth/2;
    }
    row.sort((a,b)=>parentX(a)-parentX(b));
    row.forEach((n,i)=>points.set(n.id,{x:(fullWidth-rowWidth(row.length))/2+i*(w+gap),y:top}));
    top+=h+gap;
  }
  return {w,h,width:fullWidth,height:Math.max(height,top+80),points};
}
function observedPaths(edges:Row[],nodes:Row[]) {
  const paths=new Map<string,Row>();
  for (const edge of edges) {
    const node=nodes.find(n=>n.id===edge.fromNodeId);
    if (!node || !nodes.some(n=>n.id===edge.toNodeId)) continue;
    const choice=node.type==="choice", options=records(choice ? node.options : node.edges);
    const matches=options.filter((o,i)=>o.targetNodeId===edge.toNodeId && (edge.optionId==null || edge.optionId===o.id) &&
      (edge.edgeId==null || edge.edgeId===o.id) && (edge.edgeIndex==null || edge.edgeIndex===i));
    if (choice && !matches.length) continue;
    const action=matches.length===1 ? (choice ? matches[0].id : options.indexOf(matches[0])) :
      edge.optionId ?? edge.edgeIndex ?? edge.edgeId ?? edge.outcome;
    const pair=JSON.stringify([node.id,edge.toNodeId]), id=JSON.stringify([pair,action]);
    paths.set(id,{...edge,pair,id,action,...(choice && matches.length===1 ? {optionId:matches[0].id} : {})});
  }
  const specific=new Set([...paths.values()].filter(e=>e.action!=null).map(e=>e.pair));
  return [...paths.values()].filter(e=>e.action!=null || !specific.has(e.pair));
}
function connection(edge:Row,index:number,edges:Row[],map:ReturnType<typeof layout>) {
  const a=map.points.get(edge.fromNodeId)!, b=map.points.get(edge.toNodeId)!;
  function port(direction:"fromNodeId"|"toNodeId",p:Point) {
    const opposite=direction==="fromNodeId"?"toNodeId":"fromNodeId";
    const group=edges.filter(e=>e[direction]===edge[direction]).sort((lhs,rhs)=>
      map.points.get(lhs[opposite])!.x-map.points.get(rhs[opposite])!.x);
    return p.x+map.w/2+(group.indexOf(edge)-(group.length-1)/2)*Math.min(24,(map.w-32)/Math.max(1,group.length-1));
  }
  const x=port("fromNodeId",a),end=port("toNodeId",b),y=a.y+map.h,mid=(y+b.y)/2;
  const blocked=[...map.points.values()].some(p=>p!==a && p!==b && (
    (x>p.x-6 && x<p.x+map.w+6 && y<p.y+map.h+6 && mid>p.y-6) ||
    (end>p.x-6 && end<p.x+map.w+6 && mid<p.y+map.h+6 && b.y>p.y-6) ||
    (mid>p.y-6 && mid<p.y+map.h+6 && Math.min(x,end)<p.x+map.w+6 && Math.max(x,end)>p.x-6)));
  if (y<b.y && !blocked) return `M${x} ${y} V${mid} H${end} V${b.y}`;
  const columns=[...map.points.values()].map(p=>p.x), margin=12+index%5*4;
  const left=Math.min(...columns)-margin,right=Math.max(...columns)+map.w+margin;
  const lane=x+end<=left+right?left:right;
  return `M${x} ${y} v18 H${lane} V${b.y-12} H${end} V${b.y}`;
}
export default function StoryTree({pub,title,current,visited,edges,storageKey,source,close,replay,ending}:{
  pub:Row;title:string;current:string;visited:string[];edges:Row[];storageKey:string;source:SceneSource;
  close:()=>void;replay:(point:Row)=>void;ending:boolean;
}) {
  const cloud=useMemo(()=>storyCloud(pub,storageKey),[pub,storageKey]);
  const [graph,setGraph]=useState(cloud.cached), [sync,setSync]=useState(cloud.authenticated?"Syncing":"Sign in to sync");
  useEffect(()=>{
    if (!cloud.authenticated) return;
    let live=true;
    async function read() {
      try {
        let pending=false;
        try {await cloud.flush();} catch {pending=true;}
        const graph=await cloud.refresh();
        if (live) {setGraph(graph);setSync(pending?"Pending sync":"Synced");}
      } catch {if(live)setSync("Sync unavailable");}
    }
    void read();window.addEventListener("online",read);
    return ()=>{live=false;window.removeEventListener("online",read);};
  },[cloud]);
  const doc=pub.manifest.document, nodes=records(doc.nodes);
  const journal=readStoryValue<Row[]>(storageKey+":journal",[]);
  const discovered=new Set([...visited,current,...journal.map(n=>n.id),...(graph.journey?.discoveredNodeIds ?? [])]);
  const scenes=nodes.filter(n=>discovered.has(n.id));
  const allEdges=[...records(graph.journey?.traversedEdges),...readStoryValue<Row[]>(storageKey+":edges",[]),
    ...edges.map(e=>({...e,fromNodeId:e.from,toNodeId:e.to})),...journal.flatMap(n=>(n.next || []).map((to:string)=>({fromNodeId:n.id,toNodeId:to})))];
  const paths=observedPaths(allEdges,scenes);
  const dialog=useRef<HTMLDialogElement>(null), viewport=useRef<HTMLDivElement>(null);
  const [size,setSize]=useState({w:375,h:680});
  const [inspect,setInspect]=useState<Row|null>(null);
  useLayoutEffect(()=>{
    dialog.current?.showModal();
    const el=viewport.current!;
    function resize(){setSize({w:el.clientWidth,h:el.clientHeight});}
    resize();const observer=new ResizeObserver(resize);observer.observe(el);return ()=>observer.disconnect();
  },[]);
  const map=layout(scenes,paths,size.w,size.h), point=map.points.get(current);
  const [camera,move]=useState<Camera>({x:0,y:0,scale:1});
  function focus(){if(point) move({scale:1,x:size.w/2-point.x-map.w/2,y:size.h/2-point.y-map.h/2});}
  useLayoutEffect(focus,[size.w,size.h,point?.x,point?.y,map.w,map.h]);
  function fit(){const scale=Math.min(size.w/map.width,size.h/map.height)*.9;move({x:(size.w-map.width*scale)/2,y:(size.h-map.height*scale)/2,scale});}
  const fingers=useRef(new Map<number,Point>()), dragged=useRef(false), travel=useRef(0);
  function center(points:Point[]){return {x:(points[0].x+points.at(-1)!.x)/2,y:(points[0].y+points.at(-1)!.y)/2};}
  function distance(points:Point[]){return Math.hypot(points[0].x-points.at(-1)!.x,points[0].y-points.at(-1)!.y);}
  function transform(from:Point,to:Point,ratio:number){
    move(c=>{const scale=Math.min(2.4,Math.max(Math.min(.3,.8*size.w/map.width,.8*size.h/map.height),c.scale*ratio));
      return {scale,x:to.x-(from.x-c.x)*scale/c.scale,y:to.y-(from.y-c.y)*scale/c.scale};});
  }
  function local(e:{clientX:number;clientY:number}){const rect=viewport.current!.getBoundingClientRect();return {x:e.clientX-rect.left,y:e.clientY-rect.top};}
  const inspectedPoint = inspect && sceneDestination(doc,inspect.id,storageKey,allEdges,pub);
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function cancelHold() {clearTimeout(hold.current);}
  useEffect(()=>cancelHold,[]);
  const topShadow=Math.min(1,Math.max(0,(20-camera.y-20*camera.scale)/56));
  return <dialog className="storyTree" ref={dialog} aria-label={translate("Story tree")} onCancel={e=>{e.preventDefault();if(inspect)setInspect(null);else close();}}>
    <div className="treeViewport" ref={viewport}
      onPointerDown={e=>{if(!fingers.current.size){dragged.current=false;travel.current=0;}fingers.current.set(e.pointerId,local(e));
        (e.target as Element).setPointerCapture(e.pointerId);if(fingers.current.size>1){dragged.current=true;cancelHold();}}}
      onPointerMove={e=>{if(!fingers.current.has(e.pointerId))return;
        const before=[...fingers.current.values()];fingers.current.set(e.pointerId,local(e));const after=[...fingers.current.values()];
        const a=center(before),b=center(after);travel.current+=Math.hypot(b.x-a.x,b.y-a.y);if(travel.current>4){dragged.current=true;cancelHold();}
        transform(a,b,before.length>1 && distance(before)>0 ? distance(after)/distance(before) : 1);}}
      onPointerUp={e=>{cancelHold();fingers.current.delete(e.pointerId);}} onPointerCancel={e=>{cancelHold();fingers.current.delete(e.pointerId);}}
      onWheel={e=>transform(local(e),local(e),Math.exp(-e.deltaY*.002))}>
      <div className="treeCanvas" style={{width:map.width,height:map.height,transform:`translate(${camera.x}px,${camera.y}px) scale(${camera.scale})`}}>
        <svg width={map.width} height={map.height} aria-hidden="true">{paths.map((edge,i)=><path key={edge.id}
          d={connection(edge,i,paths,map)} fill="none" stroke="#7e725c" strokeOpacity=".47"
          strokeWidth=".9" strokeDasharray="1.3 2.7" strokeLinecap="round"/>)}</svg>
        {scenes.map(n=>{
          const p=map.points.get(n.id)!, chapter=records(doc.chapters).findIndex(c=>c.id===n.chapterId);
          const incoming=paths.filter(e=>e.toNodeId===n.id && e.optionId);
          const letters=new Set(incoming.map(e=>records(nodes.find(n=>n.id===e.fromNodeId)?.options).findIndex(o=>o.id===e.optionId)));
          const branch=letters.size===1 ? [...letters][0] : -1;
          return <button className="treeScene" key={n.id} aria-current={n.id===current?"step":undefined}
            onPointerDown={e=>{if(e.button!==0 || fingers.current.size)return;cancelHold();
              hold.current=setTimeout(()=>{dragged.current=true;setInspect(n);},500);}}
            onContextMenu={e=>{e.preventDefault();cancelHold();dragged.current=true;setInspect(n);}}
            style={{left:p.x,top:p.y,width:map.w,height:map.h}} onClick={e=>{
              if(e.detail && dragged.current)return;
              const dest=sceneDestination(doc,n.id,storageKey,allEdges,pub);
              if(dest)replay(dest);else setInspect(n);
            }}><SceneArt node={n} pub={pub} source={source}/>{n.type==="ending" && <small>{translate("ENDING")}</small>}
            <span className="treeCaption">{(chapter>=0 || branch>=0) && <span>{branch>=0 && branch<26
              ? String.fromCharCode(65+branch) : translate("Episode") + " "+String(doc.chapters[chapter]?.number || chapter+1).padStart(2,"0")}</span>}
              <b>{n.title}</b></span></button>;})}
      </div>
    </div>
    <div className="treeTopShadow" aria-hidden="true" style={{opacity:topShadow}}/>
    <header><div className="treeToolbar" role="group" aria-label={translate("Story tree controls")}>
      <button onClick={close} aria-label={ending?translate("Back to ending"):translate("Back to player")}><FlutterIcon name="caretLeft" size={21} /></button>
      <button onClick={fit} disabled={!scenes.length} aria-label={translate("View whole tree")}><FlutterIcon name="arrowsOutSimple" size={21} /></button>
      <button onClick={focus} disabled={!point} aria-label={translate("Locate current scene")}><FlutterIcon name="crosshairSimple" size={21} /></button>
    </div><small>{translate("STORY TREE")}</small><h2>{title}</h2><p>{scenes.length}/{nodes.length} {translate("Scenes Discovered.")} {translate(sync)}</p></header>
    <footer><span>{translate("Your Explored Paths")}<br/></span>{translate("Drag · Pinch to Explore")}</footer>
    {inspect && <div className="treeInspect" role="dialog" aria-label={inspect.title}><article>
      <div className="treeInspectArt"><SceneArt node={inspect} pub={pub} source={source}/></div>
      <div><small>{inspect.id===current ? translate("CURRENT") : translate("DISCOVERED")} {inspect.type==="ending" ? translate("ENDING") : translate("SCENE")}</small>
        <h3>{inspect.title}</h3>
        {inspectedPoint ? <button onClick={()=>replay(inspectedPoint)}>{translate("Start playback")}</button> : <p>{translate("Play again from the beginning to explore a different path.")}</p>}
        <button autoFocus onClick={()=>setInspect(null)}>{translate("Back to tree")}</button>
      </div></article></div>}
  </dialog>;
}
