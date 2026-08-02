export interface RateLimit {
  /** how many reactions can go out back to back */
  burst?: number;
  /** how fast the allowance refills */
  perSecond?: number;
}

export interface TokenBucket {
  take: () => boolean;
}

/**
 * Client events bypass the server, so nothing upstream rate limits a held-down
 * button — this does. Refills continuously rather than in ticks, so a burst that
 * is spent gradually never stalls.
 */
export function tokenBucket(limit: RateLimit = {}): TokenBucket {
  const burst = Math.max(1, limit.burst ?? 5);
  const perSecond = Math.max(0, limit.perSecond ?? 2);

  let tokens = burst;
  let last = Date.now();

  return {
    take() {
      const now = Date.now();
      tokens = Math.min(burst, tokens + ((now - last) / 1000) * perSecond);
      last = now;

      if (tokens < 1)
        return false;

      tokens -= 1;
      return true;
    },
  };
}
