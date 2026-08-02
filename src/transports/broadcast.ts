import type { ReactionMessage } from "../protocol";
import type { ReactionTransport } from "../types";

export interface BroadcastTransportOptions {
  /** channel name; participants sharing it see each other */
  room?: string;
}

/**
 * BroadcastChannel transport — same-origin tabs only, no server at all.
 * Useful for demos and for developing against reactions without infrastructure.
 */
export function broadcastTransport(options: BroadcastTransportOptions = {}): ReactionTransport {
  const { room = "live-reactions" } = options;
  const channel = new BroadcastChannel(room);

  return {
    send(message: ReactionMessage) {
      channel.postMessage(message);
    },
    onMessage(handler) {
      const listener = (event: MessageEvent): void => handler(event.data);
      channel.addEventListener("message", listener);

      return () => channel.removeEventListener("message", listener);
    },
    close() {
      channel.close();
    },
  };
}
