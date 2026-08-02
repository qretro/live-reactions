export const PROTOCOL_VERSION = 1 as const;

/**
 * Long enough for a composed unicode emoji (base + modifiers + ZWJ) and for a path
 * to a custom image, short enough that a client cannot push kilobytes at everyone.
 */
export const MAX_EMOJI_LENGTH = 128;

export interface ReactionMessage {
  v: typeof PROTOCOL_VERSION;
  t: "r";
  id?: string;
  e: string;
}

export function reactionMessage(id: string, emoji: string): ReactionMessage {
  return { v: PROTOCOL_VERSION, t: "r", id, e: emoji };
}

/** Turns wire data into a message, or null when it is unusable. */
export function parseMessage(raw: unknown): ReactionMessage | null {
  if (typeof raw !== "object" || raw === null)
    return null;

  const data = raw as Record<string, unknown>;
  if (data.v !== PROTOCOL_VERSION || data.t !== "r")
    return null;
  if (typeof data.e !== "string" || data.e === "" || data.e.length > MAX_EMOJI_LENGTH)
    return null;

  const message: ReactionMessage = { v: PROTOCOL_VERSION, t: "r", e: data.e };
  if (typeof data.id === "string" && data.id !== "")
    message.id = data.id;

  return message;
}
