import type { RateLimit } from "./bucket";
import type { Origin } from "./origin";
import type { FlyingReaction, ReactionTransport } from "./types";
import { tokenBucket } from "./bucket";
import { resolveOrigin } from "./origin";
import { MAX_EMOJI_LENGTH, parseMessage, reactionMessage } from "./protocol";

export interface ReactionsOptions {
  /** Where messages travel: a built-in transport or any `{ send, onMessage }` object. */
  transport: ReactionTransport;
  /** id of the local participant; incoming messages carrying it are ignored */
  selfId: string;
  /** Horizontal start of a particle, resolved on the receiving side. Default `"random"`. */
  origin?: Origin;
  /** Token bucket on sending. Default 5 reactions of allowance refilling at 2/second. */
  rate?: RateLimit;
  /**
   * Window in which the same emoji from *different* participants gathers into one growing
   * balloon, the way Google Meet does. One person tapping repeatedly never builds a balloon.
   * 0 turns clustering off.
   */
  clusterMs?: number;
  /** balloon size that pops it early, scattering the reactions instead of releasing them in a line */
  burstAt?: number;
  /** minimum gap between two particles leaving the queue, so a burst does not start as one clump */
  staggerMs?: number;
  /** upper bound on particles in flight — a flooding client cannot grow the list past it */
  maxConcurrent?: number;
  /** reactions waiting to be released; anything past this is dropped */
  maxQueue?: number;
  /** how long a particle lives, picked at random from the range. Default `[2000, 3500]` */
  durationMs?: [number, number];
  /** how often expired particles are collected. Default 250 */
  sweepMs?: number;
  /** `false` mutes sending and receiving until `setEnabled(true)`. Default `true` */
  enabled?: boolean;
  /** Called instead of `console.error` when a transport or a subscriber throws. */
  onError?: (error: unknown) => void;
}

export interface ReactionsInstance {
  /**
   * Shows the reaction locally and sends it to everyone else.
   *
   * @returns `false` when the rate limit ate it, so the UI can flash the button.
   */
  send: (emoji: string) => boolean;
  /** Subscribes to snapshot changes; call the returned function to stop. */
  subscribe: (listener: () => void) => () => void;
  /** Current particles and clusters. The reference stays stable until something changes. */
  getSnapshot: () => readonly FlyingReaction[];
  /**
   * Feeds a message in by hand — for channels wired outside this instance, and for
   * simulating other participants in demos and tests. The optional `senderId` is the
   * author as the channel knows them; it wins over the id inside the payload.
   */
  ingest: (raw: unknown, senderId?: string) => void;
  /** Turning it off stops sending and receiving and clears the screen. */
  setEnabled: (enabled: boolean) => void;
  /** Stops every timer, unsubscribes from the transport and closes it. */
  destroy: () => void;
}

interface Queued {
  emoji: string;
  senderId: string;
  self: boolean;
  /** set when the particle comes out of a burst — it starts near the cluster and flies wider */
  from?: { x: number; burst: boolean };
}

/**
 * What is known about one emoji inside the current window. It only turns into a visible
 * balloon once a second participant joins in — one person tapping repeatedly is just
 * that person's reactions flying, exactly as Meet behaves.
 */
interface Window {
  senders: Set<string>;
  timer: ReturnType<typeof setTimeout>;
  count: number;
  cluster: FlyingReaction | null;
}

const EMPTY: readonly FlyingReaction[] = Object.freeze([]);

/**
 * Creates a reaction stream: rate limits what goes out, gathers what comes in and
 * exposes the particles currently on screen as a store.
 *
 * Rendering is a separate layer — pass the instance to `renderReactions` (vanilla DOM)
 * or to the `<LiveReactions>` component from `/vue` or `/react`.
 *
 * @example
 * const reactions = createReactions({
 *   transport: broadcastTransport({ room: "demo" }),
 *   selfId: currentUser.id,
 * });
 *
 * renderReactions({ reactions });
 * button.addEventListener("click", () => reactions.send("👍"));
 */
export function createReactions(options: ReactionsOptions): ReactionsInstance {
  const {
    transport,
    selfId,
    origin = "random",
    rate,
    clusterMs = 700,
    burstAt = 5,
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
  const windows = new Map<string, Window>();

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
    const kept = live.filter(
      reaction => reaction.state === "gathering" || now - reaction.startedAt < reaction.duration,
    );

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
    // A burst throws its reactions outwards; a lone one only drifts a little.
    const drift = (Math.random() * 2 - 1) * (next.from?.burst ? 2.5 : 1);
    live.push({
      key: `r${++seq}`,
      emoji: next.emoji,
      senderId: next.senderId,
      self: next.self,
      x: next.from?.x ?? resolveOrigin(origin, next.senderId),
      duration: minDuration + Math.random() * spread,
      drift,
      scale: 0.9 + Math.random() * 0.25,
      startedAt: Date.now(),
      state: "flying",
      count: 1,
    });

    if (live.length > maxConcurrent) {
      // Drop the oldest particle, never a cluster: a cluster still owns a timer and would
      // later release reactions from a node the viewer can no longer see.
      const oldest = live.findIndex(item => item.state === "flying");
      if (oldest !== -1)
        live.splice(oldest, 1);
    }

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

  function enqueue(item: Queued): void {
    if (queue.length >= maxQueue)
      return;

    queue.push(item);
    schedule();
  }

  /** Replaces a cluster's entry in `live` so subscribers see a new object, not a mutated one. */
  function repaintCluster(cluster: FlyingReaction): void {
    live = live.map(reaction => (reaction.key === cluster.key ? cluster : reaction));
    notify();
  }

  /** Grows the balloon by one and pops it early once it holds `burstAt` reactions. */
  function addToCluster(window: Window, item: Queued): void {
    const cluster = window.cluster;
    if (!cluster)
      return;

    window.count++;
    window.cluster = {
      ...cluster,
      count: window.count,
      // The balloon swells with every addition, then stops growing so it cannot fill the screen.
      scale: 1 + Math.min(window.count - 1, 6) * 0.12,
      self: cluster.self || item.self,
    };
    repaintCluster(window.cluster);

    if (window.count >= burstAt)
      closeWindow(item.emoji, true);
  }

  /** Opens the balloon the moment a second participant reacts with the same emoji. */
  function openCluster(window: Window, item: Queued): void {
    window.cluster = {
      key: `c${++seq}`,
      emoji: item.emoji,
      senderId: item.senderId,
      self: item.self,
      x: resolveOrigin(origin, item.senderId),
      duration: minDuration,
      drift: 0,
      scale: 1.12,
      startedAt: Date.now(),
      state: "gathering",
      // The reaction that opened it plus the one already seen from someone else.
      count: 2,
    };
    window.count = 2;

    live.push(window.cluster);
    startSweep();
    notify();

    if (window.count >= burstAt)
      closeWindow(item.emoji, true);
  }

  /** The window ends: a balloon, if there is one, lets its reactions take off from its spot. */
  function closeWindow(emoji: string, burst: boolean): void {
    const window = windows.get(emoji);
    if (!window)
      return;

    clearTimeout(window.timer);
    windows.delete(emoji);

    const cluster = window.cluster;
    if (!cluster)
      return;

    live = live.filter(item => item.key !== cluster.key);
    notify();

    // The balloon held reactions from several people, so hand its particles back around
    // them — a caption naming one sender for all of them would be a lie.
    const senders = [...window.senders];

    for (let i = 0; i < cluster.count; i++) {
      const senderId = senders[i % senders.length] ?? cluster.senderId;

      enqueue({
        emoji,
        senderId,
        self: senderId === selfId,
        from: { x: cluster.x, burst },
      });
    }
  }

  const accept = (item: Queued): void => {
    if (clusterMs <= 0) {
      enqueue(item);
      return;
    }

    const window = windows.get(item.emoji);

    if (!window) {
      // A flood of distinct emojis would otherwise open a window per emoji.
      if (windows.size < maxConcurrent) {
        windows.set(item.emoji, {
          senders: new Set([item.senderId]),
          timer: setTimeout(closeWindow, clusterMs, item.emoji, false),
          count: 1,
          cluster: null,
        });
      }

      enqueue(item);
      return;
    }

    if (window.cluster) {
      window.senders.add(item.senderId);
      addToCluster(window, item);
      return;
    }

    // Same person tapping again — no balloon, their reactions simply fly.
    if (window.senders.has(item.senderId)) {
      window.count++;
      enqueue(item);
      return;
    }

    window.senders.add(item.senderId);
    openCluster(window, item);
  };

  const clear = (): void => {
    queue.length = 0;
    if (releaseTimer) {
      clearTimeout(releaseTimer);
      releaseTimer = null;
    }
    for (const window of windows.values()) clearTimeout(window.timer);
    windows.clear();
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

    accept({ emoji: message.e, senderId: id, self: false });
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

      accept({ emoji, senderId: selfId, self: true });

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
