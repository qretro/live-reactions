import { createReactions, websocketTransport } from "live-reactions";
import { renderReactions } from "live-reactions/dom";
import { participantId, renderBar } from "./participant";

const COLUMNS = [
  { title: "Went well", cards: ["Release shipped a day early", "Pairing on the migration", "Fewer flaky tests"] },
  { title: "To improve", cards: ["Standup runs long", "Staging drifts from prod", "Reviews pile up on Fridays"] },
  { title: "Action items", cards: ["Rotate the release duty", "Nightly staging reset", "Review budget: 30 min/day"] },
];

const columns = document.querySelector<HTMLElement>(".columns")!;

for (const column of COLUMNS) {
  const wrapper = document.createElement("div");
  wrapper.className = "column";

  const title = document.createElement("h2");
  title.textContent = column.title;
  wrapper.append(title);

  for (const text of column.cards) {
    const card = document.createElement("div");
    card.className = "card";
    card.textContent = text;
    wrapper.append(card);
  }

  columns.append(wrapper);
}

const params = new URLSearchParams(location.search);
const url = params.get("url") ?? "ws://localhost:5200";
const room = params.get("room") ?? "playground";
const selfId = params.get("id") ?? participantId();

const reactions = createReactions({
  transport: websocketTransport({ url: `${url}?room=${encodeURIComponent(room)}`, room }),
  selfId,
  rate: {
    burst: Number(params.get("burst") ?? 5),
    perSecond: Number(params.get("per-second") ?? 2),
  },
  durationMs: [2000, 3500],
});

renderReactions({
  reactions,
  label: reaction => reaction.senderId.charAt(0).toUpperCase() + reaction.senderId.slice(1),
});

let sent = 0;
let blocked = 0;

renderBar((emoji) => {
  if (reactions.send(emoji))
    sent++;
  else blocked++;

  renderStatus();
});

reactions.subscribe(renderStatus);

function renderStatus(): void {
  const status = document.getElementById("status");
  if (!status)
    return;

  status.textContent = `${selfId} in room "${room}" — in flight: ${reactions.getSnapshot().length}, sent: ${sent}, rate limited: ${blocked}`;
}

renderStatus();
