/** Where particles cluster horizontally. Numbers are normalized 0..1 across the overlay. */
export type OriginAnchor = "left" | "center" | "right" | "random";

/**
 * Where a particle starts, as a normalized 0..1 position.
 *
 * The position is decided by the receiver, not carried in the message: an app that
 * wants reactions to fly out of the sender's avatar or cursor resolves that from its
 * own presence data, and nothing about participant layout goes over the wire.
 */
export type Origin
  = | OriginAnchor
    | { at: OriginAnchor | number; spread?: number }
    | ((senderId: string) => number);

const ANCHORS = { left: 0.15, center: 0.5, right: 0.85 } as const;

/** Wide enough to look scattered, narrow enough that nothing starts half off-screen. */
const RANDOM_SPREAD = 0.6;

/** Around a chosen anchor a little jitter is enough — the cluster should stay readable as one. */
const ANCHOR_SPREAD = 0.12;

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function resolveOrigin(origin: Origin, senderId: string): number {
  if (typeof origin === "function") {
    const value = origin(senderId);
    return Number.isFinite(value) ? clamp01(value) : 0.5;
  }

  const { at, spread } = typeof origin === "string" ? { at: origin, spread: undefined } : origin;
  const base = typeof at === "number" ? (Number.isFinite(at) ? clamp01(at) : 0.5) : (ANCHORS[at as keyof typeof ANCHORS] ?? 0.5);
  const width = spread ?? (at === "random" ? RANDOM_SPREAD : ANCHOR_SPREAD);

  return clamp01(base + (Math.random() - 0.5) * width);
}
