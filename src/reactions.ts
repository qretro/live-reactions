import type { RateLimit } from "./bucket";
import type { Origin } from "./origin";
import type { FlyingReaction, ReactionTransport } from "./types";
import { tokenBucket } from "./bucket";
import { resolveOrigin } from "./origin";
import { MAX_EMOJI_LENGTH, parseMessage, reactionMessage } from "./protocol";

export interface ReactionsOptions {
  transport: ReactionTransport;
  /** id of the local participant; incoming messages carrying it are ignored */
  selfId: string;
  origin?: Origin;
  rate?: RateLimit;
  /** minimum gap between two particles leaving the queue, so a burst does not start as one clump */
  staggerMs?: number;
  /** upper bound on particles in flight — a flooding client cannot grow the list past it */
  maxConcurrent?: number;
  /** reactions waiting to be released; anything past this is dropped */
  maxQueue?: number;
  /** how long a particle lives, picked at random from the range */
  durationMs?: [number, number];
  sweepMs?: number;
  enabled?: boolean;
  onError?: (error: unknown) => void;
}

export interface ReactionsInstance {
  /** shows the reaction locally and sends it; false when the rate limit ate it */
  send: (emoji: string) => boolean;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => readonly FlyingReaction[];
  /** feed a raw message in by hand — for transports wired outside this instance */
  ingest: (raw: unknown, senderId?: string) => void;
  setEnabled: (enabled: boolean) => void;
  destroy: () => void;
}

interface Queued {
  emoji: string;
  senderId: string;
  self: boolean;
}

const EMPTY: readonly FlyingReaction[] = Object.freeze([]);

export function createReactions(options: ReactionsOptions): ReactionsInstance {
  const {
    transport,
    selfId,
    origin = "random",
    rate,
    staggerMs = 90,
    maxConcurrent = 40,
    maxQueue = 60,
    durationMs = [2000, 3500],
    sweepMs = 250,
    onError,
  } = options;

  const [minDuration, maxDuration] = durationMs;
  const bucket = tokenBucket(rate);
  const listeners = new Set<() => void>();
  const queue: Queued[] = [];

  let live: FlyingReaction[] = [];
  let enabled = options.enabled ?? true;
  let snapshot: readonly FlyingReaction[] = EMPTY;
  let snapshotDirty = false;
  let releaseTimer: ReturnType<typeof setTimeout> | null = null;
  let sweepTimer: ReturnType<typeof setInterval> | null = null;
  let lastReleasedAt = 0;
  let seq = 0;
  let destroyed = false;

  const fail = (error: unknown): void => {
    if (onError)
      onError(error);
    else console.error("[live-reactions]", error);
  };

  const notify = (): void => {
    snapshotDirty = true;
    for (const listener of listeners) {
      try {
        listener();
      }
      catch (error) {
        fail(error);
      }
    }
  };

  const getSnapshot = (): readonly FlyingReaction[] => {
    if (snapshotDirty) {
      snapshot = live.length === 0 ? EMPTY : Object.freeze([...live]);
      snapshotDirty = false;
    }

    return snapshot;
  };

  const stopSweep = (): void => {
    if (sweepTimer) {
      clearInterval(sweepTimer);
      sweepTimer = null;
    }
  };

  const sweep = (): void => {
    const now = Date.now();
    const kept = live.filter(reaction => now - reaction.startedAt < reaction.duration);

    if (kept.length !== live.length) {
      live = kept;
      notify();
    }

    if (live.length === 0)
      stopSweep();
  };

  const startSweep = (): void => {
    if (sweepTimer)
      return;
    sweepTimer = setInterval(sweep, sweepMs);
    if (typeof sweepTimer === "object" && "unref" in sweepTimer)
      sweepTimer.unref?.();
  };

  // Declarations, not consts: releasing a particle schedules the next release.
  function release(): void {
    releaseTimer = null;

    const next = queue.shift();
    if (!next)
      return;

    const spread = maxDuration - minDuration;
    live.push({
      key: `r${++seq}`,
      emoji: next.emoji,
      senderId: next.senderId,
      self: next.self,
      x: resolveOrigin(origin, next.senderId),
      duration: minDuration + Math.random() * spread,
      drift: Math.random() * 2 - 1,
      scale: 0.9 + Math.random() * 0.25,
      startedAt: Date.now(),
    });

    if (live.length > maxConcurrent)
      live.shift();

    lastReleasedAt = Date.now();
    startSweep();
    notify();

    if (queue.length > 0)
      schedule();
  }

  function schedule(): void {
    if (releaseTimer !== null)
      return;

    const wait = staggerMs - (Date.now() - lastReleasedAt);
    if (wait <= 0) {
      release();
      return;
    }

    releaseTimer = setTimeout(release, wait);
  }

  const enqueue = (item: Queued): void => {
    if (queue.length >= maxQueue)
      return;

    queue.push(item);
    schedule();
  };

  const clear = (): void => {
    queue.length = 0;
    if (releaseTimer) {
      clearTimeout(releaseTimer);
      releaseTimer = null;
    }
    stopSweep();

    if (live.length > 0) {
      live = [];
      notify();
    }
  };

  const ingest = (raw: unknown, senderId?: string): void => {
    if (destroyed || !enabled)
      return;

    const message = parseMessage(raw);
    if (!message)
      return;

    const id = senderId ?? message.id;
    if (!id || id === selfId)
      return;

    enqueue({ emoji: message.e, senderId: id, self: false });
  };

  const unsubscribeTransport = transport.onMessage(ingest);

  return {
    send(emoji: string): boolean {
      if (destroyed || !enabled)
        return false;
      if (typeof emoji !== "string" || emoji === "" || emoji.length > MAX_EMOJI_LENGTH)
        return false;
      if (!bucket.take())
        return false;

      enqueue({ emoji, senderId: selfId, self: true });

      try {
        transport.send(reactionMessage(selfId, emoji));
      }
      catch (error) {
        fail(error);
      }

      return true;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot,
    ingest,
    setEnabled(next: boolean) {
      if (enabled === next)
        return;

      enabled = next;
      if (!next)
        clear();
    },
    destroy() {
      if (destroyed)
        return;
      destroyed = true;

      clear();
      unsubscribeTransport?.();
      transport.close?.();
      listeners.clear();
      snapshotDirty = true;
    },
  };
}
