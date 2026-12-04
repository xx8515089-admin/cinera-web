// App host for the frozen versioned player. Author data is always inert JSON.
(function () {
  'use strict';
  if (!globalThis.structuredClone) globalThis.structuredClone = value => JSON.parse(JSON.stringify(value));
  const pending = new Map();
  let requestId = 0;
  let instance;
  window.contentPlaybackPrepareNextDecoder = true;
  window.contentMuted = true;
  window.setContentMuted = muted => {
    window.contentMuted = muted;
    instance?.setMuted(muted);
  };
  window.contentPlaybackRate = 1;
  window.contentApplyPlaybackRate = media => {
    if (!media) return;
    media.defaultPlaybackRate = window.contentPlaybackRate;
    media.playbackRate = window.contentPlaybackRate;
  };
  window.setContentPlaybackRate = rate => {
    if (![1, 1.5, 2].includes(rate)) return;
    window.contentPlaybackRate = rate;
    instance?.setPlaybackRate();
    if (window.contentNativeHls)
      ContentBridge.postMessage(JSON.stringify({event:'decodedVideo', action:'speed', rate}));
  };
  let firstFrameVisible = false;
  let presentationTimer;
  let checkpointTimer, checkpointSequence = 0, progressCount = 0;
  let restoring = false, checkpointDisabled = false;
  let lastPresentation = '', publishedVisit;
  let lastDiagnosticError = '';
  let destroyed = false;
  let visibleStart;
  // One paused decoder owned by this menu/host. No engine, save or audio runs.
  let resumePreparation;
  let resumePreparationEnd;
  const claimedResumeVideos = new WeakMap();
  const seekToMenuPosition = ({video, spec}) => {
    const end = spec.trimEnd == null ? video.duration : spec.trimEnd;
    if (!Number.isFinite(end) || end <= spec.trimStart || end > video.duration + .01) return null;
    const target = Math.max(spec.trimStart, Math.min(spec.position, Math.max(spec.trimStart, end - .05)));
    if (Math.abs(video.currentTime - target) > .001) video.currentTime = target;
    return target;
  };
  const stopMenuDecode = entry => {
    entry.decodeDone = true;
    clearTimeout(entry.decodeTimer);
    if (entry.decodeFrame != null) entry.video.cancelVideoFrameCallback?.(entry.decodeFrame);
    entry.decodeFrame = undefined;
    entry.video.removeEventListener('loadeddata', entry.decoded);
    entry.video.removeEventListener('seeked', entry.decoded);
    entry.video.pause();
    // Decode only; the published position must remain unchanged for handoff.
    const target = entry.target ?? entry.spec.position;
    if (entry.video.readyState >= 1 && Math.abs(entry.video.currentTime - target) > .001)
      entry.video.currentTime = target;
  };
  const disposeResumePreparation = () => {
    const entry = resumePreparation;
    resumePreparation = undefined;
    if (!entry) return;
    stopMenuDecode(entry);
    clearTimeout(entry.timer);
    document.removeEventListener('visibilitychange', entry.visibility);
    entry.video.removeEventListener('loadedmetadata', entry.metadata);
    entry.video.removeEventListener('error', entry.error);
    entry.video.pause(); window.detachStoryHls?.(entry.video); entry.video.removeAttribute('src'); entry.video.load(); entry.video.remove();
  };
  window.clearContentResumePreparation = disposeResumePreparation;
  window.prepareContentResume = spec => {
    if (destroyed || instance) return false;
    disposeResumePreparation();
    resumePreparationEnd = 'preparing';
    if (!spec || !Number.isFinite(spec.position) || spec.position < 0 ||
        !Number.isFinite(spec.expiresAtMs) || spec.expiresAtMs <= Date.now() ||
        !/^https?:/.test(spec.url) || !spec.clipId || !spec.mediaId) return false;
    const video = document.createElement('video');
    video.preload = 'auto'; video.playsInline = true; video.muted = true;
    video.poster = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    video.setAttribute('aria-hidden', 'true');
    Object.assign(video.style, {position:'absolute', width:'1px', height:'1px', opacity:'0', pointerEvents:'none'});
    const entry = {spec, video, eligible:false};
    entry.metadata = () => {
      if (resumePreparation !== entry) return;
      globalThis.contentMediaDiagnostic?.({event: 'menu-media-metadata', clipId: spec.clipId});
      entry.metadataAt = performance.now();
      entry.target = seekToMenuPosition(entry);
      if (entry.target == null) {
        resumePreparationEnd = 'invalid-trim';
        disposeResumePreparation(); return;
      }
    };
    resumePreparation = entry;
    entry.error = () => { if (resumePreparation === entry) {
      resumePreparationEnd = 'video-error-' + video.error?.code;
      disposeResumePreparation();
    } };
    entry.visibility = () => {
      if (document.hidden && resumePreparation === entry) stopMenuDecode(entry);
      else entry.prime?.();
    };
    document.addEventListener('visibilitychange', entry.visibility);
    video.addEventListener('loadedmetadata', entry.metadata);
    video.addEventListener('error', entry.error);
    entry.timer = setTimeout(disposeResumePreparation, Math.min(30000, spec.expiresAtMs - Date.now()));
    document.body.append(video); window.attachStoryHls(video, spec.url);
    // A paused preload is only a hint on mobile WebViews. Ask the muted decoder
    // for one frame now, then stop it before the story engine is ever mounted.
    const finishDecode = () => {
      if (resumePreparation !== entry || entry.decodeDone) return;
      if (video.seeking) {
        entry.decodeFrame = video.requestVideoFrameCallback(finishDecode);
        return;
      }
      entry.frameDecoded = true;
      entry.decodedAt = performance.now();
      globalThis.contentMediaDiagnostic?.({event: 'menu-frame-decoded', clipId: spec.clipId});
      stopMenuDecode(entry);
    };
    entry.prime = () => {
      if (document.hidden || instance || resumePreparation !== entry || entry.decodeStarted || entry.decodeDone ||
          typeof video.requestVideoFrameCallback !== 'function') return;
      entry.decodeStarted = true;
      entry.decoded = () => {
        if (video.readyState >= 2 && !video.seeking) finishDecode();
      };
      video.addEventListener('loadeddata', entry.decoded);
      video.addEventListener('seeked', entry.decoded);
      entry.decodeFrame = video.requestVideoFrameCallback(finishDecode);
      entry.decodeTimer = setTimeout(() => {
        if (resumePreparation === entry) stopMenuDecode(entry);
      }, 2500);
      try {
        const playing = video.play();
        playing?.catch(() => { if (resumePreparation === entry) stopMenuDecode(entry); });
      } catch (_) { stopMenuDecode(entry); }
    };
    entry.prime();
    return true;
  };
  const selectResumePreparation = (manifest, hash, saved) => {
    const entry = resumePreparation, engine = saved?.engine, spec = entry?.spec;
    if (!entry) {
      globalThis.contentMediaDiagnostic?.({event:'menu-decode-unavailable', reason:resumePreparationEnd ?? 'not-prepared'});
      return;
    }
    let matches;
    if (saved) {
      matches = spec.kind !== 'entry' && engine && !engine.finished && !saved.replayPath &&
        spec.nodeId === engine.state?.currentNodeId && spec.clipIndex === engine.clipIndex &&
        Math.abs(spec.position - engine.position) <= .001;
    } else {
      const nodeId = manifest.clientEntryNodeId ?? manifest.document?.entryNodeId;
      const node = manifest.document?.nodes?.find(value => value.id === nodeId);
      const clip = manifest.document?.clips?.find(value => value.id === node?.clipIds?.[0]);
      const start = (clip?.trimStartMs ?? 0) / 1000;
      const end = clip?.trimEndMs == null ? null : clip.trimEndMs / 1000;
      matches = spec.kind === 'entry' && nodeId === spec.nodeId && spec.clipIndex === 0 &&
        clip?.id === spec.clipId && clip?.mediaId === spec.mediaId &&
        Math.abs(spec.position - start) <= .001 && spec.trimStart === start && spec.trimEnd === end;
    }
    if (!matches || spec.hash !== hash || spec.releaseId !== manifest.releaseId || spec.expiresAtMs <= Date.now()) {
      globalThis.contentMediaDiagnostic?.({event:'menu-decode-rejected', matches:!!matches,
        hashMatches:spec.hash === hash, releaseMatches:spec.releaseId === manifest.releaseId,
        expired:spec.expiresAtMs <= Date.now()});
      disposeResumePreparation(); return;
    }
    globalThis.contentMediaDiagnostic?.({event:'menu-decode-selected', started:entry.decodeStarted === true,
      completed:entry.frameDecoded === true, metadataAtMs:entry.metadataAt, decodedAtMs:entry.decodedAt,
      readyState:entry.video.readyState, paused:entry.video.paused});
    entry.eligible = true;
  };
  window.takeContentResumeVideo = (clipId, mediaId) => {
    const entry = resumePreparation;
    if (!entry?.eligible || entry.spec.clipId !== clipId || entry.spec.mediaId !== mediaId) return null;
    if (entry.video.error || entry.spec.expiresAtMs <= Date.now()) { disposeResumePreparation(); return null; }
    stopMenuDecode(entry);
    resumePreparation = undefined;
    document.removeEventListener('visibilitychange', entry.visibility);
    clearTimeout(entry.timer); entry.video.removeEventListener('loadedmetadata', entry.metadata);
    if (entry.video.readyState < 1 && entry.spec.position > 0) {
      entry.video.addEventListener('loadedmetadata', () => {
        if (claimedResumeVideos.get(entry.video) === entry.spec.url || entry.video.dataset.clipId === entry.spec.clipId) seekToMenuPosition(entry);
      }, {once:true});
    }
    entry.video.removeEventListener('error', entry.error);
    claimedResumeVideos.set(entry.video, entry.spec.url);
    return entry.video;
  };
  window.useContentResumeSource = (video, url) => {
    const preparedUrl = claimedResumeVideos.get(video);
    claimedResumeVideos.delete(video);
    const keep = preparedUrl === url;
    globalThis.contentMediaDiagnostic?.({event: 'menu-source-handoff', sameElement: preparedUrl !== undefined, retainedSrc: keep});
    return keep;
  };
  globalThis.contentProgressEvent = state => {
    if (!destroyed && !restoring) {
      if (state.type === 'INVALID') checkpointDisabled = true;
      else progressCount++;
      ContentBridge.postMessage(JSON.stringify({ event: 'progress', state }));
    }
  };
  const savePoint = engine => {
    if (!engine || destroyed || restoring || checkpointDisabled) return null;
    return {schemaVersion: 1, sequence: ++checkpointSequence, eventCount: progressCount, engine,
      progress: globalThis.contentProgressSnapshot?.(engine.state.visitId) || {schemaVersion: 1, visit: engine.state.visitId, stages: [], failed: null}};
  };
  const publishCheckpoint = (kind = 'latest', engine = instance?.checkpoint?.()) => {
    const checkpoint = savePoint(engine);
    if (!checkpoint) return;
    if (ContentBridge.saveCheckpoint) ContentBridge.saveCheckpoint(checkpoint, kind);
    else ContentBridge.postMessage(JSON.stringify({event: 'checkpoint', kind, checkpoint}));
  };
  globalThis.contentVisitCheckpoint = engine => publishCheckpoint('entry', engine);
  window.contentPlaybackCheckpoint = () => savePoint(instance?.checkpoint?.());
  const connectionHints = new Map();
  const primeConnections = (origins = [], connect = true) => {
    if (destroyed || document.hidden || globalThis.contentPlaybackSuspended) return;
    for (const value of origins) {
      try {
        const uri = new URL(value);
        if (uri.protocol !== 'https:' || uri.username || uri.password) continue;
        if (!connectionHints.has(uri.origin) && connectionHints.size < 2)
          connectionHints.set(uri.origin, { at: -Infinity });
      } catch (_) { /* Invalid hints cannot become resource URLs. */ }
    }
    // Learn the opening source without leaving an idle TLS socket throughout
    // a long opening clip. Connect when the next real media request begins.
    if (!connect) return;
    for (const [origin, hint] of connectionHints) {
      // Retry only at real media requests, never with a keepalive timer. The
      // browser may retire an unused socket while the opening clip plays.
      if (performance.now() - hint.at < 10000) continue;
      hint.link?.remove();
      const link = document.createElement('link');
      link.rel = 'preconnect'; link.href = origin;
      // Video uses the default non-CORS fetch mode; do not make an anonymous
      // connection in a different pool by adding crossorigin here.
      document.head.append(link); hint.link = link; hint.at = performance.now();
      globalThis.contentMediaDiagnostic?.({ event: 'connection-hint' });
    }
  };
  // Bounded local timing samples for device verification, with no URLs or tokens.
  globalThis.contentMediaDiagnostics = [];
  // Opt-in device measurements; ordinary playback does not run a frame probe.
  globalThis.contentPlaybackFrameStats = [];
  const watched = new WeakSet();
  const startupTimers = new Set();
  const watchFrames = () => {
    const video = document.querySelector('video[data-playback="active"]');
    if (!video || watched.has(video) || typeof video.requestVideoFrameCallback !== 'function') return;
    watched.add(video);
    const stat = {clipId: video.dataset.clipId, activatedAtMs: performance.now(), frames: 0,
      maxGapMs: 0, gapCount: 0, gapMs: 0, firstPresentedAtMs: null, firstMotionAtMs: null, startup: []};
    globalThis.contentPlaybackFrameStats.push(stat);
    if (globalThis.contentPlaybackFrameStats.length > 64) globalThis.contentPlaybackFrameStats.shift();
    const mediaState = () => {
      const quality = video.getVideoPlaybackQuality?.();
      return {time: video.currentTime, ready: video.readyState, network: video.networkState,
        paused: video.paused, seeking: video.seeking, hidden: document.hidden,
        suspended: !!globalThis.contentPlaybackSuspended, rate: video.playbackRate,
        bufferedEnd: video.buffered.length ? video.buffered.end(video.buffered.length - 1) : 0,
        totalFrames: quality?.totalVideoFrames, droppedFrames: quality?.droppedVideoFrames,
        decodedFrames: video.webkitDecodedFrameCount};
    };
    let sampledAt = performance.now();
    // Local bounded samples avoid sending a bridge message on every timer tick.
    const timer = setInterval(() => {
      const now = performance.now();
      if (destroyed || !video.isConnected || video.dataset.playback !== 'active' ||
          now - (stat.firstPresentedAtMs ?? stat.activatedAtMs) > (stat.firstPresentedAtMs === null ? 10000 : 4000)) {
        clearInterval(timer); startupTimers.delete(timer); return;
      }
      stat.startup.push({atMs: now, timerGapMs: now - sampledAt, ...mediaState()});
      sampledAt = now;
    }, 100);
    startupTimers.add(timer);
    let prior;
    for (const name of ['pause', 'seeking', 'waiting']) video.addEventListener(name, () => { prior = undefined; });
    const frame = (now, info) => {
      if (destroyed || !video.isConnected || video.dataset.playback !== 'active') return;
      if (video.style.opacity !== '1' || video.getAttribute('aria-hidden') !== 'false') {
        prior = undefined;
        video.requestVideoFrameCallback(frame);
        return;
      }
      stat.frames++;
      if (stat.firstPresentedAtMs === null) {
        stat.firstPresentedAtMs = now;
        stat.firstMediaTime = info.mediaTime;
        const quality = video.getVideoPlaybackQuality?.();
        stat.droppedBeforeFirstFrame = quality?.droppedVideoFrames || 0;
        globalThis.contentMediaDiagnostic({event: 'presented', clipId: stat.clipId,
          elapsedMs: now - stat.activatedAtMs, mediaTime: info.mediaTime,
          width: video.videoWidth, height: video.videoHeight,
          expectedDisplayTime: info.expectedDisplayTime, presentedFrames: info.presentedFrames});
      }
      const playing = !video.paused && !video.seeking && !document.hidden && !globalThis.contentPlaybackSuspended;
      if (playing && stat.firstMotionAtMs === null && info.mediaTime > stat.firstMediaTime + .02) {
        stat.firstMotionAtMs = now;
        globalThis.contentMediaDiagnostic({event: 'motion', clipId: stat.clipId,
          elapsedMs: now - stat.activatedAtMs, afterFirstFrameMs: now - stat.firstPresentedAtMs});
      }
      if (playing && prior) {
        const gap = now - prior.now, mediaMs = (info.mediaTime - prior.time) * 1000;
        stat.maxGapMs = Math.max(stat.maxGapMs, gap);
        if (gap > 250 && gap > mediaMs + 150) {
          stat.gapCount++; stat.gapMs += gap;
          globalThis.contentMediaDiagnostic({event: 'frame-gap', clipId: stat.clipId, gapMs: gap, mediaMs,
            ...mediaState(), presentationTime: info.presentationTime, expectedDisplayTime: info.expectedDisplayTime,
            processingDuration: info.processingDuration, presentedFrames: info.presentedFrames});
        }
      }
      prior = playing ? {now, time: info.mediaTime} : undefined;
      const quality = video.getVideoPlaybackQuality?.();
      if (quality) { stat.totalVideoFrames = quality.totalVideoFrames; stat.droppedVideoFrames = quality.droppedVideoFrames; }
      video.requestVideoFrameCallback(frame);
    };
    video.requestVideoFrameCallback(frame);
  };
  globalThis.contentMediaDiagnostic = sample => {
    if (sample.event === 'frame' && !firstFrameVisible) {
      firstFrameVisible = true;
      publish();
    }
    const entries = globalThis.contentMediaDiagnostics;
    const measured = {...sample, atMs: performance.now()};
    entries.push(measured);
    if (entries.length > 160) entries.splice(0, entries.length - 160);
    if (globalThis.contentPerformanceEnabled) {
      ContentBridge.postMessage(JSON.stringify({event: 'mediaDiagnostic', sample: measured}));
      if (sample.event === 'activate') watchFrames();
    }
  };
  window.addEventListener('blur', () => globalThis.contentMediaDiagnostic({event: 'web-blur', hidden: document.hidden, hostSuspended: globalThis.contentPlaybackSuspended}));
  let savedChoiceVisit;
  const publish = () => {
    if (!instance?.presentation) return;
    const state = instance.presentation(publishedVisit);
    if (state.choiceReady && savedChoiceVisit !== state.visitId && !restoring) {
      publishCheckpoint();
      savedChoiceVisit = state.visitId;
    }
    state.firstFrameVisible = firstFrameVisible;
    publishedVisit = state.visitId;
    if (globalThis.contentPerformanceEnabled && state.error && state.error !== lastDiagnosticError) {
      lastDiagnosticError = state.error;
      const detail = String(state.error).replace(/https?:\/\/[^\s]+/g, '[media]').replace(/[A-Za-z0-9_=\-]{40,}/g, '[redacted]').slice(0, 180);
      globalThis.contentMediaDiagnostic({event:'runtime-error', detail, nodeId:state.nodeId});
    }

    const root = document.getElementById('root');
    root.dataset.nodeType = state.nodeType;
    root.dataset.nativeChoice = state.choiceReady ? 'true' : 'false';
    root.dataset.nativeEnding = state.nodeType === 'ending' && state.ready ? 'true' : 'false';
    // Both native story layouts own their subtitle styling. The web layer only
    // supplies timed text, so its centered fallback must never duplicate it.
    root.dataset.nativeSubtitle = 'true';
    root.dataset.qteActive = state.qteActive ? 'true' : 'false';
    const serialized = JSON.stringify(state);
    if (serialized === lastPresentation) return;
    lastPresentation = serialized;
    ContentBridge.postMessage(JSON.stringify({ event: 'presentation', state }));
  };
  let chosenOption;
  window.contentPlaybackCommand = function (message) {
    chosenOption = message.type === 'choose' ? message.id : undefined;
    try {
      const result = instance?.command?.(message);
      publish();
      return result === true;
    } finally { chosenOption = undefined; }
  };
  window.contentPrefetchMedia = mediaId => window.contentMedia(mediaId, false, true, true);
  window.contentMedia = function (mediaId, force, speculative, downloadOnly) {
    if (destroyed) return Promise.reject(new Error('Player closed.'));
    primeConnections();
    return new Promise((resolve, reject) => {
      const id = ++requestId;
      const timeout = setTimeout(() => { pending.delete(id); reject(new Error('Media request timed out. Please retry.')); }, 25000);
      pending.set(id, { resolve, reject, timeout, speculative: speculative === true, startedAt: performance.now(), mediaId });
      globalThis.contentMediaDiagnostic({event: 'media-request', mediaId, speculative: speculative === true, force: force === true});
      ContentBridge.postMessage(JSON.stringify({ id, mediaId, force: force === true, speculative: speculative === true, downloadOnly: downloadOnly === true }));
    });
  };
  window.contentMediaReply = function (id, result) {
    const request = pending.get(id);
    if (!request) {
      if (!result.error) ContentBridge.postMessage(JSON.stringify({ event: 'releaseMedia', id }));
      return;
    }
    clearTimeout(request.timeout); pending.delete(id);
    globalThis.contentMediaDiagnostic({event: 'media-authorized', mediaId: request.mediaId,
      elapsedMs: performance.now() - request.startedAt, speculative: request.speculative, success: !result.error});
    if (result.error) request.reject(new Error(result.error));
    else {
      primeConnections(Array.isArray(result.connectionOrigins) ? result.connectionOrigins : [], request.speculative);
      let released = false;
      request.resolve({ url: result.url, format: result.format, expiresAtMs: result.expiresAtMs, revoke: () => {
        if (released) return;
        released = true;
        ContentBridge.postMessage(JSON.stringify({ event: 'releaseMedia', id }));
      } });
    }
  };
  let pendingNode, accessGraph;
  window.contentNodeRestricted = node => {
    if (!node) return true;
    if (node.isLogin !== undefined && node.isLogin !== 0 && node.isLogin !== 1) return true;
    const free = node.needPay === 0 || (node.needPay === undefined && node.coin === undefined);
    if (free) return node.isLogin === 1 && node.unlocked !== true;
    return !(node.needPay === 1 && Number.isSafeInteger(node.coin) && node.coin > 0 && node.unlocked === true);
  };
  window.contentGateNode = (graph, nodeId, resume) => {
    accessGraph = graph;
    const node = graph.nodes.find(item => item.id === nodeId);
    if (window.contentCloudLockedNode !== nodeId && !window.contentNodeRestricted(node)) {
      if (pendingNode) {
        pendingNode = undefined;
        ContentBridge.postMessage(JSON.stringify({event: 'nodeGateCleared'}));
      }
      return false;
    }
    if (pendingNode?.id !== nodeId) {
      const view = instance?.presentation();
      pendingNode = {id: nodeId, graph, resume, choiceVisit: view?.choiceReady && !view.paused ? view.visitId : null};
      const gate = pendingNode, optionId = chosenOption;
      const notify = () => {
        if (!destroyed && pendingNode === gate)
          ContentBridge.postMessage(JSON.stringify({event: 'nodeGate', nodeId, optionId}));
      };
      if (!instance?.finishShotBeforeGate?.(notify)) notify();
    }
    return true;
  };
  window.contentCancelNodeDialog = id => {
    const view = instance?.presentation();
    if (pendingNode?.id === id && view?.choiceReady && view.paused &&
        view.visitId === pendingNode.choiceVisit && !window.contentPlaybackSuspended && !document.hidden)
      instance.command({type: 'toggle', visitId: view.visitId});
    if (pendingNode?.id === id && view?.choiceReady) pendingNode = undefined;
    publish();
  };
  window.contentRefreshNodeAccess = (id, fresh) => {
    if (destroyed || !accessGraph || window.contentNodeRestricted(fresh.nodes.find(node => node.id === id))) return false;
    if (window.contentCloudLockedNode === id) window.contentCloudLockedNode = null;
    Object.assign(accessGraph, fresh);
    return true;
  };
  window.contentGrantNode = (id, fresh) => {
    const pending = pendingNode;
    if (destroyed || !pending || pending.id !== id ||
        window.contentNodeRestricted(fresh.nodes.find(node => node.id === id))) return false;
    // Only the same release/hash reaches here. Decks retain the graph object.
    if (window.contentCloudLockedNode === id) window.contentCloudLockedNode = null;
    Object.assign(pending.graph, fresh);
    pendingNode = undefined;
    pending.resume();
    publish();
    return true;
  };
  window.startContent = function (manifest, hash, saved) {
    // A menu host starts offscreen. Starting an engine while hidden would
    // correctly pause it, but inserting the view must not look like user pause.
    if (destroyed) return;
    if (visibleStart) document.removeEventListener('visibilitychange', visibleStart);
    visibleStart = undefined;
    if (document.hidden) {
      globalThis.contentMediaDiagnostic({event: 'host-await-visible'});
      visibleStart = () => {
        if (document.hidden || destroyed) return;
        document.removeEventListener('visibilitychange', visibleStart);
        visibleStart = undefined;
        window.startContent(manifest, hash, saved);
      };
      document.addEventListener('visibilitychange', visibleStart);
      return;
    }
    try {
      manifest = ContentRuntime.load('services/interactiveJson').parseInteractiveJson(JSON.stringify(manifest));
      const version = ContentRuntime.load('pages/interactive/interactiveVersion').validateInteractiveManifestVersion(manifest);
      restoring = !!saved;
      if (saved && (saved.manifestHash !== hash || saved.runtime !== manifest.runtimeVersion || saved.schemaVersion !== 1))
        throw Error('Checkpoint publication changed.');
      progressCount = saved?.events?.length || 0;
      if (saved?.replayPath) {
        const rules = ContentRuntime.load('pages/interactive/interactiveRuntime');
        let state = rules.initialInteractiveState(manifest.document);
        const history = [];
        for (const edge of saved.replayPath) {
          if (state.currentNodeId !== edge.fromNodeId) throw Error('Invalid saved scene path.');
          if (window.contentGateNode(manifest.document, edge.fromNodeId, () => window.startContent(manifest, hash, saved))) return;
          const before = structuredClone(state);
          const result = rules.stepInteractiveState(manifest.document, state, edge.fromNodeId, edge.actionId,
            globalThis.crypto?.randomUUID?.() || 'replay-' + history.length);
          if (!result.applied || result.state.currentNodeId !== edge.toNodeId) throw Error('Saved path cannot be restored.');
          history.push(before); state = result.state;
        }
        saved = {...saved, engine: {version, releaseId: manifest.releaseId, state, history: history.slice(-100),
          clipIndex: 0, position: 0, finished: false, ready: false, count: 0, clock: null},
          progress: {schemaVersion: 1, visit: state.visitId, stages: [], failed: null}};
      }
      const entry = saved?.engine?.state?.currentNodeId ?? manifest.clientEntryNodeId ?? manifest.document.entryNodeId;
      if (window.contentGateNode(manifest.document, entry, () => window.startContent(manifest, hash, saved))) return;
      selectResumePreparation(manifest, hash, saved);
      delete manifest.clientCheckpointEngine;
      if (saved) manifest.clientCheckpointEngine = saved.engine;
      // Hash/release are checked in Dart before this frozen document is mounted.
      if (version === 2) {
        instance = ContentRuntime.load('pages/interactive/interactiveV2PlayerCore').mountInteractiveV2Player(document.getElementById('root'), manifest, {
          manifestHash: hash, saveKey: '', publicMedia: true, media: window.contentMedia,
          onError: message => {
            if (globalThis.contentPerformanceEnabled) {
              const detail = String(message).replace(/https?:\/\/[^\s]+/g, '[media]').replace(/[A-Za-z0-9_=\-]{40,}/g, '[redacted]').slice(0, 180);
              globalThis.contentMediaDiagnostic({event: 'runtime-error', detail});
            }
            ContentBridge.postMessage(JSON.stringify({ event: 'playbackError' }));
          },
        });
      } else {
        document.getElementById('manifest').textContent = JSON.stringify(manifest);
        instance = ContentRuntime.load('pages/interactive/offlinePlayerV1').startOfflinePlayerV1();
      }
      if (saved) {
        globalThis.contentProgressRestore?.(saved.progress, saved.engine.state.visitId);
      }
      restoring = false;
      publish();
      if (saved?.replayPath) publishCheckpoint('entry', saved.engine);
      else publishCheckpoint();
      presentationTimer = setInterval(publish, 100);
      checkpointTimer = setInterval(publishCheckpoint, 2000);
      ContentBridge.postMessage(JSON.stringify({ event: 'ready' }));
    } catch (_) {
      restoring = false;
      disposeResumePreparation();
      ContentBridge.postMessage(JSON.stringify({ event: saved ? 'checkpointRejected' : 'failed' }));
    }
  };
  const pauseV1 = () => {
    window.pauseContent?.();
    for (const media of document.querySelectorAll('video,audio')) media.pause();
  };
  window.pauseContentPlayback = function () {
    globalThis.contentPlaybackSuspended = true;
    instance?.command?.({ type: 'pause' });
    window.dispatchEvent(new Event('blur')); pauseV1(); publish();
    publishCheckpoint();
  };
  let resumeVisit;
  function rememberPlayback() {
    if (globalThis.contentPlaybackSuspended || resumeVisit !== undefined) return;
    const view = instance?.presentation?.();
    if (view && !view.paused && view.canPause && !view.error) resumeVisit = view.visitId;
  }
  window.addEventListener('blur', () => { if (document.hidden) rememberPlayback(); }, true);
  function restorePlayback() {
    if (document.hidden || globalThis.contentPlaybackSuspended) return;
    const view = instance?.presentation?.();
    if (resumeVisit !== undefined && view?.visitId === resumeVisit && view.paused && view.canPause && !view.error)
      instance.command({type:'toggle', visitId:resumeVisit});
    resumeVisit = undefined;
    instance?.prepareMedia?.();
  }
  window.setContentPlaybackActive = function (active, lifecycle = false) {
    globalThis.contentMediaDiagnostic({event: 'host-active', active});
    if (!active && lifecycle) rememberPlayback();
    if (!active && !lifecycle) resumeVisit = undefined;
    globalThis.contentPlaybackSuspended = !active;
    if (!active) window.pauseContentPlayback();
    else restorePlayback();
  };
  document.addEventListener('visibilitychange', () => {
    globalThis.contentMediaDiagnostic({event: 'web-visibility', hidden: document.hidden});
    if (document.hidden) rememberPlayback();
    else restorePlayback();
  });
  window.destroyContentPlayback = function () {
    if (destroyed) return;
    publishCheckpoint();
    destroyed = true;
    if (visibleStart) document.removeEventListener('visibilitychange', visibleStart);
    visibleStart = undefined;
    disposeResumePreparation();
    for (const hint of connectionHints.values()) hint.link?.remove();
    connectionHints.clear();
    clearInterval(presentationTimer);
    clearInterval(checkpointTimer);
    for (const timer of startupTimers) clearInterval(timer);
    startupTimers.clear();
    instance?.destroy(); pauseV1();
    for (const entry of pending.values()) { clearTimeout(entry.timeout); entry.reject(new Error('Player closed.')); }
    pending.clear();
  };
  document.addEventListener('click', event => {
    if (event.target.closest('button,input,select,label,.interactive-v2-zone')) return;
    if (event.target.closest('#stage,.interactive-v2-stage')) {
      ContentBridge.postMessage(JSON.stringify({ event: 'toggleControls' }));
    }
  });
})();
