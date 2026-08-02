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

/**
 * `gathering` — identical reactions are piling up into one growing cluster;
 * `flying` — a particle on its way up, either released from a cluster or sent alone.
 */
export type ReactionState = "gathering" | "flying";

/** A reaction currently on screen. Everything the renderer needs is on it. */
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
  state: ReactionState;
  /** how many reactions a gathering cluster holds; always 1 once it is flying */
  count: number;
}
