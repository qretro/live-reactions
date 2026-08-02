import { describe, expect, it } from "vitest";
import { resolveOrigin } from "../src/origin";

function sample(origin: Parameters<typeof resolveOrigin>[0], times = 200): number[] {
  return Array.from({ length: times }, () => resolveOrigin(origin, "them"));
}

describe("resolveOrigin", () => {
  it("clusters around the named anchors", () => {
    for (const [anchor, base] of [["left", 0.15], ["center", 0.5], ["right", 0.85]] as const) {
      for (const x of sample(anchor)) {
        expect(x).toBeGreaterThanOrEqual(base - 0.06);
        expect(x).toBeLessThanOrEqual(base + 0.06);
      }
    }
  });

  it("scatters widely on random, without touching the edges", () => {
    const values = sample("random");

    for (const x of values) {
      expect(x).toBeGreaterThanOrEqual(0.2);
      expect(x).toBeLessThanOrEqual(0.8);
    }

    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.3);
  });

  it("takes a custom spread around an anchor", () => {
    const values = sample({ at: "left", spread: 0.4 });

    expect(Math.min(...values)).toBeLessThan(0.15);
    expect(Math.max(...values)).toBeGreaterThan(0.15);
    for (const x of values) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(0.35);
    }
  });

  it("pins to an exact point when spread is zero", () => {
    expect(sample({ at: 0.42, spread: 0 }, 5)).toEqual([0.42, 0.42, 0.42, 0.42, 0.42]);
  });

  it("asks the app where a sender sits", () => {
    expect(resolveOrigin(id => (id === "them" ? 0.1 : 0.9), "them")).toBe(0.1);
  });

  it("clamps and repairs what the app returns", () => {
    expect(resolveOrigin(() => 4, "them")).toBe(1);
    expect(resolveOrigin(() => -4, "them")).toBe(0);
    expect(resolveOrigin(() => Number.NaN, "them")).toBe(0.5);
  });
});
