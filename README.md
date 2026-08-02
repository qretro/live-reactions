# live-reactions

Google Meet-style flying emoji reactions for **any** transport. ~4 KB, zero dependencies, no SaaS.

![Three participants reacting on a retro board: single reactions fly on their own, the same emoji from several people gathers into a growing balloon and then pops](https://raw.githubusercontent.com/qretro/live-reactions/main/docs/demo.gif)

**[Try it live →](https://qretro.github.io/live-reactions/)** — the demo has buttons for every state (one person tapping, a balloon growing, a balloon popping, a storm), so nothing needs a second window.

Works over Laravel Echo/Reverb, a raw WebSocket, `BroadcastChannel` — or a channel you already have. Ships vanilla, Vue and React bindings.

```bash
npm i live-reactions
```

## Why another reactions package

The confetti engines — [`canvas-confetti`](https://github.com/catdad/canvas-confetti), [`js-confetti`](https://github.com/loonywizard/js-confetti), [`party.js`](https://party.js.org/), [`tsParticles`](https://github.com/tsparticles/tsparticles) — draw the particles and stop there. They know nothing about who sent a reaction, how often, or how it reached the browser. The complete implementations live inside applications: Jitsi Meet, Nextcloud Talk. Nothing in between ships the mechanics on their own.

This package is the mechanics: a wire format, a rate limit, a release queue, a lifetime, a self-filter — and a renderer you can replace. Bring your own channel.

Particles are DOM nodes, not canvas draws, so animated GIFs and custom images stay animated. If you want physics instead, keep the core and render the particles yourself.

## Quick start

### Vanilla

```ts
import { broadcastTransport, createReactions } from "live-reactions";
import { renderReactions } from "live-reactions/dom";

const reactions = createReactions({
  transport: broadcastTransport({ room: "demo" }),
  selfId: currentUser.id,
});

renderReactions({ reactions });

document.querySelector("#thumbs-up").addEventListener("click", () => reactions.send("👍"));
```

`broadcastTransport` needs no server at all — open two tabs and you have shared reactions.

### Vue

```vue
<script setup lang="ts">
import { websocketTransport } from "live-reactions";
import { LiveReactions, useReactions } from "live-reactions/vue";

const { reactions, send } = useReactions({
  transport: () => websocketTransport({ url: "wss://example.com/reactions", room: "board-1" }),
  selfId: user.id,
});
</script>

<template>
  <button v-for="emoji in ['👍', '❤️', '🎉']" :key="emoji" @click="send(emoji)">
    {{ emoji }}
  </button>

  <LiveReactions :reactions="reactions" />
</template>
```

The transport is a factory so nothing touches `WebSocket` during SSR.

### React

```tsx
import { websocketTransport } from "live-reactions";
import { LiveReactions, useReactions } from "live-reactions/react";

function Room() {
  const { reactions, send } = useReactions({
    transport: () => websocketTransport({ url: "wss://example.com/reactions" }),
    selfId: user.id,
  });

  return (
    <>
      <button onClick={() => send("👍")}>👍</button>
      <LiveReactions reactions={reactions} />
    </>
  );
}
```

### Laravel Echo

Client events need a private or presence channel — Reverb and Pusher reject them on public ones.

```ts
import { createReactions, echoTransport } from "live-reactions";

const channel = window.Echo.join(`board.${boardId}`);

const reactions = createReactions({
  transport: echoTransport({ channel }),
  selfId: user.id,
});
```

## The bar is yours

This package deliberately ships no preset bar. A reaction bar belongs to your design system — Nuxt UI, MUI, Tailwind, whatever you already use — and a built-in one would be replaced on day one. `send()` is the whole integration surface:

```ts
const PRESETS = ["👍", "❤️", "👏", "🎉", "🤔", "👎"];
```

## Who sent it

Meet puts the sender's name under the emoji. Pass a `label` and you get the same, with the name resolved from your own roster — nothing personal goes over the wire:

```ts
renderReactions({
  reactions,
  label: reaction => participants[reaction.senderId]?.name,
});
```

```vue
<LiveReactions :reactions="reactions" :label="r => participants[r.senderId]?.name" />
```

For an avatar or any other markup in the pill, use the `#label` slot (Vue) or `renderLabel` (React) — the built-in pill stays, only its content is yours.

## When everyone reacts at once

Google Meet does not show ten separate 👍 when ten people press it — identical reactions pile into one emoji balloon that wiggles and grows with every addition, and once it reaches a threshold it pops. This package does the same, on by default:

```ts
createReactions({
  clusterMs: 700, // window the same emoji gathers in; 0 turns clustering off
  burstAt: 5, // balloon size that pops it early, scattering the reactions wide
});
```

**It takes more than one person.** One participant tapping the same emoji over and over gets no balloon — their reactions simply fly, one after another, exactly as in Meet. The balloon appears the moment a *second* participant reacts with the same emoji inside the window, and every reaction after that swells it.

A balloon is a normal entry in the snapshot with `state: "gathering"` and a `count` — one node whose scale grows, exposed as `data-state` and `data-count` on the element. When it lets go, that node disappears and `count` particles take off from its spot: in a straight-ish line if the window simply ended, thrown outwards if it popped at `burstAt`.

## Where they fly from

`origin` picks the horizontal start, on the receiving side:

```ts
createReactions({ origin: "left" }); // clustered left, slight jitter
createReactions({ origin: "random" }); // scattered across the middle 60%
createReactions({ origin: { at: "right", spread: 0.3 } }); // wider scatter around the right
createReactions({ origin: { at: 0.42, spread: 0 } }); // exactly one point
createReactions({ origin: id => avatarX(id) }); // out of the sender's avatar
```

Anchors are `left` (0.15), `center` (0.5), `right` (0.85) and `random`. `spread` is how wide the jitter around the anchor is, in the same 0..1 units — `0.12` by default, `0.6` for `random`.

Positions are never sent over the wire: the receiver decides, so participant layout stays inside the client.

## Custom emojis

`send()` takes any string up to 128 characters, so an image path works as well as a unicode emoji. Render it yourself:

```ts
renderReactions({
  reactions,
  render: (reaction) => {
    if (!reaction.emoji.startsWith("/"))
      return reaction.emoji;

    const image = document.createElement("img");
    image.src = reaction.emoji;
    return image;
  },
});
```

In Vue the same thing is a slot:

```vue
<LiveReactions :reactions="reactions">
  <template #default="{ reaction }">
    <img v-if="reaction.emoji.startsWith('/')" :src="reaction.emoji" alt="">
    <template v-else>{{ reaction.emoji }}</template>
  </template>
</LiveReactions>
```

A string returned from `render` becomes a text node — markup arriving from another client is never parsed as HTML.

## Options

```ts
createReactions({
  transport, // required
  selfId: user.id, // required; incoming messages carrying it are ignored
  origin: "random", // anchor, { at, spread } or (senderId) => number — see above
  rate: { burst: 5, perSecond: 2 }, // token bucket on sending
  clusterMs: 700, // window identical reactions gather in; 0 turns clustering off
  burstAt: 5, // cluster size that pops it early
  staggerMs: 90, // minimum gap between two particles
  maxConcurrent: 40, // particles in flight
  maxQueue: 60, // reactions waiting to be released
  durationMs: [2000, 3500], // particle lifetime, picked at random from the range
  enabled: true,
  onError: console.error,
});
```

`send(emoji)` returns `false` when the rate limit ate the reaction — useful if you want to flash the button.

### Instance

```ts
reactions.send(emoji); // show locally + send; false if rate limited
reactions.subscribe(listener); // returns an unsubscribe
reactions.getSnapshot(); // readonly FlyingReaction[]
reactions.ingest(raw, senderId); // feed a message in from a channel wired elsewhere
reactions.setEnabled(false); // stops sending and clears the sky
reactions.destroy();
```

## Styling

The renderer injects one stylesheet and reads per-particle values from custom properties. Size and travel distance are yours to set:

```css
.lr-reaction {
  --lr-size: 2rem; /* font-size of the particle */
  --lr-rise: 80vh; /* how far it travels up */
  --lr-label-background: rgba(0, 0, 0, 0.55);
  --lr-label-color: #fff;
}

/* a cluster while it is still gathering */
.lr-reaction[data-state="gathering"]::after {
  content: "×" attr(data-count);
}
```

Under `prefers-reduced-motion: reduce` particles fade in place instead of flying.

## Writing a transport

Anything with `send` and `onMessage` works:

```ts
const transport = {
  send: message => socket.emit("reaction", message),
  onMessage: (handler) => {
    socket.on("reaction", (payload, from) => handler(payload, from));
    return () => socket.off("reaction");
  },
};
```

The second argument of `handler` is the sender's id when the channel already knows it (Echo presence, Supabase). It wins over the id inside the payload, so a client cannot claim someone else's identity.

## Privacy

The core persists nothing and puts no personal data on the wire: a message carries a participant id and an emoji. Names and avatars stay in your own roster.

## License

MIT
