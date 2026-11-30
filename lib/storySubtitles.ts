export type StoryCue = { startMs: number; endMs: number; text: string };

function milliseconds(stamp: string) {
  const parts = /^(\d+):([0-5]?\d):([0-5]?\d)(?:[,.](\d+))?$/.exec(stamp);
  if (!parts) return NaN;
  return ((Number(parts[1]) * 60 + Number(parts[2])) * 60 + Number(parts[3])) * 1000
    + Number((parts[4] || "").padEnd(3, "0").slice(0, 3));
}

export function parseStorySrt(source: string): StoryCue[] {
  const cues: StoryCue[] = [];
  const lines = source.replace(/^\uFEFF/, "").split(/\r\n?|\n/).map(line => line.trim());
  let cue: StoryCue | undefined;
  function finish() {
    if (cue?.text && cue.endMs > cue.startMs) cues.push(cue);
    cue = undefined;
  }
  for (const [index, line] of lines.entries()) {
    if (line.includes("-->")) {
      finish();
      const [start, end] = line.split("-->").map(part => part.trim().split(/\s/)[0]);
      cue = {startMs: milliseconds(start), endMs: milliseconds(end), text: ""};
    } else if (!line || (/^\d+$/.test(line) && lines[index + 1]?.includes("-->"))) {
      finish();
    } else if (cue) {
      cue.text += (cue.text ? " " : "") + line;
    }
  }
  finish();
  return cues.sort((a,b) => a.startMs - b.startMs || a.endMs - b.endMs);
}
