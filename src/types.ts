import type { ReactionMessage } from "./protocol";

/**
 * Anything that can carry reaction messages between clients.
 *
 * `senderId` is for transports that already know the author of a message
 * (Laravel Echo presence channels, Supabase Realtime). When present it wins
 * over the id inside the payload, so a client cannot claim someone else's id.
 */
export interface ReactionTransport {
  send: (message: ReactionMessage) => void;
  onMessage: (handler: (raw: unknown, senderId?: string) => void) => (() => void) | void;
  close?: () => void;
}

/** A reaction currently in flight. Everything the renderer needs is on it. */
export interface FlyingReaction {
  key: string;
  emoji: string;
  senderId: string;
  /** true when this client sent it — shown locally without waiting for an echo back */
  self: boolean;
  /** normalized 0..1 horizontal start position */
  x: number;
  /** how long the particle lives, in ms */
  duration: number;
  /** -1..1 horizontal drift, so identical emojis do not fly in a straight column */
  drift: number;
  scale: number;
  startedAt: number;
}
