import type { ReactionMessage, ReactionTransport } from "../src/index";
import { beforeEach, describe, expect, it } from "vitest";
import { renderReactions } from "../src/dom";
import { reactionMessage } from "../src/protocol";
import { createReactions } from "../src/reactions";

function mockTransport(): { transport: ReactionTransport; emit: (raw: unknown) => void } {
  let handler: ((raw: unknown) => void) | null = null;

  return {
    emit: raw => handler?.(raw),
    transport: {
      send: (_message: ReactionMessage) => {},
      onMessage: (next) => {
        handler = next;
        return () => {
          handler = null;
        };
      },
    },
  };
}

/** The renderer paints on animation frames, so assertions wait for one */
function nextFrame(): Promise<void> {
  return new Promise(resolve => requestAnimationFrame(() => resolve()));
}

describe("renderReactions", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    document.getElementById("live-reactions-style")?.remove();
  });

  it("paints a particle per reaction and carries its animation values", async () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me", durationMs: [3000, 3000] });
    const renderer = renderReactions({ reactions });

    emit(reactionMessage("them", "👍"));
    await nextFrame();

    const node = document.querySelector<HTMLElement>(".lr-reaction");
    expect(node?.textContent).toBe("👍");
    expect(node?.style.getPropertyValue("--lr-duration")).toBe("3000ms");
    expect(node?.style.left).not.toBe("");

    renderer.destroy();
    expect(document.querySelector(".lr-overlay")).toBeNull();
  });

  it("removes a particle once it expires", async () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me", durationMs: [30, 30], sweepMs: 10 });
    renderReactions({ reactions });

    emit(reactionMessage("them", "👍"));
    await nextFrame();
    expect(document.querySelectorAll(".lr-reaction")).toHaveLength(1);

    await new Promise(resolve => setTimeout(resolve, 80));
    await nextFrame();
    expect(document.querySelectorAll(".lr-reaction")).toHaveLength(0);
  });

  it("treats a custom emoji as text, never as markup", async () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me" });
    renderReactions({ reactions });

    emit(reactionMessage("them", "<img src=x onerror=alert(1)>"));
    await nextFrame();

    const node = document.querySelector<HTMLElement>(".lr-reaction");
    expect(node?.querySelector("img")).toBeNull();
    expect(node?.textContent).toBe("<img src=x onerror=alert(1)>");
  });

  it("captions a particle with the sender's name", async () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me" });
    const names: Record<string, string> = { them: "Alex Manthei" };
    renderReactions({ reactions, label: reaction => names[reaction.senderId] });

    emit(reactionMessage("them", "👍"));
    await nextFrame();

    expect(document.querySelector(".lr-label")?.textContent).toBe("Alex Manthei");
  });

  it("leaves the caption out when the app returns nothing", async () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me" });
    renderReactions({ reactions, label: () => undefined });

    emit(reactionMessage("them", "👍"));
    await nextFrame();

    expect(document.querySelector(".lr-label")).toBeNull();
  });

  it("lets the app render its own particle content", async () => {
    const { transport, emit } = mockTransport();
    const reactions = createReactions({ transport, selfId: "me" });
    renderReactions({
      reactions,
      render: (reaction) => {
        const image = document.createElement("img");
        image.src = reaction.emoji;
        return image;
      },
    });

    emit(reactionMessage("them", "/emojis/parrot.gif"));
    await nextFrame();

    expect(document.querySelector(".lr-reaction img")?.getAttribute("src")).toBe("/emojis/parrot.gif");
  });
});
