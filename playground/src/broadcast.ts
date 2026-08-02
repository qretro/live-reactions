import type { OriginAnchor } from "live-reactions";
import { broadcastTransport, createReactions } from "live-reactions";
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
});

renderReactions({ reactions, label: reaction => reaction.senderId });

renderBar((emoji) => {
  if (reactions.send(emoji))
    sent++;
  else blocked++;

  renderStatus();
});

function renderStatus(): void {
  const status = document.getElementById("status");
  if (!status)
    return;

  status.textContent = `you are ${selfId} — sent: ${sent}, rate limited: ${blocked}, received: ${received}`;
}

renderStatus();
