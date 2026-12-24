import assert from "node:assert/strict";
import test from "node:test";
import { watchEpisodeEnd } from "../lib/episodeEnd.ts";

function setup(t, ranges, downloaded = true) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  const video = Object.assign(new EventTarget(), {
    duration: 373.154, currentTime: 371.815, paused: false, seeking: false,
    buffered: { length: ranges.length, start: i => ranges[i][0], end: i => ranges[i][1] },
    pause() { this.paused = true; this.dispatchEvent(new Event("pause")); },
  });
  const next = t.mock.fn();
  const dispose = watchEpisodeEnd(video, () => downloaded, next);
  t.after(() => { dispose(); delete globalThis.document; });
  const emit = name => video.dispatchEvent(new Event(name));
  emit("waiting");
  return { video, emit, dispose, calls: () => next.mock.callCount() };
}

test("episode 76/2 resumes inside the final buffered range before advancing once", t => {
  const { video, emit, calls } = setup(t, [[370, 371.874], [371.9, 372.933]]);
  t.mock.timers.tick(1000);
  emit("timeupdate");
  t.mock.timers.tick(600);
  assert.ok(video.currentTime > 371.9 && video.currentTime < 372);
  assert.equal(calls(), 0);
  emit("ended");
  emit("ended");
  assert.equal(calls(), 1);
});

test("a fully downloaded stalled tail and a late native ended event advance once", t => {
  const { emit, calls } = setup(t, [[370, 371.874]]);
  t.mock.timers.tick(2000);
  assert.equal(calls(), 1);
  emit("ended");
  assert.equal(calls(), 1);
});

for (const state of ["paused", "seeking", "hidden", "unmounted", "downloading", "playing", "midstream"]) {
  test("does not advance while " + state, t => {
    const { video, dispose, calls } = setup(t, [[370, 371.874]], state !== "downloading");
    if (state === "paused") video.pause();
    if (state === "seeking") video.seeking = true;
    if (state === "hidden") document.hidden = true;
    if (state === "unmounted") dispose();
    if (state === "playing") video.currentTime += 0.1;
    if (state === "midstream") video.duration = 400;
    t.mock.timers.tick(5000);
    assert.equal(calls(), 0);
  });
}
