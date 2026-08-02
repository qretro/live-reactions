import type { ReactionMessage, ReactionTransport } from "../src/index";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reactionMessage } from "../src/protocol";
import { createReactions } from "../src/reactions";

function mockTransport(): {
  transport: ReactionTransport;
  sent: ReactionMessage[];
  emit: (raw: unknown, senderId?: string) => void;
  closed: () => boolean;
} {
  const sent: ReactionMessage[] = [];
  let handler: ((raw: unknown, senderId?: string) => void) | null = null;
  let closed = false;

  return {
    sent,
    emit: (raw, senderId) => handler?.(raw, senderId),
    closed: () => closed,
    transport: {
      send: message => void sent.push(message),
      onMessage: (next) => {
        handler = next;
        return () => {
          handler = null;
        };
      },
      close: () => {
        closed = true;
      },
    },
  };
}

describe("createReactions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows a sent reaction locally and puts it on the wire", () => {
    const { transport, sent } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me", clusterMs: 0 });

    expect(reactions.send("👍")).toBe(true);

    expect(sent).toEqual([reactionMessage("me", "👍")]);
    expect(reactions.getSnapshot()).toHaveLength(1);
    expect(reactions.getSnapshot()[0]).toMatchObject({ emoji: "👍", senderId: "me", self: true });
  });

  it("shows a remote reaction", () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me" });

    emit(reactionMessage("them", "🎉"));

    expect(reactions.getSnapshot()[0]).toMatchObject({ emoji: "🎉", senderId: "them", self: false });
  });

  it("ignores its own echo", () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me" });

    emit(reactionMessage("me", "👍"));

    expect(reactions.getSnapshot()).toHaveLength(0);
  });

  it("lets the transport's senderId win over a forged id", () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me" });

    emit({ ...reactionMessage("victim", "👎"), id: "victim" }, "impostor");

    expect(reactions.getSnapshot()[0]).toMatchObject({ senderId: "impostor" });
  });

  it("stops sending once the bucket is empty and recovers as it refills", () => {
    const { transport, sent } = mockTransport();
    const reactions = createReactions({
      transport,
      selfId: "me",
      rate: { burst: 3, perSecond: 2 },
    });

    const accepted = [1, 2, 3, 4, 5].map(() => reactions.send("👍"));

    expect(accepted).toEqual([true, true, true, false, false]);
    expect(sent).toHaveLength(3);

    vi.advanceTimersByTime(1000);

    expect(reactions.send("👍")).toBe(true);
    expect(reactions.send("👍")).toBe(true);
    expect(reactions.send("👍")).toBe(false);
  });

  it("staggers a burst instead of releasing it at once", () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me", staggerMs: 100, clusterMs: 0 });

    emit(reactionMessage("a", "👍"));
    emit(reactionMessage("b", "👍"));
    emit(reactionMessage("c", "👍"));

    expect(reactions.getSnapshot()).toHaveLength(1);

    vi.advanceTimersByTime(100);
    expect(reactions.getSnapshot()).toHaveLength(2);

    vi.advanceTimersByTime(100);
    expect(reactions.getSnapshot()).toHaveLength(3);
  });

  it("drops queued reactions past maxQueue", () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({
      transport,
      selfId: "me",
      staggerMs: 100,
      clusterMs: 0,
      maxQueue: 2,
      durationMs: [10_000, 10_000],
    });

    for (let i = 0; i < 10; i++)
      emit(reactionMessage(`user-${i}`, "👍"));

    vi.advanceTimersByTime(1000);

    expect(reactions.getSnapshot()).toHaveLength(3);
  });

  it("keeps particles in flight only for their duration", () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me", clusterMs: 0, durationMs: [1000, 1000] });

    emit(reactionMessage("them", "👍"));
    expect(reactions.getSnapshot()).toHaveLength(1);

    vi.advanceTimersByTime(999);
    expect(reactions.getSnapshot()).toHaveLength(1);

    vi.advanceTimersByTime(300);
    expect(reactions.getSnapshot()).toHaveLength(0);
  });

  it("holds no more than maxConcurrent particles", () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({
      transport,
      selfId: "me",
      staggerMs: 0,
      clusterMs: 0,
      maxConcurrent: 3,
      durationMs: [10_000, 10_000],
    });

    for (let i = 0; i < 8; i++)
      emit(reactionMessage(`user-${i}`, "👍"));

    vi.advanceTimersByTime(100);

    expect(reactions.getSnapshot()).toHaveLength(3);
  });

  it("refuses emojis that are empty or too long", () => {
    const { transport, sent } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me" });

    expect(reactions.send("")).toBe(false);
    expect(reactions.send("x".repeat(200))).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it("goes quiet and clears the sky when disabled", () => {
    const { transport, emit, sent } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me" });

    reactions.send("👍");
    reactions.setEnabled(false);

    expect(reactions.getSnapshot()).toHaveLength(0);
    expect(reactions.send("👍")).toBe(false);

    emit(reactionMessage("them", "🎉"));
    expect(reactions.getSnapshot()).toHaveLength(0);
    expect(sent).toHaveLength(1);
  });

  it("builds a balloon once a second participant joins in", () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me", clusterMs: 700, burstAt: 5 });

    emit(reactionMessage("a", "👍"));
    expect(reactions.getSnapshot().map(r => r.state)).toEqual(["flying"]);

    emit(reactionMessage("b", "👍"));
    emit(reactionMessage("c", "👍"));

    const cluster = reactions.getSnapshot().find(r => r.state === "gathering");
    expect(cluster).toMatchObject({ emoji: "👍", count: 3 });
    expect(cluster!.scale).toBeGreaterThan(1);
  });

  it("does not build a balloon when one person taps repeatedly", () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({
      transport,
      selfId: "me",
      clusterMs: 700,
      staggerMs: 0,
      burstAt: 3,
      durationMs: [10_000, 10_000],
    });

    for (let i = 0; i < 4; i++)
      emit(reactionMessage("a", "👍"));

    const snapshot = reactions.getSnapshot();
    expect(snapshot).toHaveLength(4);
    expect(snapshot.every(r => r.state === "flying")).toBe(true);
  });

  it("keeps a cluster per emoji", () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me" });

    emit(reactionMessage("a", "👍"));
    emit(reactionMessage("b", "🎉"));
    emit(reactionMessage("c", "👍"));
    emit(reactionMessage("d", "🎉"));

    const clusters = reactions.getSnapshot().filter(r => r.state === "gathering");
    expect(clusters.map(r => [r.emoji, r.count])).toEqual([["👍", 2], ["🎉", 2]]);
  });

  it("lets a cluster go once its window ends", () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({
      transport,
      selfId: "me",
      clusterMs: 700,
      staggerMs: 0,
      durationMs: [10_000, 10_000],
    });

    emit(reactionMessage("a", "👍"));
    emit(reactionMessage("b", "👍"));
    expect(reactions.getSnapshot().filter(r => r.state === "gathering")).toHaveLength(1);

    vi.advanceTimersByTime(700);

    const snapshot = reactions.getSnapshot();
    expect(snapshot).toHaveLength(3);
    expect(snapshot.every(r => r.state === "flying")).toBe(true);
  });

  it("pops the cluster early once it reaches burstAt", () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({
      transport,
      selfId: "me",
      clusterMs: 10_000,
      burstAt: 3,
      staggerMs: 0,
      durationMs: [10_000, 10_000],
    });

    emit(reactionMessage("a", "👍"));
    emit(reactionMessage("b", "👍"));
    expect(reactions.getSnapshot().some(r => r.state === "gathering")).toBe(true);

    emit(reactionMessage("c", "👍"));

    // burst does not wait for the 10s window
    const burst = reactions.getSnapshot().filter(r => r.state === "flying" && r.emoji === "👍");
    expect(burst.length).toBeGreaterThanOrEqual(3);

    // every particle leaves from where the balloon stood, then drifts apart
    const fromCluster = burst.slice(1);
    expect(new Set(fromCluster.map(r => r.x)).size).toBe(1);
  });

  it("throws burst particles wider than a lone reaction drifts", () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({
      transport,
      selfId: "me",
      clusterMs: 10_000,
      burstAt: 12,
      staggerMs: 0,
      durationMs: [10_000, 10_000],
    });

    for (let i = 0; i < 12; i++)
      emit(reactionMessage(`user-${i}`, "👍"));

    // a lone particle drifts within ±1; with twelve thrown by a burst, one going past it
    // is all but certain — the odds of none doing so are about one in sixty thousand
    const widest = Math.max(...reactions.getSnapshot().map(r => Math.abs(r.drift)));
    expect(widest).toBeGreaterThan(1);
  });

  it("never drops a gathering cluster to make room for particles", () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({
      transport,
      selfId: "me",
      clusterMs: 10_000,
      burstAt: 100,
      staggerMs: 0,
      maxConcurrent: 3,
      durationMs: [10_000, 10_000],
    });

    emit(reactionMessage("a", "👍"));
    emit(reactionMessage("b", "👍"));

    for (let i = 0; i < 8; i++)
      emit(reactionMessage(`user-${i}`, `e${i}`));

    vi.advanceTimersByTime(100);

    const snapshot = reactions.getSnapshot();
    expect(snapshot.filter(r => r.state === "gathering").map(r => r.emoji)).toEqual(["👍"]);
    expect(snapshot.filter(r => r.state === "flying").length).toBeLessThanOrEqual(3);
  });

  it("stops opening clusters past maxConcurrent and flies the rest as particles", () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({
      transport,
      selfId: "me",
      clusterMs: 10_000,
      staggerMs: 0,
      maxConcurrent: 4,
      durationMs: [10_000, 10_000],
    });

    for (let i = 0; i < 12; i++) {
      emit(reactionMessage(`one-${i}`, `e${i}`));
      emit(reactionMessage(`two-${i}`, `e${i}`));
    }

    vi.advanceTimersByTime(100);

    expect(reactions.getSnapshot().filter(r => r.state === "gathering")).toHaveLength(4);
  });

  it("starts a fresh cluster after the previous one let go", () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me", clusterMs: 700, staggerMs: 0 });

    emit(reactionMessage("a", "👍"));
    emit(reactionMessage("b", "👍"));
    vi.advanceTimersByTime(700);
    expect(reactions.getSnapshot().filter(r => r.state === "gathering")).toHaveLength(0);

    emit(reactionMessage("c", "👍"));
    emit(reactionMessage("d", "👍"));

    expect(reactions.getSnapshot().filter(r => r.state === "gathering")).toHaveLength(1);
  });

  it("notifies subscribers and stops after destroy", () => {
    const { transport, emit, closed } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me" });
    const listener = vi.fn();

    reactions.subscribe(listener);
    emit(reactionMessage("them", "👍"));
    expect(listener).toHaveBeenCalled();

    reactions.destroy();
    expect(closed()).toBe(true);

    listener.mockClear();
    emit(reactionMessage("them", "👍"));
    expect(listener).not.toHaveBeenCalled();
  });
});
