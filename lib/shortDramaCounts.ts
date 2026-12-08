import type { Row } from "./client";

export function shortDramaCount(row: Row | undefined, kind: "like" | "collect" | "view"): number | undefined {
  if (!row) return;
  const value = kind === "view" ? row.viewTimes :
    kind === "like" ? row.likeCount ?? row.likeTimes ?? row.likes :
      row.collectCount ?? row.collectTimes ?? row.collects;
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return;
  const count = Number(value);
  if (Number.isSafeInteger(count) && count >= 0) return count;
}

type Reaction = "liked" | "saved";
type Reactions = Partial<Record<Reaction, boolean>>;

class EpisodeReactions {
  snapshot: Reactions = {};
  pending = new Set<Reaction>();
  private likeTimer?: ReturnType<typeof setTimeout>;
  private confirmedLike?: boolean;
  private sendingLike = false;
  private likeRevision = 0;

  scheduleLike(active: boolean, send: (target: boolean) => Promise<void>, onError: (e: unknown) => void) {
    this.confirmedLike ??= active;
    this.likeRevision++;
    this.update("liked", !active);
    clearTimeout(this.likeTimer);
    this.likeTimer = setTimeout(() => {
      this.likeTimer = undefined;
      void this.flushLike(send, onError);
    }, 500);
  }

  private async flushLike(send: (target: boolean) => Promise<void>, onError: (e: unknown) => void) {
    if (this.sendingLike) return;
    this.sendingLike = true;
    try {
      while (this.likeTimer === undefined && this.snapshot.liked !== this.confirmedLike) {
        const target = this.snapshot.liked!;
        const revision = this.likeRevision;
        try {
          await send(target);
          this.confirmedLike = target;
        } catch (e) {
          if (revision === this.likeRevision) {
            this.update("liked", this.confirmedLike!);
            onError(e);
          }
        }
      }
    } finally {
      this.sendingLike = false;
    }
  }
  private listeners = new Set<() => void>();
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  read = () => this.snapshot;
  update(kind: Reaction, value: boolean) {
    this.snapshot = { ...this.snapshot, [kind]: value };
    this.listeners.forEach(listener => listener());
  }
}

export type EpisodeEngagement = WeakMap<Row, EpisodeReactions>;
export function episodeReactions(store: EpisodeEngagement, episode: Row) {
  let state = store.get(episode);
  if (!state) {
    state = new EpisodeReactions();
    store.set(episode, state);
  }
  return state;
}
