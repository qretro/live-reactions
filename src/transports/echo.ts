import type { ReactionMessage } from "../protocol";
import type { ReactionTransport } from "../types";

/**
 * The slice of a Laravel Echo private/presence channel this transport needs.
 * Typed structurally so the package never has to depend on laravel-echo itself.
 */
export interface EchoWhisperChannel {
  whisper: (event: string, data: unknown) => unknown;
  listenForWhisper: (event: string, callback: (payload: unknown) => void) => unknown;
  stopListeningForWhisper?: (event: string) => unknown;
}

export interface EchoTransportOptions {
  channel: EchoWhisperChannel | (() => EchoWhisperChannel);
  /** whisper event name; must match on every client */
  event?: string;
}

/**
 * Laravel Echo transport over client events (whisper). Requires a private or presence
 * channel — Reverb and Pusher reject client events on public channels.
 *
 * Echo's `stopListeningForWhisper(event)` drops every listener of an event on the channel,
 * so give this transport an `event` name of its own if the app whispers the same event elsewhere.
 *
 * @example
 * const channel = window.Echo.join(`board.${boardId}`);
 * const reactions = createReactions({ transport: echoTransport({ channel }), selfId: user.id });
 */
export function echoTransport(options: EchoTransportOptions): ReactionTransport {
  const { channel, event = "reaction" } = options;
  const resolve = (): EchoWhisperChannel => (typeof channel === "function" ? channel() : channel);

  return {
    send(message: ReactionMessage) {
      resolve().whisper(event, message);
    },
    onMessage(handler) {
      const target = resolve();
      target.listenForWhisper(event, (payload: unknown) => handler(payload));

      return () => target.stopListeningForWhisper?.(event);
    },
  };
}
