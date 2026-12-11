import { playbackCache } from "./playbackCache";
import { requestSignal } from "./requestSignal";
import { appendAttribution, attributionHeaders, requestAttribution } from "./attribution";
import { currentLanguage } from "./language";
import { records, Row, session } from "./client";
import { API_BASE, decodeResponse } from "./transport";

function uuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2,"0")).join("");
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-");
}
export function readStoryValue<T>(key: string, fallback: T): T {
  try { return JSON.parse(playbackCache.getItem(key) || "null") ?? fallback; } catch { return fallback; }
}
const flushing = new Map<string, Promise<void>>();
export function storyCloud(pub: Row, key: string, onLocked?: (nodeId: string) => void) {
  const owner = session(), language = currentLanguage();
  const channelId = localStorage.getItem("channelId") || "";
  const query: Record<string,string> = {language,...(channelId ? {channelId} : {})};
  const identity = {itemKey:pub.itemKey,publishedReleaseId:pub.publishedReleaseId,manifestHash:pub.manifestHash};
  const prefix = key + ":cloud:" + JSON.stringify(query);
  const graphKey = prefix + ":graph";
  let credential: Promise<Row> | undefined;
  function current() {
    if (!owner || owner !== session() || (localStorage.getItem("channelId") || "") !== channelId ||
        currentLanguage() !== language) throw Error("Session changed");
  }
  async function send(path:string, method:string, headers:Record<string,string>, body?:Row) {
    current();
    const url = new URL("interactive/v1/play/" + path, API_BASE);
    url.search = new URLSearchParams(method === "GET" ? {...query,...identity} : query).toString();
    const attribution = requestAttribution();
    const res = await fetch(appendAttribution(url, attribution),{method, credentials:"omit",redirect:"error",cache:"no-store",signal:requestSignal(12000),
      headers:{"X-Package-Name":"com.cinera",...attributionHeaders(attribution),device:"web",language,"X-Request-Id":uuid(),...headers,
        ...(body ? {"Content-Type":"application/json"} : {})},body:body && JSON.stringify(body)});
    const data = await decodeResponse(await res.text());
    current();
    if (!res.ok || data?.code !== 0) {
      if (onLocked && (res.status === 403 || Math.abs(Number(data?.code)) === 403)) {
        const failure = await decodeResponse(data?.data);
        if (failure?.reason === "NODE_LOCKED" && typeof failure.details?.nodeId === "string")
          onLocked(failure.details.nodeId);
      }
      throw Error("Sync unavailable");
    }
    return await decodeResponse(data.data);
  }
  async function wire(path:string, method:string, body?:Row) {
    credential ??= send("auth","POST",{Authorization:owner}).catch(error => {credential=undefined;throw error;});
    const auth = await credential;
    if (!auth?.token || Date.parse(auth.expiresAt) <= Date.now()) {credential=undefined;throw Error("Sync unavailable");}
    const data = await send(path,method,{"X-Interactive-Progress-Token":auth.token},body);
    if (!data || Object.entries(identity).some(([field,value])=>data[field] !== value)) throw Error("Publication changed");
    return data;
  }
  async function refresh() {
    const graph = await wire("state","GET");
    if (!Number.isInteger(graph.revision) || !Array.isArray(graph.journey?.discoveredNodeIds) ||
        !Array.isArray(graph.journey.traversedEdges)) throw Error("Invalid graph");
    if (graph.revision >= readStoryValue<Row>(graphKey,{}).revision || !playbackCache.getItem(graphKey))
      playbackCache.setItem(graphKey, JSON.stringify(graph));
    return readStoryValue<Row>(graphKey,{});
  }
  const runPrefix = prefix + ":run:";
  const cursorKey = prefix + ":cursor";
  function finishRun(runKey:string, run:Row) {
    if (run.sessionId && playbackCache.getItem(prefix + ":active") === runKey)
      playbackCache.setItem(cursorKey, JSON.stringify({key:runKey, sessionId:run.sessionId,
        revision:run.revision, runRevision:run.runRevision, sequence:run.sequence}));
    playbackCache.removeItem(runKey);
  }
  async function flushRun(runKey:string) {
    while (true) {
      const run = readStoryValue<Row | null>(runKey,null);
      if (!run) return;
      if (!run.pending) {
        if (!run.events.length) return;
        run.pending = {...query,...identity,requestId:uuid(),sessionId:run.sessionId,baseRevision:run.revision,
          baseRunRevision:run.runRevision,events:run.events.slice(0,50)};
        playbackCache.setItem(runKey,JSON.stringify(run));
      }
      const sent = run.pending, creating = !run.sessionId;
      const ack = await wire(creating ? "sessions":"state",creating ? "POST":"PUT",sent);
      const events = records(sent.events), ids = new Set(ack.acceptedEventIds);
      if (ack.requestId !== sent.requestId || ack.syncStatus !== "committed" || !ack.sessionId ||
          (!creating && run.sessionId !== ack.sessionId) || ack.acceptedThroughSequence !== (events.at(-1)?.sequence ?? 0) ||
          !Number.isInteger(ack.revision) || !Number.isInteger(ack.runRevision) ||
          ids.size !== events.length || events.some(e=>!ids.has(e.eventId))) throw Error("Invalid acknowledgement");
      const latest = readStoryValue<Row | null>(runKey,null);
      if (!latest || latest.pending?.requestId !== sent.requestId) return;
      latest.sessionId=ack.sessionId;latest.revision=ack.revision;latest.runRevision=ack.runRevision;
      latest.events=latest.events.slice(events.length);delete latest.pending;
      if (!latest.events.length && latest.closed) {finishRun(runKey, latest);return;}
      playbackCache.setItem(runKey,JSON.stringify(latest));
      if (!latest.events.length) return;
    }
  }
  function flushKey(k:string) {
    let active = flushing.get(k);
    if (!active) {
      active = flushRun(k).finally(()=>flushing.delete(k));
      flushing.set(k,active);
    }
    return active;
  }
  async function flush() {
    if (!owner) return;
    for (const k of playbackCache.keys().filter(k=>k.startsWith(runPrefix))) await flushKey(k);
  }
  function run(seed:Row[], chapter?:string, savedId?:string) {
    const priorKey = savedId && runPrefix + savedId;
    const cursor = readStoryValue<Row|null>(cursorKey, null);
    const prior = priorKey && owner && playbackCache.getItem(prefix + ":active") === priorKey
      ? readStoryValue<Row|null>(priorKey, null) ?? (cursor?.key === priorKey ? cursor : null) : null;
    const continuing = !!prior && prior.sequence === seed.length;
    const id = continuing ? savedId! : uuid(), k = runPrefix + id;
    let sequence = continuing ? seed.length : 0, valid = true;
    if (owner) playbackCache.setItem(prefix + ":active", k);
    if (continuing) {
      playbackCache.setItem(k, JSON.stringify({...prior, events:prior.events ?? [], closed:false}));
    }
    function append(batch:Row[]) {
      if (!batch.length || !owner || owner !== session() || !valid) return;
      const additions:Row[] = [];
      for (const event of batch) {
        if (event.type === "INVALID" || sequence >= 10000) {valid=false;break;}
        if (!sequence && event.type !== "ENTER") continue;
        additions.push({...event,eventId:uuid(),sequence:++sequence});
      }
      if (!additions.length) return;
      const r = readStoryValue<Row>(k,{pending:{...query,...identity,requestId:id,...(chapter ? {chapterId:chapter} : {})},events:[]});
      r.sequence = sequence;
      r.events.push(...additions);
      playbackCache.setItem(k,JSON.stringify(r));
      void flushKey(k).catch(()=>{});
    }
    function record(event:Row) { append([event]); }
    if (!continuing) append(seed);
    return {id, record,close() {
      const r=readStoryValue<Row|null>(k,null);
      if (r) {if (!r.pending && !r.events.length) finishRun(k, r);
        else {r.closed=true;playbackCache.setItem(k,JSON.stringify(r));void flushKey(k).catch(()=>{});}}
    }};
  }
  return {run,flush,refresh,cached:()=>readStoryValue<Row>(graphKey,{}), authenticated:!!owner};
}

export function sceneDestination(doc:Row, target:string, key:string, edges:Row[], pub:Row) {
  const nodes = records(doc.nodes);
  const visible = new Set(nodes.map(n=>n.id));
  if (!visible.has(target)) return null;
  const chapter = nodes.find(n=>n.id===target)?.chapterId;
  for (const bookmark of [key+":scene:"+target, key+":chapter:"+chapter, key]) {
    const point = readStoryValue<Row|null>(bookmark,null);
    if (point?.engine?.state?.currentNodeId === target && point.manifestHash === pub.manifestHash &&
        point.runtime === pub.manifest.runtimeVersion) return point;
  }
  const root = doc.entryNodeId;
  if (!root) return null;
  const pending:{id:string; path:Row[];events:Row[]}[]=[{id:root,path:[],events:[{type:"ENTER",nodeId:root}]}];
  const seen=new Set([root]);
  for (const {id,path,events} of pending) {
    if (id===target) return {schemaVersion:1,manifestHash:pub.manifestHash,runtime:pub.manifest.runtimeVersion,replayPath:path,events};
    const node=nodes.find(n=>n.id===id);
    // The graph records transitions, but cannot reconstruct a puzzle solution or variable-dependent history.
    if (!node || !["normal","choice"].includes(node.type) || records(doc.variables).length || records(doc.flags).length) continue;
    const choice=node.type==="choice", options=records(choice ? node.options : node.edges);
    for (const e of edges.filter(e=>e.fromNodeId===id)) {
      const to=e.toNodeId;
      if (!visible.has(to) || seen.has(to)) continue;
      const matches=options.filter((o,i)=>o.targetNodeId===to && (choice ? e.optionId==null || e.optionId===o.id :
        (e.edgeId==null || o.id==null || e.edgeId===o.id) && (e.edgeIndex==null || e.edgeIndex===i)));
      if (matches.length!==1) continue;
      seen.add(to);
      const option=matches[0];
      pending.push({id:to,path:[...path,{fromNodeId:id,toNodeId:to,actionId:choice ? option.id : "next"}],
        events:[...events,{type:"TRANSITION",fromNodeId:id,toNodeId:to,...(choice ? {optionId:option.id} :
          option.id ? {edgeId:option.id} : {edgeIndex:options.indexOf(option)}),...(node.choiceTimer ? {interaction:{elapsedMs:0}}:{})}]});
    }
  }
  return null;
}
