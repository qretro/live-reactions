import { describe, expect, it } from "vitest";
import { MAX_EMOJI_LENGTH, parseMessage, PROTOCOL_VERSION, reactionMessage } from "../src/protocol";

describe("parseMessage", () => {
  it("accepts a well-formed message", () => {
    expect(parseMessage(reactionMessage("them", "👍"))).toEqual({
      v: PROTOCOL_VERSION,
      t: "r",
      id: "them",
      e: "👍",
    });
  });

  it("accepts an image path as the emoji", () => {
    expect(parseMessage(reactionMessage("them", "/emojis/parrot.gif"))?.e).toBe("/emojis/parrot.gif");
  });

  it("rejects other versions and other message types", () => {
    expect(parseMessage({ v: 2, t: "r", e: "👍" })).toBeNull();
    expect(parseMessage({ v: PROTOCOL_VERSION, t: "m", e: "👍" })).toBeNull();
  });

  it("rejects junk", () => {
    expect(parseMessage(null)).toBeNull();
    expect(parseMessage("👍")).toBeNull();
    expect(parseMessage({ v: PROTOCOL_VERSION, t: "r" })).toBeNull();
    expect(parseMessage({ v: PROTOCOL_VERSION, t: "r", e: "" })).toBeNull();
    expect(parseMessage({ v: PROTOCOL_VERSION, t: "r", e: 42 })).toBeNull();
  });

  it("rejects an oversized payload", () => {
    const long = "x".repeat(MAX_EMOJI_LENGTH + 1);

    expect(parseMessage({ v: PROTOCOL_VERSION, t: "r", e: long })).toBeNull();
  });

  it("drops an empty id rather than passing it through", () => {
    expect(parseMessage({ v: PROTOCOL_VERSION, t: "r", e: "👍", id: "" })?.id).toBeUndefined();
  });
});
