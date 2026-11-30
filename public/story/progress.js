// Actual rule outcomes, separate from presentation ticks, preloads and saves.
(function () {
  'use strict';
  let visit, stages = [], failed;
  const emit = event => globalThis.contentProgressEvent?.(event);
  // Gesture evidence belongs to the full local save, not the cumulative graph.
  globalThis.contentProgressSnapshot = currentVisit => ({schemaVersion: 1, visit: currentVisit,
    stages: visit === currentVisit ? JSON.parse(JSON.stringify(stages)) : [],
    failed: visit === currentVisit && failed ? JSON.parse(JSON.stringify(failed)) : null});
  globalThis.contentProgressRestore = (saved, currentVisit) => {
    if (!saved || saved.schemaVersion !== 1 || !Array.isArray(saved.stages) || saved.stages.length > 64 ||
        saved.visit !== currentVisit && (saved.stages.length || saved.failed)) throw Error('Invalid interaction checkpoint.');
    visit = currentVisit;
    stages = JSON.parse(JSON.stringify(saved.stages));
    failed = saved.failed ? JSON.parse(JSON.stringify(saved.failed)) : undefined;
  };
  globalThis.contentProgressEnter = nodeId => {
    visit = undefined; stages = []; failed = undefined;
    emit({ type: 'ENTER', nodeId });
  };
  globalThis.contentProgressInvalid = () => emit({ type: 'INVALID' });
  globalThis.contentProgressCapture = (document, before, result, action, data) => {
    if (!globalThis.contentProgressEvent) return;
    if (visit !== before.visitId) { visit = before.visitId; stages = []; failed = undefined; }
    const node = document.nodes.find(node => node.id === before.currentNodeId);
    const after = result.state;
    const moved = before.visitId !== after.visitId;
    const transition = { type: 'TRANSITION', fromNodeId: node.id, toNodeId: after.currentNodeId };
    const timer = {
      ...(before.preferences?.timeScale !== undefined ? { timeScale: before.preferences.timeScale } : {}),
      ...(before.preferences?.timersDisabled !== undefined ? { disableTimer: before.preferences.timersDisabled } : {}),
    };
    const elapsedMs = Math.floor(data.elapsedMs ?? before.interaction?.elapsedMs ?? 0);
    if (node.type === 'normal' && moved) {
      const rules = ContentRuntime.load('pages/interactive/interactiveRuntime');
      const edges = (node.edges || []).map((edge, index) => ({edge, index}))
        .filter(({edge}) => rules.interactiveCondition(document, before, edge.condition, node.chapterId))
        .sort((a, b) => (a.edge.priority || 0) - (b.edge.priority || 0));
      const chosen = edges[0];
      emit({ ...transition, ...(chosen.edge.id ? {edgeId: chosen.edge.id} : {edgeIndex: chosen.index}) });
    } else if (node.type === 'choice' && moved) {
      emit({ ...transition, optionId: after.lastInteraction?.optionId || action,
        ...(node.choiceTimer?.windowMs != null || data.elapsedMs !== undefined ? { interaction: {elapsedMs, ...timer} } : {}) });
    } else if (node.type === 'sort') {
      if (result.outcome === 'incorrect') emit({type: 'SORT_ATTEMPT', nodeId: node.id, order: [...data.order]});
      else if (moved) emit({...transition, ...(action === '$assist' ? {interaction: {mode: 'assist'}} : {order: [...data.order]})});
    } else if (node.type === 'qte') {
      if (action === '$retry') {
        if (!failed) return globalThis.contentProgressInvalid();
        emit({type: 'QTE_RETRY', nodeId: node.id, interaction: failed});
        stages = []; failed = undefined;
        return;
      }
      if (action === '$preferences' || action === '$tick' && !moved && result.outcome !== 'retryAvailable') return;
      const isSequence = node.qte.mode === 'sequence';
      const stage = isSequence ? node.qte.stages[before.interaction.stageIndex] : node.qte;
      let mode = ({'$giveUp': 'give_up', '$assist': 'assist', '$fail': 'fail', '$timeout': 'timeout'})[action];
      if (!mode && document.settings.interactionVersion !== 2 && action === 'failure') mode = 'timeout';
      const actionEvidence = () => {
        if (stage.mode === 'tap' || stage.mode === 'rapid') return {count: data.count ?? 1};
        if (stage.mode === 'hold') return {holdMs: data.heldMs};
        if (stage.mode === 'drag') return {start: {x: data.startX, y: data.startY}, end: {x: data.dropX, y: data.dropY}};
        throw new Error('Unknown action');
      };
      let interaction;
      if (['give_up', 'assist', 'fail'].includes(mode)) interaction = {mode, elapsedMs, ...timer};
      else if (isSequence) {
        const evidence = {id: stage.id, elapsedMs: elapsedMs - before.interaction.stageStartedAtMs,
          ...(mode === 'timeout' ? {} : actionEvidence())};
        const completedStages = [...stages, evidence];
        interaction = {mode: mode || 'perform', elapsedMs: completedStages.reduce((sum, item) => sum + item.elapsedMs, 0), stages: completedStages, ...timer};
        if (result.outcome === 'stageCompleted') { stages = completedStages; return; }
      } else interaction = {mode: mode || 'perform', elapsedMs, ...timer, ...(mode === 'timeout' ? {} : actionEvidence())};
      if (result.outcome === 'retryAvailable') failed = interaction;
      else if (moved) emit({...transition, outcome: result.outcome === 'success' || action === 'success' ? 'success' : 'failure', interaction});
    }
  };
})();
