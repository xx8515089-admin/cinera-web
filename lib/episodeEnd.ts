// Some VOD tracks finish slightly before the advertised duration. In that
// case the browser can stay in "waiting" indefinitely without firing "ended".
export function watchEpisodeEnd(video: HTMLVideoElement, bufferedToEnd: () => boolean | undefined, next: () => void) {
  let completed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let observedTime = -1;
  function cancel() {
    clearTimeout(timer);
    timer = undefined;
  }
  function finish() {
    cancel();
    if (completed || document.hidden) return;
    completed = true;
    next();
  }
  function check() {
    const time = video.currentTime;
    const remaining = video.duration - time;
    if (completed || video.paused || video.seeking || document.hidden || video.error ||
        !(time > 0 && remaining >= 0 && remaining <= 2)) return cancel();
    if (timer !== undefined && observedTime === time) return;
    cancel();
    observedTime = time;
    timer = setTimeout(() => {
      timer = undefined;
      if (video.paused || video.seeking || document.hidden || video.error || video.currentTime !== time ||
          video.duration - time > 2) return;
      const ranges = video.buffered;
      // A decoder may stop just before a small gap between the last two
      // segments. Seek inside the next range so its frames still play.
      for (let i = 1; i < ranges.length; i++) {
        const start = ranges.start(i);
        if (start > time && start - time <= 0.25 && start - ranges.end(i - 1) <= 0.1) {
          video.currentTime = Math.min(start + 0.05, ranges.end(i));
          return;
        }
      }
      const end = ranges.length ? ranges.end(ranges.length - 1) : 0;
      // Never treat an unfinished download or a seek into an unbuffered hole as completion.
      if (end < time - 0.1 || !(bufferedToEnd() ?? (end >= video.duration - 0.1))) return;
      video.pause();
      finish();
    }, 1500);
  }
  function restart() {
    completed = false;
    check();
  }
  video.addEventListener("ended", finish);
  video.addEventListener("play", restart);
  video.addEventListener("seeking", restart);
  video.addEventListener("seeked", check);
  video.addEventListener("pause", cancel);
  video.addEventListener("waiting", check);
  video.addEventListener("timeupdate", check);
  video.addEventListener("progress", check);
  document.addEventListener("visibilitychange", check);
  return () => {
    cancel();
    video.removeEventListener("ended", finish);
    video.removeEventListener("play", restart);
    video.removeEventListener("seeking", restart);
    video.removeEventListener("seeked", check);
    video.removeEventListener("pause", cancel);
    video.removeEventListener("waiting", check);
    video.removeEventListener("timeupdate", check);
    video.removeEventListener("progress", check);
    document.removeEventListener("visibilitychange", check);
  };
}
