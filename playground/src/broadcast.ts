import type { OriginAnchor } from "live-reactions";
import { broadcastTransport, createReactions, reactionMessage } from "live-reactions";
import { renderReactions } from "live-reactions/dom";
import { participantId, renderBar } from "./participant";

const selfId = participantId();
const transport = broadcastTransport({ room: "playground:reactions" });

let received = 0;
let sent = 0;
let blocked = 0;

transport.onMessage(() => {
  received++;
  renderStatus();
});

const params = new URLSearchParams(location.search);

const reactions = createReactions({
  transport,
  selfId,
  origin: (params.get("origin") ?? "random") as OriginAnchor,
  clusterMs: Number(params.get("cluster") ?? 700),
  burstAt: Number(params.get("burst-at") ?? 5),
});

const NAMES = ["Ann", "Bob", "Cleo", "Dan", "Eve", "Finn", "Gil", "Hana", "Ivan", "Jo"];

renderReactions({ reactions, label: reaction => NAMES[peerIndex(reaction.senderId)] ?? reaction.senderId });

renderBar((emoji) => {
  if (reactions.send(emoji))
    sent++;
  else blocked++;

  renderStatus();
});

function peerIndex(senderId: string): number {
  const match = /^sim-(\d+)$/.exec(senderId);
  return match ? Number(match[1]) : -1;
}

/** Feeds messages in as if they came from other participants — no second window needed. */
function fromPeers(emoji: string, times: number, gapMs: number): void {
  for (let i = 0; i < times; i++) {
    setTimeout(() => {
      const peer = `sim-${i % NAMES.length}`;
      reactions.ingest(reactionMessage(peer, emoji), peer);
      renderStatus();
    }, i * gapMs);
  }
}

const SCENARIOS: Array<{ id: string; label: string; run: () => void }> = [
  {
    id: "single",
    label: "One reaction",
    run: () => fromPeers("👍", 1, 0),
  },
  {
    id: "solo",
    label: "One person taps 4× → no balloon",
    run: () => {
      for (let i = 0; i < 4; i++)
        setTimeout(() => reactions.ingest(reactionMessage("sim-0", "👍"), "sim-0"), i * 150);
    },
  },
  {
    id: "gather",
    label: "3 people, same emoji → balloon grows",
    run: () => fromPeers("👍", 3, 120),
  },
  {
    id: "burst",
    label: "6 people, same emoji → balloon pops",
    run: () => fromPeers("🎉", 6, 90),
  },
  {
    id: "mixed",
    label: "Different emojis → one balloon each",
    run: () => {
      fromPeers("👍", 2, 100);
      setTimeout(fromPeers, 50, "❤️", 2, 100);
      setTimeout(fromPeers, 100, "😂", 2, 100);
    },
  },
  {
    id: "trickle",
    label: "Slow trickle → each flies alone",
    run: () => fromPeers("👏", 5, 1200),
  },
  {
    id: "storm",
    label: "Storm: 40 reactions",
    run: () => {
      fromPeers("🔥", 20, 60);
      setTimeout(fromPeers, 30, "💯", 20, 60);
    },
  },
  {
    id: "flood",
    label: "Flood from me → rate limit bites",
    run: () => {
      for (let i = 0; i < 12; i++) {
        if (reactions.send("👎"))
          sent++;
        else blocked++;
      }
      renderStatus();
    },
  },
];

function renderScenarios(): void {
  const host = document.getElementById("scenarios");
  if (!host)
    return;

  for (const scenario of SCENARIOS) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = scenario.label;
    button.addEventListener("click", scenario.run);
    host.append(button);
  }
}

function renderStatus(): void {
  const status = document.getElementById("status");
  if (!status)
    return;

  const gathering = reactions.getSnapshot().filter(reaction => reaction.state === "gathering");
  const cluster = gathering.map(reaction => `${reaction.emoji}×${reaction.count}`).join(" ");

  status.textContent = [
    `you are ${selfId}`,
    `sent: ${sent}`,
    `rate limited: ${blocked}`,
    `received: ${received}`,
    `in flight: ${reactions.getSnapshot().length - gathering.length}`,
    cluster ? `gathering: ${cluster}` : "gathering: —",
  ].join(" — ");
}

reactions.subscribe(renderStatus);
renderScenarios();
renderStatus();
