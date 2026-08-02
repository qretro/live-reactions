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
    const reactions = createReactions({ transport, selfId: "me" });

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
    const reactions = createReactions({ transport, selfId: "me", staggerMs: 100 });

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
    const reactions = createReactions({ transport, selfId: "me", durationMs: [1000, 1000] });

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
